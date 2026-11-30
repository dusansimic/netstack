import type { ElkLike } from "./elk-graph";

/**
 * ELK in a same-origin Web Worker (CSP `default-src 'self'`: no blob: workers). This module is
 * only ever imported dynamically, so elkjs ends up in its own chunks, outside the initial bundle.
 */
let instance: Promise<ElkLike> | undefined;

export function getElk(): Promise<ElkLike> {
  instance ??= (async () => {
    const [{ default: ELK }, { default: ElkWorker }] = await Promise.all([
      import("elkjs/lib/elk-api"),
      import("elkjs/lib/elk-worker.min.js?worker"),
    ]);
    return new ELK({ workerFactory: () => new ElkWorker() });
  })();
  return instance;
}
