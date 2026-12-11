// 5.9.0: the text of the git hooks `babysitter install-hooks` writes, in one place so it can be tested without git.
// The hooks find the gate when they run, not when they are installed: node_modules/claudes-babysitter first (the npm
// package layout), then the vendored copy (tools/claudes-babysitter, or wherever install-hooks itself sat inside the
// repo). Before, every hook pointed at node_modules only, and a product that vendors the tool (HOLDLINE, QUOTEFIELD,
// VETTED, WALKTHRU, SHORTLIST) got "Claude's Babysitter is not installed (run npm install) — commit not checked
// locally" on every commit, which went through unchecked; people wrote their own .git/hooks/pre-commit.local around it.
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";

export const MARK = "# claudes-babysitter pre-commit gate";
export const AFTER_MARK = "# claudes-babysitter after-merge re-check";
export const PUSH_MARK = "# claudes-babysitter pre-push gate";
const NOT_INSTALLED = "Claude's Babysitter is not installed (run npm install) — no copy in node_modules/claudes-babysitter or tools/claudes-babysitter; commit not checked locally, CI will check it.";

/** 6.1.0: the pre-push gate — the browser checks of the gate list on the changed routes, then the freshness gate */
export function prePushBody(dirs = gateDirs()) {
  return `#!/bin/sh
${PUSH_MARK} — installed by \`babysitter install-hooks\` (bypass deliberately: git push --no-verify)
TOP="$(git rev-parse --show-toplevel)"
LOCAL="$(dirname "$0")/pre-push.local"
if [ -x "$LOCAL" ]; then "$LOCAL" "$@" || exit 1; fi
${find(dirs, "hook-pre-push.mjs", "GATE")}
if [ -n "$GATE" ]; then node "$GATE" "$@" || exit 1; fi
exit 0
`;
}

/** Where the gate may live, relative to the repo root, in search order. `own`: this copy's path inside the repo, if any. */
export function gateDirs(own = null) {
  const dirs = ["node_modules/claudes-babysitter", "tools/claudes-babysitter"];
  if (own && !dirs.includes(own) && !/["`$\\\s]/.test(own)) dirs.push(own);
  return dirs;
}

/** True when a hook script already runs the pre-commit gate itself (a hand-written pre-commit.local, an older hook). */
export const runsOurGate = (text) => /hook-pre-commit\.mjs/.test(String(text || ""));

// sh: the first dir holding bin/<script> wins; $TOP is the work tree root
const find = (dirs, script, v) => `${v}=""; for d in ${dirs.map((d) => `"$TOP/${d}"`).join(" ")}; do if [ -f "$d/bin/${script}" ]; then ${v}="$d/bin/${script}"; break; fi; done`;

/** The plain .git/hooks/pre-commit. */
export function preCommitBody(dirs = gateDirs()) {
  return `#!/bin/sh
${MARK} — installed by \`babysitter install-hooks\` (package.json "prepare"). Bypass deliberately: git commit --no-verify
TOP="$(git rev-parse --show-toplevel)"
LOCAL="$(dirname "$0")/pre-commit.local"
if [ -x "$LOCAL" ]; then
  # a pre-commit.local that runs the gate itself (written by hand around the old node_modules-only hook): it is the gate — run it, not the gate twice
  if grep -q 'hook-pre-commit\\.mjs' "$LOCAL"; then exec "$LOCAL" "$@"; fi
  "$LOCAL" "$@" || exit $?
fi
${find(dirs, "hook-pre-commit.mjs", "GATE")}
if [ -z "$GATE" ]; then echo "${NOT_INSTALLED}" >&2; exit 0; fi
exec node "$GATE" "$@"
`;
}

/** The plain .git/hooks/post-merge and post-rewrite. Never blocks git. */
export function afterBody(name, dirs = gateDirs()) {
  return `#!/bin/sh
${AFTER_MARK} — installed by \`babysitter install-hooks\`. Re-checks what a merge / rebase brought in.
TOP="$(git rev-parse --show-toplevel)"
LOCAL="$(dirname "$0")/${name}.local"
if [ -x "$LOCAL" ]; then
  "$LOCAL" "$@"
  # a ${name}.local that runs the re-check itself: once is enough
  if grep -q 'after-merge\\.mjs' "$LOCAL"; then exit 0; fi
fi
${find(dirs, "after-merge.mjs", "GATE")}
[ -n "$GATE" ] && node "$GATE" || true
exit 0
`;
}

/** The lines appended to husky's .husky/<name> scripts (husky runs them from the repo root). Two lines each: the mark and one command. */
export function huskyBlocks(dirs = gateDirs()) {
  const pre = `TOP="$(git rev-parse --show-toplevel)"; ${find(dirs, "hook-pre-commit.mjs", "BS_GATE")}; if [ -n "$BS_GATE" ]; then node "$BS_GATE" "$@" || exit 1; else echo "${NOT_INSTALLED}" >&2; fi`;
  const after = `TOP="$(git rev-parse --show-toplevel)"; ${find(dirs, "after-merge.mjs", "BS_GATE")}; if [ -n "$BS_GATE" ]; then node "$BS_GATE" || true; fi`;
  return {
    "pre-commit": `${MARK} (bypass deliberately: git commit --no-verify)\n${pre}`,
    "pre-push": `${PUSH_MARK} (bypass deliberately: git push --no-verify)\nTOP="$(git rev-parse --show-toplevel)"; ${find(dirs, "hook-pre-push.mjs", "BS_PUSH")}; if [ -n "$BS_PUSH" ]; then node "$BS_PUSH" "$@" || exit 1; fi`,
    "post-merge": `${AFTER_MARK}\n${after}`,
    "post-rewrite": `${AFTER_MARK}\n${after}`,
  };
}

// the exact blocks 5.8.1 and earlier appended to husky scripts — replaced in place; a line the team wrote itself is kept
export const OLD_HUSKY_BLOCKS = [
  `${MARK} (bypass deliberately: git commit --no-verify)\nif [ -f node_modules/claudes-babysitter/bin/hook-pre-commit.mjs ]; then node node_modules/claudes-babysitter/bin/hook-pre-commit.mjs "$@" || exit 1; fi`,
  `${AFTER_MARK}\nif [ -f node_modules/claudes-babysitter/bin/after-merge.mjs ]; then node node_modules/claudes-babysitter/bin/after-merge.mjs || true; fi`,
];

/** Replace a block an older version appended (exactly as it wrote it) with `block`. Returns true when the file changed. */
export function upgradeHookBlock(file, block) {
  if (!existsSync(file)) return false;
  const cur = readFileSync(file, "utf8");
  const old = OLD_HUSKY_BLOCKS.find((b) => b.split("\n")[0] === block.split("\n")[0] && cur.includes(b));
  if (!old) return false;
  writeFileSync(file, cur.replace(old, () => block));
  try { chmodSync(file, 0o755); } catch {}
  return true;
}
