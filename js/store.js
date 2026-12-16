/* localStorage の読み書き。使えない環境(プライベートモードなど)でも止まらないようにする。 */
(function (root) {
  "use strict";
  const PKO = root.PKO = root.PKO || {};
  PKO.KEYS = {
    box: "pkopt_box_v1", cond: "pkopt_cond_v1", recipeLv: "pkopt_recipelv_v1",
    stock: "pkopt_stock_v1", stockPresets: "pkopt_stock_presets_v1", otebu: "pkopt_otebu_v1",
    result: "pkopt_result_v1", actual: "pkopt_actual_v1", whistleLog: "pkopt_whistle_log_v1", ui: "pkopt_ui_v1", rebuild: "pkopt_rebuild_v1"
  };
  PKO.load = function (name, def) {
    try {
      const raw = root.localStorage.getItem(PKO.KEYS[name]);
      return raw == null ? def : JSON.parse(raw);
    } catch (e) { return def; }
  };
  PKO.save = function (name, value) {
    try { root.localStorage.setItem(PKO.KEYS[name], JSON.stringify(value)); return true; }
    catch (e) { return false; }
  };
  PKO.remove = function (name) {
    try { root.localStorage.removeItem(PKO.KEYS[name]); } catch (e) { /* 何もしない */ }
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
