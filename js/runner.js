/* Worker の起動・進捗・中止 */
(function (root) {
  "use strict";
  const PKO = root.PKO = root.PKO || {};
  let worker = null;

  // handlers: { onProgress(p, msg), onDone(result), onError(message) }
  PKO.runOptimizer = function (input, handlers) {
    PKO.cancelOptimizer();
    const w = new Worker(PKO.WORKER_URL || "js/worker.js");
    worker = w;
    w.onmessage = ev => {
      const m = ev.data || {};
      if (w !== worker) return;
      if (m.type === "progress") handlers.onProgress && handlers.onProgress(m.p, m.msg);
      else if (m.type === "done") { worker = null; w.terminate(); handlers.onDone && handlers.onDone(m.result); }
      else if (m.type === "error") { worker = null; w.terminate(); handlers.onError && handlers.onError(m.message, m.stack); }
    };
    w.onerror = ev => { if (w !== worker) return; worker = null; w.terminate(); handlers.onError && handlers.onError(ev.message || "Worker のエラー"); };
    w.postMessage(Object.assign({ type: "start" }, input));
  };
  PKO.cancelOptimizer = function () {
    if (worker) { worker.terminate(); worker = null; return true; }
    return false;
  };
  PKO.isRunning = () => !!worker;
})(typeof globalThis !== "undefined" ? globalThis : this);
