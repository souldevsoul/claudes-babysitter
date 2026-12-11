#!/usr/bin/env node
// 6.1.0 — the pre-push gate (installed by `babysitter install-hooks`): `babysitter gate` — the gate's browser checks
// (gate.checks: M1, A5, 2.25, CT10, B4) on the routes the change reaches, then the freshness of the runtime results.
// Exit 1 blocks the push. `gate: false` in babysitter.config.json turns it off; git push --no-verify bypasses it.
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repo = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).stdout.trim() || process.cwd();
const r = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "babysitter.mjs"), "gate"], { cwd: repo, stdio: "inherit", env: { ...process.env, BABYSITTER_ROOT: repo } });
process.exit(r.status ?? 1);
