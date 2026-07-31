"use strict";

import { Worker }        from "worker_threads";
import path              from "path";
import fs                from "fs";
import { pathToFileURL } from "url";
import type { PassesWorkerData } from "../workers/passes.worker.types.js";
import type { FindPassesResult } from "@satellites/types";
import { passCalculationDuration } from "../metrics/registry.js";

// Detect dev (tsx) vs prod (compiled JS) to resolve worker path correctly
const WORKER_EXT  = path.extname(__filename);
const WORKER_PATH = path.resolve(
  path.dirname(__filename),
  "../workers/passes.worker" + WORKER_EXT,
);

/**
 * `worker_threads.Worker` can't load a raw `.ts` file, and tsx's `--import`
 * loader hooks are a no-op outside the main thread (see
 * privatenumber/tsx#354, nodejs/node#47747) — so in dev, `execArgv:
 * process.execArgv` alone is not enough. Instead, generate a tiny `.mjs`
 * bootstrap that explicitly calls tsx's `register()` from inside the worker
 * thread itself before importing the real (TypeScript) worker entry point.
 * In prod, `WORKER_PATH` already points at compiled JS and needs none of this.
 */
function resolveWorkerEntry(): string {
  if (WORKER_EXT !== ".ts") return WORKER_PATH;

  const bootstrapPath = path.join(path.dirname(WORKER_PATH), ".passes.worker.bootstrap.generated.mjs");
  const entryUrl      = pathToFileURL(WORKER_PATH).href;
  fs.writeFileSync(
    bootstrapPath,
    `import { register } from "tsx/esm/api";\nregister();\nawait import(${JSON.stringify(entryUrl)});\n`,
  );
  return bootstrapPath;
}

const WORKER_ENTRY = resolveWorkerEntry();

export function findPassesInWorker(data: PassesWorkerData): Promise<FindPassesResult> {
  const startNs = process.hrtime.bigint();

  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_ENTRY, {
      workerData: data,
    });

    worker.once("message", (msg: { ok: true; result: FindPassesResult } | { ok: false; error: string }) => {
      passCalculationDuration.observe(Number(process.hrtime.bigint() - startNs) / 1e9);
      if (msg.ok) resolve(msg.result);
      else        reject(new Error(msg.error));
    });

    worker.once("error", (err) => {
      passCalculationDuration.observe(Number(process.hrtime.bigint() - startNs) / 1e9);
      reject(err);
    });

    worker.once("exit", (code) => {
      if (code !== 0) reject(new Error(`Passes worker exited with code ${code}`));
    });
  });
}
