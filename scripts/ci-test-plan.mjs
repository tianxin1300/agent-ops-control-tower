#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();

export function buildTestPlan({ changed, allTests, fallbackReason = "" }) {
  const tests = [...new Set(allTests)].sort();
  const l1 = new Set();
  const l2 = new Set();
  let l3 = false;
  let l4 = false;
  let reason = fallbackReason;
  const docsOnly = Array.isArray(changed) && changed.length > 0
    && changed.every((file) => /\.(?:md|mdx)$/i.test(file));

  const add = (set, names) => {
    for (const name of names) {
      const file = name.startsWith("tests/") ? name : "tests/" + name + ".test.cjs";
      if (tests.includes(file)) set.add(file);
    }
  };
  const fullNodeFallback = (why) => {
    l1.clear();
    l2.clear();
    tests.forEach((file) => l1.add(file));
    reason = why;
    l3 = true;
  };

  if (docsOnly) {
    reason = "docs-only";
  } else if (!Array.isArray(changed) || changed.length === 0 || changed.includes("__FULL_VALIDATION_REQUIRED__")) {
    fullNodeFallback(reason || "missing-or-empty-diff");
  } else {
    for (const file of [...changed].sort()) {
      // Markdown is non-executable context. Ignore it when a runtime change
      // also exists so documentation cannot force an unnecessary full-suite
      // fallback and erase the L1/L2 split. Docs-only diffs still hit the
      // empty-selection fallback below and run the full Node suite.
      if (/\.(?:md|mdx)$/i.test(file)) continue;

      if (file.startsWith("tests/")) {
        if (file.endsWith(".test.cjs") && tests.includes(file)) l1.add(file);
        // ACL integration fixtures are intentionally narrow: their filename
        // prefix must not fan out into every Workbench suite.
        if (file === "tests/workbench-repo-acl.test.cjs" || file === "tests/workbench-worker-runtime-acl.test.cjs") continue;
        const base = file.split("/").pop();
        const group = base.match(/^(agent|code|task|feishu|dify|workbench|workflow|gateway|ci)-/)?.[1];
        if (group) {
          tests.filter((name) => name.split("/").pop().startsWith(group + "-") && name !== file).forEach((name) => l2.add(name));
        }
        if (file.endsWith(".spec.cjs") && /workbench|mobile|homepage|studio/.test(base)) {
          add(l1, ["workbench-acceptance", "workbench-behavior", "workbench-live-e2e-contract"]);
          add(l2, ["workbench-project-read", "workbench-project-registry", "workbench-secret-isolation"]);
          l3 = true;
        } else if (!group && !tests.includes(file)) {
          fullNodeFallback("unmapped-test-change");
        }
        continue;
      }

      if (file === "github-app.js") {
        add(l1, ["github-app-installation", "github-app-touch-target", "my-github-mcp-contract"]);
        add(l2, ["workbench-repo-acl", "workbench-worker-runtime-acl"]);
        l3 = true;
        continue;
      }

      if (file === "worker.js") {
        add(l1, ["github-app-installation", "github-app-touch-target", "code-permission-guard", "agent-conversation-capability"]);
        add(l2, ["workbench-repo-acl", "workbench-worker-runtime-acl", "workbench-github-write-runtime-guard", "my-github-mcp-contract", "workbench-behavior"]);
        l3 = true;
        continue;
      }

      if (/^(frontend\/|studio\.js$|index\.html$|styles?\/)/.test(file)) {
        add(l1, ["homepage-devbench", "workbench-acceptance", "workbench-live-e2e-contract"]);
        add(l2, ["workbench-behavior", "workbench-project-read", "workbench-project-registry", "workbench-secret-isolation", "agent-tool-policy"]);
        l3 = true;
        l4 = true;
        continue;
      }

      if (/^(\.github\/workflows\/|\.github\/actions\/)/.test(file)) {
        add(l1, ["workflow-trigger-contract", "workflow-installation-freeze-inventory"]);
        add(l2, ["workflow-cache-coordination", "workbench-live-e2e-contract"]);
        l3 = true;
        continue;
      }

      if (/^(scripts\/|package\.json$|playwright\.config|wrangler\.toml$)/.test(file)) {
        add(l1, ["ci-test-plan", "secret-canary-scan", "workflow-trigger-contract"]);
        if (file === "scripts/runner-log-stream.py") {
          add(l1, ["runner-log-delivery-closure", "runner-log-stream", "runner-log-stream-http", "runner-oidc-verification", "code-runner-target-monitor"]);
        }
        add(l2, ["workflow-cache-coordination", "workbench-live-e2e-contract"]);
        l3 = true;
        continue;
      }

      const group = file.match(/^(agentos|orchestrator|workbench|gateway)\//)?.[1]
        || file.match(/^src\/(agentos|orchestrator|workbench|gateway)\//)?.[1];
      if (group) {
        const mapping = {
          agentos: {
            unit: ["agent-context-unification", "agent-conversation-capability"],
            integration: ["structured-output-contracts", "code-mode-providers", "task-manifest", "task-checkpoint-rollback"]
          },
          orchestrator: {
            unit: ["code-auto-debug", "code-auto-debug-runtime"],
            integration: ["issue-agent-context", "structured-output-contracts", "code-mode-providers"]
          },
          workbench: {
            unit: ["agent-tool-policy", "workbench-acceptance"],
            integration: ["workbench-behavior", "workbench-project-read", "workbench-project-registry", "workbench-secret-isolation", "workbench-acceptance-phase1"]
          },
          gateway: {
            unit: ["automation-token", "account-token-display", "code-permission-guard"],
            integration: ["code-history-isolation", "code-memory-isolation", "task-id-lineage", "task-id-workflow-context", "code-run-index-isolation"]
          }
        };
        add(l1, mapping[group].unit);
        add(l2, mapping[group].integration);
        l3 = true;
        if (group === "workbench" && /(^|\/)(ui|frontend|browser|mobile|preview)(\/|\.|$)/i.test(file)) l4 = true;
        continue;
      }

      fullNodeFallback("unmapped-change:" + file);
      break;
    }
  }

  if (!docsOnly && l1.size === 0) fullNodeFallback(reason || "empty-l1-selection");
  const l1Files = [...l1].sort();
  const l2Files = [...l2].filter((file) => !l1.has(file)).sort();
  const levels = docsOnly ? [] : ["L1", ...(l2Files.length ? ["L2"] : [])];
  const scope = {
    changed: [...changed].sort(),
    docsOnly,
    levels,
    l1Files,
    l2Files,
    l3Required: l3,
    l4Required: l4,
    fallbackReason: reason
  };
  const scopeHash = createHash("sha256").update(JSON.stringify(scope)).digest("hex");
  return { ...scope, scopeHash };
}

function main() {
  const args = process.argv.slice(2);
  const baseIndex = args.indexOf("--base");
  const base = baseIndex >= 0 ? args[baseIndex + 1] : "";
  let changed = [];
  let fallbackReason = "";
  if (base && /^[0-9a-f]{40}$/i.test(base)) {
    try {
      changed = execFileSync("git", ["diff", "--name-only", base + "...HEAD"], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
    } catch (error) {
      fallbackReason = "diff-command-failed:" + error.message;
    }
  } else {
    fallbackReason = "invalid-or-missing-base-sha";
  }
  if (!changed.length) changed = ["__FULL_VALIDATION_REQUIRED__"];
  const allTests = readdirSync(resolve(root, "tests"))
    .filter((name) => name.endsWith(".test.cjs"))
    .map((name) => "tests/" + name)
    .sort();
  const plan = buildTestPlan({ changed, allTests, fallbackReason });
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, "l1_files=" + JSON.stringify(plan.l1Files) + "\n");
    appendFileSync(process.env.GITHUB_OUTPUT, "l2_files=" + JSON.stringify(plan.l2Files) + "\n");
    appendFileSync(process.env.GITHUB_OUTPUT, "scope_hash=" + plan.scopeHash + "\n");
    appendFileSync(process.env.GITHUB_OUTPUT, "l3_required=" + String(plan.l3Required) + "\n");
    appendFileSync(process.env.GITHUB_OUTPUT, "l4_required=" + String(plan.l4Required) + "\n");
    appendFileSync(process.env.GITHUB_OUTPUT, "docs_only=" + String(plan.docsOnly) + "\n");
  }
  console.log(JSON.stringify(plan, null, 2));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
