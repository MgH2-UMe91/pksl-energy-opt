/* 編成のルール:伝説・幻のポケモンは、1つのチーム(5匹)に合わせて1匹まで。ただしラティアスとラティオスの2匹だけは、同じチームに入れてよい。
 * 伝説・幻の区分は、にとよんツールの getPokemonRarity(js/nito-db.js の rarity)。
 * engine(元ツール v6.10)のファイルは変えない。探索のどの段階(5体固定の山登り・時間帯ごとの入れ替えの焼きなまし・仕上げ・両方試したときの比べ直し)も、
 * 編成のよしあしを evaluatePlan(簡易の評価)か timelinePlan(時間を考えた評価)で比べているので、この2つを包んで、
 * ルールを破る編成には大きな減点(破った匹数 × 1兆)を付ける。これで、ルールを守れる候補がいる限り、ルールを破る編成は選ばれない。
 * 減点は評価の値だけで、編成の中身や料理の計算は変えない。 */
"use strict";
(function (root) {
  const PKO = root.PKO;
  const PENALTY = 1e12;
  let papaEval = root.evaluatePlan, papaTimeline = root.timelinePlan;   // PKO.useTeamRule() を呼んだときの関数(育成の入れ替え朝の包みの外側にくる)

  const rarityOf = c => (c && c.pokemon && c.pokemon.rarity) || "normal";
  const nitoOf = c => (c && c.pokemon && c.pokemon.nito) || "";
  PKO.isLegendOrMyth = c => rarityOf(c) !== "normal";

  // 1つのチームで、ルールを超えている匹数(0ならルールを守っている)
  PKO.teamRuleExcess = function (team, C) {
    const rare = team.filter(i => PKO.isLegendOrMyth(C[i]));
    if (rare.length <= 1) return 0;
    if (rare.length === 2) {
      const names = rare.map(i => nitoOf(C[i])).sort().join("+");
      if (names === "Latias+Latios") return 0;   // ラティアス+ラティオスだけは2匹まで
    }
    return rare.length - 1;
  };
  // 21の時間帯の合計
  PKO.schedRuleExcess = (sched, C) => sched.reduce((a, team) => a + PKO.teamRuleExcess(team, C), 0);

  let off = false;
  function evaluatePlanRule(sched, C, set, R) {
    const ev = papaEval(sched, C, set, R);
    const x = off ? 0 : PKO.schedRuleExcess(sched, C);
    return x > 0 ? Object.assign({}, ev, { total: ev.total - PENALTY * x, ruleExcess: x }) : ev;
  }
  function timelinePlanRule(sched, C, set, R, ev0, iters) {
    const tl = papaTimeline(sched, C, set, R, ev0, iters);
    const x = off ? 0 : PKO.schedRuleExcess(sched, C);
    return x > 0 ? Object.assign({}, tl, { sim: Object.assign({}, tl.sim, { berryE: tl.sim.berryE - PENALTY * x }), ruleExcess: x }) : tl;
  }

  // engine の evaluatePlan・timelinePlan を、ルールつきに差し替える(js/nito-prep.js の PKO.useNito と同じく、読み込んだあとに呼ぶ)
  PKO.useTeamRule = function () {
    if (root.evaluatePlan === evaluatePlanRule) return;   // 2回目は何もしない
    papaEval = root.evaluatePlan; papaTimeline = root.timelinePlan;
    root.evaluatePlan = evaluatePlanRule;
    root.timelinePlan = timelinePlanRule;
  };
  // 結果の数値を出すときは減点を外す(ルールを守れなかったときに、エナジーがマイナスに見えないように)
  PKO.teamRuleOff = v => { off = !!v; };
})(typeof globalThis !== "undefined" ? globalThis : this);
