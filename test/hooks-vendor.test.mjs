// 5.9.0 — `babysitter install-hooks` in a product that vendors the tool. Every hook it wrote pointed at
// <repo>/node_modules/claudes-babysitter; HOLDLINE, QUOTEFIELD, VETTED, WALKTHRU and SHORTLIST keep the tool in
// tools/claudes-babysitter with no node_modules copy, so every commit printed "not installed" and went through unchecked
// (people wrote a .git/hooks/pre-commit.local around it). Each case fails on 5.8.1. No browser.
// RUN: node test/hooks-vendor.test.mjs
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const TOOL = join(dirname(fileURLToPath(import.meta.url)), "..");
const HT = await import("../lib/hook-text.js").catch(() => ({}));
const need = (fn) => { assert.ok(fn, "lib/hook-text.js does not exist in this version"); return fn; };
let n = 0, failed = 0;
async function t(name, fn) { try { await fn(); n++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.error(`  ✗ ${name}\n${e.stack || e}`); } }
const dirs = [];
const ENV = { ...process.env, CI: "", GITHUB_ACTIONS: "", BABYSITTER_NO_VERSION_CHECK: "1" };
const git = (d, ...a) => execFileSync("git", a, { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const commit = (d, msg) => spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", msg], { cwd: d, encoding: "utf8", env: ENV });
const put = (root, files) => { for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), body); } };
// a stand-in gate: records that it ran (and where from) and fails when the staged file says so
const FAKE = (who) => `import { appendFileSync, readFileSync } from "node:fs";\nimport { execSync } from "node:child_process";\nconst top = execSync("git rev-parse --show-toplevel", { encoding: "utf8" }).trim();\nappendFileSync(top + "/.gate-runs", "${who}\\n");\nif (/BAD/.test(readFileSync(top + "/a.txt", "utf8"))) { console.error("gate ${who}: blocked"); process.exit(1); }\n`;
function repo(files = {}) {
  const d = mkdtempSync(join(tmpdir(), "bs-hooks-")); dirs.push(d);
  put(d, { "package.json": '{"name":"p"}', ".gitignore": ".gate-runs\nnode_modules\n", "a.txt": "ok\n", ...files });
  git(d, "init", "-q", "-b", "main"); git(d, "add", "-A"); commit(d, "init");
  return d;
}
const install = (d, extra = []) => spawnSync(process.execPath, [join(TOOL, "bin/install-hooks.mjs"), d, ...extra], { cwd: d, encoding: "utf8", env: ENV });
const runs = (d) => existsSync(join(d, ".gate-runs")) ? readFileSync(join(d, ".gate-runs"), "utf8").trim().split("\n").filter(Boolean) : [];
const change = (d, s) => { writeFileSync(join(d, "a.txt"), s); git(d, "add", "-A"); };
const vendored = { "tools/claudes-babysitter/bin/hook-pre-commit.mjs": FAKE("vendored"), "tools/claudes-babysitter/bin/after-merge.mjs": FAKE("vendored-after") };

try {
  await t("hook text: the gate is looked up at run time, node_modules first, then tools/claudes-babysitter (and this copy's own place in the repo)", () => {
    const body = need(HT.preCommitBody)(HT.gateDirs());
    assert.match(body, /for d in "\$TOP\/node_modules\/claudes-babysitter" "\$TOP\/tools\/claudes-babysitter"; do if \[ -f "\$d\/bin\/hook-pre-commit\.mjs" \]/);
    assert.match(body, /if \[ -z "\$GATE" \]; then echo "Claude's Babysitter is not installed/);
    assert.deepEqual(HT.gateDirs("vendor/cb"), ["node_modules/claudes-babysitter", "tools/claudes-babysitter", "vendor/cb"]);
    assert.deepEqual(HT.gateDirs("tools/claudes-babysitter"), ["node_modules/claudes-babysitter", "tools/claudes-babysitter"]);
    assert.deepEqual(HT.gateDirs('a"; rm -rf /'), ["node_modules/claudes-babysitter", "tools/claudes-babysitter"], "a path that is not shell-safe is never written into a hook");
    const h = HT.huskyBlocks();
    assert.match(h["pre-commit"], /node_modules\/claudes-babysitter" "\$TOP\/tools\/claudes-babysitter"[\s\S]*node "\$BS_GATE" "\$@" \|\| exit 1/);
    assert.match(h["post-merge"], /tools\/claudes-babysitter[\s\S]*after-merge\.mjs/);
    for (const name of ["post-merge", "post-rewrite"]) assert.match(HT.afterBody(name), /tools\/claudes-babysitter"; do if \[ -f "\$d\/bin\/after-merge\.mjs" \]/);
  });

  await t("vendored layout (tools/claudes-babysitter, no node_modules copy): the plain hook runs the vendored gate and blocks", () => {
    const d = repo(vendored);
    assert.equal(install(d).status, 0);
    change(d, "BAD\n");
    const r = commit(d, "bad");
    assert.notEqual(r.status, 0, "the vendored gate blocked the commit");
    assert.match(r.stderr, /gate vendored: blocked/);
    assert.doesNotMatch(r.stderr, /not installed/);
    change(d, "fine\n");
    assert.equal(commit(d, "fine").status, 0);
    assert.deepEqual(runs(d), ["vendored", "vendored"]);
  });

  await t("package layout: node_modules/claudes-babysitter wins over a vendored copy", () => {
    const d = repo({ ...vendored, "node_modules/claudes-babysitter/bin/hook-pre-commit.mjs": FAKE("package") });
    install(d); change(d, "x\n");
    assert.equal(commit(d, "x").status, 0);
    assert.deepEqual(runs(d), ["package"]);
  });

  await t("neither copy: the commit goes through with the 'not installed' note", () => {
    const d = repo();
    install(d); change(d, "BAD\n");
    const r = commit(d, "no tool");
    assert.equal(r.status, 0); assert.match(r.stderr, /not installed \(run npm install\)/);
  });

  await t("a hand-written pre-commit.local that runs the vendored gate: the gate runs once, and its verdict stands", () => {
    const d = repo(vendored);
    const local = join(d, ".git/hooks/pre-commit.local");
    writeFileSync(local, '#!/bin/sh\nnode "$(git rev-parse --show-toplevel)/tools/claudes-babysitter/bin/hook-pre-commit.mjs" "$@" || exit 1\n'); chmodSync(local, 0o755);
    install(d); change(d, "y\n");
    assert.equal(commit(d, "y").status, 0);
    assert.deepEqual(runs(d), ["vendored"], "once, not twice");
    change(d, "BAD\n");
    assert.notEqual(commit(d, "bad").status, 0, "the local hook's failure still blocks");
  });

  await t("a hand-written pre-commit (not ours) that runs the gate is kept as pre-commit.local, and the gate still runs once", () => {
    const d = repo(vendored);
    const hook = join(d, ".git/hooks/pre-commit");
    writeFileSync(hook, '#!/bin/sh\necho team-check >&2\nnode tools/claudes-babysitter/bin/hook-pre-commit.mjs || exit 1\n'); chmodSync(hook, 0o755);
    install(d);
    assert.match(readFileSync(join(d, ".git/hooks/pre-commit.local"), "utf8"), /team-check/);
    change(d, "z\n");
    const r = commit(d, "z");
    assert.equal(r.status, 0, r.stderr); assert.match(r.stderr, /team-check/);
    assert.deepEqual(runs(d), ["vendored"]);
  });

  await t("post-merge / post-rewrite find the vendored re-check", () => {
    const d = repo(vendored);
    install(d);
    const r = spawnSync(join(d, ".git/hooks/post-merge"), ["0"], { cwd: d, encoding: "utf8", env: ENV });
    assert.equal(r.status, 0);
    assert.deepEqual(runs(d), ["vendored-after"]);
  });

  await t("husky: the appended lines find the vendored gate; an older node_modules-only line is replaced, not doubled", () => {
    const d = repo(vendored);
    put(d, { ".husky/pre-commit": 'npx lint-staged\n\n# claudes-babysitter pre-commit gate (bypass deliberately: git commit --no-verify)\nif [ -f node_modules/claudes-babysitter/bin/hook-pre-commit.mjs ]; then node node_modules/claudes-babysitter/bin/hook-pre-commit.mjs "$@" || exit 1; fi\n' });
    chmodSync(join(d, ".husky/pre-commit"), 0o755);
    git(d, "config", "core.hooksPath", ".husky");
    assert.equal(install(d).status, 0);
    const text = readFileSync(join(d, ".husky/pre-commit"), "utf8");
    assert.equal(text.match(/claudes-babysitter pre-commit gate/g).length, 1);
    assert.match(text, /^npx lint-staged\n/);
    assert.match(text, /tools\/claudes-babysitter/);
    install(d);
    assert.equal(readFileSync(join(d, ".husky/pre-commit"), "utf8"), text, "idempotent");
    const r = spawnSync("sh", [join(d, ".husky/pre-commit")], { cwd: d, encoding: "utf8", env: { ...ENV, PATH: process.env.PATH } });
    assert.ok(runs(d).includes("vendored"), r.stderr);
  });

  await t("init --vendor installs the run-time hook and adds \"prepare\": node tools/claudes-babysitter/bin/install-hooks.mjs", () => {
    const d = repo({ "package.json": JSON.stringify({ name: "fx", private: true, dependencies: { next: "15.0.0", react: "19.0.0" } }), "app/page.tsx": "export default function P() { return null; }\n" });
    const r = spawnSync(process.execPath, [join(TOOL, "bin/ui-init.mjs"), d, "--existing", "--vendor", "--no-install", "--yes"], { encoding: "utf8", env: ENV });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const pj = JSON.parse(readFileSync(join(d, "package.json"), "utf8"));
    assert.equal(pj.scripts.prepare, "node tools/claudes-babysitter/bin/install-hooks.mjs");
    const hook = readFileSync(join(d, ".git/hooks/pre-commit"), "utf8");
    assert.match(hook, /claudes-babysitter pre-commit gate/);
    assert.match(hook, /"\$TOP\/tools\/claudes-babysitter"/);
    assert.ok(existsSync(join(d, "tools/claudes-babysitter/bin/install-hooks.mjs")), "the prepare script's target is vendored");
  });
} finally {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
}
console.log(failed ? `hooks-vendor: ${failed} failed, ${n} passed` : `hooks-vendor: ${n} cases passed`);
process.exit(failed ? 1 : 0);
