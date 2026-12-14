/* Worker の起動・進捗・中止
 * 探索を並列にするとき(T-028)は、まとめ役の Worker(計算の本体)と、手伝いの Worker を動かす。まとめ役が出す仕事を、手伝いに順に渡して、返事をまとめ役に戻す。
 * 手伝いの数は端末のコアの数まで、多くても PKO.MAX_WORKERS 本。まとめ役は、手伝いが動いている間は待つだけ。コアが1つなら、まとめ役だけで順番に計算する */
(function (root) {
  "use strict";
  const PKO = root.PKO = root.PKO || {};
  PKO.MAX_WORKERS = 6;
  let job = null;   // { main, helpers: [{ w, task }], queue }

  const stop = j => { j.main.terminate(); endHelpers(j); };
  const endHelpers = j => { for (const h of j.helpers) h.w.terminate(); j.helpers = []; j.queue = []; };

  // handlers: { onProgress(p, msg), onDone(result), onError(message) }
  // sequential は内部用:手伝いの Worker が1本も作れなかったときに、順番の計算でやり直す(結果は同じ)
  PKO.runOptimizer = function (input, handlers, sequential) {
    PKO.cancelOptimizer();
    const url = PKO.WORKER_URL || "js/worker.js";
    const cores = (root.navigator && root.navigator.hardwareConcurrency) || 1;
    const max = sequential ? 1 : Math.min(PKO.MAX_WORKERS, cores);
    const start = Object.assign({ type: "start" }, input, { parallel: max >= 2 ? max : 0 });
    const w = new Worker(url);
    const j = job = { main: w, helpers: [], queue: [] };
    const fail = (message, stack) => { job = null; stop(j); handlers.onError && handlers.onError(message, stack); };

    const give = (h, t) => { h.task = t.id; h.w.postMessage({ type: "task", id: t.id, msg: start, task: t.task }); };
    const addHelper = () => {
      const h = { w: new Worker(url), task: null };
      j.helpers.push(h);
      h.w.onmessage = ev => {
        const m = ev.data || {};
        if (j !== job) return;
        if (m.type === "task-progress") w.postMessage(m);
        else if (m.type === "task-done") {
          h.task = null;
          w.postMessage(m);
          if (j.queue.length) give(h, j.queue.shift());
        } else if (m.type === "error") fail(m.message, m.stack);
      };
      h.w.onerror = ev => { if (j === job) fail(ev.message || "Worker のエラー"); };
      return h;
    };

    w.onmessage = ev => {
      const m = ev.data || {};
      if (j !== job) return;
      if (m.type === "progress") handlers.onProgress && handlers.onProgress(m.p, m.msg);
      else if (m.type === "task") {
        let h = j.helpers.find(x => x.task === null) || null;
        if (!h && j.helpers.length < max) {
          try { h = addHelper(); }
          catch (e) {
            // 手伝いが作れない:すでにいれば、その手が空くのを待つ。1本もいなければ、順番の計算でやり直す
            if (!j.helpers.length) { job = null; stop(j); try { PKO.runOptimizer(input, handlers, true); } catch (e2) { handlers.onError && handlers.onError(String(e2 && e2.message || e2)); } return; }
          }
        }
        const t = { id: m.id, task: m.task };
        if (h) give(h, t); else j.queue.push(t);
      }
      else if (m.type === "tasks-end") endHelpers(j);
      else if (m.type === "done") { job = null; stop(j); handlers.onDone && handlers.onDone(m.result); }
      else if (m.type === "error") fail(m.message, m.stack);
    };
    w.onerror = ev => { if (j === job) fail(ev.message || "Worker のエラー"); };
    w.postMessage(start);
  };
  PKO.optimizerBusy = () => !!job;   // 計算中か(結果のタブと立て直しのタブで、同時に動かさない)
  PKO.cancelOptimizer = function () {
    if (job) { stop(job); job = null; return true; }
    return false;
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
