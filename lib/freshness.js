// 6.1.0 — the freshness gate: are the runtime results (.babysitter/findings.json) about the code as it is now?
// A green static check with a week-old browser run is how a broken page ships: the run checked other code. `e2e`
// records the commit and the working tree it checked (.babysitter/run-mode.json); this compares that with now.
// `babysitter gate` (the pre-push hook, CI) fails on stale results for a UI change; `doctor` and the Stop hook say so.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lastFull } from "./run-profile.js";

const git = (repo, ...a) => { try { return execFileSync("git", a, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
export const UI_FILE = /\.(jsx|tsx|vue|svelte|astro|s?css|mdx)$|(^|\/)(messages|locales|translations|i18n)\/.*\.json$|(^|\/)(app|pages|components|src\/app|src\/components|styles)\/.*\.(t|j)s$|tailwind\.config|next\.config|middleware\.(t|j)s$/;

/** what `e2e` stores about the code it checked */
export function treeState(repo) {
  const head = git(repo, "rev-parse", "HEAD");
  const dirty = git(repo, "status", "--porcelain").split("\n").filter(Boolean).map((l) => l.slice(3)).filter((f) => UI_FILE.test(f)).sort();
  const h = createHash("sha256");
  for (const f of dirty) { h.update(f); try { h.update(readFileSync(join(repo, f))); } catch { h.update("-"); } }
  return { head, dirty: dirty.length ? h.digest("hex").slice(0, 16) : null };
}

/**
 * @returns {{ fresh: boolean, why: string, command: string, changed: string[], full: boolean | null, at: string | null }}
 */
export function freshness(repo, cfg = {}, { now = Date.now(), maxAgeDays = cfg.gate?.maxAgeDays ?? 7 } = {}) {
  const RUN = existsSync(join(repo, "node_modules/claudes-babysitter/bin/babysitter.mjs")) ? "npx --no babysitter" : "babysitter";
  let mode = null;
  try { mode = JSON.parse(readFileSync(join(repo, ".babysitter/run-mode.json"), "utf8")); } catch { }
  const command = `${RUN} e2e`;
  if (!mode?.at) return { fresh: false, why: "no runtime run recorded", command: `${RUN} e2e --full`, changed: [], full: null, at: null };
  const age = (now - Date.parse(mode.at)) / 86400000;
  if (!mode.head) return { fresh: false, why: "the last run predates 6.1.0 (it did not record the code it checked)", command, changed: [], full: !!mode.full, at: mode.at };
  // what changed since the checked state: commits since its HEAD, and the working tree
  const known = (() => { try { execFileSync("git", ["cat-file", "-e", `${mode.head}^{commit}`], { cwd: repo, stdio: "ignore" }); return true; } catch { return false; } })();
  let changed = known ? git(repo, "diff", "--name-only", mode.head).split("\n").filter(Boolean) : null;
  if (changed === null) return { fresh: false, why: `the commit the last run checked (${mode.head.slice(0, 8)}) is not in this repository's history`, command: `${RUN} e2e --full`, changed: [], full: !!mode.full, at: mode.at };
  changed = [...new Set([...changed, ...git(repo, "ls-files", "--others", "--exclude-standard").split("\n").filter(Boolean)])].filter((f) => UI_FILE.test(f));
  const now0 = treeState(repo);
  const sameTree = now0.head === mode.head && (now0.dirty || null) === (mode.dirty || null);
  if (changed.length && !sameTree) return { fresh: false, why: `${changed.length} UI file(s) changed since the last run (${changed.slice(0, 4).join(", ")}${changed.length > 4 ? " …" : ""})`, command, changed, full: !!mode.full, at: mode.at };
  if (age > maxAgeDays) return { fresh: false, why: `the last run is ${Math.floor(age)} days old (gate.maxAgeDays ${maxAgeDays})`, command: `${RUN} e2e --full`, changed: [], full: !!mode.full, at: mode.at };
  const kind = mode.profile === "fast" ? `fast run (every route read-only; interactive checks on one route per page frame${mode.affected?.all ? " and on every route" : mode.affected?.routes?.length ? ` and on ${mode.affected.routes.length} changed route(s)` : ""})` : mode.full ? "full run" : "partial run";
  // 6.2.0: a fast run is fresh for the change it checked, and a full run is still wanted every gate.fullEvery days: a
  // fast run does not see an interaction bug on a route that is neither changed nor its frame's representative
  const fullEvery = Number(cfg.gate?.fullEvery ?? 1);
  const lf = lastFull(mode);
  if (fullEvery > 0) {
    const fullAge = lf?.at ? (now - Date.parse(lf.at)) / 86400000 : null;
    if (fullAge === null || fullAge > fullEvery) return { fresh: false, needsFull: true, why: `${fullAge === null ? "no full run recorded" : `the last full run is ${fullAge < 2 ? `${Math.round(fullAge * 24)} h` : `${Math.floor(fullAge)} days`} old`} (gate.fullEvery ${fullEvery} day${fullEvery === 1 ? "" : "s"}); the ${kind} ${mode.at.slice(0, 16).replace("T", " ")} is fresh for the change, but a fast run does not check every interaction on every route`, command: `${RUN} e2e --full`, changed: [], full: !!mode.full, at: mode.at, lastFull: lf };
  }
  return { fresh: true, why: `${kind} ${mode.at.slice(0, 16).replace("T", " ")} on ${mode.head.slice(0, 8)}${mode.dirty ? " + the same uncommitted changes" : ""}${mode.profile === "fast" && lf?.at ? `; last full run ${lf.at.slice(0, 16).replace("T", " ")}` : ""}`, command, changed: [], full: !!mode.full, at: mode.at, lastFull: lf };
}

/** the browser checks the gate runs on every push (`gate.checks` replaces the list) */
export const GATE_CHECKS = ["M1", "A5", "2.25", "CT10", "B4"];
export const gateGrep = (ids = GATE_CHECKS) => `(^|[\\s›])(${ids.map((i) => i.replace(/\./g, "\\.")).join("|")})[\\s/]`;
