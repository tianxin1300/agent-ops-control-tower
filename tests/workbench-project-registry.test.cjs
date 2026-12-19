'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const worker = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
const frontend = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8');
const studio = fs.readFileSync(path.join(root, 'frontend/studio.js'), 'utf8');

function between(source, start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'source markers exist: ' + start);
  return source.slice(a, b);
}
function loadRegistry() {
  const source =
    between(worker, 'const codeRepoList =', 'const codePathOk') +
    between(worker, 'const CODE_PROJECTS = [', 'const CODE_EDIT_RE') +
    between(worker, 'function codeProjectRegistry', 'function codeEditRules');
  const sandbox = { Set, Map, String, getKeys: value => String(value || '').split(',').map(item => item.trim()).filter(Boolean) };
  vm.runInNewContext(source + '\nglobalThis.out = { codeRepoList, codeRepoOk, codeProjectRegistry, codeWorkbenchProjectList };', sandbox);
  return sandbox.out;
}

test('P2-PROJECT-001: CODE_REPOS is compatibility data, not the authorization decision', () => {
  const { codeRepoList, codeRepoOk } = loadRegistry();
  assert.deepEqual(Array.from(codeRepoList({})), []);
  assert.equal(codeRepoOk({}, 'tianxin1300/openmanus-gateway'), true);
  assert.equal(codeRepoOk({}, 'owner/private-app'), true);
});

test('P2-PROJECT-002: only Installation repositories populate the project registry; legacy CODE_REPOS is ignored', () => {
  const { codeRepoList, codeRepoOk } = loadRegistry();
  const legacy = { CODE_REPOS: ' owner/alpha,OWNER/ALPHA, owner/beta ' };
  assert.deepEqual(Array.from(codeRepoList(legacy)), []);
  const env = { __codeGithubRepos: [' owner/alpha ', 'OWNER/ALPHA', ' bad value', 'owner/beta', 'owner/../escape', '/repo', 'owner/repo/extra'] };
  assert.deepEqual(Array.from(codeRepoList(env)), ['owner/alpha', 'owner/beta']);
  assert.equal(codeRepoOk(env, 'OWNER/ALPHA'), true);
  assert.equal(codeRepoOk(env, 'other/alpha'), true);
});

test('P2-PROJECT-003: project registry is built from the App-selected repository set', () => {
  const { codeProjectRegistry, codeWorkbenchProjectList } = loadRegistry();
  const env = { CODE_REPOS: 'tianxin1300/openmanus-gateway,org/private-app,org/another-app' };
  const registry = codeProjectRegistry({}, ['tianxin1300/openmanus-gateway', 'org/private-app', 'org/another-app']);
  assert.deepEqual(Array.from(registry, p => p.repo), ['tianxin1300/openmanus-gateway', 'org/private-app', 'org/another-app']);
  assert.deepEqual(Array.from(codeWorkbenchProjectList({}, ['tianxin1300/openmanus-gateway', 'org/private-app', 'org/another-app']), p => p.repo), Array.from(registry, p => p.repo));
  assert.equal(registry[0].names.includes('聚合体'), true);
  assert.equal(registry[1].repo, 'org/private-app');
  assert.equal(registry[1].owner, 'org');
  assert.equal(registry[1].name, 'private-app');
});

test('P2-PROJECT-004: an unlisted repository cannot be selected by the code assistant', () => {
  const { codeProjectRegistry } = loadRegistry();
  const registry = codeProjectRegistry({}, ['owner/allowed']);
  assert.equal(registry.some(p => p.repo === 'owner/denied'), false);
  assert.equal(registry.find(p => p.repo === 'owner/allowed')?.repo, 'owner/allowed');
});

test('P2-PROJECT-005: authenticated project-list endpoint returns GitHub App Installation repositories', () => {
  assert.match(worker, /path === "\/api\/code\/projects" && request\.method === "GET"/);
  assert.ok(worker.includes('const projects = codeWorkbenchProjectList(env, readable.repos)'));
  const routeStart = worker.indexOf('if (path === "/api/code/projects" && request.method === "GET")');
  const routeEnd = worker.indexOf('if (path === "/api/code/complete"', routeStart);
  const route = worker.slice(routeStart, routeEnd);
  assert.ok(route.indexOf('userFromReq(') < route.indexOf('codeRepoReadableList(env, user)'));
  assert.ok(route.includes('const projects = codeWorkbenchProjectList(env, readable.repos)'));
  assert.ok(route.includes('source: "github_app_installation"'));
});

test('P2-PROJECT-006: Workbench builds its project selector from the authenticated Worker response', () => {
  assert.match(frontend, /id="wb-project" aria-label="选择项目" disabled/);
  assert.match(frontend, /window\.refreshGitHubAppStatus\(\)/);
  assert.match(studio, /if \(typeof window !== "undefined"\) window\.refreshGitHubAppStatus = function \(\) \{ return ghAppRefresh\(true, false\); \}/);
  assert.match(studio, /api\("\/api\/github\/app\/status"/);
  assert.match(frontend, /function loadGitHubAppWorkbenchStatus\(\)/);
  assert.match(frontend, /githubNames\.has\(String\(project\.repo \|\| ""\)\.toLowerCase\(\)\)/);
  assert.match(frontend, /wbApi\("\/api\/code\/projects"/);
  assert.match(frontend, /WORKBENCH_PROJECTS = Object\.create\(null\)/);
  assert.doesNotMatch(frontend, /<option value="openmanus-gateway">聚合体<\/option>/);
  assert.match(frontend, /if \(!WORKBENCH_PROJECTS\[repo\]\) throw new Error/);
});

test('P2-PROJECT-007: Workbench file reads go through the allowlisted Worker API, not the MCP bypass', () => {
  const getFile = between(frontend, 'async function mcpGet(path)', 'async function mcpPut');
  assert.match(getFile, /\/api\/code\/file\?repo=/);
  assert.match(getFile, /workbenchRepoFull\(\)/);
  assert.match(getFile, /result\.sha/);
  assert.doesNotMatch(getFile, /mcpTools\(|callTool\(/);
  assert.match(worker, /sha: g\.sha \|\| ""/);
});

test('P2-PROJECT-008: Agent projects use the shared GitHub App status and retain the Worker code ACL gate', () => {
  assert.match(studio, /function loadProjects\(refreshStatus\)/);
  assert.match(studio, /ghAppStatusPromise \|\| ghAppRefresh\(true, false\)/);
  assert.match(studio, /var selected = new Set\(\(Array\.isArray\(status\.selected_repository_ids\)/);
  assert.match(studio, /githubRepos\.filter\(function \(repo\) \{ return codeByName\.has/);
  assert.match(studio, /代码访问未启用/);
  assert.match(studio, /GitHub App Installation 仓库访问门禁/);
  assert.match(studio, /loadProjects\(true\)\.then\(function \(\)/);
  assert.match(studio, /if \(!PROJECTS\.length\)[\s\S]{0,180}state\.on = false/);
});

test('P2-PROJECT-009: no hard-coded fallback allowlist remains in Worker authorization', () => {
  const guard = between(worker, 'const codeRepoList =', 'const codePathOk');
  assert.doesNotMatch(guard, /CODE_REPOS\s*\|\|\s*[\"'][^\"']+[\"']/);
  assert.match(guard, /env && env\.__codeGithubRepos/);
  assert.doesNotMatch(guard, /CODE_REPOS/);
});

test('P2-PROJECT-010: Workbench shares the GitHub App status and shows selected repositories without bypassing code ACL', () => {
  const loader = between(frontend, 'async function loadGitHubAppWorkbenchStatus()', 'function updateWorkbenchBranchUI()');
  assert.match(loader, /window\.refreshGitHubAppStatus\(\)/);
  assert.match(studio, /if \(typeof window !== "undefined"\) window\.refreshGitHubAppStatus = function \(\) \{ return ghAppRefresh\(true, false\); \}/);
  assert.match(loader, /selected_repository_ids/);
  assert.match(loader, /githubNames\.has/);
  assert.match(frontend, /GitHub App Installation is the authoritative repository source/);
  assert.match(frontend, /id="wb-github-state"/);
  assert.match(frontend, /GitHub 已连接 · @/);
  assert.match(frontend, /github_app_only/);
  assert.match(frontend, /option\.disabled = !!project\.github_app_only/);
});

test('P2-PROJECT-011: desktop connection and branch labels stay readable; mobile branch labels are bounded', () => {
  const styles = fs.readFileSync(path.join(root, 'frontend/visual-system.css'), 'utf8');
  assert.match(styles, /#wb-bar #wb-branch,[\s\S]*#wb-bar #wb-github-state,[\s\S]*#wb-bar #wb-state/);
  assert.match(styles, /text-overflow:\s*clip\s*!important/);
  assert.match(styles, /overflow:\s*visible\s*!important/);
});

test('P2-PROJECT-012: narrow-screen branch truncation is isolated from connection and run status labels', () => {
  const styles = fs.readFileSync(path.join(root, 'frontend/visual-system.css'), 'utf8');
  assert.match(styles, /@media \(max-width: 820px\)[\s\S]*#wb-bar #wb-branch[\s\S]*text-overflow: ellipsis !important/);
  assert.match(styles, /#wb-bar #wb-github-state,[\s\S]*text-overflow: clip\s*!important/);
});
