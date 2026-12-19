(function () {
  'use strict';

  const STEP_ORDER = ['RECEIVED', 'CONTEXT_BOUND', 'PLANNED', 'EDITING', 'VERIFYING', 'AWAITING_APPROVAL'];
  const $ = (id) => document.getElementById(id);

  const API_BASE = String((window.DEPLOY_CONFIG && window.DEPLOY_CONFIG.API_BASE) || '').replace(/\/+$/, '');
  const apiUrl = (path) => `${API_BASE}${path}`;

  let statusData = null;
  let activeRunId = null;
  let activeRun = null;
  let eventSource = null;
  let pollTimer = null;
  let lastPolledSeq = 0;
  let activeFilePath = null;
  let logLines = [];

  function setMobileView(view) {
    const app = document.querySelector('.sl-app');
    if (app) app.setAttribute('data-mob-view', view);
    document.querySelectorAll('.sl-mob-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-mob-tab') === view);
    });
  }

  async function api(url, opts) {
    const res = await fetch(apiUrl(url), opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const code = data?.error?.code || `HTTP_${res.status}`;
      const msg = data?.error?.message || res.statusText || 'Request failed';
      const err = new Error(`[${code}] ${msg}`);
      err.code = code;
      throw err;
    }
    return data;
  }

  function showError(msg) {
    const el = $('sl-error-banner');
    if (!msg) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.textContent = msg;
  }

  function closeStream() {
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function appendLog(stream, text, timestamp) {
    const ts = timestamp ? new Date(timestamp).toLocaleTimeString('zh-CN', { hour12: false }) : '';
    const lineEl = document.createElement('div');
    lineEl.className = `sl-log-line ${stream || 'stdout'}`;
    lineEl.textContent = `${ts ? '[' + ts + '] ' : ''}${text}`;
    logLines.push(lineEl);

    const box = $('sl-log-output');
    if (logLines.length === 1) box.innerHTML = '';
    box.appendChild(lineEl);
    box.scrollTop = box.scrollHeight;
  }

  function resetLogBox(placeholder) {
    logLines = [];
    $('sl-log-output').textContent = placeholder || '';
  }

  function updateMobileGateButton(run) {
    const gateBtn = $('sl-mob-gate-btn');
    const gateLabel = $('sl-mob-gate-label');
    if (!gateBtn || !gateLabel) return;
    gateBtn.classList.remove('is-warn', 'is-err');
    const state = run?.state || null;
    if (state === 'AWAITING_APPROVAL') {
      gateLabel.textContent = '待审批';
      gateBtn.classList.add('is-warn');
    } else if (state === 'FAILED' || state === 'TIMED_OUT' || state === 'CANCELLED') {
      gateLabel.textContent = '失败详情';
      gateBtn.classList.add('is-err');
    } else if (state === 'APPROVED' || state === 'REJECTED') {
      gateLabel.textContent = '审批结果';
    } else {
      gateLabel.textContent = '结果';
    }
  }

  function renderStepper(run) {
    const state = run?.state || null;
    const steps = $('sl-stepper').querySelectorAll('.sl-step');
    const isTerminal = ['APPROVED', 'REJECTED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(state);
    const currentIdx = STEP_ORDER.indexOf(state);
    const hist = (run?.state_history || []).map((h) => h.to);

    steps.forEach((el) => {
      el.className = 'sl-step';
      const key = el.getAttribute('data-step');

      if (key === 'AWAITING_APPROVAL') {
        if ((state === 'FAILED' || state === 'TIMED_OUT' || state === 'CANCELLED') && !hist.includes('AWAITING_APPROVAL')) {
          el.textContent = '6. 未进入审批';
          el.classList.add('skipped');
          return;
        }
        el.textContent = '6. 待审批';
      }

      if (!state) {
        if (key === 'FINAL') el.textContent = '7. 终态';
        return;
      }

      if (key === 'FINAL') {
        if (state === 'APPROVED') {
          el.classList.add('done');
          el.textContent = '7. 已批准';
        } else if (state === 'REJECTED') {
          el.classList.add('err');
          el.textContent = '7. 已拒绝';
        } else if (state === 'FAILED' || state === 'TIMED_OUT') {
          el.classList.add('err');
          el.textContent = `7. ${state === 'TIMED_OUT' ? '超时' : '失败'}`;
        } else if (state === 'CANCELLED') {
          el.classList.add('err');
          el.textContent = '7. 已取消';
        } else {
          el.textContent = '7. 终态';
        }
        return;
      }

      const idx = STEP_ORDER.indexOf(key);
      if (isTerminal) {
        if (state === 'APPROVED' || state === 'REJECTED') el.classList.add('done');
        else if (hist.includes(key)) el.classList.add('done');
      } else if (idx < currentIdx) {
        el.classList.add('done');
      } else if (idx === currentIdx) {
        el.classList.add(key === 'AWAITING_APPROVAL' ? 'warn' : 'active');
      }
    });

    updateMobileGateButton(run);
    const isActive = run && !isTerminal && state !== 'AWAITING_APPROVAL';
    $('sl-cancel-btn').disabled = !isActive;
  }

  function renderApproval(run) {
    const bar = $('sl-approval-bar');
    const isBlockedFailure = !run || ['FAILED', 'TIMED_OUT', 'CANCELLED'].includes(run.state);
    if (isBlockedFailure || (!run.approval && run.state !== 'AWAITING_APPROVAL')) {
      bar.hidden = true;
      $('sl-approve-btn').disabled = true;
      $('sl-reject-btn').disabled = true;
      return;
    }

    bar.hidden = false;
    bar.className = 'sl-approval';
    const approval = run.approval || {};
    const verify = run.verification || {};

    if (run.state === 'APPROVED') {
      bar.classList.add('approved');
      $('sl-approval-title').textContent = '已批准并应用到沙箱工作区';
      $('sl-approval-note').textContent = `批准时间：${new Date(approval.decided_at).toLocaleString('zh-CN')}`;
      $('sl-approve-btn').disabled = true;
      $('sl-reject-btn').disabled = true;
    } else if (run.state === 'REJECTED') {
      bar.classList.add('rejected');
      $('sl-approval-title').textContent = '已拒绝，工作区未作修改';
      $('sl-approval-note').textContent = approval.reason || '';
      $('sl-approve-btn').disabled = true;
      $('sl-reject-btn').disabled = true;
    } else {
      $('sl-approval-title').textContent = '已暂停在待审批状态（等待人工确认）';
      $('sl-approval-note').textContent = approval.blocked_reason || '确认 Diff 与验证结果无误后，点击批准将变更写入工作区。';
      $('sl-approve-btn').disabled = !approval.can_approve;
      $('sl-reject-btn').disabled = false;
    }

    $('sl-approval-verify').textContent = verify.command
      ? verify.exit_code != null
        ? `验证：${verify.command} -> exit ${verify.exit_code}${verify.duration_ms != null ? ` (${verify.duration_ms}ms)` : ''}`
        : `验证：${verify.command} (${verify.actions_status || verify.executor_kind || 'running'})`
      : '';
    $('sl-approval-fp').textContent = approval.operation_fingerprint || '';
  }

  function renderGit(run) {
    const git = run?.git || null;
    $('sl-git-task-id').textContent = run?.task_id || '-';
    $('sl-git-branch').textContent = git?.branch || '-';
    $('sl-git-base-sha').textContent = git?.base_commit_sha || '-';
    $('sl-git-commit-sha').textContent = git?.commit_sha || '-';
    $('sl-git-meta').textContent = git?.commit_sha
      ? `commit ${git.commit_sha.slice(0, 12)}`
      : git?.base_commit_sha
        ? `base ${git.base_commit_sha.slice(0, 12)}`
        : '等待提交';

    const box = $('sl-git-diff');
    const raw = git?.git_diff || '';
    if (!raw) {
      box.textContent = git?.commit_sha ? '(无文件差异)' : '暂无 git diff 输出';
    } else {
      box.innerHTML = '';
      for (const line of raw.split('\n')) {
        const span = document.createElement('span');
        let cls = 'sl-git-diff-line';
        if (line.startsWith('diff --git') || line.startsWith('index ') || line.startsWith('new file') || line.startsWith('deleted file') || line.startsWith('--- ') || line.startsWith('+++ ')) {
          cls += ' meta';
        } else if (line.startsWith('@@')) {
          cls += ' hunk';
        } else if (line.startsWith('+')) {
          cls += ' add';
        } else if (line.startsWith('-')) {
          cls += ' del';
        }
        span.className = cls;
        span.textContent = line;
        box.appendChild(span);
      }
    }

    const canPushPr = Boolean(
      run?.state === 'AWAITING_APPROVAL' &&
      run?.verification?.passed &&
      run?.git?.commit_sha &&
      statusData?.github?.configured
    );
    $('sl-push-pr-btn').disabled = !canPushPr;
    $('sl-push-pr-btn').title = !statusData?.github?.configured
      ? `需先配置服务端 Secret：${(statusData?.github?.missing || ['SLICE_GITHUB_TOKEN', 'SLICE_GITHUB_REPO']).join(', ')}`
      : '';

    const pr = run?.github_pr || null;
    const prBox = $('sl-gh-pr-box');
    if (!pr) {
      prBox.hidden = true;
    } else {
      prBox.hidden = false;
      const link = $('sl-gh-pr-link');
      const safeUrl = String(pr.pr_url || '');
      if (safeUrl.startsWith('https://github.com/')) {
        link.href = safeUrl;
        link.textContent = `${pr.repo} #${pr.pr_number}`;
      } else {
        link.removeAttribute('href');
        link.textContent = `#${pr.pr_number || '-'}`;
      }
      $('sl-gh-pr-branch').textContent = `${pr.code_branch} -> ${pr.base_branch}`;
      $('sl-gh-pr-sha').textContent = pr.pr_head_sha || '-';
      const mergeLabel = pr.merged
        ? '已合并'
        : (run?.state === 'AWAITING_APPROVAL' ? '未合并（待审批）' : '未合并');
      $('sl-gh-pr-match').textContent = `${pr.sha_match ? 'SHA 一致' : 'SHA 不一致'} · ${mergeLabel}`;
    }
  }

  function renderDiffs(edits) {
    const container = $('sl-diff-container');
    const list = Array.isArray(edits) ? edits : [];
    $('sl-diff-meta').textContent = `${list.length} 个文件`;
    if (list.length === 0) {
      container.innerHTML = '<p class="sl-empty">尚无变更差异</p>';
      return;
    }

    container.innerHTML = '';
    for (const edit of list) {
      const card = document.createElement('div');
      card.className = 'sl-diff-card';

      const head = document.createElement('div');
      head.className = 'sl-diff-head';
      const title = document.createElement('strong');
      title.className = 'sl-mono';
      title.textContent = `${edit.action.toUpperCase()} ${edit.path}`;
      const stats = document.createElement('span');
      stats.className = 'sl-mono';
      const add = edit.diff?.additions ?? 0;
      const del = edit.diff?.deletions ?? 0;
      const shaShort = edit.afterSha256 ? edit.afterSha256.slice(0, 8) : 'deleted';
      stats.textContent = `+${add} / -${del} · sha=${shaShort}`;
      head.append(title, stats);
      card.appendChild(head);

      if (edit.rationale) {
        const rat = document.createElement('div');
        rat.className = 'sl-diff-rationale';
        rat.textContent = edit.rationale;
        card.appendChild(rat);
      }

      const body = document.createElement('div');
      body.className = 'sl-diff-body';
      const lines = edit.diff?.lines || [];
      if (lines.length === 0) {
        const emptyLine = document.createElement('div');
        emptyLine.className = 'sl-diff-line';
        emptyLine.textContent = '(内容无变化)';
        body.appendChild(emptyLine);
      } else {
        for (const line of lines) {
          const row = document.createElement('div');
          row.className = `sl-diff-line ${line.type}`;
          const prefix = document.createElement('span');
          prefix.className = 'sl-diff-prefix';
          prefix.textContent = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
          const text = document.createElement('span');
          text.textContent = line.text;
          row.append(prefix, text);
          body.appendChild(row);
        }
      }
      card.appendChild(body);
      container.appendChild(card);
    }
  }

  function renderRunMeta(run) {
    if (!run) {
      $('sl-exec-meta').textContent = '等待运行';
      return;
    }
    const v = run.verification;
    if (!v) {
      $('sl-exec-meta').textContent = `${run.state} · ${run.verify_command}`;
      return;
    }
    if (v.exit_code != null) {
      $('sl-exec-meta').textContent = `${v.executor_kind || v.executor} · exit=${v.exit_code}${v.duration_ms != null ? ` · ${v.duration_ms}ms` : ''}`;
    } else {
      $('sl-exec-meta').textContent = `${v.executor_kind || v.executor} · ${v.actions_status || 'queued'}`;
    }
  }

  async function refreshStatus() {
    statusData = await api('/api/slice/status');
    const aiBadge = $('sl-ai-badge');
    if (statusData.ai_configured) {
      aiBadge.className = 'sl-meta-item ok';
      aiBadge.textContent = `AI: ${statusData.ai_model}`;
    } else {
      aiBadge.className = 'sl-meta-item warn';
      aiBadge.textContent = '缺少 GEMINI_API_KEY';
    }
    $('sl-exec-badge').textContent = statusData.executor_kind;
    const ghBadge = $('sl-gh-badge');
    if (statusData.github?.configured) {
      ghBadge.className = 'sl-meta-item ok';
      ghBadge.textContent = statusData.github.repo;
    } else {
      ghBadge.className = 'sl-meta-item warn';
      ghBadge.textContent = 'GitHub 待配置';
      ghBadge.title = `需在服务端 Secrets 配置：${(statusData.github?.missing || []).join(', ')}`;
    }

    const ifaceList = $('sl-iface-list');
    ifaceList.innerHTML = '';
    for (const item of statusData.deferred_interfaces || []) {
      const div = document.createElement('div');
      div.className = 'sl-iface-item';
      const top = document.createElement('div');
      top.className = 'sl-audit-top';
      const layerSpan = document.createElement('span');
      layerSpan.textContent = item.layer || item.id || '';
      const statusSpan = document.createElement('span');
      statusSpan.textContent = item.status || '';
      top.append(layerSpan, statusSpan);
      const nameDiv = document.createElement('div');
      nameDiv.className = 'sl-audit-sum sl-mono';
      nameDiv.textContent = item.name || '';
      div.append(top, nameDiv);
      ifaceList.appendChild(div);
    }
  }

  async function refreshWorkspaceFiles() {
    const data = await api('/api/slice/workspace/files');
    const list = $('sl-file-list');
    list.innerHTML = '';
    for (const file of data.files || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sl-file-btn${file.path === activeFilePath ? ' active' : ''}`;
      const pathSpan = document.createElement('span');
      pathSpan.textContent = file.path;
      const bytesSpan = document.createElement('span');
      bytesSpan.className = 'sl-count';
      bytesSpan.textContent = `${file.bytes}B`;
      btn.append(pathSpan, bytesSpan);
      btn.addEventListener('click', () => loadWorkspaceFile(file.path));
      list.appendChild(btn);
    }
    if (!activeFilePath && data.files?.length > 0) {
      const preferred = data.files.find((f) => f.path === 'src/math.js')?.path || data.files[0].path;
      await loadWorkspaceFile(preferred);
    } else if (activeFilePath) {
      await loadWorkspaceFile(activeFilePath).catch(() => {});
    }
  }

  async function loadWorkspaceFile(filePath) {
    activeFilePath = filePath;
    const data = await api(`/api/slice/workspace/file?path=${encodeURIComponent(filePath)}`);
    $('sl-file-name').textContent = data.path;
    $('sl-file-content').textContent = data.content;
    $('sl-file-list').querySelectorAll('.sl-file-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.firstChild?.textContent === filePath);
    });
  }

  async function refreshAudit() {
    const data = await api('/api/slice/audit');
    const container = $('sl-audit-list');
    if (!data.events?.length) {
      container.innerHTML = '<p class="sl-empty">暂无审计事件</p>';
      return;
    }
    container.innerHTML = '';
    for (const evt of data.events) {
      const el = document.createElement('div');
      el.className = 'sl-audit-item';
      const top = document.createElement('div');
      top.className = 'sl-audit-top';
      top.textContent = `${evt.ag_module} · ${evt.action} · ${evt.result}`;
      const sum = document.createElement('div');
      sum.className = 'sl-audit-sum';
      sum.textContent = evt.summary || evt.event_id;
      el.append(top, sum);
      container.appendChild(el);
    }
  }

  async function refreshRuns() {
    const data = await api('/api/slice/runs');
    $('sl-run-count').textContent = String(data.runs?.length || 0);
    const list = $('sl-run-list');
    if (!data.runs?.length) {
      list.innerHTML = '<p class="sl-empty">暂无运行记录</p>';
      return;
    }
    list.innerHTML = '';
    for (const run of data.runs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sl-run-item${run.id === activeRunId ? ' active' : ''}`;
      const top = document.createElement('div');
      top.className = 'sl-run-top';
      const idSpan = document.createElement('span');
      idSpan.textContent = run.id;
      const stSpan = document.createElement('span');
      stSpan.className = `sl-state-tag ${run.state}`;
      stSpan.textContent = run.state;
      top.append(idSpan, stSpan);
      const text = document.createElement('div');
      text.className = 'sl-run-text';
      text.textContent = run.instruction;
      btn.append(top, text);
      btn.addEventListener('click', () => {
        setMobileView('center');
        selectRun(run.id);
      });
      list.appendChild(btn);
    }
  }

  async function selectRun(runId) {
    closeStream();
    activeRunId = runId;
    showError('');
    resetLogBox('正在读取实时事件流...');

    const data = await api(`/api/slice/runs/${encodeURIComponent(runId)}`);
    activeRun = data.run;
    renderStepper(activeRun);
    renderRunMeta(activeRun);
    renderGit(activeRun);
    renderDiffs(activeRun.edits);
    renderApproval(activeRun);
    if (activeRun.error) showError(`[${activeRun.error.code}] ${activeRun.error.message}`);
    await refreshRuns();

    if (statusData?.transport === 'polling') {
      lastPolledSeq = 0;
      const pollOnce = async () => {
        try {
          const evResp = await api(`/api/slice/runs/${encodeURIComponent(runId)}/events?after=${lastPolledSeq}&mode=poll`);
          for (const ev of evResp.events || []) {
            if (ev.seq > lastPolledSeq) lastPolledSeq = ev.seq;
            if (ev.type === 'log') appendLog(ev.stream, ev.text, ev.timestamp);
            if (ev.type === 'state') appendLog('system', `[state] ${ev.from || '-'} -> ${ev.to}${ev.note ? ' · ' + ev.note : ''}`, ev.timestamp);
          }
          if (evResp.run) {
            activeRun = evResp.run;
            renderStepper(activeRun);
            renderRunMeta(activeRun);
            renderGit(activeRun);
            renderDiffs(activeRun.edits);
            renderApproval(activeRun);
            if (activeRun.error) showError(`[${activeRun.error.code}] ${activeRun.error.message}`);
          }
          if (evResp.terminal || evResp.state === 'AWAITING_APPROVAL') {
            closeStream();
            refreshRuns().catch(() => {});
            refreshAudit().catch(() => {});
            if (evResp.state === 'APPROVED') refreshWorkspaceFiles().catch(() => {});
          }
        } catch (err) {
          showError(err.message);
          closeStream();
        }
      };
      await pollOnce();
      if (!['AWAITING_APPROVAL', 'APPROVED', 'REJECTED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(activeRun?.state)) {
        pollTimer = setInterval(pollOnce, 3000);
      }
      return;
    }

    const es = new EventSource(apiUrl(`/api/slice/runs/${encodeURIComponent(runId)}/events`));
    eventSource = es;

    es.addEventListener('log', (e) => {
      const ev = JSON.parse(e.data);
      appendLog(ev.stream, ev.text, ev.timestamp);
    });

    es.addEventListener('state', async (e) => {
      const ev = JSON.parse(e.data);
      if (activeRun) {
        activeRun.state = ev.to;
        renderStepper(activeRun);
        renderRunMeta(activeRun);
        renderApproval(activeRun);
      }
      if (['AWAITING_APPROVAL', 'APPROVED', 'REJECTED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(ev.to)) {
        const refreshed = await api(`/api/slice/runs/${encodeURIComponent(runId)}`).catch(() => null);
        if (refreshed?.run) {
          activeRun = refreshed.run;
          renderStepper(activeRun);
          renderRunMeta(activeRun);
          renderGit(activeRun);
          renderDiffs(activeRun.edits);
          renderApproval(activeRun);
          if (activeRun.error) showError(`[${activeRun.error.code}] ${activeRun.error.message}`);
        }
        refreshRuns().catch(() => {});
        refreshAudit().catch(() => {});
        if (ev.to === 'APPROVED') refreshWorkspaceFiles().catch(() => {});
      }
    });

    es.addEventListener('edits', (e) => {
      const ev = JSON.parse(e.data);
      if (activeRun) activeRun.edits = ev.edits;
      renderDiffs(ev.edits);
    });

    es.addEventListener('verification', (e) => {
      const ev = JSON.parse(e.data);
      if (activeRun) activeRun.verification = ev.verification;
      renderRunMeta(activeRun);
    });

    es.addEventListener('git', (e) => {
      const ev = JSON.parse(e.data);
      if (activeRun) activeRun.git = ev.git;
      renderGit(activeRun);
    });

    es.addEventListener('github_pr', (e) => {
      const ev = JSON.parse(e.data);
      if (activeRun) activeRun.github_pr = ev.github_pr;
      renderGit(activeRun);
    });

    es.addEventListener('approval', (e) => {
      const ev = JSON.parse(e.data);
      if (activeRun) activeRun.approval = ev.approval;
      renderApproval(activeRun);
    });

    es.addEventListener('done', () => {
      closeStream();
    });
  }

  // Event bindings
  $('sl-fill-trial').addEventListener('click', () => {
    if (statusData?.trial_instruction) {
      $('sl-instruction').value = statusData.trial_instruction;
      $('sl-instruction').focus();
    }
  });

  $('sl-run-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    showError('');
    const instruction = $('sl-instruction').value.trim();
    const verifyCommand = $('sl-verify-cmd').value;
    if (!instruction) return;
    $('sl-start-btn').disabled = true;
    setMobileView('center');
    try {
      const data = await api('/api/slice/runs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ instruction, verify_command: verifyCommand }),
      });
      await selectRun(data.run.id);
    } catch (err) {
      showError(err.message);
    } finally {
      $('sl-start-btn').disabled = false;
    }
  });

  $('sl-cancel-btn').addEventListener('click', async () => {
    if (!activeRunId) return;
    try {
      await api(`/api/slice/runs/${encodeURIComponent(activeRunId)}/cancel`, { method: 'POST' });
    } catch (err) {
      showError(err.message);
    }
  });

  $('sl-approve-btn').addEventListener('click', async () => {
    if (!activeRun?.approval?.operation_fingerprint) return;
    $('sl-approve-btn').disabled = true;
    showError('');
    try {
      const data = await api(`/api/slice/runs/${encodeURIComponent(activeRun.id)}/approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ operation_fingerprint: activeRun.approval.operation_fingerprint }),
      });
      activeRun = data.run;
      renderStepper(activeRun);
      renderApproval(activeRun);
      await refreshWorkspaceFiles();
      await refreshRuns();
      await refreshAudit();
    } catch (err) {
      showError(err.message);
      $('sl-approve-btn').disabled = !activeRun?.approval?.can_approve;
    }
  });

  $('sl-reject-btn').addEventListener('click', async () => {
    if (!activeRun) return;
    $('sl-reject-btn').disabled = true;
    showError('');
    try {
      const data = await api(`/api/slice/runs/${encodeURIComponent(activeRun.id)}/reject`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reason: '人工审阅后拒绝合入' }),
      });
      activeRun = data.run;
      renderStepper(activeRun);
      renderApproval(activeRun);
      await refreshRuns();
      await refreshAudit();
    } catch (err) {
      showError(err.message);
      $('sl-reject-btn').disabled = false;
    }
  });

  $('sl-reset-btn').addEventListener('click', async () => {
    showError('');
    try {
      await api('/api/slice/workspace/reset', { method: 'POST' });
      await refreshWorkspaceFiles();
      await refreshAudit();
    } catch (err) {
      showError(err.message);
    }
  });

  $('sl-push-pr-btn').addEventListener('click', async () => {
    if (!activeRunId) return;
    $('sl-push-pr-btn').disabled = true;
    showError('');
    try {
      const data = await api(`/api/slice/runs/${encodeURIComponent(activeRunId)}/github-pr`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      activeRun = data.run;
      renderGit(activeRun);
      await refreshAudit();
    } catch (err) {
      showError(err.message);
      renderGit(activeRun);
    }
  });

  document.querySelectorAll('.sl-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const name = tab.getAttribute('data-tab');
      document.querySelectorAll('.sl-tab').forEach((t) => {
        const on = t === tab;
        t.classList.toggle('active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      document.querySelectorAll('.sl-tab-panel').forEach((panel) => {
        panel.classList.toggle('active', panel.id === `sl-tab-${name}`);
      });
      if (name === 'audit') refreshAudit().catch(() => {});
      if (name === 'workspace') refreshWorkspaceFiles().catch(() => {});
    });
  });

  document.querySelectorAll('.sl-mob-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetTab = btn.getAttribute('data-mob-tab') || 'center';
      setMobileView(targetTab);
      if (targetTab === 'gate') {
        const isErr = activeRun && ['FAILED', 'TIMED_OUT', 'CANCELLED'].includes(activeRun.state);
        const anchor = $(isErr ? 'sl-error-banner' : 'sl-approval-anchor') || $('sl-stepper');
        if (anchor) anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  });

  // Boot
  (async function boot() {
    try {
      await refreshStatus();
      await refreshWorkspaceFiles();
      await refreshAudit();
      await refreshRuns();
      const runs = await api('/api/slice/runs');
      if (runs.runs?.length > 0) {
        setMobileView('center');
        await selectRun(runs.runs[0].id);
      } else {
        setMobileView('compose');
        if (statusData?.trial_instruction) {
          $('sl-instruction').value = statusData.trial_instruction;
        }
      }
    } catch (err) {
      showError(err.message);
    }
  })();
})();
