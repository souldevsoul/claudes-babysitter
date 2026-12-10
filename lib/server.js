// 6.0.0: the app the runtime checks open — a production build by default.
//
// 5.x ran against whatever answered at baseURL, in practice `next dev`: every first visit of a route compiled it,
// pages were slower and grew the dev server to 4+ GB, so the machine ran one browser. babysitter.config.json → server:
//   "build" — `next build` (skipped when the sources have not changed since the last build of this tool), then
//             `next start` on a free port; stopped when the run ends. The default of a full run when no baseURL is set.
//   "dev"   — `next dev` on a free port: quick local loops (the default of a --changed run when no baseURL is set).
//   "url"   — baseURL / BASE_URL as given (a preview deployment, a server you started). The default when one is set.
// The build output (.next) must be git-ignored in the product: a build that could leave artefacts to commit is refused.
// Nothing here reads or pulls environment files beyond what Next.js itself reads from the product's directory.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

export const SERVER_MODES = ["build", "dev", "url"];

/** The mode a run uses: --server, then babysitter.config.json → server, then url when a base URL is set, else build/dev. */
export function serverMode({ flag = null, cfg = {}, env = process.env, changed = false } = {}) {
  const m = String(flag || cfg.server || "").toLowerCase();
  if (SERVER_MODES.includes(m)) return m;
  if (env.BASE_URL || cfg.baseURL) return "url";
  return changed ? "dev" : "build";
}

export function freePort() {
  return new Promise((res, rej) => { const s = createServer(); s.unref(); s.on("error", rej); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => res(port)); }); });
}

const git = (root, ...a) => spawnSync("git", a, { cwd: root, encoding: "utf8" });

/** .next is ignored by git in the product (a build leaves nothing to commit). */
export function buildOutputIgnored(root, dir = ".next") {
  const r = git(root, "check-ignore", "-q", dir);
  if (r.status === 0) return true;
  // not a git checkout: nothing can be committed by accident
  return git(root, "rev-parse", "--is-inside-work-tree").status !== 0;
}

/**
 * What the build depends on: the commit, the uncommitted and untracked files (their content), the lockfile, the
 * Next / env config files. Same stamp + a build present → the build is reused.
 */
export function sourceStamp(root) {
  const h = createHash("sha256");
  h.update(git(root, "rev-parse", "HEAD").stdout || "no-git");
  const st = git(root, "status", "--porcelain", "--untracked-files=all").stdout || "";
  h.update(st);
  for (const line of st.split("\n")) {
    const f = line.slice(3).trim().split(" -> ").pop();
    if (!f) continue;
    try { const p = join(root, f); if (statSync(p).isFile()) h.update(readFileSync(p)); } catch { }
  }
  for (const f of ["next.config.js", "next.config.mjs", "next.config.ts", ".env", ".env.local", ".env.production", ".env.production.local"]) {
    try { h.update(`${f}\0`).update(readFileSync(join(root, f))); } catch { }
  }
  return h.digest("hex");
}

function nextBin(root) {
  const p = join(root, "node_modules/.bin/next");
  return existsSync(p) ? p : null;
}

async function waitFor(url, ms, proc) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (proc && proc.exitCode !== null) return false;
    try { const r = await fetch(url, { redirect: "manual" }); if (r.status > 0) return true; } catch { }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

/**
 * Starts the app for a run. Returns { url, mode, stop(), note } — `stop` kills the server and everything it started.
 * Throws with a message that says what to do when the app cannot be built or started.
 */
export async function startServer(root, { mode, cfg = {}, env = process.env, log = (m) => console.error(m) } = {}) {
  if (mode === "url") {
    const url = env.BASE_URL || cfg.baseURL;
    if (!url) throw new Error("server \"url\" needs baseURL in babysitter.config.json or BASE_URL");
    return { url, mode, stop: async () => { }, note: `the app at ${url}` };
  }
  const next = nextBin(root);
  if (!next) throw new Error(`server "${mode}" starts Next.js, but node_modules/.bin/next is missing in ${root} — install the product's dependencies, or set baseURL (server: "url")`);
  const stateDir = join(root, ".babysitter");
  mkdirSync(stateDir, { recursive: true });
  let built = "";
  if (mode === "build") {
    if (!buildOutputIgnored(root)) throw new Error("server \"build\": .next is not git-ignored in this product — a build would leave files to commit. Add .next to .gitignore, or use --server dev / a baseURL");
    const stampFile = join(stateDir, "build-stamp.json");
    const stamp = sourceStamp(root);
    let prev = null;
    try { prev = JSON.parse(readFileSync(stampFile, "utf8")); } catch { }
    if (prev?.stamp === stamp && existsSync(join(root, ".next/BUILD_ID"))) built = `reused the build of ${prev.at} (sources unchanged)`;
    else {
      log("babysitter e2e: next build (production; reused next time while the sources stay the same)…");
      const t0 = Date.now();
      const b = spawnSync(next, ["build"], { cwd: root, stdio: "inherit", env: { ...env, NEXT_TELEMETRY_DISABLED: "1" } });
      if (b.status !== 0) throw new Error(`next build failed (exit ${b.status}) — fix the build, or run against a dev server (--server dev) or a deployment (baseURL)`);
      writeFileSync(stampFile, JSON.stringify({ stamp, at: new Date().toISOString(), ms: Date.now() - t0 }));
      built = `built in ${Math.round((Date.now() - t0) / 1000)} s`;
    }
  }
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const proc = spawn(next, [mode === "build" ? "start" : "dev", "-p", String(port), "-H", "127.0.0.1"], { cwd: root, stdio: ["ignore", "ignore", "inherit"], detached: true, env: { ...env, NEXT_TELEMETRY_DISABLED: "1", PORT: String(port) } });
  const stop = async () => {
    if (proc.exitCode !== null) return;
    try { process.kill(-proc.pid, "SIGTERM"); } catch { try { proc.kill("SIGTERM"); } catch { } }
    await new Promise((r) => setTimeout(r, 1500));
    if (proc.exitCode === null) { try { process.kill(-proc.pid, "SIGKILL"); } catch { } }
  };
  const bye = () => { try { process.kill(-proc.pid, "SIGKILL"); } catch { } };
  process.once("exit", bye);
  if (!(await waitFor(url, mode === "dev" ? 120_000 : 60_000, proc))) { await stop(); throw new Error(`next ${mode === "build" ? "start" : "dev"} did not answer at ${url}`); }
  return { url, mode, stop, note: `next ${mode === "build" ? "start (production build" + (built ? `, ${built}` : "") + ")" : "dev"} at ${url}` };
}
