#!/usr/bin/env node
// babysitter install-hooks [repo] [--verbose]
// Installs the git pre-commit gate (and the post-merge / post-rewrite re-check) for a project that has claudes-babysitter as a dependency
// (node_modules/claudes-babysitter) or vendors it (tools/claudes-babysitter, or wherever this copy sits inside the repo). Meant for the
// project's `prepare` script, so every clone gets the gate on `npm install` / `pnpm i`:
//   - silent; never fails the install (always exit 0) — a missing gate is reported, not fatal
//   - does nothing in CI or outside a git work tree (CI runs `babysitter audit --diff` instead)
//   - idempotent; the hook finds the gate at run time — node_modules/claudes-babysitter first, then the vendored copy —
//     so it follows upgrades and works in both layouts (5.9.0: a vendored product got a hook that only looked in
//     node_modules, said "not installed" and let every commit through)
//   - never clobbers a foreign pre-commit: it is kept as pre-commit.local and runs first
//   - respects core.hooksPath: with husky the lines are appended (once) to .husky/<name>, the script husky's stubs run;
//     another tool's hooks directory is written only where no hook exists, else it says what to add
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, chmodSync } from "node:fs";
import { join, resolve, isAbsolute, relative, sep, dirname } from "node:path";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { huskyScriptsDir, appendHookBlock } from "../lib/wiring.js";
import { MARK, AFTER_MARK, gateDirs, preCommitBody, afterBody, huskyBlocks, upgradeHookBlock, runsOurGate, PUSH_MARK, prePushBody } from "../lib/hook-text.js";

const TOOL = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
const verbose = args.includes("--verbose");
const say = (m) => verbose && console.log(m);
const warn = (m) => console.warn(`babysitter install-hooks: ${m}`);

try {
  if (process.env.CI && !args.includes("--force")) { say("CI: skipped (the pipeline runs `babysitter audit --diff`)"); process.exit(0); }
  // npm/pnpm run "prepare" in the package root, so cwd is the project. (Not INIT_CWD: that is wherever npm was
  // invoked from — inside `npm run` of ANOTHER package it points there, and the hook would land in the wrong repo.)
  const start = resolve(args.find((a) => !a.startsWith("--")) || process.cwd());
  let top;
  try { top = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: start, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { say("not a git work tree: skipped"); process.exit(0); }
  const gitDir = execFileSync("git", ["rev-parse", "--git-common-dir"], { cwd: top, encoding: "utf8" }).trim();
  const custom = (() => { try { return execFileSync("git", ["config", "core.hooksPath"], { cwd: top, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } })();
  const hooksDir = custom ? (isAbsolute(custom) ? custom : join(top, custom)) : join(isAbsolute(gitDir) ? gitDir : join(top, gitDir), "hooks");
  const hook = join(hooksDir, "pre-commit");

  // husky (core.hooksPath = .husky/_ in v9, .husky in v4–8): its stubs run .husky/<name>, so the babysitter lines go
  // there, appended once (a husky stub is regenerated on every install and must not be edited)
  // where the gate may live, searched in this order by the generated hooks at run time
  const real = (p) => { try { return realpathSync(p); } catch { return p; } };
  const own = relative(real(top), real(TOOL));
  const dirs = gateDirs(own && !own.startsWith("..") && !isAbsolute(own) ? own.split(sep).join("/") : null);
  const husky = huskyScriptsDir(top, hooksDir);
  if (husky) {
    for (const [name, block] of Object.entries(huskyBlocks(dirs))) {
      const file = join(husky, name);
      // our own block from an older version (node_modules only) is replaced in place, once
      if (upgradeHookBlock(file, block)) { say(`updated the babysitter line in ${file} (husky)`); continue; }
      const added = appendHookBlock(file, block, /claudes-babysitter|hook-pre-commit\.mjs|after-merge\.mjs/);
      say(added ? `added the babysitter line to ${file} (husky)` : `${file} already runs it (husky)`);
    }
    process.exit(0);
  }

  // the gate runs the first copy found (node_modules, then the vendored one); if neither is there, it says so and lets
  // the commit through — CI is the hard gate
  const body = preCommitBody(dirs);
  if (existsSync(hook)) {
    const cur = readFileSync(hook, "utf8");
    if (cur === body) say("already installed");
    else {
      // a hook that is not ours is kept and run first — also a hand-written one that runs the gate itself (the vendored
      // products' workaround): our hook then runs it instead of the gate, so the gate runs once
      const foreign = !cur.includes(MARK);
      if (foreign && custom && !runsOurGate(cur)) warn(`${hook} belongs to another tool (core.hooksPath=${custom}). Add this line to it: node node_modules/claudes-babysitter/bin/hook-pre-commit.mjs (or tools/claudes-babysitter/bin/hook-pre-commit.mjs when vendored)`);
      else if (foreign && custom) say(`${hook} already runs the gate (core.hooksPath=${custom}): left as it is`);
      else {
        if (foreign) { renameSync(hook, join(hooksDir, "pre-commit.local")); say("existing pre-commit kept as pre-commit.local"); } // kept, and run first
        mkdirSync(hooksDir, { recursive: true }); writeFileSync(hook, body); chmodSync(hook, 0o755); say(`installed ${hook}`);
      }
    }
  } else {
    mkdirSync(hooksDir, { recursive: true });
    writeFileSync(hook, body);
    chmodSync(hook, 0o755);
    say(`installed ${hook}`);
  }
  // after a pull / merge / rebase: re-check what came in (static now, the changed routes when the app answers).
  // Never blocks git (a post-merge hook cannot undo the merge) and never fails.
  for (const name of ["post-merge", "post-rewrite"]) {
    const file = join(hooksDir, name);
    const after = afterBody(name, dirs);
    const cur = existsSync(file) ? readFileSync(file, "utf8") : "";
    if (cur === after) continue;
    if (cur && !cur.includes(AFTER_MARK)) {
      if (custom) { if (!/after-merge\.mjs/.test(cur)) warn(`${file} belongs to another tool — add: node node_modules/claudes-babysitter/bin/after-merge.mjs || true`); continue; }
      renameSync(file, join(hooksDir, `${name}.local`));
    }
    writeFileSync(file, after);
    chmodSync(file, 0o755);
    say(`installed ${file}`);
  }
  // 6.1.0: before a push — the gate's browser checks on the changed routes and the freshness of the runtime results
  {
    const file = join(hooksDir, "pre-push");
    const body = prePushBody(dirs);
    const cur = existsSync(file) ? readFileSync(file, "utf8") : "";
    if (cur !== body) {
      if (cur && !cur.includes(PUSH_MARK)) {
        if (custom) { if (!/hook-pre-push\.mjs/.test(cur)) warn(`${file} belongs to another tool — add: node node_modules/claudes-babysitter/bin/hook-pre-push.mjs || exit 1`); }
        else { renameSync(file, join(hooksDir, "pre-push.local")); writeFileSync(file, body); chmodSync(file, 0o755); say(`installed ${file} (the existing one kept as pre-push.local)`); }
      } else { writeFileSync(file, body); chmodSync(file, 0o755); say(`installed ${file}`); }
    }
  }
} catch (e) {
  warn(`not installed (${e.message.split("\n")[0]}); commits are still checked in CI`);
}
process.exit(0);
