/* 料理一覧・食材の画面・ホーム画面の読み取りを、見本(tests/ocr-samples/screens、android)と正解表で比べる。
 * PNG と、色を薄くした再現 JPEG(OcrEval.fadedJpeg)の両方で、項目ごとの正解数を返す */
"use strict";
const ScreensEval = (() => {
  const DIR = "../tests/ocr-samples/screens/";

  // fade:false=PNG のまま / true=色を薄くした JPEG / 数=その幅に縮めて色を薄くした JPEG
  async function run(truth, fade, log = () => {}, dir = DIR) {
    const tally = {}, misses = [], raw = {};
    const add = (k, ok, what) => { const t = tally[k] = tally[k] || { ok: 0, n: 0 }; t.n++; if (ok) t.ok++; else misses.push(what); };
    const bagResults = [];
    for (const [file, t] of Object.entries(truth)) {
      if (!t.kind) continue;
      let img = await OcrEval.loadImage(dir + file);
      if (fade) img = await OcrEval.fadedJpeg(img, 0.8, typeof fade === "number" ? fade : 0);
      log(file);
      if (t.kind === "recipe") {
        const r = await Screens.readRecipeScreen(img, RECIPES, ENERGY.recipeLevelBonusPercent);
        raw[file] = { header: r.header, items: r.items.map(({ crop, hit, ...x }) => x) };
        if (t.clock === null) add("時刻が写っていない画面で、時刻を作らない", r.header.clock === null, `${file} 時刻 ${r.header.clock}`);
        else add("料理一覧:時刻", r.header.clock === t.clock, `${file} 時刻 ${r.header.clock}`);
        add("料理一覧:総エナジー", r.header.total === t.total, `${file} 総エナジー ${r.header.total}`);
        add("料理一覧:容量", r.header.pot === t.pot, `${file} 容量 ${r.header.pot}`);
        add("料理一覧:ジャンル(上の見出し)", r.header.genre === t.genre && !r.header.genreFrom, `${file} ジャンル ${r.header.genre}${r.header.genreFrom ? "(料理から)" : ""}`);
        add("料理:カードの数", r.items.length === t.cards.length, `${file} カード ${r.items.length}`);
        t.cards.forEach((c, i) => {
          const it = r.items[i] || {};
          if (c.cut) { add("料理:切れたカードを使わない", !!it.cut, `${file} ${i + 1}枚目 切れていない扱い`); return; }
          add("料理:Lvの字", it.lvNum === c.lv, `${file} ${i + 1}枚目 Lvの字 ${it.lvNum}(${it.lvText})`);
          add("料理:表示エナジー", it.energy === c.energy, `${file} ${i + 1}枚目 エナジー ${it.energy}`);
          add("料理:料理名(特定)", it.recipe === c.recipe, `${file} ${i + 1}枚目 料理 ${it.recipe}(名前の字 ${it.nameText})`);
          add("料理:レベル(確定)", it.lv === c.lv, `${file} ${i + 1}枚目 Lv ${it.lv}`);
          add("料理:印なし(確かな読み)", !!(it.hit && it.hit.sure), `${file} ${i + 1}枚目 印あり`);
        });
      } else if (t.kind === "bag") {
        const r = await Screens.readBagScreen(img, ING_NAMES);
        bagResults.push(r);
        raw[file] = r.items.map(({ crop, ...x }) => x);
        const used = r.items.filter(it => !it.cut);
        add("食材:マスの数(使う/切れた)", used.length === t.cells.length && r.items.length - used.length === (t.cutCells || 0), `${file} 使う ${used.length}・切れた ${r.items.length - used.length}`);
        t.cells.forEach(([ing, n], i) => {
          const it = used[i] || {};
          add("食材:食材名", it.ing === ing, `${file} ${i + 1}マス目 ${it.ing}(字 ${it.nameText})`);
          add("食材:個数", it.count === n, `${file} ${i + 1}マス目 ${ing} 個数 ${it.count}(${it.countText})`);
        });
      } else if (t.kind === "home") {
        const r = await Screens.readHomeScreen(img);
        raw[file] = { clock: r.clock, total: r.total, text: r.text };
        if (t.clock === null) add("時刻が写っていない画面で、時刻を作らない", r.clock === null, `${file} 時刻 ${r.clock}`);
        else add("ホーム:時刻", r.clock === t.clock, `${file} 時刻 ${r.clock}`);
        add("ホーム:総エナジー", r.total === t.total, `${file} 総エナジー ${r.total}`);
      }
      // どの画面かの見分け
      add("画面の見分け", Screens.guessKind(img) === t.kind, `${file} 見分け ${Screens.guessKind(img)}`);
    }
    if (truth.bagMerged && bagResults.length) {
      const m = Screens.mergeBag(bagResults, ING_NAMES);
      const want = truth.bagMerged.stock;
      const bad = ING_NAMES.filter(n => m.stock[n] !== want[n]);
      add("食材:2枚をまとめた20種(写っていない食材は0個)", !bad.length, `まとめ 違い: ${bad.map(n => `${n} ${m.stock[n]}(正 ${want[n]})`).join("、")}`);
      add("食材:2枚の食い違いなし", !m.conflicts.length, `食い違い ${m.conflicts.join("、")}`);
    }
    return { tally, misses, raw };
  }
  return { run, DIR };
})();
