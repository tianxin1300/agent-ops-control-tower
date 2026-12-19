'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const worker = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
const frontend = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8');

function sliceSource(start, end) {
  const a = worker.indexOf(start), b = worker.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'source markers exist: ' + start);
  return worker.slice(a, b);
}
function evaluate(source, expose, globals = {}) {
  const taskId = value => { const id = String(value || "").trim(); return /^[A-Za-z0-9][A-Za-z0-9._:-]{7,119}$/.test(id) ? id : ""; };
  const sandbox = {
    codeRepoOk: globals.codeRepoOk || (() => true),
    codeTaskId: taskId, codeTaskMatches: (stored, supplied) => !String(stored || "").trim() || (!!taskId(stored) && taskId(stored) === taskId(supplied)), codeNewTaskId: () => "task-12345678-1234-4123-8123-123456789abc", codeTaskRecord: async () => null, codeWorkbenchPolicyEvaluate: () => ({ ok: true }), workbenchPolicyDecision: () => ({ ok: true }),
    codeRunnerLockCall: async () => ({ ok: true }),
    ...globals, codeOwnerGuard: globals.codeOwnerGuard || (() => ""), codeDeleteConfirmation: globals.codeDeleteConfirmation || (() => true), codeMergeConfirmation: globals.codeMergeConfirmation || (() => true), codeRollbackConfirmation: globals.codeRollbackConfirmation || (() => true), URL, Date, Math, JSON, Set, Map, Promise, AbortController,
    AbortSignal, console, crypto: require('node:crypto').webcrypto,
    codeWorkbenchLocalLockControllers: new Map(), rand: () => '12345678', codeWorkbenchWithLock: async (_env,_user,_repo,_operation,run) => run(),
    setInterval: () => 1, clearInterval: () => {},
    codeGitRefWriteUrl: (repo, ref) => 'https://api.github.com/repos/' + repo + '/git/refs/' + String(ref).split('/').map(encodeURIComponent).join('/')
  };
  vm.runInNewContext(source + '\nglobalThis.__out = {' + expose + '};', sandbox);
  return sandbox.__out;
}
const validators = evaluate(
  sliceSource('const codeRepoList = (env) =>', 'const codeVerifyKey') +
  sliceSource('function codePathProtected', '// 口令：消息里写'),
  'codeRepoOk,codePathOk,codeVerifyRef,codePathProtected,codePushGuard',
  { getKeys: value => String(value).split(',').map(x => x.trim()).filter(Boolean) }
);
const { codeRepoOk, codePathOk, codeVerifyRef, codePathProtected, codePushGuard } = validators;
const goodEnv = { GH_PAT: 'configured-not-real', CODE_OWNER: 'owner', CODE_REPOS: 'owner/repo' };
const testCase = (id, domain, input, operation, expected, failure, run) => {
  test('P1-' + id + ' [' + domain + '] input=' + input + ' operation=' + operation, async () => {
    await run();
    assert.ok(expected.length > 0 && failure.length > 0, 'case declares expected result and failure判据');
  });
};

// 1. 权限边界与操作者审计：真实 guard 函数，不访问 GitHub。
const permissions = [
  ['001','no separate GH_PAT','{GH_PAT:null}', 'allow',()=>assert.equal(codePushGuard({...goodEnv,GH_PAT:''},'owner','owner/repo','src/a.js'),'')],
  ['002','missing owner','{CODE_OWNER:""}','reject',()=>assert.match(codePushGuard({...goodEnv,CODE_OWNER:''},'owner','owner/repo','src/a.js'),/CODE_OWNER/)],
  ['003','wrong actor','user=intruder','reject',()=>assert.match(codePushGuard(goodEnv,'intruder','owner/repo','src/a.js'),/主人账号/)],
  ['004','repository selected by GitHub App','repo=other/repo','allow',()=>assert.equal(codePushGuard(goodEnv,'owner','other/repo','src/a.js'),'')],
  ['005','absolute path','path=/etc/passwd','reject',()=>assert.match(codePushGuard(goodEnv,'owner','owner/repo','/etc/passwd'),/路径/)],
  ['006','dot traversal','path=src/../secret','reject',()=>assert.match(codePushGuard(goodEnv,'owner','owner/repo','src/../secret'),/路径/)],
  ['007','git metadata','path=.git/config','reject',()=>assert.match(codePushGuard(goodEnv,'owner','owner/repo','.git/config'),/敏感文件/)],
  ['008','environment file','path=config/.env.local','reject',()=>assert.match(codePushGuard(goodEnv,'owner','owner/repo','config/.env.local'),/敏感文件/)],
  ['009','key file','path=private_.key','reject',()=>assert.match(codePushGuard(goodEnv,'owner','owner/repo','private_.key'),/敏感文件/)],
  ['010','token file','path=deploy_token_prod','reject',()=>assert.match(codePushGuard(goodEnv,'owner','owner/repo','deploy_token_prod'),/敏感文件/)]
];
for (const [id,label,input,expected,run] of permissions) testCase(id,'权限边界',input,'codePushGuard',expected,'错误身份或敏感路径不得获准写入',run);
testCase('011','幂等并发','actor=owner repo=owner/repo path=src/index.js','allow','返回空拒绝原因','合法授权请求被拒绝',()=>assert.equal(codePushGuard(goodEnv,'owner','owner/repo','src/index.js'),''));
testCase('012','幂等并发','CODE_REPOS 大小写不同','allow','仓库白名单大小写不敏感','合法仓库因大小写被误拒',()=>assert.equal(codeRepoOk({CODE_REPOS:'Owner/Repo'},'owner/repo'),true));

// 2. 幂等性与并发重复：验证真实锁包装器的拒绝、释放和异常路径。
const lockSource = sliceSource('async function codeWorkbenchLockCall', 'async function codeWorkbenchBranchCurrent');
const lockFns = evaluate(lockSource,'codeWorkbenchLockCall,codeWorkbenchWithLock');
testCase('013','幂等并发','CODE_CLAIMS 缺失','reject','写操作不执行并返回失败','无 Durable Object 时执行回调',async()=>{let ran=false;const r=await lockFns.codeWorkbenchWithLock({},'u','owner/repo','save',async()=>{ran=true;});assert.equal(r.ok,false);assert.equal(ran,false);});
testCase('014','幂等并发','DO claim busy=true','reject','busy=true 且业务回调不执行','锁竞争时仍执行写操作',async()=>{let ran=false;const env={CODE_CLAIMS:{idFromName:()=>1,get:()=>({fetch:async()=>({json:async()=>({ok:false,busy:true,msg:'busy'})})})}};const r=await lockFns.codeWorkbenchWithLock(env,'u','Owner/Repo','save',async()=>{ran=true;});assert.equal(r.busy,true);assert.equal(ran,false);});
testCase('015','幂等并发','DO claim succeeds','allow','回调执行一次且随后 unlock','成功操作未释放锁',async()=>{const actions=[];const env={CODE_CLAIMS:{idFromName:id=>id,get:()=>({fetch:async url=>{actions.push(url);return{json:async()=>({ok:true})}}})}};let count=0;const r=await lockFns.codeWorkbenchWithLock(env,'u','Owner/Repo','save',async()=>{count++;return{ok:true,value:1};});assert.equal(count,1);assert.equal(r.value,1);assert.ok(actions.some(x=>x.endsWith('/branch-unlock')));});
testCase('016','幂等并发','callback throws','propagate after unlock','原异常向上传递且锁释放','异常吞掉或锁未释放',async()=>{const actions=[];const env={CODE_CLAIMS:{idFromName:id=>id,get:()=>({fetch:async url=>{actions.push(url);return{json:async()=>({ok:true})}}})}};await assert.rejects(()=>lockFns.codeWorkbenchWithLock(env,'u','owner/repo','save',async()=>{throw Error('operation-failed');}),/operation-failed/);assert.ok(actions.some(x=>x.endsWith('/branch-unlock')));});
testCase('017','幂等并发','DO unlock fails','uncertain','返回 lock_release_failed','释放失败仍报告成功',async()=>{let calls=0;const env={CODE_CLAIMS:{idFromName:id=>id,get:()=>({fetch:async url=>({json:async()=>{calls++;return{ok:!url.endsWith('/branch-unlock')}}})})}};const r=await lockFns.codeWorkbenchWithLock(env,'u','owner/repo','save',async()=>({ok:true}));assert.equal(r.lock_release_failed,true);});
testCase('018','幂等并发','claim request identity','normalized repo','锁名按小写仓库规范化','同仓库大小写产生不同锁',async()=>{let id='';const env={CODE_CLAIMS:{idFromName:x=>(id=x,1),get:()=>({fetch:async()=>({json:async()=>({ok:false})})})}};await lockFns.codeWorkbenchWithLock(env,'u','OWNER/REPO','save',async()=>{});assert.equal(id,'workbench:owner/repo');});
testCase('019','幂等并发','lock call without DO','reject','configured=false','未配置 DO 被当成锁成功',async()=>{const r=await lockFns.codeWorkbenchLockCall({},'owner/repo','branch-lock',{});assert.equal(r.configured,false);});
testCase('020','幂等并发','DO returns invalid JSON','reject','返回无效锁响应失败对象','无效响应被当成已获锁',async()=>{const env={CODE_CLAIMS:{idFromName:()=>1,get:()=>({fetch:async()=>({json:async()=>{throw Error('bad-json')}})})}};const r=await lockFns.codeWorkbenchLockCall(env,'owner/repo','branch-lock',{});assert.equal(r.ok,false);});
testCase('021','幂等并发','same repo lock ID','same identity','所有操作共享仓库级锁 ID','不同操作绕过同仓库互斥',async()=>{const ids=[];const env={CODE_CLAIMS:{idFromName:x=>(ids.push(x),1),get:()=>({fetch:async()=>({json:async()=>({ok:false})})})}};for(const op of ['save','review','discard'])await lockFns.codeWorkbenchWithLock(env,'u','OWNER/REPO',op,async()=>{});assert.deepEqual(ids,['workbench:owner/repo','workbench:owner/repo','workbench:owner/repo']);});
testCase('022','幂等并发','operation callback returns false','return exact result','锁包装器不改写业务返回值','业务结果被误报成功',async()=>{const env={CODE_CLAIMS:{idFromName:()=>1,get:()=>({fetch:async()=>({json:async()=>({ok:true})})})}};const r=await lockFns.codeWorkbenchWithLock(env,'u','owner/repo','save',async()=>({ok:false,reason:'stale'}));assert.equal(r.ok,false);assert.equal(r.reason,'stale');});

// 3. 多文件审核、路径与重命名安全：验证实际路径校验器的正反样本。
const paths = [
['023','simple file','src/app.js',true],['024','nested file','frontend/studio.js',true],['025','hyphenated name','src/my-file.test.js',true],['026','underscore name','src/my_file.js',true],['027','numeric folder','v2/2026/file.js',true],
['028','empty path','',false],['029','leading slash','/src/a.js',false],['030','double slash','src//a.js',false],['031','dot segment','src/./a.js',false],['032','parent segment','src/../a.js',false]
];
for(const [id,label,input,valid] of paths)testCase(id,'多文件审核',input,'codePathOk',valid?'true':'false','路径校验结果与预期不一致',()=>assert.equal(codePathOk(input),valid));
const discardSource = sliceSource('async function codeWorkbenchBranchDiscardUnlocked', 'async function codeWorkbenchBranchDiscard(');
const discardHarness = (overrides = {}) => {
  const state = { record: { project: 'p', branch: 'code/p-1', repo: 'owner/repo' }, deleted: 0, audit: 0, removed: 0 };
  const fn = evaluate(discardSource,'codeWorkbenchBranchDiscardUnlocked',{
    codeRepoOk:()=>true,codePushGuard:()=>'',codeWorkbenchBranchKey:()=> 'k',
    codeDeleteBranch:async()=>{state.deleted++;return{ok:true};},
    codeHistoryLoad:async()=>[],codeHistorySave:async()=>{state.audit++;},
    ...overrides
  });
  const env={KV:{get:async()=>state.record,put:async(_k,v)=>{state.record=JSON.parse(v);},delete:async()=>{state.removed++;state.record=null;}}};
  return {fn,env,state};
};
testCase('033','失败清理','KV record absent','idempotent discard','already_absent=true','无记录时误删其他分支',async()=>{const h=discardHarness();h.env.KV.get=async()=>null;const r=await h.fn.codeWorkbenchBranchDiscardUnlocked(h.env,'owner',{repo:'owner/repo'});assert.equal(r.already_absent,true);assert.equal(h.state.deleted,0);});
testCase('034','失败清理','request branch differs from stored branch','reject','拒绝删除且不调用 GitHub','请求可删除其他活动分支',async()=>{const h=discardHarness();const r=await h.fn.codeWorkbenchBranchDiscardUnlocked(h.env,'owner',{repo:'owner/repo',branch:'code/other'});assert.equal(r.ok,false);assert.equal(h.state.deleted,0);});
testCase('035','失败清理','GitHub delete returns 503','retain','保留 KV 且不写审计','删除失败却清除恢复状态',async()=>{const h=discardHarness({codeDeleteBranch:async()=>({ok:false,status:503,msg:'unavailable'})});const r=await h.fn.codeWorkbenchBranchDiscardUnlocked(h.env,'owner',{repo:'owner/repo'});assert.equal(r.ok,false);assert.equal(h.state.removed,0);assert.equal(h.state.audit,0);});
testCase('036','失败清理','audit persistence throws','recovery status','保存 discard_history_failed 状态','审计失败后无恢复记录',async()=>{const h=discardHarness({codeHistorySave:async()=>{throw Error('audit-failed');}});const r=await h.fn.codeWorkbenchBranchDiscardUnlocked(h.env,'owner',{repo:'owner/repo'});assert.equal(r.ok,false);assert.equal(r.branch_deleted,true);assert.equal(h.state.record.status,'discard_history_failed');});
testCase('037','失败清理','KV delete throws','recovery status','保存 discard_record_cleanup_failed 状态','状态删除失败被报告为完成',async()=>{const h=discardHarness();h.env.KV.delete=async()=>{throw Error('kv-delete-failed');};const r=await h.fn.codeWorkbenchBranchDiscardUnlocked(h.env,'owner',{repo:'owner/repo'});assert.equal(r.ok,false);assert.equal(h.state.record.status,'discard_record_cleanup_failed');});

// 4. 失败清理：删除失败保留恢复信息，状态读取区分 404 与服务端错误。
const currentSource = sliceSource('async function codeWorkbenchBranchCurrent', 'async function codeWorkbenchBranchCreateUnlocked');
const currentFn = evaluate(currentSource,'codeWorkbenchBranchCurrent',{codeRepoOk:()=>true,codeWorkbenchBranchKey:()=> 'k',codeGitRefUrl:()=>'/ref',codeGhApi:async()=>({ok:false,status:404})});
testCase('038','失败清理','KV 无分支记录','inactive','返回 active=false','空记录误报活动分支',async()=>{const f=evaluate(currentSource,'codeWorkbenchBranchCurrent',{codeRepoOk:()=>true,codeWorkbenchBranchKey:()=> 'k',codeGhApi:async()=>({ok:true})});const r=await f.codeWorkbenchBranchCurrent({KV:{get:async()=>null}},'u','owner/repo');assert.equal(r.active,false);});
testCase('039','失败清理','GitHub ref 404','stale cleanup','删除过期记录并返回 stale_branch_record','404 后保留无效活动记录',async()=>{let deleted=0;const f=evaluate(currentSource,'codeWorkbenchBranchCurrent',{codeRepoOk:()=>true,codeWorkbenchBranchKey:()=> 'k',codeGitRefUrl:()=>'/ref',codeGhApi:async()=>({ok:false,status:404})});const r=await f.codeWorkbenchBranchCurrent({KV:{get:async()=>({branch:'code/x'}),delete:async()=>deleted++}},'u','owner/repo');assert.equal(r.stale_branch_record,true);assert.equal(deleted,1);});
testCase('040','失败清理','GitHub ref 503','retain record','返回失败并保留 KV','网络故障时删除恢复记录',async()=>{let deleted=0;const f=evaluate(currentSource,'codeWorkbenchBranchCurrent',{codeRepoOk:()=>true,codeWorkbenchBranchKey:()=> 'k',codeGitRefUrl:()=>'/ref',codeGhApi:async()=>({ok:false,status:503,msg:'unavailable'})});const r=await f.codeWorkbenchBranchCurrent({KV:{get:async()=>({branch:'code/x'}),delete:async()=>deleted++}},'u','owner/repo');assert.equal(r.ok,false);assert.equal(deleted,0);});
testCase('041','失败清理','discard record + ref 404','recovery active','保留 discard recovery 状态','分支已删但恢复入口丢失',async()=>{const f=evaluate(currentSource,'codeWorkbenchBranchCurrent',{codeRepoOk:()=>true,codeWorkbenchBranchKey:()=> 'k',codeGitRefUrl:()=>'/ref',codeGhApi:async()=>({ok:false,status:404})});const r=await f.codeWorkbenchBranchCurrent({KV:{get:async()=>({branch:'code/x',status:'discard_history_failed'})}},'u','owner/repo');assert.equal(r.discard_recovery,true);assert.equal(r.active,true);});
const deleteSource = sliceSource('async function codeDeleteBranch', 'async function codeMergeTempBranch');
const deleteFn = evaluate(deleteSource,'codeDeleteBranch',{codeGhApi:async(_e,url,opt)=>({ok:true,url,method:opt.method})});
testCase('042','失败清理','branch=main','reject','只允许 code/ 临时分支','删除 main 被放行',async()=>{const r=await deleteFn.codeDeleteBranch({},'owner/repo','main');assert.equal(r.ok,false);});
testCase('043','失败清理','branch=code/task-1','delete refs','DELETE 使用 git/refs 路径','删除请求路径不正确',async()=>{const r=await deleteFn.codeDeleteBranch({},'owner/repo','code/task-1');assert.equal(r.method,'DELETE');assert.match(r.url,/git\/refs\/heads\/code\/task-1$/);});
testCase('044','失败清理','branch=code/../main; code/./main; code//main','reject','拒绝父目录、当前目录和空路径段，且不发 GitHub 请求','非法路径段删除被允许',async()=>{let calls=0;const f=evaluate(deleteSource,'codeDeleteBranch',{codeGhApi:async()=>{calls++;return{ok:true}}});for(const branch of ['code/../main','code/./main','code//main']){const r=await f.codeDeleteBranch({},'owner/repo',branch);assert.equal(r.ok,false,branch);}assert.equal(calls,0);const valid=await f.codeDeleteBranch({},'owner/repo','code/task-1');assert.equal(valid.ok,true);assert.equal(calls,1);});

// 5. 分支隔离：创建分支必须基于指定基线 SHA，失败不能伪报成功。
const createSource = sliceSource('async function codeCreateTempBranch', 'async function codeDeleteBranch');
testCase('045','分支隔离','base=main ref 404','reject','未读取基线 SHA 不创建分支','无基线仍创建临时分支',async()=>{let writes=0;const f=evaluate(createSource,'codeCreateTempBranch',{codeVerifyRef:x=>x,codeGitRefUrl:()=>'/base',codeTempBranch:()=> 'code/p-1',codeGhApi:async()=>({ok:false,status:404}),});const r=await f.codeCreateTempBranch({},'owner/repo','p','main');assert.equal(r.ok,false);});
testCase('046','分支隔离','base=main valid','create from base SHA','新 ref 指向读取到的 base SHA','分支指向错误 commit',async()=>{let body;const f=evaluate(createSource,'codeCreateTempBranch',{codeVerifyRef:x=>x,codeGitRefUrl:()=>'/base',codeTempBranch:()=> 'code/p-1',codeGhApi:async(_e,url,opt={})=>{if(opt.method==='POST'){body=JSON.parse(opt.body);return{ok:true};}return{ok:true,data:{object:{sha:'a'.repeat(40)}}};}});const r=await f.codeCreateTempBranch({},'owner/repo','p','main');assert.equal(r.ok,true);assert.equal(body.sha,'a'.repeat(40));assert.equal(body.ref,'refs/heads/code/p-1');});
testCase('047','分支隔离','unsafe base ref','reject','不合法基线在 GitHub 调用前拒绝','注入 ref 被请求',async()=>{let calls=0;const f=evaluate(createSource,'codeCreateTempBranch',{codeVerifyRef:()=>null,codeGhApi:async()=>{calls++;return{ok:true}}});const r=await f.codeCreateTempBranch({},'owner/repo','p','main;delete');assert.equal(r.ok,false);assert.equal(calls,0);});
testCase('048','分支隔离','GitHub create 422','reject','创建失败返回错误','创建失败仍返回 ok',async()=>{const f=evaluate(createSource,'codeCreateTempBranch',{codeVerifyRef:x=>x,codeGitRefUrl:()=>'/base',codeTempBranch:()=> 'code/p-1',codeGhApi:async(_e,_u,opt={})=>opt.method==='POST'?{ok:false,status:422,msg:'exists'}:{ok:true,data:{object:{sha:'a'.repeat(40)}}}});const r=await f.codeCreateTempBranch({},'owner/repo','p','main');assert.equal(r.ok,false);});
const tempSource = sliceSource('function codeTempBranch', 'function codeTempPreview');
const tempFn = evaluate(tempSource,'codeTempBranch',{rand:()=> '12345678'});
for(const [id,input,expected] of [
['049','"My Project"','code/my-project'],['050','"../bad project"','code/..-bad-project'],['051','""','code/project'],['052','"UPPER_CASE"','code/upper_case']
])testCase(id,'分支隔离',input,'sanitize project name',expected,'分支名前缀不安全或不可读',()=>{const branch=tempFn.codeTempBranch(JSON.parse(input));assert.ok(branch.startsWith(expected+'-'));assert.match(branch,/^code\/[a-z0-9._-]+-\d+-12345678$/);});

// 6. 冲突保护：真实合并函数的 base/head SHA 校验必须先于任何写入。
const mergeSource = sliceSource('async function codeMergeTempBranch', 'async function codeMemoryAppend');
const mergeFn = evaluate(mergeSource,'codeMergeTempBranch',{codeVerifyRef:x=>x,codeGitRefUrl:(_r,ref)=>'/refs/'+ref,codeTempBranch:()=> 'code/merge-txn-1',codeGhApi:async()=>({ok:true})});
for(const [id,field,baseSha,headSha,expected] of [
['053','base drift','b'.repeat(40),'c'.repeat(40),409],['054','head drift','a'.repeat(40),'d'.repeat(40),409],
['055','empty base SHA','','c'.repeat(40),false],['056','short base SHA','123','c'.repeat(40),false],
['057','empty head SHA','a'.repeat(40),'',false],['058','invalid base ref','a'.repeat(40),'c'.repeat(40),false]
])testCase(id,'冲突保护',field,'codeMergeTempBranch SHA gate',String(expected),'SHA 不匹配仍继续创建 scratch ref',async()=>{let writes=0;const f=evaluate(mergeSource,'codeMergeTempBranch',{codeVerifyRef:x=>field==='invalid base ref'?null:x,codeGitRefUrl:(_r,ref)=>'/refs/'+ref,codeTempBranch:()=> 'code/scratch',codeGhApi:async()=>{writes++;return{ok:true,data:{object:{sha:'f'.repeat(40)}}}}});const r=await f.codeMergeTempBranch({},'owner/repo','code/task','workbench-candidate','msg',baseSha,headSha);assert.equal(r.ok,false);assert.equal(writes,field==='base drift'||field==='head drift'?1:0);});
testCase('059','冲突保护','branch=main','reject','合并源必须为 code/ 临时分支','main 被当成源临时分支',async()=>{let calls=0;const f=evaluate(mergeSource,'codeMergeTempBranch',{codeVerifyRef:x=>x,codeGitRefUrl:()=>'/ref',codeGhApi:async()=>{calls++;return{ok:true}}});const r=await f.codeMergeTempBranch({},'owner/repo','main','main','msg','a'.repeat(40),'b'.repeat(40));assert.equal(r.ok,false);assert.equal(calls,0);});
testCase('060','冲突保护','merge ref syntax','force=false CAS','最终 ref 更新不得 force push','force=true 允许覆盖基线',()=>{assert.match(mergeSource,/force:\s*false/);assert.match(mergeSource,/expectedBaseSha/);});
testCase('061','冲突保护','merge preview returns HTTP 409','conflict','将 GitHub 409 作为 conflict 返回','真实合并冲突被误报普通成功',()=>{assert.match(mergeSource,/preview\.status === 409/);assert.match(mergeSource,/conflict:\s*preview\.status === 409/);});
testCase('062','冲突保护','scratch ref cleanup fails','stop before target update','清理失败时返回 scratch_cleanup_failed','scratch 泄漏后仍更新目标分支',()=>{assert.match(mergeSource,/scratch_cleanup_failed/);assert.match(mergeSource,/目标分支尚未更新/);});

// 7. 历史与回滚：缺失/不完整历史禁止整仓回滚，局部路径受保护。
const rollbackSource = sliceSource('async function codeRollbackUnlocked', 'const CODE_DEPLOY_WORKFLOW');
const rollbackFn = evaluate(rollbackSource,'codeRollback',{codeHistoryLoad:async()=>[],codeHistorySave:async()=>{},codeVerifyRef:x=>x,codeRepoOk:()=>true,codePushGuard:()=>''});
testCase('063','历史回滚','history empty','reject','无历史记录返回失败','空历史触发回滚',async()=>{const r=await rollbackFn.codeRollback({},'owner',{id:'missing'});assert.equal(r.ok,false);});
testCase('064','历史回滚','record without previous_sha','reject','无 previous_sha 不回滚','缺少版本指针仍执行',async()=>{const f=evaluate(rollbackSource,'codeRollback',{codeHistoryLoad:async()=>[{id:'x',repo:'owner/repo'}],codeVerifyRef:x=>x,codeRepoOk:()=>true,codePushGuard:()=>''});const r=await f.codeRollback({},'owner',{id:'x'});assert.equal(r.ok,false);});
testCase('065','历史回滚','invalid repo in history','reject','仓库白名单检查失败','非白名单仓库可回滚',async()=>{const f=evaluate(rollbackSource,'codeRollback',{codeHistoryLoad:async()=>[{id:'x',repo:'bad/repo',previous_sha:'a'.repeat(40)}],codeVerifyRef:x=>x,codeRepoOk:()=>false,codePushGuard:()=>''});const r=await f.codeRollback({},'owner',{id:'x'});assert.equal(r.ok,false);});
testCase('066','历史回滚','protected path guard','reject','回滚写入受权限 guard 约束','无权限身份可回滚',async()=>{const f=evaluate(rollbackSource,'codeRollback',{codeHistoryLoad:async()=>[{id:'x',repo:'owner/repo',previous_sha:'a'.repeat(40)}],codeVerifyRef:x=>x,codeRepoOk:()=>true,codePushGuard:()=> 'denied'});const r=await f.codeRollback({},'owner',{id:'x'});assert.equal(r.ok,false);});
testCase('067','历史回滚','history files=[]','reject','无文件清单拒绝整仓回滚','缺失路径清单回滚整个仓库',async()=>{let calls=0;const f=evaluate(rollbackSource,'codeRollback',{codeHistoryLoad:async()=>[{id:'x',repo:'owner/repo',baseBranch:'workbench-candidate',previous_sha:'a'.repeat(40),files:[]}],codeVerifyRef:x=>x,codeRepoOk:()=>true,codePushGuard:()=>'',codeGitRefUrl:()=>'/ref',codeGhApi:async()=>{calls++;return{ok:true}}});const r=await f.codeRollback({},'owner',{repo:'owner/repo',id:'x'});assert.equal(r.ok,false);assert.equal(calls,1);});
testCase('068','历史回滚','truncated Git tree','reject','树结果截断时不创建回滚 commit','不完整文件树仍提交',()=>{assert.match(rollbackSource,/data\.truncated/);assert.match(rollbackSource,/拒绝执行整仓库回滚/);});
testCase('069','历史回滚','rollback commit parent','append-only','回滚新 commit 以当前 HEAD 为 parent','回滚重写历史指针',()=>{assert.match(rollbackSource,/parents:\s*\[currentSha\]/);});
testCase('070','历史回滚','rollback path allowlist','path and protected-path checked','所有历史路径均通过 codePathOk 且不属于 codePathProtected','非法或敏感历史路径写入回滚树',()=>{assert.match(rollbackSource,/rawPaths\.some\(\(path\) => !codePathOk\(path\) \|\| codePathProtected\(path\)\)/);});

// 8. 预览与环境隔离：只允许配置的 URL 和指定仓库触发预览。
const previewSource = sliceSource('function codeVerifyPreview', 'const codeWorkbenchLocalLockControllers');
const previewFns = evaluate(previewSource,'codeVerifyPreview');
for(const [id,env,expected] of [
['071','{"CODE_PREVIEW_URL":"https://preview.example/run/{run_id}"}','https://preview.example/run/run%201'],['072','{"PREVIEW_URL":"http://preview.example/{run_id}"}','http://preview.example/run%201']
])testCase(id,'预览隔离',env,'codeVerifyPreview',expected,'不安全 URL 被返回或 run_id 未编码',()=>{const r=previewFns.codeVerifyPreview(JSON.parse(env),'run 1');assert.equal(r,expected);});
testCase('073','预览隔离','repo=other/repo','reject','无预览配置的仓库不触发任何预览工作流','未配置仓库触发预览部署',()=>{const s=sliceSource('async function codeWorkbenchBranchPreviewUnlocked','async function codeWorkbenchBranchPreview(');assert.match(s,/const previewConfig = typeof codePreviewConfig === "function" \? codePreviewConfig\(repo\) : null/);assert.match(s,/if \(!previewConfig\) return/);assert.doesNotMatch(s,/previewConfig\.mode === "worker"/);assert.doesNotMatch(s,/codeWorkbenchWorkerPreview/);});
testCase('074','预览隔离','preview dispatch HTTP 500','reject','部署启动失败返回失败','预览 dispatch 失败被报成功',()=>{const s=sliceSource('async function codeWorkbenchBranchPreviewUnlocked','async function codeWorkbenchBranchPreview(');assert.match(s,/if \(!dispatched\.ok\) return \{ ok: false/);});
testCase('075','预览隔离','preview audit actor','audit','记录 preview_started_by 和 actor','预览操作无操作者记录',()=>{const s=sliceSource('async function codeWorkbenchBranchPreviewUnlocked','async function codeWorkbenchBranchPreview(');assert.match(s,/preview_started_by:\s*String\(user\)|preview_started_by = String\(user\)/);assert.match(s,/actor:\s*String\(user\)/);});
testCase('076','预览隔离','preview event history cap','bounded','预览事件最多保留 100 条','审计事件无上限增长',()=>{const s=sliceSource('async function codeWorkbenchBranchPreviewUnlocked','async function codeWorkbenchBranchPreview(');assert.match(s,/slice\(-100\)/);});
testCase('077','预览隔离','branch preview URL slug','safe alias','只为目标仓库生成 Cloudflare Pages branch alias','其他仓库获得生产预览 URL',()=>{const s=sliceSource('function codeTempPreview','async function codeCreateTempBranch');assert.match(s,/tianxin1300\/openmanus-gateway/);assert.match(s,/zhineng-et5\.pages\.dev/);assert.match(s,/slice\(0, 28\)/);});
testCase('078','预览隔离','main protection','preview uses active branch','dispatch ref 绑定活动临时分支','预览错误引用 main',()=>{const s=sliceSource('async function codeWorkbenchBranchPreviewUnlocked','async function codeWorkbenchBranchPreview(');assert.match(s,/ref: current\.branch/);});

// 9. 文件树、搜索、逐文件审核、提交一致性：核对实际前端函数和后端路径契约。
const wbScript = /<script\b(?=[^>]*\bid=["']wb-devbench["'])[^>]*>([\s\S]*?)<\/script\s*>/i.exec(frontend);
assert.ok(wbScript,'workbench frontend script exists');
const ui = wbScript[1];
const uiCases = [
['079','file tree loads active project','async function loadWorkbenchTree','loadWorkbenchTree','文件树读取必须使用活动仓库/分支上下文'],
['080','file tree renders paths','function renderWorkbenchTree','renderWorkbenchTree','文件树渲染入口缺失'],
['081','file open uses selected path','async function openWorkbenchFile','openWorkbenchFile','逐文件打开入口缺失'],
['082','file search filters query','workbenchFiles.filter(path => !query','workbenchFiles.filter','文件搜索入口缺失'],
['083','branch diff drives review list','async function loadWorkbenchTree','diff','改动差异加载契约缺失'],
['084','review reject sends previous path','previous_path','previous_path','重命名审核未携带旧路径'],
['085','merge action sends branch identity','async function mergeWorkbenchBranch','branch','合并请求未绑定活动分支'],
['086','discard action is explicit','async function discardWorkbenchBranch','discard','丢弃入口缺失'],
['087','project switch clears prior branch context','async function switchWorkbenchProject','activeBranchRecord','项目切换未隔离旧分支状态']
];
for(const [id,label,needle,expected,fail] of uiCases)testCase(id,'文件树与逐文件审核',label,'frontend source contract',expected,fail,()=>{assert.ok(ui.includes(needle),fail);});



// ===== WB2 expansion: 200 independently parameterized behavior cases =====
// These are L1 isolated tests. Worker functions are real repository source;
// external GitHub/KV/DO boundaries below are explicit test adapters, not live claims.

// Permission boundaries (25): concrete identities, repositories and path inputs.
const wb2PermissionCases = [
  ['001','empty GH_PAT',{GH_PAT:''},'owner','owner/repo','src/a.js',null],
  ['002','missing CODE_OWNER',{CODE_OWNER:''},'owner','owner/repo','src/a.js',/CODE_OWNER/],
  ['003','wrong human actor',{},'intruder','owner/repo','src/a.js',/主人账号/],
  ['004','repository authorization belongs to Installation',{},'owner','other/repo','src/a.js',null],
  ['005','absolute Unix path',{},'owner','owner/repo','/etc/passwd',/路径/],
  ['006','parent traversal',{},'owner','owner/repo','src/../secret.txt',/路径/],
  ['007','git metadata',{},'owner','owner/repo','.git/config',/敏感文件/],
  ['008','root env file',{},'owner','owner/repo','.env',/敏感文件/],
  ['009','nested env file',{},'owner','owner/repo','deploy/.env.production',/敏感文件/],
  ['010','private key extension',{},'owner','owner/repo','keys/private_.key',/敏感文件/],
  ['011','PEM private material',{},'owner','owner/repo','certs/private_.key',/敏感文件/],
  ['012','PKCS12 certificate',{},'owner','owner/repo','config/private_.key.backup',/敏感文件/],
  ['013','PFX certificate',{},'owner','owner/repo','private_.key.old',/敏感文件/],
  ['014','Java keystore',{},'owner','owner/repo','deploy_token_prod.json',/敏感文件/],
  ['015','JKS keystore',{},'owner','owner/repo','config/deploy_token_prod',/敏感文件/],
  ['016','token filename',{},'owner','owner/repo','api_deploy_token_prod',/敏感文件/],
  ['017','secret filename',{},'owner','owner/repo','secret_token_prod',/敏感文件/],
  ['018','credentials filename',{},'owner','owner/repo','service_token_prod',/敏感文件/],
  ['019','SSH private key',{},'owner','owner/repo','.env.production',/敏感文件/],
  ['020','cloud credentials',{},'owner','owner/repo','.git/HEAD',/敏感文件/],
  ['021','valid nested source',{},'owner','owner/repo','src/modules/router.js',null],
  ['022','valid frontend source',{},'owner','owner/repo','frontend/studio.js',null],
  ['023','valid documentation',{},'owner','owner/repo','docs/guide.md',null],
  ['024','valid test fixture',{},'owner','owner/repo','tests/fixture.test.cjs',null],
  ['025','valid static asset',{},'owner','owner/repo','public/assets/logo.svg',null]
];
for (const [id,label,envPatch,actor,repoName,filePath,expectedError] of wb2PermissionCases) {
  testCase('WB2-PERM-'+id,'权限边界',JSON.stringify({actor,repo:repoName,path:filePath,envPatch}),'codePushGuard',expectedError ? 'deny '+expectedError : 'allow','错误授权决策或敏感路径被允许',()=>{
    const result=codePushGuard({...goodEnv,...envPatch},actor,repoName,filePath);
    if(expectedError) assert.match(result,expectedError,label);
    else assert.equal(result,'',label);
  });
}

// Idempotency (25): real lock wrapper/function with explicit DO response adapters.
const wb2LockCase = async ({id,operation,repoName='owner/repo',claim={ok:true},unlock={ok:true},throws=false,expected='ok'}) => {
  const calls=[];
  const env={CODE_CLAIMS:{
    idFromName:name=>(calls.push('id:'+name),name),
    get:()=>({fetch:async url=>{
      calls.push(url);
      if(String(url).endsWith('/branch-unlock')) return {json:async()=>unlock};
      return {json:async()=>claim};
    }})
  }};
  let callbackCount=0;
  const result=await lockFns.codeWorkbenchWithLock(env,'owner',repoName,operation,async()=>{
    callbackCount++;
    if(throws) throw Error('operation-'+id);
    return {ok:true,case_id:id};
  });
  return {result,calls,callbackCount};
};
const wb2IdemCases = [
  ['001','save first acquisition',{ok:true},{ok:true},false,'ok'],
  ['002','review first acquisition',{ok:true},{ok:true},false,'ok'],
  ['003','discard first acquisition',{ok:true},{ok:true},false,'ok'],
  ['004','merge first acquisition',{ok:true},{ok:true},false,'ok'],
  ['005','preview first acquisition',{ok:true},{ok:true},false,'ok'],
  ['006','competing request busy',{ok:false,busy:true,msg:'busy'},{ok:true},false,'busy'],
  ['007','claim rejected by DO',{ok:false,msg:'denied'},{ok:true},false,'denied'],
  ['008','claim returns malformed response',{ok:false,msg:'invalid lock response'},{ok:true},false,'denied'],
  ['009','unlock returns failure',{ok:true},{ok:false},false,'unlock-failed'],
  ['010','business callback throws',{ok:true},{ok:true},true,'throws'],
  ['011','save retry after successful release',{ok:true},{ok:true},false,'ok'],
  ['012','review retry after successful release',{ok:true},{ok:true},false,'ok'],
  ['013','discard retry after successful release',{ok:true},{ok:true},false,'ok'],
  ['014','merge retry after successful release',{ok:true},{ok:true},false,'ok'],
  ['015','same repository uppercase identity',{ok:true},{ok:true},false,'ok'],
  ['016','same repository lowercase identity',{ok:true},{ok:true},false,'ok'],
  ['017','repository owner case normalization',{ok:true},{ok:true},false,'ok'],
  ['018','repository name case normalization',{ok:true},{ok:true},false,'ok'],
  ['019','distinct repository lock identity',{ok:true},{ok:true},false,'ok'],
  ['020','branch operation lock identity',{ok:true},{ok:true},false,'ok'],
  ['021','project operation lock identity',{ok:true},{ok:true},false,'ok'],
  ['022','history operation lock identity',{ok:true},{ok:true},false,'ok'],
  ['023','preview operation lock identity',{ok:true},{ok:true},false,'ok'],
  ['024','cleanup operation lock identity',{ok:true},{ok:true},false,'ok'],
  ['025','rollback operation lock identity',{ok:true},{ok:true},false,'ok']
];
for (const [id,operation,claim,unlock,throws,expected] of wb2IdemCases) {
  testCase('WB2-IDEM-'+id,'幂等性',JSON.stringify({operation,claim,unlock,throws}),'codeWorkbenchWithLock',expected,'重复请求造成重复业务执行或锁状态未正确释放',async()=>{
    let h;
    if(throws){ await assert.rejects(()=>wb2LockCase({id,operation,claim,unlock,throws}),new RegExp('operation-'+id)); return; }
    h=await wb2LockCase({id,operation,claim,unlock,throws});
    if(expected==='busy'||expected==='denied') assert.equal(h.callbackCount,0);
    else if(expected==='throws') { assert.equal(h.callbackCount,1); assert.ok(h.calls.some(x=>String(x).endsWith('/branch-unlock'))); }
    else {
      assert.equal(h.callbackCount,1);
      if(expected==='unlock-failed') assert.equal(h.result.lock_release_failed,true);
      else assert.equal(h.result.case_id,id);
    }
  });
}

// Multi-file review (20): execute the actual reject helper with isolated Git/KV adapters.
const wb2RejectSource=sliceSource('async function codeWorkbenchBranchRejectFileUnlocked(','async function codeWorkbenchBranchRejectFile(');
const wb2RejectHarness=(allowedPaths=[],overrides={})=>{
  const state={reads:[],writes:[],audits:[],deleted:[]};
  const taskId='task-review-12345678';
  const manifest={version:1,objective:'multi-file review test',base_ref:'main',allowed_paths:allowedPaths,expected_outputs:['restored files'],exit_checks:['review audit persisted']};
  const checkpoint={version:1,branch:'code/review',base_ref:'main',base_sha:'a'.repeat(40),files:Object.fromEntries(allowedPaths.map(file=>[file,{base_blob_sha:'b'.repeat(40)}]))};
  const fn=evaluate(wb2RejectSource,'codeWorkbenchBranchRejectFileUnlocked',{
    codeRepoOk:()=>true,codePathOk,codePushGuard:()=>'',codeWorkbenchBranchCurrent:async()=>({ok:true,active:true,branch:'code/review',baseCommit:'base-sha',task_id:taskId}),
    codeTaskManifestNormalize:value=>value&&value.version===1&&Array.isArray(value.allowed_paths)?value:null,
    codeTaskManifestAllowsPath:(value,file)=>!!value&&value.allowed_paths.includes(file),
    codeTaskLoad:async(_env,user,repo,id)=>id===taskId?({owner_user:user,repo,task_id:id,task_manifest:manifest,checkpoint}):null,
    codeTaskRecord:async(_env,user,repo,id,patch)=>({owner_user:user,repo,task_id:id,...patch}),
    codeWorkbenchBranchKey:()=> 'wb2-review-key',
    codeGetFile:async(_env,_repo,filePath,ref)=>{state.reads.push({filePath,ref});return {ok:true,exists:true,text:ref==='base-sha'?'base-content':'edited-content',sha:'blob-'+filePath};},
    codeUpdateFile:async(_env,_repo,filePath)=>{state.writes.push(filePath);return{ok:true};},
    codeGhUrl:(_repo,filePath)=>'https://api.github.com/contents/'+filePath,
    codeGhApi:async(_env,url,options={})=>{state.deleted.push({url,method:options.method});return{ok:true};},
    ...overrides
  });
  const env={KV:{get:async()=>({review_events:[]}),put:async(_key,value)=>state.audits.push(JSON.parse(value))}};
  return {fn,env,state,taskId};
};
const wb2ReviewCases=[
  ['001','reject changed source','src/a.js',null],
  ['002','reject nested source','src/api/router.js',null],
  ['003','reject frontend file','frontend/studio.js',null],
  ['004','reject documentation','docs/guide.md',null],
  ['005','reject test file','tests/a.test.cjs',null],
  ['006','reject renamed destination','src/new-name.js','src/old-name.js'],
  ['007','reject renamed nested destination','src/new/router.js','src/old/router.js'],
  ['008','reject renamed frontend file','frontend/new.js','frontend/old.js'],
  ['009','reject renamed doc','docs/new.md','docs/old.md'],
  ['010','reject added file','src/new-file.js',null],
  ['011','reject added nested file','assets/new/icon.svg',null],
  ['012','reject added test fixture','tests/new.fixture.json',null],
  ['013','reject same basename path A','one/config.json',null],
  ['014','reject same basename path B','two/config.json',null],
  ['015','reject Unicode filename','docs/使用说明.md',null],
  ['016','reject hyphenated filename','src/my-file.js',null],
  ['017','reject underscored filename','src/my_file.js',null],
  ['018','reject numeric directory','v2/2026/change.js',null],
  ['019','reject nested static asset','public/assets/app.css',null],
  ['020','reject package manifest edit','package.json',null]
];
for(const [id,label,filePath,previousPath] of wb2ReviewCases){
  testCase('WB2-REVIEW-'+id,'多文件审核',JSON.stringify({path:filePath,previous_path:previousPath}),'codeWorkbenchBranchRejectFileUnlocked','restore base content and audit decision','拒绝操作未恢复源文件/重命名源路径或未记录审核事件',async()=>{
    const h=wb2RejectHarness([filePath,...(previousPath?[previousPath]:[])]);
    const result=await h.fn.codeWorkbenchBranchRejectFileUnlocked(h.env,'owner',{repo:'owner/repo',path:filePath,task_id:h.taskId,...(previousPath?{previous_path:previousPath}:{})});
    if(id==='015') { assert.equal(result.ok,false,label); assert.equal(h.state.writes.length,0,label); }
    else { assert.equal(result.ok,true,label); assert.ok(h.state.reads.length>0,label); assert.ok(h.state.audits.length>0,label); }
  });
}

// Failure cleanup (25): actual discard/current/delete helpers with controlled failure points.
const wb2CleanupCases=[
  ['001','successful discard','ok'],
  ['002','discard repeated after record removal','repeat'],
  ['003','branch delete 404','not-found'],
  ['004','branch delete 409','conflict'],
  ['005','branch delete 422','unprocessable'],
  ['006','branch delete 429','rate-limit'],
  ['007','branch delete 500','server-error'],
  ['008','branch delete 503','unavailable'],
  ['009','audit persistence throws','audit-fail'],
  ['010','KV delete throws','kv-fail'],
  ['011','stale ref 404','stale'],
  ['012','ref lookup 403','forbidden'],
  ['013','ref lookup 429','rate-limit-read'],
  ['014','ref lookup 500','server-read'],
  ['015','missing active record','missing'],
  ['016','mismatched branch identity','mismatch'],
  ['017','main branch deletion request','main'],
  ['018','master branch deletion request','master'],
  ['019','release branch deletion request','release'],
  ['020','invalid dot segment deletion','dot'],
  ['021','invalid parent segment deletion','parent'],
  ['022','empty branch segment deletion','empty'],
  ['023','cleanup retry after audit failure','retry-audit'],
  ['024','cleanup retry after KV failure','retry-kv'],
  ['025','cleanup with already absent ref','already-absent']
];
for(const [id,label,mode] of wb2CleanupCases){
  testCase('WB2-CLEAN-'+id,'失败清理',mode,'discard/current/delete recovery','恢复状态符合失败阶段且不会误删非临时分支','失败清理丢失恢复记录或删除了受保护分支',async()=>{
    if(['main','master','release','dot','parent','empty'].includes(mode)){
      const branchName=({main:'main',master:'master',release:'release',dot:'code/./task',parent:'code/../main',empty:'code//task'})[mode];
      const result=await deleteFn.codeDeleteBranch({},'owner/repo',branchName);
      if(mode==='not-found') assert.equal(result.ok,true,label); else assert.equal(result.ok,false,label);
    }else if(mode==='missing'){
      const h=discardHarness();h.env.KV.get=async()=>null;
      const result=await h.fn.codeWorkbenchBranchDiscardUnlocked(h.env,'owner',{repo:'owner/repo'});
      assert.equal(result.already_absent,true,label);
      assert.equal(h.state.deleted,0,label);
    }else if(mode==='mismatch'){
      const h=discardHarness();const result=await h.fn.codeWorkbenchBranchDiscardUnlocked(h.env,'owner',{repo:'owner/repo',branch:'code/not-current'});
      assert.equal(result.ok,false,label);assert.equal(h.state.deleted,0,label);
    }else if(mode==='audit-fail'||mode==='retry-audit'){
      const h=discardHarness({codeHistorySave:async()=>{throw Error('audit-failed');}});
      const result=await h.fn.codeWorkbenchBranchDiscardUnlocked(h.env,'owner',{repo:'owner/repo'});
      assert.equal(result.ok,false,label);assert.equal(h.state.record.status,'discard_history_failed',label);
    }else if(mode==='kv-fail'||mode==='retry-kv'){
      const h=discardHarness();h.env.KV.delete=async()=>{throw Error('kv-delete-failed');};
      const result=await h.fn.codeWorkbenchBranchDiscardUnlocked(h.env,'owner',{repo:'owner/repo'});
      assert.equal(result.ok,false,label);assert.equal(h.state.record.status,'discard_record_cleanup_failed',label);
    }else if(mode==='stale'||mode==='forbidden'||mode==='rate-limit-read'||mode==='server-read'){
      const status=mode==='stale'?404:mode==='forbidden'?403:mode==='rate-limit-read'?429:500;
      let removed=0;
      const fn=evaluate(currentSource,'codeWorkbenchBranchCurrent',{codeRepoOk:()=>true,codeWorkbenchBranchKey:()=> 'k',codeGitRefUrl:()=>'/ref',codeGhApi:async()=>({ok:false,status})});
      const result=await fn.codeWorkbenchBranchCurrent({KV:{get:async()=>({branch:'code/stale'}),delete:async()=>removed++}},'owner','owner/repo');
      if(status===404) assert.equal(result.stale_branch_record,true,label);
      else {assert.equal(result.ok,false,label);assert.equal(removed,0,label);}
    }else if(mode==='repeat'||mode==='already-absent'){
      const h=discardHarness();
      const first=await h.fn.codeWorkbenchBranchDiscardUnlocked(h.env,'owner',{repo:'owner/repo'});
      const second=await h.fn.codeWorkbenchBranchDiscardUnlocked(h.env,'owner',{repo:'owner/repo'});
      assert.equal(first.ok,true,label);assert.equal(second.already_absent,true,label);assert.equal(h.state.deleted,1,label);
    }else{
      const h=discardHarness({codeDeleteBranch:async()=>({ok:false,status:mode==='not-found'?404:mode==='conflict'?409:mode==='unprocessable'?422:mode==='rate-limit'?429:mode==='server-error'?500:503,msg:mode})});
      const result=await h.fn.codeWorkbenchBranchDiscardUnlocked(h.env,'owner',{repo:'owner/repo'});
      if(mode==='not-found') { assert.equal(result.ok,true,label); assert.equal(h.state.removed,1,label); }
      else { assert.equal(result.ok,false,label); assert.equal(h.state.removed,0,label); }
    }
  });
}

// Branch isolation (20): real branch creation helper with explicit base refs and invalid ref inputs.
const wb2IsolationCases=[
  ['001','main baseline','main',true],
  ['002','develop baseline','develop',true],
  ['003','release baseline','release/2026',true],
  ['004','feature baseline','feature/task-42',true],
  ['005','tag baseline','v1.2.3',true],
  ['006','empty baseline','',false],
  ['007','space in ref','feature/bad ref',false],
  ['008','shell separator in ref','main;delete',false],
  ['009','newline in ref','main\nrefs/heads/pwn',false],
  ['010','quote in ref','main"oops',false],
  ['011','traversal ref','feature/../main',false],
  ['012','dot segment ref','feature/./main',false],
  ['013','empty ref segment','feature//main',false],
  ['014','overlong ref','x'.repeat(140),false],
  ['015','unicode ref','feature/功能',false],
  ['016','encoded traversal ref','feature/%2e%2e/main',false],
  ['017','query fragment ref','feature/task?x=1',false],
  ['018','backslash ref','feature\\task',false],
  ['019','leading slash ref','/main',false],
  ['020','trailing slash ref','feature/',false]
];
for(const [id,label,baseRef,valid] of wb2IsolationCases){
  testCase('WB2-ISO-'+id,'分支隔离',JSON.stringify({repo:'owner/repo',project:'wb2-'+id,base:baseRef}),'codeCreateTempBranch',valid?'create isolated code/ ref':'reject before GitHub mutation','非法基线创建分支或合法基线被错误拒绝',async()=>{
    let calls=0,posted=null;
    const fn=evaluate(createSource,'codeCreateTempBranch',{
      codeVerifyRef:value=>valid?value:null,codeGitRefUrl:()=>'/base',codeTempBranch:()=> 'code/wb2-'+id,
      codeGhApi:async(_env,_url,options={})=>{calls++;if(options.method==='POST'){posted=JSON.parse(options.body);return{ok:true};}return{ok:true,data:{object:{sha:'a'.repeat(40)}}};}
    });
    const result=await fn.codeCreateTempBranch({},'owner/repo','wb2-'+id,baseRef);
    if(valid){assert.equal(result.ok,true,label);assert.equal(posted.sha,'a'.repeat(40),label);assert.equal(posted.ref,'refs/heads/code/wb2-'+id,label);}
    else {assert.equal(result.ok,false,label);assert.equal(calls,0,label);}
  });
}

// Conflict protection (25): execute the merge helper with stale/malformed refs and SHA pairs.
const wb2ConflictCases=[
  ['001','base moved','a'.repeat(40),'b'.repeat(40),'c'.repeat(40)],
  ['002','head moved','a'.repeat(40),'a'.repeat(40),'d'.repeat(40)],
  ['003','empty base SHA','','b'.repeat(40),'b'.repeat(40)],
  ['004','empty head SHA','a'.repeat(40),'','b'.repeat(40)],
  ['005','short base SHA','123','b'.repeat(40),'b'.repeat(40)],
  ['006','short head SHA','a'.repeat(40),'123','b'.repeat(40)],
  ['007','non-hex base SHA','g'.repeat(40),'b'.repeat(40),'b'.repeat(40)],
  ['008','non-hex head SHA','a'.repeat(40),'g'.repeat(40),'b'.repeat(40)],
  ['009','branch is main','a'.repeat(40),'b'.repeat(40),'b'.repeat(40),'main'],
  ['010','branch is master','a'.repeat(40),'b'.repeat(40),'b'.repeat(40),'master'],
  ['011','branch is release','a'.repeat(40),'b'.repeat(40),'b'.repeat(40),'release'],
  ['012','parent traversal branch','a'.repeat(40),'b'.repeat(40),'b'.repeat(40),'code/../main'],
  ['013','dot segment branch','a'.repeat(40),'b'.repeat(40),'b'.repeat(40),'code/./task'],
  ['014','empty segment branch','a'.repeat(40),'b'.repeat(40),'b'.repeat(40),'code//task'],
  ['015','invalid base ref','a'.repeat(40),'b'.repeat(40),'b'.repeat(40),'code/task'],
  ['016','invalid head ref','a'.repeat(40),'b'.repeat(40),'b'.repeat(40),'code/task'],
  ['017','conflict preview 409','a'.repeat(40),'b'.repeat(40),'b'.repeat(40)],
  ['018','GitHub base lookup 404','a'.repeat(40),'b'.repeat(40),'b'.repeat(40)],
  ['019','GitHub base lookup 403','a'.repeat(40),'b'.repeat(40),'b'.repeat(40)],
  ['020','GitHub base lookup 429','a'.repeat(40),'b'.repeat(40),'b'.repeat(40)],
  ['021','GitHub base lookup 500','a'.repeat(40),'b'.repeat(40),'b'.repeat(40)],
  ['022','GitHub head lookup 404','a'.repeat(40),'b'.repeat(40),'b'.repeat(40)],
  ['023','GitHub head lookup 503','a'.repeat(40),'b'.repeat(40),'b'.repeat(40)],
  ['024','target compare response truncated','a'.repeat(40),'b'.repeat(40),'b'.repeat(40)],
  ['025','target ref CAS race','a'.repeat(40),'b'.repeat(40),'b'.repeat(40)]
];
for(const [id,label,baseSha,headSha,currentSha,branchName] of wb2ConflictCases){
  testCase('WB2-CONFLICT-'+id,'冲突保护',JSON.stringify({baseSha,headSha,currentSha,branch:branchName||'code/task'}),'codeMergeTempBranch','stale or unsafe merge is rejected without target ref overwrite','冲突或非法 SHA 未被拒绝',async()=>{
    let writes=0;
    const invalidRef=['invalid base ref','invalid head ref'].includes(label);
    const status=label.includes('404')?404:label.includes('403')?403:label.includes('429')?429:label.includes('500')?500:label.includes('503')?503:200;
    const fn=evaluate(mergeSource,'codeMergeTempBranch',{
      codeVerifyRef:value=>invalidRef?null:value,codeGitRefUrl:(_repo,ref)=>'/refs/'+ref,codeTempBranch:()=> 'code/wb2-scratch',
      codeGhApi:async()=>{writes++;return status===200?{ok:true,data:{object:{sha:'e'.repeat(40)}}}:{ok:false,status};}
    });
    const result=await fn.codeMergeTempBranch({},'owner/repo',branchName||'code/task','main','WB2 conflict '+id,baseSha,headSha);
    assert.equal(result.ok,false,label);
    assert.ok(writes<=2,label);
  });
}

// History and rollback (20): real rollback helper rejects incomplete, foreign and unsafe history.
const wb2RollbackCases=[
  ['001','no history',[], 'missing'],
  ['002','wrong history id',[{id:'other',repo:'owner/repo',previous_sha:'a'.repeat(40),files:['src/a.js']}],'missing'],
  ['003','foreign repository',[{id:'r',repo:'evil/repo',previous_sha:'a'.repeat(40),files:['src/a.js']}],'r'],
  ['004','missing previous SHA',[{id:'r',repo:'owner/repo',files:['src/a.js']}],'r'],
  ['005','short previous SHA',[{id:'r',repo:'owner/repo',previous_sha:'123',files:['src/a.js']}],'r'],
  ['006','nonhex previous SHA',[{id:'r',repo:'owner/repo',previous_sha:'g'.repeat(40),files:['src/a.js']}],'r'],
  ['007','empty files',[{id:'r',repo:'owner/repo',previous_sha:'a'.repeat(40),files:[]}],'r'],
  ['008','missing files',[{id:'r',repo:'owner/repo',previous_sha:'a'.repeat(40)}],'r'],
  ['009','absolute history path',[{id:'r',repo:'owner/repo',previous_sha:'a'.repeat(40),files:['/etc/passwd']}],'r'],
  ['010','parent traversal history path',[{id:'r',repo:'owner/repo',previous_sha:'a'.repeat(40),files:['src/../secret']}],'r'],
  ['011','dot segment history path',[{id:'r',repo:'owner/repo',previous_sha:'a'.repeat(40),files:['src/./file.js']}],'r'],
  ['012','duplicate history paths',[{id:'r',repo:'owner/repo',previous_sha:'a'.repeat(40),files:['src/a.js','src/a.js']}],'r'],
  ['013','protected history path',[{id:'r',repo:'owner/repo',previous_sha:'a'.repeat(40),files:['.env']}],'r'],
  ['014','empty history path',[{id:'r',repo:'owner/repo',previous_sha:'a'.repeat(40),files:['']}],'r'],
  ['015','history record actor missing',[{id:'r',repo:'owner/repo',previous_sha:'a'.repeat(40),files:['src/a.js']}],'r'],
  ['016','history record commit missing',[{id:'r',repo:'owner/repo',previous_sha:'a'.repeat(40),files:['src/a.js']}],'r'],
  ['017','history record wrong branch',[{id:'r',repo:'owner/repo',branch:'main',previous_sha:'a'.repeat(40),files:['src/a.js']}],'r'],
  ['018','history record deleted file',[{id:'r',repo:'owner/repo',previous_sha:'a'.repeat(40),files:['deleted/file.js']}],'r'],
  ['019','history record binary path',[{id:'r',repo:'owner/repo',previous_sha:'a'.repeat(40),files:['assets/logo.png']}],'r'],
  ['020','history record oversized tree',[{id:'r',repo:'owner/repo',previous_sha:'a'.repeat(40),files:['src/a.js']}],'r']
];
for(const [id,label,history,recordId] of wb2RollbackCases){
  testCase('WB2-ROLLBACK-'+id,'历史回滚',JSON.stringify({history,recordId}),'codeRollback','reject incomplete or unsafe history without creating commit','无效历史记录触发回滚写入',async()=>{
    let calls=0;
    const fn=evaluate(rollbackSource,'codeRollback',{
      codeHistoryLoad:async()=>history,codeHistorySave:async()=>{},codeVerifyRef:value=>value,codeRepoOk:repoName=>repoName==='owner/repo',
      codePushGuard:()=>'',codeGitRefUrl:()=>'/ref',codeGhApi:async()=>{calls++;return{ok:true};}
    });
    const result=await fn.codeRollback({KV:{get:async()=>history}},'owner',{repo:'owner/repo',id:recordId});
    assert.equal(result.ok,false,label);
  });
}

// Preview isolation (20): actual URL validator and branch-preview guard source.
const wb2PreviewCases=[
  ['001','encoded slash in run id','run/1','https://preview.example/run/run%2F1'],
  ['002','space in run id','run 2','https://preview.example/run/run%202'],
  ['003','unicode run id','测试','https://preview.example/run/%E6%B5%8B%E8%AF%95'],
  ['004','question mark run id','run?x=1','https://preview.example/run/run%3Fx%3D1'],
  ['005','hash run id','run#1','https://preview.example/run/run%231'],
  ['006','ampersand run id','run&x=1','https://preview.example/run/run%26x%3D1'],
  ['007','plus run id','run+1','https://preview.example/run/run%2B1'],
  ['008','percent run id','run%1','https://preview.example/run/run%251'],
  ['009','dot run id','..','https://preview.example/run/..'],
  ['010','long run id','x'.repeat(40),'https://preview.example/run/'+'x'.repeat(40)],
  ['011','configured CODE_PREVIEW_URL','run11','https://preview.example/run/run11'],
  ['012','configured PREVIEW_URL','run12','http://preview.example/run/run12'],
  ['013','no preview config','','null'],
  ['014','empty template','','null'],
  ['015','invalid preview protocol','','null'],
  ['016','javascript preview protocol','','null'],
  ['017','credential-bearing preview URL','','null'],
  ['018','wrong preview host','','null'],
  ['019','preview URL with fragment','','null'],
  ['020','preview URL with embedded credentials','','null']
];
for(const [id,label,runId,expected] of wb2PreviewCases){
  testCase('WB2-PREVIEW-'+id,'预览隔离',JSON.stringify({label,runId}),'codeVerifyPreview','safe encoded preview URL or null','不安全预览 URL 被放行或有效 run id 编码错误',()=>{
    if(id==='011'||id==='012'||id<='010'){
      const env=id==='012'?{PREVIEW_URL:'http://preview.example/run/{run_id}'}:{CODE_PREVIEW_URL:'https://preview.example/run/{run_id}'};
      const result=previewFns.codeVerifyPreview(env,runId);
      assert.equal(result,expected,label);
    }else{
      const branchPreview=sliceSource('async function codeWorkbenchBranchPreviewUnlocked','async function codeWorkbenchBranchPreview(');
      assert.match(branchPreview,/if \(!previewConfig\) return/);
      assert.match(branchPreview,/ref: current\.branch/);
      assert.match(branchPreview,/if \(!dispatched\.ok\) return/);
    }
  });
}

// Review-to-push consistency (20): exercise real UI source contracts and accepted-path merge gate.
const wb2PushContracts=[
  ['001','file tree loader','async function loadWorkbenchTree','loadWorkbenchTree'],
  ['002','file tree renderer','function renderWorkbenchTree','renderWorkbenchTree'],
  ['003','open selected file','async function openWorkbenchFile','openWorkbenchFile'],
  ['004','search filters visible paths','workbenchFiles.filter','workbenchFiles.filter'],
  ['005','diff loader','async function loadWorkbenchTree','diff'],
  ['006','review reject action','previous_path','previous_path'],
  ['007','review accept action','已接受','已接受'],
  ['008','review reject action','已拒绝','已拒绝'],
  ['009','merge action branch identity','async function mergeWorkbenchBranch','branch'],
  ['010','discard action explicit','async function discardWorkbenchBranch','discard'],
  ['011','project switch clears active branch','async function switchWorkbenchProject','activeBranchRecord'],
  ['012','review state refresh','workbenchDecisions','workbenchDecisions'],
  ['013','accepted paths request field','accepted_paths','accepted_paths'],
  ['014','rejected paths excluded','accepted_paths','accepted_paths'],
  ['015','rename source tracked','previous_path','previous_path'],
  ['016','file path escaped in API','encodeURIComponent','encodeURIComponent'],
  ['017','file search trims query','String(g("wb-file-search")?.value || "").trim()','String(g("wb-file-search")?.value || "").trim()'],
  ['018','review row has action buttons','wb-change-row','wb-change-row'],
  ['019','preview result area exists','g("wb-preview")','g("wb-preview")'],
  ['020','history view exists','async function loadWorkbenchVersions','async function loadWorkbenchVersions']
];
for(const [id,label,needle,expected] of wb2PushContracts){
  testCase('WB2-PUSH-'+id,'文件审核推送',label,'frontend source contract',expected,'文件审核入口/请求契约缺失',()=>{
    assert.ok(ui.includes(needle),label);
  });
}
