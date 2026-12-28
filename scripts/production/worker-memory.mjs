// Reads existing worker processes, never reports memory of this measurement process.
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function workerMemory(
  root = "/proc",
  reader = readFile,
  list = readdir,
) {
  const results = [];
  for (const pid of await list(root)) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const args = String(await reader(`${root}/${pid}/cmdline`)).split("\0");
      const role = args.some((a) =>
        /(?:^|\/)dist(?:-worker)?\/src\/worker\.js$/.test(a),
      )
        ? "RUN_WORKER"
        : args.some((a) =>
              /(?:^|\/)dist(?:-worker)?\/src\/submission-worker\.js$/.test(a),
            )
          ? "SUBMISSION_WORKER"
          : null;
      if (!role) continue;
      const status = String(await reader(`${root}/${pid}/status`));
      const number = (key) => {
        const x = status.match(new RegExp(`^${key}:\\s+(\\d+) kB$`, "m"));
        return x ? Number(x[1]) * 1024 : null;
      };
      results.push({
        role,
        pid: Number(pid),
        rssBytes: number("VmRSS"),
        highWaterBytes: number("VmHWM"),
      });
    } catch {
      /* Process exit races are expected; never dump cmdline or environment. */
    }
  }
  return {
    measuredAt: new Date().toISOString(),
    workers: results,
    allRolesPresent: ["RUN_WORKER", "SUBMISSION_WORKER"].every((role) =>
      results.some((r) => r.role === role),
    ),
    scope:
      "Existing Linux process RSS, not Railway billing or container memory",
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    if (process.platform !== "linux") throw Error();
    const result = await workerMemory();
    console.log(JSON.stringify(result));
    if (!result.workers.length) process.exitCode = 1;
  } catch {
    console.error(
      "Worker memory measurement unavailable; no measurements fabricated.",
    );
    process.exitCode = 1;
  }
}
