// 6.1.1: how many browsers a run starts — what the machine's memory allows now, not what it has in total.
//   local: min(cores − 2, floor(available RAM / 1.2 GB), 3), and 1 while swap is 75 % used or more
//   CI:    min(cores − 2, floor(total RAM / 4 GB), 4) (a runner has nothing else to keep alive)
// "Available" is free + inactive + speculative + purgeable pages on macOS (vm_stat), MemAvailable on Linux, else
// os.freemem(). WORKERS overrides. One Chrome at 1440 px costs ~0.7–1.2 GB with its renderer processes.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { availableParallelism, freemem, platform, totalmem } from "node:os";

const GB = 1024 ** 3;

/** Bytes of memory a new process can get without swapping (best effort). */
export function availableMemory() {
  try {
    if (platform() === "darwin") {
      const out = execFileSync("vm_stat", { encoding: "utf8", timeout: 2000 });
      const size = Number(out.match(/page size of (\d+) bytes/)?.[1] || 4096);
      const pages = (k) => Number(out.match(new RegExp(`${k}:\\s+(\\d+)`))?.[1] || 0);
      return (pages("Pages free") + pages("Pages inactive") + pages("Pages speculative") + pages("Pages purgeable")) * size;
    }
    if (platform() === "linux") {
      const kb = Number(readFileSync("/proc/meminfo", "utf8").match(/MemAvailable:\s+(\d+)/)?.[1]);
      if (kb) return kb * 1024;
    }
  } catch { }
  return freemem();
}

/** Share of swap in use (0–1), or null when unknown / no swap. */
export function swapUsed() {
  try {
    if (platform() === "darwin") {
      const s = execFileSync("sysctl", ["-n", "vm.swapusage"], { encoding: "utf8", timeout: 2000 });
      const total = Number(s.match(/total = ([\d.]+)M/)?.[1]), used = Number(s.match(/used = ([\d.]+)M/)?.[1]);
      return total > 0 ? used / total : null;
    }
    if (platform() === "linux") {
      const m = readFileSync("/proc/meminfo", "utf8");
      const total = Number(m.match(/SwapTotal:\s+(\d+)/)?.[1]), free = Number(m.match(/SwapFree:\s+(\d+)/)?.[1]);
      return total > 0 ? (total - free) / total : null;
    }
  } catch { }
  return null;
}

/**
 * The default worker count and why.
 * @param {{ ci?: boolean, cores?: number, available?: number, total?: number, swap?: number | null }} [o] (measured when left out)
 * @returns {{ workers: number, why: string }}
 */
export function workerPlan(o = {}) {
  const ci = o.ci ?? !!process.env.CI;
  const cores = o.cores ?? availableParallelism();
  if (ci) {
    const total = o.total ?? totalmem();
    const w = Math.max(1, Math.min(4, cores - 2, Math.floor(total / (4 * GB))));
    return { workers: w, why: `CI: min(cores − 2 = ${cores - 2}, total RAM / 4 GB = ${Math.floor(total / (4 * GB))}, 4)` };
  }
  const swap = o.swap !== undefined ? o.swap : swapUsed();
  if (swap != null && swap >= 0.75) return { workers: 1, why: `swap ${Math.round(swap * 100)} % used (≥ 75 %): one browser` };
  const avail = o.available ?? availableMemory();
  const w = Math.max(1, Math.min(cores - 2, Math.floor(avail / (1.2 * GB)), 3));
  return { workers: w, why: `min(cores − 2 = ${cores - 2}, available RAM ${(avail / GB).toFixed(1)} GB / 1.2 GB = ${Math.floor(avail / (1.2 * GB))}, 3)${swap != null ? `, swap ${Math.round(swap * 100)} %` : ""}` };
}

/** The worker count alone (WORKERS wins). */
export const defaultWorkers = () => Number(process.env.WORKERS || workerPlan().workers);
