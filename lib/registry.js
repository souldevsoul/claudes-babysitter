// Registry of theme fingerprints across products. Local JSON by default
// (~/.claudes-babysitter/registry.json), or an HTTP endpoint that answers GET with
// [{project, fingerprint}] and accepts POST {project, fingerprint}.
import { readFileSync, writeFileSync, mkdirSync, existsSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, basename } from "node:path";
import { execSync } from "node:child_process";
import { similarity, emptyFingerprint } from "./theme.js";

export const DEFAULT_REGISTRY = process.env.BABYSITTER_REGISTRY || join(homedir(), ".claudes-babysitter", "registry.json");

// 6.3.1: the real registry had 1418 entries, ~1380 of them test leftovers (uig-test-*, bs-team-*, studio-git-*,
// bs-run-wire-*, npx-no-install, npx-full, tmp.*): every test that ran `init` / `ui-check --register` on a temporary
// repo registered it. A repo in the temp directory is never a product: it gets a registry of its own (inside it).
const real = (p) => { try { return realpathSync(p); } catch { return p; } };
export const isTempRepo = (repo) => { const r = real(repo || ""); return [tmpdir(), "/tmp", "/private/tmp", "/private/var/folders", "/var/folders"].some((t) => { const x = real(t); return r === x || r.startsWith(x + "/"); }); };
/** The registry a repo reads and writes: its config's, BABYSITTER_REGISTRY, the user's — or, for a temp repo, its own. */
export function registryFor(repo, cfg = {}) {
  if (cfg.registry) return cfg.registry;
  if (process.env.BABYSITTER_REGISTRY) return process.env.BABYSITTER_REGISTRY;
  if (isTempRepo(repo)) return join(repo, ".babysitter", "registry.json");
  return DEFAULT_REGISTRY;
}
// names the registry never kept for a product: a temp folder's, the test harness's, the npx smoke tests'
export const LEFTOVER = /^(uig-test-|bs-team-|studio-git(-|$)|bs-run-wire-|npx-(no-install|full)$|tmp\.|initproj$|fx$|p$)/;
/** Removes test leftovers from a registry file → { kept, removed: [names] }. */
export async function cleanRegistry(where = DEFAULT_REGISTRY) {
  if (isUrl(where)) return { kept: null, removed: [] };
  const list = await load(where);
  // 6.4.1: and entries whose fingerprint read nothing (they matched each other 100%)
  const drop = (e) => LEFTOVER.test(String(e.project || "")) || emptyFingerprint(e.fingerprint);
  const removed = list.filter(drop).map((e) => e.project);
  if (removed.length) writeFileSync(where, JSON.stringify(list.filter((e) => !drop(e)), null, 2) + "\n");
  return { kept: list.length - removed.length, removed };
}
const isUrl = (s) => /^https?:\/\//.test(s || "");

export async function load(where = DEFAULT_REGISTRY) {
  if (isUrl(where)) {
    try { const r = await fetch(where, { signal: AbortSignal.timeout(4000) }); return r.ok ? await r.json() : []; } catch { return []; }
  }
  try { return existsSync(where) ? JSON.parse(readFileSync(where, "utf8")) : []; } catch { return []; }
}

export async function register(project, fp, where = DEFAULT_REGISTRY) {
  // 6.4.1: a fingerprint that read nothing (no theme found) is not a look; registering it made every such product
  // "100% similar" to the others. The project's earlier entry, if any, stays.
  if (emptyFingerprint(fp)) return false;
  const entry = { project, fingerprint: fp, updatedAt: new Date().toISOString() };
  if (isUrl(where)) {
    try { await fetch(where, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(entry), signal: AbortSignal.timeout(4000) }); } catch {}
    return;
  }
  // a write to a shared registry also drops the test leftovers older versions left there
  const shared = !isTempRepo(dirname(where));
  const list = (await load(where)).filter((e) => e.project !== project && !(shared && (LEFTOVER.test(String(e.project || "")) || emptyFingerprint(e.fingerprint))));
  list.push(entry);
  mkdirSync(dirname(where), { recursive: true });
  writeFileSync(where, JSON.stringify(list, null, 2) + "\n");
  return true;
}

/** Other projects whose theme is ≥ threshold similar to this fingerprint. */
export async function lookalikes(project, fp, { where = DEFAULT_REGISTRY, threshold = 0.8 } = {}) {
  if (emptyFingerprint(fp)) return [];
  return (await load(where))
    .filter((e) => e.project !== project && e.fingerprint && !emptyFingerprint(e.fingerprint))
    .map((e) => ({ project: e.project, score: Math.round(similarity(fp, e.fingerprint) * 100) / 100, fingerprint: e.fingerprint }))
    .filter((x) => x.score >= threshold)
    .sort((a, b) => b.score - a.score);
}

/** Stable product name for the registry: config "name" → git remote repo name → folder name.
 *  (package.json names are often the template's — "nextjs-scaffold" — and would collide.) */
export function projectName(repo, cfg = {}) {
  if (cfg.name) return cfg.name;
  try {
    const url = execSync("git remote get-url origin", { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const m = url.match(/([^/:]+?)(\.git)?$/);
    if (m) return m[1];
  } catch {}
  return basename(repo);
}
