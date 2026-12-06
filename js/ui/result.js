/* 結果画面:実行・「今の時間帯にやること」・21ブロック・集計 */
(function () {
  "use strict";
  const PKO = window.PKO, S = () => PKO.state, $ = id => document.getElementById(id), esc = s => PKS.esc(s);
  const fmt = v => Math.round(v).toLocaleString("ja-JP");
  const pct = v => (v * 100).toFixed(1) + "%";
  let manual = null;   // 手で選んだブロック(null=時計で決める)

  /* ---------- 時刻 ---------- */
  const toMin = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || "")); return m ? Number(m[1]) * 60 + Number(m[2]) : 7 * 60; };
  PKO.wakeMin = (wake, d) => toMin(wake.mode === "perDay" ? wake.days[d] : wake.same);
  const T = d => PKO.timingOf(S().cond, d);   // 条件タブの時刻(曜日ごとの起床に合わせる)
  const clock = min => { min = ((Math.round(min) % 1440) + 1440) % 1440; return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`; };

  // date の時点が、どの曜日(月=0)・どの時間帯かを返す。x は条件(cond)か起床時刻(wake)
  PKO.locateNow = function (date, x) {
    const wake = x && x.wake ? x.wake : x;
    const dow = (date.getDay() + 6) % 7;
    const nowMin = date.getHours() * 60 + date.getMinutes();
    let d = dow, h = (nowMin - PKO.wakeMin(wake, dow)) / 60, preWeek = false;
    if (h < 0) {
      if (dow === 0) {
        // 月曜の起床前:4:00より前なら先週の日曜の睡眠中、4:00以降は新しい週の起床前
        if (nowMin < 240) { d = 6; h = (nowMin + 1440 - PKO.wakeMin(wake, 6)) / 60; }
        else { preWeek = true; h = 0; }
      } else { d = dow - 1; h = (nowMin + 1440 - PKO.wakeMin(wake, d)) / 60; }
    }
    const t = PKO.timingOf(x, d);
    const b = h < t.blockStart[1] ? 0 : h < t.awake ? 1 : 2;
    let nextMeal = null;
    for (let k = 0; k < 3; k++) if (h < t.mealT[k]) { nextMeal = 3 * d + k; break; }
    if (nextMeal === null && d < 6) nextMeal = 3 * (d + 1);
    return { d, b, block: 3 * d + b, hours: h, nextMeal, preWeek };
  };

  // ブロックの中で作る料理(起床後の時刻が、その時間帯に入るもの)
  function mealsInBlock(blk) {
    const d = Math.floor(blk / 3), b = blk % 3;
    const t = T(d);
    const st = t.blockStart[b], en = b < 2 ? t.blockStart[b + 1] : 24;
    const out = [];
    for (let k = 0; k < 3; k++) if (t.mealT[k] >= st && t.mealT[k] < en) out.push(3 * d + k);
    return out;
  }
  function nextMealOfBlock(blk) {
    const ms = mealsInBlock(blk);
    if (ms.length) return ms[0];
    const d = Math.floor(blk / 3);
    return d < 6 ? 3 * (d + 1) : null;
  }

  /* ---------- 表示 ---------- */
  function mealLine(r, m, withCc) {
    const x = r.meals[m];
    const d = Math.floor(m / 3), k = m % 3;
    const head = `${PKO.DAY_NAMES[d]}曜の${PKO.MEAL_NAMES[k]}ごはん`;
    const body = x.recipe ? `${esc(x.label)} <span class="note">約${fmt(x.energy)}(大成功 約${pct(x.p)}・期待倍率 ×${x.mu.toFixed(2)})</span>` : '<span style="color:var(--ng)">なし(食材が足りない)</span>';
    let cc = "";
    if (withCc) cc = `<div class="note">料理チャンスの積み上げ:期待値 +${(x.ccStack * 100).toFixed(1)}%(この時間帯の上積み +${(x.ccAdd * 100).toFixed(1)}%)</div>`;
    return `<div>🍽 ${head}:${body}${cc}</div>`;
  }
  function changes(r, blk) {
    const cur = r.sched[blk], prev = blk > 0 ? r.sched[blk - 1] : null;
    if (!prev) return { add: cur.slice(), del: [] };
    return { add: cur.filter(i => !prev.includes(i)), del: prev.filter(i => !cur.includes(i)) };
  }
  const nameOf = (r, i) => esc(r.pokes[i].label);
  function showCc(r, blk) {
    const team = r.sched[blk];
    if (team.some(i => r.pokes[i].cc)) return true;
    const nm = nextMealOfBlock(blk);
    return nm != null && r.meals[nm].ccStack > 0.0005;
  }
  // 名前の後ろの印。✨=大成功の確率を上げる子(料理チャンス・料理アシスト・料理アドバンス)、🍲=鍋を大きくする子(料理パワーアップ・料理アドバンス)
  // 前の版の結果には pot がないので、スキルの種類(kind)から決める
  const CC_KINDS = ["cc", "assist", "advance"], POT_KINDS = ["pot", "advance"];
  function marksOf(p) { return (CC_KINDS.includes(p.kind) || p.cc ? "✨" : "") + (POT_KINDS.includes(p.kind) || p.pot ? "🍲" : ""); }
  function teamList(r, blk) {
    const ch = changes(r, blk);
    return `<ul class="team">${r.sched[blk].map(i => { const m = marksOf(r.pokes[i]); return `<li class="${ch.add.includes(i) && blk > 0 ? "new" : ""}">${nameOf(r, i)}${m ? ` <span class="mk" aria-hidden="true">${m}</span>` : ""}</li>`; }).join("")}</ul>`;
  }

  function nowCard(r, loc) {
    const blk = loc.block, d = Math.floor(blk / 3), b = blk % 3;
    const t = T(d), w = t.wakeMin;
    const st = w + t.blockStart[b] * 60, en = w + (b < 2 ? t.blockStart[b + 1] : 24) * 60;
    const ch = changes(r, blk);
    const nm = manual === null ? loc.nextMeal : nextMealOfBlock(blk);
    const opts = [`<option value="">時計で決める</option>`].concat(Array.from({ length: 21 }, (_, i) => `<option value="${i}"${manual === i ? " selected" : ""}>${PKO.DAY_NAMES[Math.floor(i / 3)]}曜 ${PKO.BLOCK_LABELS[i % 3]}</option>`)).join("");
    return `<div class="panel now">
      <div class="when">${loc.preWeek && manual === null ? "新しい週の起床前です。起床したら:" : "今の時間帯にやること"}</div>
      <h2 style="margin:2px 0 4px;">${PKO.DAY_NAMES[d]}曜 ${PKO.BLOCK_LABELS[b]} <span class="note">${clock(st)}〜${clock(en)}</span></h2>
      ${teamList(r, blk)}
      ${blk > 0 && (ch.add.length || ch.del.length) ? `<div class="chg">入れる:<span class="inn">${ch.add.map(i => nameOf(r, i)).join("、") || "なし"}</span> ← 外す:<span class="outt">${ch.del.map(i => nameOf(r, i)).join("、") || "なし"}</span></div>` : '<div class="note">前の時間帯からの入れ替えはありません</div>'}
      ${nm != null ? mealLine(r, nm, true) : '<div class="note">今週の料理はおしまいです</div>'}
      <label class="field" style="margin-top:8px;"><span>時間帯を手で選ぶ</span><select id="nowPick">${opts}</select></label>
    </div>`;
  }

  function blockHtml(r, blk, cur) {
    const d = Math.floor(blk / 3), b = blk % 3;
    const t = T(d);
    const st = t.wakeMin + t.blockStart[b] * 60;
    const ch = changes(r, blk);
    const swaps = blk > 0 ? ch.add.length : 0;
    const ms = mealsInBlock(blk), nm = nextMealOfBlock(blk);
    const nmText = nm == null ? "なし" : (r.meals[nm].label ? esc(r.meals[nm].label) : "なし");
    const cc = showCc(r, blk);
    return `<details class="block ${cur ? "current" : ""}"${cur ? " open" : ""}>
      <summary>${PKO.BLOCK_LABELS[b]} <span class="note">${clock(st)}〜</span> · ${swaps ? `<span class="swap">入れ替え ${swaps}</span>` : "入れ替えなし"} · 次の料理:${nmText}</summary>
      <div class="body">
        ${teamList(r, blk)}
        ${swaps ? `<div class="chg">入れる:<span class="inn">${ch.add.map(i => nameOf(r, i)).join("、")}</span> ← 外す:<span class="outt">${ch.del.map(i => nameOf(r, i)).join("、")}</span></div>` : ""}
        ${(ms.length ? ms : (nm != null ? [nm] : [])).map(m => mealLine(r, m, cc)).join("")}
      </div>
    </details>`;
  }

  function ingTable(r) {
    const cols = r.ing.cols;
    const f = v => v < 0.5 ? "–" : fmt(v);
    return `<div class="tablewrap"><table class="ing"><thead><tr><th>食材</th>${cols.map(i => `<th>${nameOf(r, i)}</th>`).join("")}${r.ing.useStock ? "<th>備蓄</th>" : ""}<th>合計</th><th>使用 必須</th><th>使用 すきま</th></tr></thead><tbody>
      ${r.ing.rows.map(x => `<tr><td>${esc(x.name)}</td>${x.per.map(v => `<td>${f(v)}</td>`).join("")}${r.ing.useStock ? `<td>${f(x.stock)}</td>` : ""}<td class="${x.short > 0.5 ? "short" : ""}">${f(x.total)}</td><td>${f(x.usedR)}</td><td>${f(x.usedE)}</td></tr>`).join("")}
    </tbody></table></div>
    <p class="note">「使用 必須」は21食のレシピに必要な数、「使用 すきま」はなべの余り枠に入れる数です(元ツールと同じ数え方)。</p>`;
  }

  function render() {
    const host = $("resultHost");
    const saved = S().result;
    if (!saved || !saved.result) { host.innerHTML = `<div class="panel"><p class="note">まだ結果がありません。BOXにポケモンを登録して「最適化する」を押してください。</p></div>`; return; }
    const r = saved.result;
    const loc = manual === null ? PKO.locateNow(new Date(), S().cond) : { block: manual, d: Math.floor(manual / 3), b: manual % 3, nextMeal: nextMealOfBlock(manual) };
    const days = PKO.DAY_NAMES.map((dn, d) => {
      const blocks = [0, 1, 2].map(b => blockHtml(r, 3 * d + b, 3 * d + b === loc.block)).join("");
      const swaps = [0, 1, 2].reduce((a, b) => a + (3 * d + b > 0 ? changes(r, 3 * d + b).add.length : 0), 0);
      return `<details class="day"${d === loc.d ? " open" : ""}><summary>${dn}曜 <span class="note">予想 ${fmt(r.dayTot[d])} ・ 入れ替え ${swaps}</span></summary><div class="blocks">${blocks}</div></details>`;
    }).join("");
    let cum = 0;
    const dayRows = r.dayTot.map((v, d) => { cum += v; return `<div class="kv"><span>${PKO.DAY_NAMES[d]}曜</span><b>${fmt(v)} <span class="note">(累計 ${fmt(cum)})</span></b></div>`; }).join("");
    const timeKey = c => { const n = PKO.normalizeCond(c); return JSON.stringify([n.wake, n.meals, n.bed, PKO.ccBaseOf(n)]); };
    const stale = r.condSnapshot && timeKey(r.condSnapshot) !== timeKey(S().cond) ? `<div class="panel"><p class="note" style="color:var(--warn);margin:0;">条件タブの時刻か大成功の確率が、計算したときと変わっています。表示は今の時刻に合わせていますが、計算に反映するには「最適化する」を押し直してください。</p></div>` : "";
    const old = saved.result.engine !== PKO.ENGINE_VERSION ? `<p class="note" style="color:var(--warn)">この結果は計算の版 ${esc(saved.result.engine)} で出したものです。</p>` : "";
    host.innerHTML = `${stale}${nowCard(r, loc)}
      <h3 style="margin:14px 0 6px;font-size:14px;">1週間の編成と料理</h3>
      <p class="note legend">名前の後ろの印:✨ 大成功の確率を上げる子(料理チャンス・料理アシスト・料理アドバンス) 🍲 鍋を大きくする子(料理パワーアップ・料理アドバンス)</p>
      ${days}
      <details class="fold"><summary>週間エナジー ${fmt(r.total)}</summary><div class="inner">
        <div class="kv"><span>週間エナジー(提案どおりに進めた場合の目安)</span><b>${fmt(r.total)}</b></div>
        <div class="kv"><span>5体固定の最良の編成</span><b>${fmt(r.baseTotal)}(${r.gain >= 0 ? "+" : ""}${r.gain.toFixed(1)}%)</b></div>
        <div class="kv"><span>きのみ</span><b>${fmt(r.breakdown.berry)}</b></div>
        <div class="kv"><span>スキル(エナジーチャージ)</span><b>${fmt(r.breakdown.skill)}</b></div>
        <div class="kv"><span>料理(レシピ食材)</span><b>${fmt(r.breakdown.recipe)}</b></div>
        <div class="kv"><span>追加食材(なべの余り枠)</span><b>${fmt(r.breakdown.extra)}</b></div>
        ${r.baselineSched ? `<p class="note">5体固定の最良の編成:${r.baselineSched.map(i => nameOf(r, i)).join("、")}</p>` : ""}
      </div></details>
      <details class="fold"><summary>曜日ごとの予想</summary><div class="inner">${dayRows}<p class="note">実績との比較は、下の「実績」にあります。</p></div></details>
      <details class="fold"><summary>食材の集計(1週間)</summary><div class="inner">${ingTable(r)}
        ${r.extraList.length ? `<p><b>なべの余り枠に入れる食材:</b>${r.extraList.map(([n, v]) => `${esc(n)} ${fmt(v)}個`).join("、")}</p>` : ""}
        ${r.stockPlan ? `<p><b>週末備蓄(${r.stockN}個)の内訳の提案:</b>${r.stockPlan.map(([n, v]) => `${esc(n)} ${fmt(v)}個`).join("、") || "備蓄は使いません"}</p>` : ""}
      </div></details>
      <details class="fold"><summary>ポケモン別(編成時間・げんき)</summary><div class="inner">
        ${r.pokes.filter(p => p.hours > 0).sort((a, b) => b.hours - a.hours).map(p => `<div class="kv"><span>${esc(p.label)}</span><b>${p.hours.toFixed(0)}時間・げんき平均 ${p.genkiAvg.toFixed(0)}・${fmt(p.helps)}回</b></div>`).join("")}
      </div></details>
      ${r.warnings.length ? `<details class="fold"><summary>注意(${r.warnings.length})</summary><div class="inner">${r.warnings.map(w => `<p class="note">・${esc(w)}</p>`).join("")}</div></details>` : ""}
      <p class="note">計算日時 ${new Date(r.at).toLocaleString("ja-JP")} ・ 計算の版 ${esc(r.engine)}</p>${old}`;
    $("nowPick").addEventListener("change", ev => { manual = ev.target.value === "" ? null : Number(ev.target.value); render(); });
  }

  function updateInfo() {
    const n = PKO.selectCandidates(S().box, S().cond.candLimit).length;
    $("runInfo").textContent = `BOX ${S().box.length}匹のうち、候補 ${n}匹で計算します(条件は「条件」タブ)。`;
  }

  function run() {
    const cands = PKO.selectCandidates(S().box, S().cond.candLimit);
    const msg = $("runMsg");
    if (!cands.length) { msg.textContent = "候補のポケモンがいません。BOXに登録してください"; msg.className = "msg ng"; return; }
    $("btnRun").disabled = true; $("btnCancel").classList.remove("hidden");
    $("runBar").classList.remove("hidden"); $("runBar").firstElementChild.style.width = "0%";
    msg.textContent = "準備しています…"; msg.className = "msg";
    const t0 = Date.now();
    const finish = () => { $("btnRun").disabled = false; $("btnCancel").classList.add("hidden"); $("runBar").classList.add("hidden"); };
    PKO.runOptimizer({ candidates: cands, cond: S().cond, recipeLv: S().recipeLv, stock: S().stock }, {
      onProgress: (p, m) => { $("runBar").firstElementChild.style.width = Math.round(p * 100) + "%"; msg.textContent = `${m}(${Math.round(p * 100)}%)`; },
      onDone: result => {
        finish();
        S().result = { result, savedAt: Date.now() };
        const ok = PKO.save("result", S().result);
        msg.textContent = `計算しました(${((Date.now() - t0) / 1000).toFixed(0)}秒)` + (ok ? "" : "。※この端末には保存できませんでした");
        msg.className = "msg ok";
        manual = null; render(); PKO.emit("result");
      },
      onError: (m, stack) => { finish(); msg.textContent = "計算できませんでした:" + m; msg.className = "msg ng"; if (stack) console.warn(stack); }
    });
  }

  PKO.initResult = function () {
    $("btnRun").addEventListener("click", run);
    $("btnCancel").addEventListener("click", () => {
      if (PKO.cancelOptimizer()) { $("runMsg").textContent = "中止しました"; $("runMsg").className = "msg"; }
      $("btnRun").disabled = false; $("btnCancel").classList.add("hidden"); $("runBar").classList.add("hidden");
    });
    PKO.on("box", updateInfo);
    PKO.on("cond", () => { updateInfo(); if ($("tab_result").classList.contains("hidden")) render(); });   // 時刻を変えたら表示も合わせる
    updateInfo(); render();
    // 時間帯が変わったときだけ描き直す(開いている折りたたみを勝手に閉じないため)
    let lastBlock = PKO.locateNow(new Date(), S().cond).block;
    setInterval(() => {
      const b = PKO.locateNow(new Date(), S().cond).block;
      if (b !== lastBlock && manual === null && S().result) { lastBlock = b; render(); }
    }, 60 * 1000);
  };
})();
