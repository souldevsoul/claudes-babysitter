#!/usr/bin/env node
// babysitter <command> [...args]
//   init [repo] [--link|--vendor] [--ci] [--url https://preview] [--dry-run] [--no-install] [--force]
//   check [...]      → bin/ui-check.mjs
//   audit [repo]     → full audit summary (AST, CSS, contrast, components); ticks BABYSITTER-ADOPTION.md
//   audit --diff [base=origin/main] → CI gate: fail only on problems added since the branch left <base>
//                      (GitHub annotations + step summary under GitHub Actions)
//   install-hooks    → the git pre-commit gate, for package.json "prepare" (silent, CI-safe, never fails)
//   studio [start|review] → Babysitter Studio (visual review)
//   audit-components → the reuse/theme audit alone (bin/ui-audit.mjs)
//   enable-hooks     → adoption → strict: hooks start blocking (refuses until the audit is green; --force)
//   fingerprint [repo…] [--register]  → theme fingerprint + look-alike products from the registry
//   restore [repo]   → put AFTER back if a Studio Time Travel review was killed mid-way
//   propose start|save|list|drop → fixes prepared next to the original; Studio shows them and applies on Approve
//                      (start: baseline = the files now · save --title T --for REGEX [--id X] [--requires a,b]: the edits
//                      since start become a proposal and the files go back to the original; --kind code: invisible
//                      fix · auto --routes /,/x: applies the code-only ones if every page is pixel-identical)
//   micro-check      → rendered contrast / row / overflow check on a running dev server
//   prepare          → playwright/prepare.mjs (login + crawl)
//   test-ui [...]    → playwright test with the bundled config
//   content [repo] [--offline] → static copy lint: i18n files of every locale, JSX copy, email addresses (MX)
//   text [--facts FILE] [--no-jev] [--from-pages FILE] [--min 0.7] [--budget USD]
//                    → the text pass: every route read once per locale × role at desktop width; the copy rules on that
//                      one read, plus Jev (copy rules as questions, the text rule catalog, contradictions between and
//                      inside pages, one term per concept → .babysitter/terms.json); merged into findings.json
//   e2e [--skip-prepare] [--quick] [--only ui|acceptance|content] [--last-failed] [--allow-signin-remote] [--full | --changed | --since <ref>]
//       [--full-matrix] [--server build|dev|url] [--classic | --express] [--no-cache] [...playwright args]
//                    → prepare (login per role + crawl + languages) + the UI checks + states / languages / scroll
//                      (run.spec.js) + business acceptance (acceptance.spec.js) — never the product's own specs — in one
//                      Playwright run. --only is a partial run and says so. Ends with a summary of what did not run, the
//                      time block (.babysitter/timing.json) and the command that re-checks only the failures.
//                    6.0.0 page engine (default): one load per route × viewport × role runs every suite's checks of it;
//                      the site-wide tests read what the page tests collected (docs/speed.md). Viewports 390 + 1440,
//                      768 per page template (--full-matrix: 360/390/768/1280/1440; --quick: 390 + 1440).
//                    --server: build (next build + start; the default of a full run without baseURL), dev, url (baseURL).
//                    locally the routes a change reaches (--changed) unless --full; CI runs every route.
//                    --classic: the 5.x engine (a fresh page per check); --express: the 5.x express engine.
//                    --changed / --since <ref>: only the routes the git change reaches through the import graph
//                      (global inputs → every route); the run prints which and why.
//   fix-plan [--format md|agent|json]  → the last run's findings grouped into a fix list with the files to change
//   misses [--project slug]… [--since ISO] [--findings findings.json]… [--dry-run]
//                    → the miss loop: people's Nexus cards since the last run → CAUGHT / MISSED / OUT OF SCOPE,
//                      misses/<slug>-<date>.md and the catch rate CAUGHT / (CAUGHT + MISSED) (NEXUS_URL, NEXUS_API_KEY)
//   update [repo] [--to vX.Y.Z] [--dry-run] [--no-install] [--brief]
//                    → re-vendor the latest release into the product (keeps babysitter.config.json and .babysitter/),
//                      print what changed since the old version, add the version check to the CI workflows
//   version-check    → the product's copy against the latest release: a minor behind warns, a major behind fails
//   doctor           → how the product is wired (hooks, CI, config) + the version check; 6.1.0: the config against
//                      the app (routes, roles, currencies, facts, terms, menus) and the freshness of the runtime results
//   structure [--json] → the site's structure from the source (menus, signed-in pages, plans) + R2 R3 R4 R5 R9 R10 R12 R13 R17 R18
//   gate [--ci]      → the push gate: gate.checks (M1 A5 2.25 CT10 B4) in a browser on the changed routes (every route
//                      with --ci), then the freshness gate — runtime results must be about the code being pushed
//   after-merge      → the git post-merge / post-rewrite re-check: static check of what the merge changed, then the
//                      runtime checks on the routes it reached (when a dev server / preview answers)
import { spawnSync, spawn, execFileSync } from "node:child_process";
import { forward } from "../lib/forward.js";
import { reapOrphans, watchRun } from "../lib/reap.js";
import { dirname, join, relative } from "node:path";
import { existsSync, statSync as statSync0 } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [cmd, ...rest] = process.argv.slice(2);
// the Playwright CLI next to Claude's Babysitter — the same @playwright/test copy the checks import
// (a bare `npx playwright` from the project could fetch a different version)
function playwright(args, env = process.env) {
  // the viewports this run selects (--project=mobile-390 --project desktop-1440): the specs pick the narrowest and the
  // widest of these, not of every configured viewport (5.5.0)
  const sel = [];
  for (let i = 0; i < args.length; i++) { const m = args[i].match(/^--project(?:=(.*))?$/); if (m) sel.push(...String(m[1] ?? args[i + 1] ?? "").split(",")); }
  if (sel.filter(Boolean).length) env = { ...env, BABYSITTER_PROJECTS: sel.filter(Boolean).join(",") };
  let cli;
  try { cli = createRequire(join(root, "package.json")).resolve("@playwright/test/cli"); }
  catch { console.error("babysitter: @playwright/test is not installed next to Claude's Babysitter (npm install)"); return 2; }
  // browsers a killed run left behind are closed before this run starts and after it ends, and a detached watchdog
  // closes them even when this process is killed outright (lib/reap.js, 5.8.1)
  reapOrphans();
  watchRun();
  return forward(process.execPath, [cli, "test", "-c", join(root, "playwright/playwright.config.js"), ...args], { stdio: "inherit", cwd: process.cwd(), env, cleanup: () => reapOrphans() });
}
const node = (file, args) => process.exit(spawnSync(process.execPath, [join(root, file), ...args], { stdio: "inherit" }).status ?? 1);
switch (cmd) {
  case "init": node("bin/ui-init.mjs", rest); break;
  case "check": {
    // the static check, then one line on the version of the copy (a major behind the latest release fails the check;
    // BABYSITTER_NO_VERSION_CHECK=1 leaves it out — the editor hooks run ui-check directly and never ask the network)
    const st = spawnSync(process.execPath, [join(root, "bin/ui-check.mjs"), ...rest], { stdio: "inherit" }).status ?? 1;
    const machine = rest.some((a, i) => (a === "--format" && /^(json|agent)$/.test(rest[i + 1] || "")) || a === "--file");
    if (process.env.BABYSITTER_NO_VERSION_CHECK || machine) process.exit(st);
    const repoArg = rest.indexOf("--repo") >= 0 ? ["--repo", rest[rest.indexOf("--repo") + 1]] : [];
    const v = spawnSync(process.execPath, [join(root, "bin/version-check.mjs"), ...repoArg], { stdio: "inherit" }).status ?? 0;
    process.exit(st || v);
    break;
  }
  case "update": node("bin/update.mjs", rest); break;
  case "version-check": node("bin/version-check.mjs", rest); break;
  case "doctor": {
    const repo = rest.find((x) => !x.startsWith("-")) || process.cwd();
    const { wiringStatus } = await import("../lib/wiring.js");
    const w = wiringStatus(repo);
    console.log(`Claude's Babysitter — ${repo}`);
    for (const p of w.present) console.log(`  ✓ ${p}`);
    for (const m of w.missing) console.log(`  ✗ ${m.piece} — ${m.fix}`);
    // 6.1.0: the config against the app (routes, roles, currencies, facts, terms, menus) and the runtime run's freshness
    let configErrors = 0;
    try {
      const cfgFile = join(repo, "babysitter.config.json");
      const cfg = existsSync(cfgFile) ? JSON.parse((await import("node:fs")).readFileSync(cfgFile, "utf8")) : {};
      const { configProblems } = await import("../lib/doctor.js");
      const ps = configProblems(repo, cfg);
      console.log(ps.length ? `babysitter.config.json against the app: ${ps.length} problem(s)` : "  ✓ babysitter.config.json matches the app (routes, roles, currencies, facts, terms, menus)");
      for (const p of ps) console.log(`  ${p.level === "error" ? "✗" : "!"} ${p.key}: ${p.what}`);
      configErrors = ps.filter((p) => p.level === "error").length;
      const { freshness } = await import("../lib/freshness.js");
      const f = freshness(repo, cfg);
      console.log(f.fresh ? `  ✓ runtime results are fresh (${f.why})` : `  ! runtime results are stale: ${f.why} — ${f.command}`);
    } catch (e) { console.log(`  ! config check failed: ${e.message}`); }
    const v = spawnSync(process.execPath, [join(root, "bin/version-check.mjs"), "--repo", repo], { stdio: "inherit" }).status ?? 0;
    process.exit(v || (configErrors ? 1 : 0));
    break;
  }
  case "gate": {
    // 6.1.0: the push gate — the browser checks of gate.checks on the routes the change reaches (every route in CI),
    // then the freshness gate (lib/freshness.js): the runtime results must be about the code being pushed
    const repo = process.env.BABYSITTER_ROOT || process.cwd();
    const { readFileSync: rf0 } = await import("node:fs");
    let cfg = {};
    try { cfg = JSON.parse(rf0(join(repo, "babysitter.config.json"), "utf8")); } catch { }
    if (cfg.gate === false) { console.error("babysitter gate: off (gate: false)"); process.exit(0); }
    const { freshness, GATE_CHECKS, gateGrep } = await import("../lib/freshness.js");
    const ci = !!process.env.CI || rest.includes("--ci");
    const ids = cfg.gate?.checks || GATE_CHECKS;
    if (cfg.gate?.browser !== false && ids.length) {
      console.error(`babysitter gate: ${ids.join(", ")} in a browser on ${ci ? "every route" : "the routes this push changes"}`);
      const r = spawnSync(process.execPath, [join(root, "bin/babysitter.mjs"), "e2e", "--profile", "fast", ...(ci ? [] : ["--changed"]), "--grep", gateGrep(ids), ...rest.filter((a) => a !== "--ci")], { cwd: repo, stdio: "inherit", env: { ...process.env, BABYSITTER_ROOT: repo, BABYSITTER_GATE: "1" } });
      if (r.status) { console.error("babysitter gate: the gate's browser checks failed — fix them, or push with --no-verify deliberately"); process.exit(r.status); }
    }
    const f = freshness(repo, cfg);
    if (f.fresh) { console.error(`babysitter gate: runtime results are fresh (${f.why})`); process.exit(0); }
    const mode = cfg.gate?.freshness ?? "warn"; // 6.1.0: warns until the owner switches it to "block"
    console.error(`babysitter gate: runtime results are STALE — ${f.why}.\n  Run: ${f.command}${mode === "block" ? "\n  (gate.freshness: \"warn\" lets the push through with this message)" : "\n  (the push goes through: gate.freshness is \"warn\" — \"block\" makes stale results stop the push)"}`);
    process.exit(mode === "block" ? 1 : 0);
  }
  case "structure": {
    // 6.1.0: the site's structure read from the source (lib/structure.js) — menus, signed-in pages, plans — and the
    // structure rules over it (R2 R3 R4 R5 R9 R10 R12 R13 R17 R18). --json for the model as JSON.
    const repo = process.env.BABYSITTER_ROOT || rest.find((x) => !x.startsWith("-")) || process.cwd();
    const { readFileSync: rf0 } = await import("node:fs");
    let cfg = {};
    try { cfg = JSON.parse(rf0(join(repo, "babysitter.config.json"), "utf8")); } catch { }
    const { buildSite } = await import("../lib/content-site.js");
    const { repoFileList } = await import("../lib/content-lint.js");
    const S = await import("../lib/structure.js");
    const all = repoFileList(repo);
    const site = buildSite(repo, { cfg, files: all });
    const model = S.structureModel(site, { repo, all });
    const found = S.structureFindings(site, { repo, cfg, all });
    if (rest.includes("--json")) { console.log(JSON.stringify({ model, findings: found }, null, 2)); process.exit(found.length ? 1 : 0); }
    console.log(`Pages: ${model.pages.length} (signed in: ${model.signedIn.length}); sells: ${model.sells ? "yes" : "no"}; plans in pricing sources: ${model.plans.length}`);
    for (const [m, items] of Object.entries(model.menus)) if (items.length) console.log(`  ${m}: ${items.slice(0, 12).join(" · ")}${items.length > 12 ? ` (+${items.length - 12})` : ""}`);
    for (const f of found) console.log(`[${f.id}] ${f.what}\n   fix: ${f.fix}\n   at: ${[...new Set(f.report.map((r) => r.where))].slice(0, 6).join("; ")}`);
    console.log(`babysitter structure: ${found.length} problem(s)`);
    process.exit(found.length ? 1 : 0);
  }
  case "content": node("bin/content-lint.mjs", rest); break;
  case "text": node("bin/text-pass.mjs", rest); break;
  case "triage": node("bin/jev-triage.mjs", rest); break;
  case "profile": node("bin/profile.mjs", rest); break;
  case "audit": {
    // audit --diff <base>: the CI gate — only problems this branch adds since it left <base> fail the run
    const i = rest.indexOf("--diff");
    if (i < 0) { node("bin/audit-summary.mjs", rest); break; }
    const base = rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[i + 1] : "origin/main";
    const others = rest.filter((_, j) => j !== i && j !== i + 1);
    const git = (...a) => spawnSync("git", a, { encoding: "utf8" });
    if (git("rev-parse", "--verify", "--quiet", base).status !== 0) {
      console.error(`babysitter audit --diff: "${base}" is not known here. In CI check out with full history (actions/checkout fetch-depth: 0) or fetch the base branch.`);
      process.exit(2);
    }
    const mb = git("merge-base", "HEAD", base);
    const from = mb.status === 0 ? mb.stdout.trim() : base; // what the branch changed, not what the base gained since
    const format = others.includes("--format") ? [] : ["--format", process.env.GITHUB_ACTIONS ? "github" : "text"];
    node("bin/ui-check.mjs", ["--changed", from, ...format, ...others]);
    break;
  }
  case "install-hooks": node("bin/install-hooks.mjs", rest); break;
  case "studio": node("studio/bin/studio.mjs", rest); break;
  case "audit-components": node("bin/ui-audit.mjs", rest); break;
  case "enable-hooks": node("bin/enable-hooks.mjs", rest); break;
  case "fingerprint": node("bin/fingerprint.mjs", rest); break;
  case "restore": {
    const { recover } = await import("../lib/time-travel.js");
    const r = recover(rest.find((x) => !x.startsWith("-")) || process.cwd());
    console.log(!r ? "Nothing to restore." : r.busy ? `A Studio review (pid ${r.busy}) is still running — decide in the panel or stop it.` : `AFTER is back on disk${r.conflicts.length ? `; edits made during the review kept in ${r.conflicts.join(", ")}` : ""}.`);
    break;
  }
  case "propose": {
    const P = await import("../lib/proposals.js");
    const [sub, ...args] = rest;
    const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : null; };
    const repo = opt("repo") || process.cwd();
    try {
      if (sub === "start") { P.start(repo); console.log("Baseline set: the files as they are now are the original. Edit, then `babysitter propose save --title … --for …`."); }
      else if (sub === "save") {
        const p = P.save(repo, { title: opt("title"), for: opt("for") || "", id: opt("id"), requires: (opt("requires") || "").split(",").filter(Boolean), kind: opt("kind"), route: opt("route"), selector: opt("selector"), why: opt("why") });
        console.log(`Proposal "${p.id}" saved (${p.files.length} file(s)); the files are back to the original.`);
      } else if (sub === "list") {
        for (const p of P.list(repo)) console.log(`${p.status.padEnd(9)} ${p.id.padEnd(28)} ${p.title}${p.for ? `  [for /${p.for}/]` : ""}${p.comments?.length ? `\n          ↳ ${p.comments.at(-1).text}` : ""}`);
      } else if (sub === "auto") {
        // code-only fixes (save --kind code) go into the files without asking — but only when every checked page
        // renders pixel-identical with and without them; otherwise nothing is applied and the differences are listed
        const code = P.list(repo).filter((p) => p.kind === "code" && (p.status === "pending" || p.status === "revising"));
        if (!code.length) { console.log("No code-only fixes waiting."); break; }
        const routes = (opt("routes") || "/").split(",").filter(Boolean);
        const widths = (opt("widths") || "1280,390").split(",").map(Number).filter(Boolean);
        const before = P.commitWith(repo, []), after = P.commitWith(repo, code.map((p) => p.id));
        if (after.failed.length) { console.error(`These do not apply: ${after.failed.map((f) => `${f.id} (${f.error})`).join("; ")}`); process.exit(1); }
        console.log(`Checking ${code.length} code-only fix(es) on ${routes.length} page(s) × ${widths.join("/")}px: original vs with the fixes…`);
        const { pixelCheck } = await import("../studio/lib/verify.js");
        const diffs = await pixelCheck({ repo, before: before.sha, after: after.sha, routes, widths, log: (m) => console.log(m) });
        if (diffs.length) {
          console.error(`\n✗ Not applied: the page looks different with these fixes on ${diffs.length} page view(s). A code-only fix must not change what a person sees — make it pixel-identical, or save it as a visual proposal (Studio asks the reviewer).`);
          process.exit(1);
        }
        for (const p of code) { P.approve(repo, p.id); console.log(`✓ applied without asking (pixel-identical): ${p.id} — ${p.title}`); }
      } else if (sub === "edit") {
        const id = args.find((a) => !a.startsWith("--"));
        const p = P.edit(repo, id);
        console.log(`"${p.id}" is on disk now (${p.files.length} file(s)); edit, then \`babysitter propose save --id ${p.id}\`.`);
      } else if (sub === "drop") { P.drop(repo, args.find((a) => !a.startsWith("--"))); }
      else { console.error("usage: babysitter propose start | save --title T --for REGEX [--id X] [--requires a,b] [--kind code] [--route /x --selector css --why text] | edit <id> | auto --routes /,/x [--widths 1280,390] | list | drop <id>"); process.exit(2); }
    } catch (e) { console.error(`babysitter propose: ${e.message}`); process.exit(1); }
    break;
  }
  case "micro-check": node("bin/micro-check.mjs", rest); break;
  case "prepare": node("playwright/prepare.mjs", rest); break;
  case "test-ui": {
    const { statSync } = await import("node:fs");
    const rep = join(process.env.BABYSITTER_ROOT || process.cwd(), ".babysitter/report.json");
    const mtime = () => { try { return statSync(rep).mtimeMs; } catch { return null; } };
    const before = mtime();
    const st = await playwright(rest);
    const fresh = mtime() !== null && mtime() !== before;
    if (!fresh) { console.error(`babysitter test-ui: Playwright stopped before it wrote a report (exit ${st}) — nothing was checked; the error is above.`); process.exit(st || 1); }
    process.exit(st);
    break;
  }
  case "e2e": {
    // 6.4.0: the run's start — the fast budget (lib/fast-budget.js) counts the whole run, prepare included
    const runStart = Date.now();
    const env = { ...process.env, BABYSITTER_ROOT: process.env.BABYSITTER_ROOT || process.cwd(), BABYSITTER_RUN_START: String(runStart) };
    const ROOT = env.BABYSITTER_ROOT;
    const args = [...rest];
    const take = (flag) => { const i = args.indexOf(flag); if (i < 0) return null; const v = args[i + 1]; args.splice(i, v && !v.startsWith("--") ? 2 : 1); return v || true; };
    // boolean flags never take the next argument (`e2e --quick forms.spec` used to drop forms.spec)
    const flag = (f) => { const i = args.indexOf(f); if (i < 0) return false; args.splice(i, 1); return true; };
    const skipPrepare = flag("--skip-prepare");
    const only = take("--only");
    const expressFlag = flag("--express");
    const classicFlag = flag("--classic");
    const fullMatrix = flag("--full-matrix");
    const fullFlag = flag("--full");
    const serverFlag = take("--server");
    const noCache = flag("--no-cache");
    // 6.1.1: a production target (not this machine) is signed out and read-only; --allow-signin-remote lets the roles
    // sign in there (still read-only)
    if (flag("--allow-signin-remote")) env.BABYSITTER_ALLOW_SIGNIN_REMOTE = "1";
    let changedFlag = flag("--changed");
    // 6.2.0 run profiles (lib/run-profile.js): fast (default) — read-only checks on every route, interactive ones on one
    // route per page frame + the routes the change reaches; full (--full / --profile full / nightly CI) — everything
    const profileFlag = take("--profile");
    // 6.2.0 tabs mode (lib/tabs.js, off by default): n pages at once in one browser of one worker
    const tabsFlag = take("--tabs");
    const groupFlag = take("--fast-group");
    if (groupFlag && groupFlag !== true) { if (!["frame", "template"].includes(groupFlag)) { console.error("babysitter e2e: --fast-group frame | template"); process.exit(2); } env.BABYSITTER_FAST_GROUP = groupFlag; }
    const affectedFlag = take("--affected");
    // 6.4.0: the fast profile's whole-run budget in minutes (run.fastBudget, default 20; 0 = none)
    const budgetFlag = take("--fast-budget");
    const since = take("--since");
    // 6.0.0 timing: every phase of the run, written to .babysitter/timing.json and shown in the summary
    const phases = [];
    const phase = async (name, fn) => { const t = Date.now(); try { return await fn(); } finally { phases.push({ name, ms: Date.now() - t }); } };
    if (flag("--quick")) env.BABYSITTER_PROFILE = "quick";
    const noJev = flag("--no-jev");
    const noText = flag("--no-text");
    const fast = flag("--fast");
    if (fast) env.BABYSITTER_FAST = "1";
    const noExpress = flag("--no-express");
    const lastFailed = args.includes("--last-failed");
    const { readFileSync: rf, writeFileSync: wf, mkdirSync: md } = await import("node:fs");
    const modeFile = join(ROOT, ".babysitter/run-mode.json");
    let lastMode = {};
    try { lastMode = JSON.parse(rf(modeFile, "utf8")); } catch { }
    // 6.0.0 engines (lib/engine.js): page (default — one load per route × viewport × role for every suite), express
    // (5.x --express: one load per route per suite file), classic (--classic / --no-express: a fresh page per check)
    let eng = classicFlag || noExpress ? "classic" : expressFlag ? "express" : "page";
    // --last-failed re-runs the failures of the last run in the engine that found them (a page test's checks do not
    // exist as tests of their own in another engine)
    const lastEng = lastMode.engine || (lastMode.express ? "express" : lastMode.at ? "classic" : null);
    if (lastFailed && lastEng && lastEng !== eng && !classicFlag && !expressFlag) { eng = lastEng; console.error(`babysitter e2e: the last run used the ${eng} engine — --last-failed re-runs its failed checks there.`); }
    env.BABYSITTER_ENGINE = eng;
    let express = eng !== "classic";
    if (eng === "classic") delete env.BABYSITTER_EXPRESS;
    if (fullMatrix) env.BABYSITTER_FULL_MATRIX = "1";
    // 6.0.0: a local run checks what the change reaches (--changed); a full run is explicit (--full), and the default
    // in CI. ROUTES=… / --last-failed / --since pick their own routes.
    const { loadConfig: lcE } = await import("../playwright/project.js");
    process.env.BABYSITTER_ROOT = ROOT;
    const cfgE = lcE();
    // 6.2.0: the profile — fast unless --full / --profile full / a nightly or deployment run in CI / run.profile
    const { chooseProfile } = await import("../lib/run-profile.js");
    let prof;
    try { prof = chooseProfile({ flag: profileFlag === true ? "" : profileFlag, full: fullFlag, cfg: cfgE, env }); }
    catch (e) { console.error(`babysitter e2e: ${e.message}`); process.exit(2); }
    if (prof.profile === "fast" && eng !== "page") prof = { profile: "full", why: `the ${eng} engine has no fast profile (it is the page engine's)` };
    if (lastFailed) prof = { profile: "full", why: "--last-failed re-runs the failed checks themselves" };
    env.BABYSITTER_RUN_PROFILE = prof.profile;
    // 6.0.0–6.1.1 restricted a local run to the routes a change reaches; 6.2.0's fast profile checks every route
    // (read-only) instead and gives the reached routes the interactive set. changedByDefault: true keeps the old way.
    const changedDefault = !changedFlag && !since && !fullFlag && !lastFailed && !process.env.CI && !process.env.ROUTES && cfgE.changedByDefault === true;
    if (changedDefault) { changedFlag = true; console.error("babysitter e2e: local run — only the routes your change reaches (--changed, changedByDefault). `e2e --full` checks every route."); }
    // the app: a production build by default (lib/server.js); BASE_URL / baseURL as given when set
    const { serverMode, startServer } = await import("../lib/server.js");
    const smode = serverMode({ flag: serverFlag === true ? null : serverFlag, cfg: cfgE, env, changed: changedFlag || !!since });
    let server = null;
    if (smode !== "url") {
      try { server = await phase(`server (${smode})`, () => startServer(ROOT, { mode: smode, cfg: cfgE, env })); }
      catch (e) { console.error(`babysitter e2e: ${e.message}`); process.exit(2); }
      env.BASE_URL = server.url;
      console.error(`babysitter e2e: checking ${server.note}`);
    }
    const quit = async (code) => { if (server) await server.stop(); process.exit(code); };
    // 6.1.1: the target decides what the run may do there (lib/target.js); the banner says it before anything opens
    {
      const { targetOf, targetBanner } = await import("../lib/target.js");
      const tgt = targetOf(env, cfgE);
      if (tgt.readOnly) console.error(targetBanner(tgt));
      try { (await import("node:fs")).rmSync(join(ROOT, ".babysitter/readonly-blocked.log"), { force: true }); } catch { }
    }
    {
      const { parseTabsFlag, tabsOf, GUARD } = await import("../lib/tabs.js");
      let n;
      try { n = parseTabsFlag(tabsFlag); } catch (e) { console.error(`babysitter e2e: ${e.message}`); await quit(2); }
      if (n !== null) env.BABYSITTER_TABS = String(n);
      const tabs = eng === "page" ? tabsOf(env, cfgE) : 1;
      if (tabs > 1) {
        env.BABYSITTER_TABS = String(tabs);
        // tabs replace workers: one browser
        if (!env.WORKERS && !args.some((a) => /^(--workers|-j)(=|$)/.test(a))) env.WORKERS = "1";
        try { (await import("node:fs")).rmSync(join(ROOT, ".babysitter/tabs.log"), { force: true }); } catch { }
        console.error(`babysitter e2e: tabs ${tabs} — up to ${tabs} pages at once in one browser (a context each; read-only work in parallel, acting checks one page at a time, in front). More RAM than one tab; drops to 1 when free memory < ${GUARD.minFree} % or swap > ${GUARD.maxSwap} % (.babysitter/tabs.log).`);
      } else delete env.BABYSITTER_TABS;
    }
    // 6.1.1: browsers: what free memory allows now (lib/workers.js), decided once here so every process agrees
    if (!env.WORKERS && !args.some((a) => /^(--workers|-j)(=|$)/.test(a))) {
      const { workerPlan } = await import("../lib/workers.js");
      const wp = workerPlan();
      env.WORKERS = String(wp.workers);
      console.error(`babysitter e2e: ${wp.workers} browser worker(s) — ${wp.why} (WORKERS / --workers overrides)`);
    }
    if (express) {
      env.BABYSITTER_EXPRESS = "1";
      if (noCache) env.BABYSITTER_EXPRESS_CACHE = "0";
      if (lastFailed) env.BABYSITTER_EXPRESS_ONLY = join(ROOT, ".babysitter/express-failed.json");
      // -g / --grep picks checks, not page tests: the page tests run and keep only the checks that match
      const { CONTAINER_TITLE } = await import("../lib/express-title.js");
      const esc = CONTAINER_TITLE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      for (let i = 0; i < args.length; i++) {
        const m = args[i].match(/^(-g|--grep|-gv|--grep-invert)(?:=(.*))?$/);
        if (!m) continue;
        const inline = m[2] !== undefined;
        const val = inline ? m[2] : args[i + 1];
        if (val === undefined) continue;
        const invert = m[1] === "-gv" || m[1] === "--grep-invert";
        if (invert) env.BABYSITTER_EXPRESS_GREP_INVERT = val;
        else {
          env.BABYSITTER_EXPRESS_GREP = val;
          const rm = val.match(/^\/(.*)\/([gi]*)$/);
          const next = rm ? `/(?:${rm[1]})|${esc}/${rm[2]}` : `(?:${val})|${esc}`;
          if (inline) args[i] = `${m[1]}=${next}`; else args[i + 1] = next;
        }
        if (!inline) i++;
      }
      console.error(eng === "page"
        ? `babysitter e2e: one page load serves every check of a route × viewport × role, every suite${noCache ? " (result cache off)" : " (result cache on: --no-cache to measure everything again)"}; --classic opens a fresh page per check.`
        : `babysitter e2e --express: one page load serves every check of a route per suite${noCache ? " (result cache off)" : " (result cache on: --no-cache to measure everything again)"}.`);
    }
    const { wiringBanner } = await import("../lib/wiring.js");
    const banner = wiringBanner(ROOT, { context: "e2e" });
    if (banner) console.error(banner);
    // everything runs by default; --only is a partial run and says so, loudly, before and after
    // ui = every spec next to the tool's that is not a suite of its own (babysitter, run, and the checks other areas
    // add: layout, forms …) — a new spec file is never silently left out of --only ui
    const { readdirSync } = await import("node:fs");
    const OWN = ["acceptance", "content"];
    const uiSpecs = readdirSync(join(root, "playwright")).filter((f) => /\.spec\.(t|j)s$/.test(f) && !OWN.some((o) => f.startsWith(`${o}.`))).map((f) => f.replace(/\.(t|j)s$/, ""));
    const SUITES = { ui: uiSpecs, acceptance: ["acceptance.spec"], content: ["content.spec"] };
    // 6.1.1: Babysitter never runs the product's own specs (they read .env, seed databases, submit forms)
    if (only === "product") { console.error("babysitter e2e: --only product is gone (6.1.1) — Babysitter runs only its own checks, never the product's e2e specs. Run those with the product's own runner (npx playwright test e2e/)."); await quit(2); }
    if (only && !SUITES[only]) { console.error(`babysitter e2e: --only ui | acceptance | content (got "${only}")`); await quit(2); }
    // the specs know which suites share the run (B1 defers to content's CT1 unless content is left out)
    if (only) env.BABYSITTER_ONLY = only;
    if (only) {
      const skippedNames = { ui: `UI checks + states/languages/scroll (${uiSpecs.join(", ")})`, acceptance: "business acceptance (acceptance.spec: B1 copy leaks, B2–B4 money, H1/H2 hover and cursor, N1/N4/N6, F0–F5 footer, P1–P3 policies, D1–D3, C1/C2 cookies, M1 currency, A1–A9 sign-in)", content: "copy (content.spec: CT1–CT22 unfinished copy, test data, raw errors, punctuation, dates, plurals, email MX + mailto, translations, legal names, © line, one name per concept, conflicting policy facts, link / action label drift, named pages that do not exist)" };
      const off = Object.keys(SUITES).filter((k) => k !== only);
      console.error(`${"!".repeat(64)}\n!! PARTIAL RUN (--only ${only}). NOT RUN:\n${off.map((k) => `!!   ✗ ${skippedNames[k]}`).join("\n")}\n!! Defects those suites catch will not be found. Drop --only for a full check.\n${"!".repeat(64)}`);
    }
    if (!skipPrepare && !lastFailed) {
      const st = await phase("prepare (sign-in + crawl)", () => forward(process.execPath, [join(root, "playwright/prepare.mjs")], { stdio: "inherit", env }));
      if (st !== 0) { console.error("babysitter e2e: prepare failed (set BASE_URL or baseURL in babysitter.config.json; LOGIN_EMAIL / LOGIN_PASSWORD for signed-in pages). --skip-prepare to run on the last crawl."); await quit(st ?? 1); }
    }
    // --changed / --since: the routes the change reaches (after prepare: the crawl is fresh)
    let selection = null;
    if (changedFlag || since) {
      const { affectedRoutes, explainSelection, defaultBase } = await import("../lib/affected-routes.js");
      const { loadConfig: lc, loadRoutes: lr } = await import("../playwright/project.js");
      process.env.BABYSITTER_ROOT = ROOT;
      const cfg0 = lc();
      const base = since && since !== true ? since : defaultBase(ROOT);
      const res = affectedRoutes(ROOT, { base, routes: lr(cfg0), ignore: cfg0.changed?.ignore || [] });
      console.error(explainSelection(res));
      selection = { all: res.all, routes: res.routes.map((r) => r.key), of: res.of, since: base };
      if (!res.all) {
        md(join(ROOT, ".babysitter"), { recursive: true });
        const f = join(ROOT, ".babysitter/selected-routes.json");
        wf(f, JSON.stringify({ at: new Date().toISOString(), base, routes: selection.routes, why: res.routes }, null, 2));
        env.BABYSITTER_SELECTED = f;
        if (!res.routes.length) {
          console.log(`\nNothing to check: the change reaches no page (the findings of the last run stand). ${changedDefault ? "`e2e --full`" : "Run without --changed"} for a full check.`);
          await quit(0);
        }
      }
    }
    // 6.2.0 fast profile: the routes the change reaches get every interactive check (lib/affected-routes.js: the diff
    // since the last full run, else since the branch left main); --affected /a,/b | none | all says it outright
    let affectedInfo = null;
    if (prof.profile === "fast") {
      const { loadConfig: lcA, loadRoutes: lrA } = await import("../playwright/project.js");
      const { routeKey } = await import("../lib/route-selection.js");
      const { lastFull } = await import("../lib/run-profile.js");
      process.env.BABYSITTER_ROOT = ROOT;
      const cfgA = lcA();
      const routesA = lrA(cfgA);
      let res;
      if (affectedFlag && affectedFlag !== true) {
        const v = String(affectedFlag).trim();
        if (v === "all") res = { all: true, routes: routesA.map((r) => ({ key: routeKey(r), path: r.path })), why: "--affected all" };
        else if (v === "none") res = { all: false, routes: [], why: "--affected none" };
        else {
          const want = v.split(",").map((x) => x.trim()).filter(Boolean);
          res = { all: false, routes: routesA.filter((r) => want.includes(r.path) || want.includes(routeKey(r))).map((r) => ({ key: routeKey(r), path: r.path })), why: `--affected ${v}` };
        }
      } else {
        const { affectedRoutes, defaultBase } = await import("../lib/affected-routes.js");
        const lf = lastFull(lastMode);
        const known = (h) => { if (!h) return false; try { execFileSync("git", ["cat-file", "-e", `${h}^{commit}`], { cwd: ROOT, stdio: "ignore" }); return true; } catch { return false; } };
        const base = since && since !== true ? since : known(lf?.head) ? lf.head : defaultBase(ROOT);
        const r = affectedRoutes(ROOT, { base, routes: routesA, ignore: cfgA.changed?.ignore || [] });
        res = { all: r.all, routes: r.routes.map((x) => ({ key: x.key, path: x.path })), why: `the change since ${base ? (base === lf?.head ? `the last full run (${String(base).slice(0, 8)})` : String(base).slice(0, 12)) : "HEAD (no base found)"}` };
      }
      md(join(ROOT, ".babysitter"), { recursive: true });
      const fa = join(ROOT, ".babysitter/affected-routes.json");
      wf(fa, JSON.stringify({ at: new Date().toISOString(), all: !!res.all, routes: res.routes.map((x) => x.key), why: res.why }, null, 2));
      env.BABYSITTER_AFFECTED = fa;
      affectedInfo = { all: !!res.all, routes: res.routes.map((x) => x.key), why: res.why };
      const list = res.all ? "every route (the change reaches them all)" : res.routes.length ? res.routes.map((x) => x.path).join(", ") : "none";
      console.error(`babysitter e2e: profile fast (${prof.why}) — read-only checks on every route × viewport × role; interactive checks on one route per page ${env.BABYSITTER_FAST_GROUP === "frame" || (!env.BABYSITTER_FAST_GROUP && cfgA.run?.fastGroup === "frame") ? "frame" : "template"}, and on every route the change reaches: ${list} [${res.why}]. --full runs every check on every route.`);
    } else console.error(`babysitter e2e: profile full (${prof.why}) — every check on every route.`);
    // 5.7.0: the text pass first — every route read once per locale × role; content.spec then skips what it covered.
    // On when Jev is (a token, jev.enabled, no --no-jev) or with --fast; --no-text keeps the old content.spec run.
    let textPass = null;
    const textFile = join(ROOT, ".babysitter/text-pass.json");
    if (!noText && !lastFailed && (!only || only === "content")) {
      const { loadConfig: lc2 } = await import("../playwright/project.js");
      process.env.BABYSITTER_ROOT = ROOT;
      const cfgT = lc2();
      const { jevProvider } = await import("../lib/jev/client.js");
      const { jevConfig } = await import("../lib/jev/text-pass.js");
      const jcT = jevConfig(cfgT);
      const jevOn = !noJev && jcT.enabled && jevProvider({ ...env }, cfgT).ok;
      if (jevOn || fast) {
        const before = (() => { try { return statSync0(textFile).mtimeMs; } catch { return 0; } })();
        console.error(`babysitter e2e: text pass — every route read once${jevOn ? ", Jev reads the copy" : " (Jev off: no token — copy checked by rules only)"}…`);
        // 5.7.1: --changed reads only the selected routes; the rest of the site's copy comes from the last read
        const tenv = env.BABYSITTER_SELECTED ? { ...env, BABYSITTER_TEXT_ONLY: env.BABYSITTER_SELECTED } : env;
        await phase("text pass", () => forward(process.execPath, [join(root, "bin/text-pass.mjs"), "--no-merge", ...(jevOn ? [] : ["--no-jev"])], { stdio: "inherit", env: tenv }));
        const after = (() => { try { return statSync0(textFile).mtimeMs; } catch { return 0; } })();
        if (after > before) { textPass = textFile; env.BABYSITTER_TEXT_PASS = textFile; }
        else console.error("babysitter e2e: the text pass did not finish — content.spec runs its copy checks as before.");
      } else console.error(noJev ? "babysitter e2e: Jev off (--no-jev) — copy checked by rules only (content.spec)." : "babysitter e2e: Jev off: no token — copy checked by rules only (content.spec). --fast reads the copy once without Jev.");
    }
    // the viewport plan (6.0.0 default of the page engine; --fast): 390 + 1440 for every route, 768 once per page
    // template (after the text pass: it knows which roles see the same page). --full-matrix: every route at 5 widths.
    const planOn = fast || (eng === "page" && !fullMatrix);
    if (planOn) {
      const { buildFastPlan, describeFastPlan, withAffectedMid } = await import("../lib/fast-plan.js");
      const { loadConfig: lc3, loadRoutes: lr3 } = await import("../playwright/project.js");
      const { pageFamilies } = await import("../lib/page-templates.js");
      process.env.BABYSITTER_ROOT = ROOT;
      let tp = [];
      try { tp = JSON.parse(rf(join(ROOT, ".babysitter/text-pages.json"), "utf8")).pages || []; } catch { }
      let families = null;
      try { families = pageFamilies(ROOT); } catch { families = null; }
      const plan = buildFastPlan(lr3(lc3()), textPass ? tp : [], { families });
      // 6.4.0 fast profile: 768 also on every route the change reaches (a changed page is checked at every width)
      if (prof.profile === "fast" && affectedInfo) withAffectedMid(plan, affectedInfo);
      md(join(ROOT, ".babysitter"), { recursive: true });
      wf(join(ROOT, ".babysitter/fast-plan.json"), JSON.stringify(plan, null, 2));
      env.BABYSITTER_FAST_PLAN = join(ROOT, ".babysitter/fast-plan.json");
      if (!fast) env.BABYSITTER_VIEWPORT_PLAN = "1";
      console.error(`babysitter e2e${fast ? " --fast" : ""}: viewports 390 + 1440, ${describeFastPlan(plan)}; ${Object.keys(plan.drop).length} role duplicate(s) checked once — every check not run is listed as by design scope (--full-matrix: every route at 360/390/768/1280/1440).`);
    }
    // 6.4.0 fast budget (lib/fast-budget.js): plan the interactive cells from the last run's costs; the page tests ask it
    // before each one (playwright/budget.js). The full profile has no budget.
    let budgetInfo = null;
    const budgetFile = join(ROOT, ".babysitter/fast-budget.json"), ledgerFile = join(ROOT, ".babysitter/fast-budget-ledger.jsonl");
    if (prof.profile === "fast" && eng === "page" && !lastFailed) {
      const B = await import("../lib/fast-budget.js");
      const { loadConfig: lc4, loadRoutes: lr4, viewports: vp4 } = await import("../playwright/project.js");
      const { routeKey: rk4 } = await import("../lib/route-selection.js");
      process.env.BABYSITTER_ROOT = ROOT;
      const cfg4 = lc4();
      let bms;
      try { bms = B.budgetMs({ flag: budgetFlag, cfg: cfg4, env }); } catch (e) { console.error(`babysitter e2e: ${e.message}`); await quit(2); }
      try { (await import("node:fs")).rmSync(ledgerFile, { force: true }); } catch { }
      if (bms > 0) {
        const prev = B.previousRun(join(ROOT, ".babysitter"));
        const carry = B.carryOf(budgetFile);
        let fplan = null;
        try { fplan = JSON.parse(rf(join(ROOT, ".babysitter/fast-plan.json"), "utf8")); } catch { }
        const routesAll = lr4(cfg4).map(rk4).filter((k) => !fplan?.drop?.[k]);
        const vpNames = vp4(cfg4, env).map((v) => v.name);
        // 6.4.2: the last run's viewports when it had them all; else (no timing here, or a new width) the run's own
        const prevProjects = prev ? [...new Set(prev.pages.map((p) => p.project))].filter((p) => vpNames.includes(p)) : [];
        const own = !!prev && prevProjects.length > 0;
        const projects = own ? prevProjects : vpNames;
        const grp = env.BABYSITTER_FAST_GROUP || cfg4.run?.fastGroup || "template";
        const reps = grp === "template" && fplan?.templates?.length ? fplan.templates.map((t) => t.sample) : own ? [...new Set((prev?.cells || []).filter((c) => c.status !== "skipped").map((c) => c.route))] : (fplan?.midRoutes || routesAll);
        const siteCells = own ? B.siteTimes(join(ROOT, ".babysitter")) : [];
        // 6.4.2: the cost model — for the checks the last run never measured, and the whole plan when there is no last
        // run here (the machine's history, then the built-in table; lib/cost-model.js)
        const { costModel } = await import("../lib/cost-model.js");
        let model = null;
        try { model = costModel(); } catch { model = null; }
        const startMs = Number(env.BABYSITTER_RUN_START) || runStart;
        const plan = projects.length && (own || model) ? B.planBudget({ budgetMs: bms, prev: own ? prev : null, projects, reps, affected: affectedInfo?.all ? "all" : affectedInfo?.routes || [], midProject: fplan?.mid || null, midRoutes: fplan?.midRoutes || null, routes: routesAll, carry, values: B.toolValues(root), siteCells, model, elapsedMs: Date.now() - startMs }) : null;
        if (plan) {
          wf(budgetFile, JSON.stringify(plan, null, 2));
          env.BABYSITTER_FAST_BUDGET = budgetFile;
          env.BABYSITTER_FAST_BUDGET_LEDGER = ledgerFile;
          const m = (ms) => `${(ms / 60_000).toFixed(1)} min`;
          budgetInfo = { budgetMs: bms, plan };
          console.error(`babysitter e2e: fast budget ${m(bms)} (run.fastBudget; --fast-budget <min>, 0 = none) — ${plan.own ? "the last run's numbers" : `no timing of an earlier run here: ${plan.source}`} leave ${m(plan.availableMs)} for the checks that act on pages after ${m(plan.fixedMs)} of read-only and site-wide work; ${plan.cells.filter((c) => c.run).length} of ${plan.cells.length} interactive check × route × viewport planned${carry.length ? `, ${carry.length} carried over from the last run first` : ""}; the run re-plans as it goes and lists what it leaves out. --full runs every check.`);
        } else console.error(`babysitter e2e: fast budget ${Math.round(bms / 60_000)} min — no viewport to plan for, so this run is not budgeted.`);
      }
    }
    // a --reporter on the command line replaces the config's reporters: keep the JSON report the summary, findings.json,
    // fix-plan and the Stop hook read (a live run with --reporter=line once left nothing to summarise)
    for (let i = 0; i < args.length; i++) {
      const m = args[i].match(/^--reporter(?:=(.*))?$/);
      if (!m) continue;
      const val = m[1] ?? args[i + 1];
      // 6.3.0: and the findings reporter (the exit code and --last-failed of page tests whose checks failed)
      const fr = join(root, "playwright/findings-reporter.js");
      const add = [...(/(^|,)json(,|$)/.test(val || "") ? [] : ["json"]), ...(String(val || "").includes("findings-reporter") ? [] : [fr])].join(",");
      if (val && add) { if (m[1] !== undefined) args[i] = `--reporter=${val},${add}`; else args[i + 1] = `${val},${add}`; }
      env.PLAYWRIGHT_JSON_OUTPUT_NAME = join(ROOT, ".babysitter/report.json");
    }
    // 6.0.0 page engine: a spec file named on the command line (`e2e forms.spec`) means that suite — its per-route
    // checks run inside the page tests (page.spec.js, only that suite's) and its site-wide tests in its own file
    if (eng === "page") {
      const named = args.filter((a) => /^[\w-]+\.spec(\.js)?$/.test(a)).map((a) => a.replace(/\.spec(\.js)?$/, "")).filter((n) => existsSync(join(root, "playwright/suites", `${n}.js`)));
      if (named.length) { env.BABYSITTER_PAGE_SUITES = named.join(","); args.push("page.spec", "snapshots.setup"); }
      // the site-wide tests run as a teardown project, which Playwright runs in full: their filters go by env
      const siteFiles = named.length ? named : only ? SUITES[only].map((x) => x.replace(/\.spec$/, "")) : null;
      if (siteFiles) env.BABYSITTER_SITE_FILES = siteFiles.join(",");
      if (env.BABYSITTER_EXPRESS_GREP) env.BABYSITTER_SITE_GREP = env.BABYSITTER_EXPRESS_GREP;
      if (env.BABYSITTER_EXPRESS_GREP_INVERT) env.BABYSITTER_SITE_GREP_INVERT = env.BABYSITTER_EXPRESS_GREP_INVERT;
      if (lastFailed) {
        // only the site-wide tests that failed last time (by their exact title), none when none did
        try {
          const { results } = await import("../lib/run-summary.js");
          const prev = results(JSON.parse(rf(join(ROOT, ".babysitter/report.json"), "utf8")));
          const titles = [...new Set(prev.filter((r) => !r.express && r.title !== "snapshot store: a fresh one for this run" && /(failed|timedOut|interrupted)/.test(r.status) && /site-wide|cookie settings|signed in/.test(r.path.slice(1, -1).join(" "))).map((r) => r.title))];
          if (titles.length) env.BABYSITTER_SITE_GREP = `/^.*(?:${titles.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$/`;
          else env.BABYSITTER_SITE_FILES = "none";
        } catch { }
      }
    }
    if (only) args.unshift(...SUITES[only], ...(eng === "page" ? ["page.spec", "snapshots.setup"] : []));
    // a run that crashed before Playwright wrote its report (a config that does not load, a missing browser) is a
    // failure, loudly — never a quiet summary of nothing, or of the previous run's report
    const reportFile = env.PLAYWRIGHT_JSON_OUTPUT_NAME || join(ROOT, ".babysitter/report.json");
    const { statSync } = await import("node:fs");
    const mtime = () => { try { return statSync(reportFile).mtimeMs; } catch { return null; } };
    const before = mtime();
    const t0 = Date.now();
    // 6.1.0: the code this run checks (the freshness gate compares it with the code at push time)
    const startedAt = new Date().toISOString();
    const checkedTree = await (async () => { try { const { treeState } = await import("../lib/freshness.js"); return treeState(ROOT); } catch { return {}; } })();
    let status = await phase("checks (Playwright)", () => playwright(args, env));
    if (server) await phase("server stop", () => server.stop());
    const fresh = mtime() !== null && mtime() !== before;
    try { md(join(ROOT, ".babysitter"), { recursive: true }); const subset = process.env.BABYSITTER_GATE === "1" || !!env.BABYSITTER_EXPRESS_GREP || args.some((a) => /^(-g|--grep)(=|$)/.test(a));
      const everyRoute = !changedFlag && !since && !lastFailed && !only && !process.env.ROUTES;
      const { lastFull: lastFullOf } = await import("../lib/run-profile.js");
      // 6.2.0: full = every check on every route (profile full); a fast run carries the last full run forward for the
      // freshness gate's gate.fullEvery
      const isFull = everyRoute && prof.profile === "full";
      wf(modeFile, JSON.stringify(subset && lastMode?.head ? { ...lastMode, gate: { at: startedAt, status, ...checkedTree } } : { express: eng === "express", engine: eng, at: startedAt, ms: Date.now() - t0, ...checkedTree, profile: prof.profile, full: isFull, everyRoute, ...(affectedInfo ? { affected: affectedInfo } : {}), lastFull: isFull ? { at: startedAt, head: checkedTree.head || null } : lastFullOf(lastMode) })); } catch { }
    if (!fresh) {
      console.error(`\n${"✗".repeat(3)} babysitter e2e: Playwright stopped before it wrote a report (exit ${status}) — nothing was checked.\n    The error is printed above. Common causes: a browser that is not installed (npx playwright install chrome), a\n    BASE_URL that does not answer, a Node version the installed @playwright/test does not support.`);
      if (banner) console.error(banner);
      await quit(status || 1);
    }
    // 6.4.0: what the fast budget left out (the next fast run starts with it)
    let budgetDone = null;
    if (budgetInfo) { try { const B = await import("../lib/fast-budget.js"); budgetDone = B.finishBudget(budgetFile, ledgerFile); if (budgetDone) budgetDone.wallMs = Date.now() - runStart; } catch { } }
    // the summary: what ran, what did not, failures by page, and the command that re-checks only the failures
    try {
      const { summarize } = await import("../lib/run-summary.js");
      const { loadConfig, viewports } = await import("../playwright/project.js");
      process.env.BABYSITTER_ROOT = ROOT;
      const cfg = loadConfig();
      const vps = viewports(cfg, env).map((v) => v.name);
      const full = viewports(cfg, { ...env, BABYSITTER_PROFILE: "", VIEWPORTS: "", BABYSITTER_FAST: "", BABYSITTER_FULL_MATRIX: "1" }).map((v) => v.name);
      const byDesign = planOn ? full.filter((v) => !vps.includes(v)) : [];
      const RUN = existsSync(join(ROOT, "node_modules/claudes-babysitter/bin/babysitter.mjs")) ? "npx --no babysitter" : `node ${relative(ROOT, join(root, "bin/babysitter.mjs")) || join(root, "bin/babysitter.mjs")}`;
      const sum = summarize({ root: ROOT, only, args, cfg, configured: { viewports: planOn ? vps : full }, byDesign: byDesign.length ? [`viewports ${byDesign.join(", ")} (${fast ? "--fast" : "viewport plan"}: 390 + 1440 for every route, 768 on a sample; --full-matrix runs every width)`] : [], lastFailed, selection, textPass, phases, engine: eng, profile: prof.profile, budget: budgetDone, rerun: `${RUN} e2e --skip-prepare --last-failed${only ? ` --only ${only}` : ""}${env.BABYSITTER_PROFILE === "quick" ? " --quick" : ""}${eng === "express" ? " --express" : eng === "classic" ? " --classic" : ""}` });
      console.log(`\n${sum.text}`);
      // 6.4.2: this Mac's history of what each check costs (the fast budget of a project with no timing plans from it);
      // a run in the OS temp folder (the tool's own tests) is not written
      try {
        const H = await import("../lib/cost-model.js");
        if (eng === "page" && !lastFailed && !H.isScratchRoot(ROOT)) H.updateHistory(sum.timing, { file: H.historyFile(env) });
      } catch { }
      if (sum.textBlocking && !status) status = 1;
      // 6.3.0: a page test with failed checks passes at the Playwright level (no worker restart); the findings reporter
      // fails the Playwright run for them, and this makes sure: a failed check is a non-zero exit
      if (!status && sum.counts?.failed) status = 1;
      // Jev triage of every finding of the run (ordering only), when Jev is on
      if (textPass && !noJev) await forward(process.execPath, [join(root, "bin/jev-triage.mjs"), "--quiet"], { stdio: "inherit", env });
      if (!status && sum.rolesNotChecked?.length) status = 1;
      // 5.7.0: a login / role / test account babysitter.config.json declares, missing at run time: partial, and fails
      if (!status && sum.setupRequired?.length) status = 1;
      if (vps.length < full.length && !planOn) console.log(`(--quick / VIEWPORTS: ${vps.join(", ")} of ${full.join(", ")})`);
    } catch (e) { console.error(`babysitter e2e: summary failed: ${e.message}`); }
    if (banner) console.error(banner);
    process.exit(status);
    break;
  }
  case "fix-plan": node("bin/fix-plan.mjs", rest); break;
  case "after-merge": node("bin/after-merge.mjs", rest); break;
  case "misses": node("bin/misses.mjs", rest); break;
  default:
    console.log("usage: babysitter <init|update|check|version-check|doctor|structure|gate|audit|content|prepare|test-ui|e2e|fix-plan|after-merge|misses> [...]\n  e2e [--skip-prepare] [--quick] [--only ui|acceptance|content] [--last-failed] [--full | --changed | --since <ref>] [--full-matrix] [--server build|dev|url] [--allow-signin-remote] [--classic | --express] [--no-cache] [--fast-budget <min>]\n  init [repo] [--new|--existing] [--link|--vendor] [--ci] [--url URL] [--dev-url URL] [--dry-run] [--no-install] [--yes] [--force]");
    process.exit(cmd ? 2 : 0);
}
