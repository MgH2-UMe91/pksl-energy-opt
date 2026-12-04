/* 第3段階のテスト:実績の区切り・予測、料理と食材の照合・まとめ、合成画像での位置検出、PWA のファイル一覧 */
"use strict";
const Stage3 = (() => {
  async function run(T) {
    const { check, section, deepEq, getText, getJson } = T;

    section("12. 実績:曜日の区切りと日曜の〆(起床7:00、朝ごはん8:00)");
    const wake = { mode: "same", same: "07:00", days: [] };
    const at = (s) => PKO.dayOfRecord(s, wake);
    // 2026-11-30 は月曜
    let r = at("2026-12-01T21:00");
    check("火曜21:00 → 火曜の分(週 2026-11-30)", r.week === "2026-11-30" && r.d === 1);
    r = at("2026-12-02T07:30");
    check("水曜7:30(朝ごはんの前) → 火曜の分", r.d === 1 && r.week === "2026-11-30");
    r = at("2026-12-02T08:00");
    check("水曜8:00(朝ごはんちょうど) → 水曜の分", r.d === 2);
    r = at("2026-12-07T03:59");
    check("翌週の月曜3:59 → 今週の日曜の分(〆)", r.week === "2026-11-30" && r.d === 6);
    r = at("2026-12-07T04:00");
    check("翌週の月曜4:00 → 新しい週(朝ごはんの前は数えない)", r.week === "2026-12-07" && r.beforeFirstMeal);
    r = at("2026-12-07T10:00");
    check("翌週の月曜10:00 → 新しい週の月曜の分", r.week === "2026-12-07" && r.d === 0 && !r.beforeFirstMeal);
    r = PKO.dayOfRecord("2026-12-05T09:30", { mode: "perDay", same: "07:00", days: ["07:00", "07:00", "07:00", "07:00", "07:00", "09:00", "07:00"] });
    check("曜日ごと:土曜の起床9:00 → 土曜9:30は金曜の分(朝ごはん10:00の前)", r.d === 4);

    // 予測:dayTot=[100,…]、料理は各10、きのみ・スキルは70/日
    const meals = Array.from({ length: 21 }, () => ({ energy: 10 }));
    const fake = { dayTot: [100, 100, 100, 100, 100, 100, 100], dayE: [70, 70, 70, 70, 70, 70, 70], meals };
    check("予測:火曜の起床から12時間(朝・昼の料理のあと) = 100 + 35 + 20", Math.abs(PKO.predictedCumAt(fake, 1, 12) - 155) < 1e-9);
    check("予測:1日の終わり(起床から25時間)は、その日までの合計", Math.abs(PKO.predictedCumAt(fake, 1, 25) - 200) < 1e-9 && PKO.predictedDayEnd(fake, 1) === 200);
    const recs = [
      { id: "a", at: "2026-11-30T21:00", total: 80 }, { id: "b", at: "2026-12-01T07:50", total: 105 },
      { id: "c", at: "2026-12-02T22:00", total: 300 }, { id: "d", at: "2026-12-07T03:00", total: 720 }, { id: "e", at: "2026-12-07T09:00", total: 5 }
    ];
    const w = PKO.actualWeek(recs, wake, "2026-11-30", fake);
    check("週のまとめ:月曜は朝ごはん前の最後の1枚(105)、火曜は記録なし、水曜300、日曜は月曜3:00の720", w.days[0].cum === 105 && w.days[1].cum === null && w.days[2].cum === 300 && w.days[6].cum === 720);
    check("その日の分:月曜105、水曜は前日が分からないので出さない", w.days[0].daily === 105 && w.days[2].daily === null);
    check("同じ時刻の予測:月曜の分(火曜7:50 = 起床から24.8時間) → 100", Math.abs(w.days[0].pred - 100) < 1e-9);
    check("週の一覧:新しい週が先", deepEq(PKO.weeksOf(recs, wake), ["2026-12-07", "2026-11-30"]));

    section("13. 料理・食材の照合とまとめ(文字認識なし)");
    const bonus = ENERGY.recipeLevelBonusPercent;
    const R = RECIPES;
    const pick = R.find(x => x.jp === "とくせんリンゴカレー") || R[0];
    const e45 = Screens.expectedEnergy(pick, 45, bonus);
    let hit = Screens.identifyRecipe(R, bonus, e45, pick.jp.slice(0, 5), 45);
    check(`料理:名前の一部+表示エナジー ${e45} → ${pick.jp} Lv45`, hit && R[hit.r].jp === pick.jp && hit.lv === 45 && hit.sure);
    hit = Screens.identifyRecipe(R, bonus, e45, pick.jp, 54);
    check("料理:Lvの読み(54)とエナジー(Lv45)が合わなければ、エナジーを採って印を付ける", hit && hit.lv === 45 && !hit.sure);
    const e62 = Screens.expectedEnergy(pick, 62, bonus);
    hit = Screens.identifyRecipe(R, bonus, e62, pick.jp, 62);
    check(`料理:Lv56以上(Lv62、${e62})も見分けられる(v6.10 のボーナス表はLv70まで)`, hit && hit.lv === 62 && bonus.length === 70);
    check("食材名の照合:「とくせんリン」→ とくせんリンゴ", (Screens.bestMatch("とくせんリン", ING_NAMES) || {}).name === "とくせんリンゴ");
    const bagA = { items: [{ ing: "とくせんリンゴ", count: 68 }, { ing: "モーモーミルク", count: 12 }, { cut: true }] };
    const bagB = { items: [{ ing: "モーモーミルク", count: 12 }, { ing: "あまいミツ", count: 5 }, { ing: null, count: 3 }] };
    const mb = Screens.mergeBag([bagA, bagB], ING_NAMES);
    check("食材:2枚を名前でまとめ、写っていない食材は0個、切れたマスは使わない", mb.stock["とくせんリンゴ"] === 68 && mb.stock["モーモーミルク"] === 12 && mb.stock["あまいミツ"] === 5 && Object.keys(mb.stock).length === ING_NAMES.length && Object.values(mb.stock).filter(v => v === 0).length === ING_NAMES.length - 3);
    const mb2 = Screens.mergeBag([bagA, { items: [{ ing: "とくせんリンゴ", count: 60 }] }], ING_NAMES);
    check("食材:2枚で個数が違えば知らせる", mb2.conflicts.length === 1);
    const mr = Screens.mergeRecipes([
      { header: { pot: 81, genre: "サラダ", total: 317707 }, items: [{ recipe: "A", lv: 30, hit: { sure: true } }, { recipe: "B", lv: 10, hit: { sure: false } }, { cut: true }] },
      { header: { pot: null, genre: null, total: null }, items: [{ recipe: "B", lv: 12, hit: { sure: true } }] }]);
    check("料理:名前でまとめ、確かなほうのLvを採る・容量とジャンルも返す", mr.levels.A.lv === 30 && mr.levels.B.lv === 12 && mr.pot === 81 && mr.genre === "サラダ" && mr.conflicts.length === 1);
    const hd = Screens.parseRecipeHeader("レシピ サラダ 容量 81個\nカビゴン 総エナジー 317,707");
    check("料理一覧の上部:容量81・サラダ・総エナジー317,707", hd.pot === 81 && hd.genre === "サラダ" && hd.total === 317707);
    check("ホーム画面:時刻「21:37」「9:05」、総エナジー", Screens.clockFrom("21:37 ...") === "21:37" && Screens.clockFrom("9:05") === "09:05" && Screens.totalFrom("総エナジー 1,234,567") === 1234567);
    const pt = Screens.parseText("とくせんリンゴ 68\nとくせんリンゴカレー Lv.55\nよくわからない", ING_NAMES, R.map(x => x.jp));
    const tn = Screens.timeFromName("Screenshot_20261202-103241.png"), tn2 = Screens.timeFromName("Screenshot_2026-12-02-07-05-09.png");
    check("ファイル名の日時:Android の「Screenshot_20261202-103241」→ 2026-12-02 10:32。iPhone の「IMG_2850」からは作らない",
      tn && tn.date === "2026-12-02" && tn.time === "10:32" && tn2 && tn2.time === "07:05" && Screens.timeFromName("IMG_2850.png") === null && Screens.timeFromName("IMG_2031.PNG") === null);
    check("文字で入力:食材と料理を見分ける", pt.stock["とくせんリンゴ"] === 68 && pt.recipes["とくせんリンゴカレー"] === 55 && pt.bad.length === 1);

    section("14. 位置の検出(合成した画像:元ツールの寸法の札と丸)");
    const synth = (fade) => {
      const W = 750, H = 1334, c = document.createElement("canvas"); c.width = W; c.height = H;
      const x = c.getContext("2d");
      const col = (r, g, b) => { const q = fade ? OcrEval.fadePixel(r, g, b) : [r, g, b]; return `rgb(${q[0]},${q[1]},${q[2]})`; };
      x.fillStyle = "#fefefe"; x.fillRect(0, 0, W, H);
      // 料理カードの Lv 札(80x32)を3枚。3枚目は画面の下で切れる
      x.fillStyle = col(254, 187, 68);
      for (const y of [300, 600, 1250]) x.fillRect(40, y, 80, 32);
      // 食材の丸(直径130)を4つ。4つ目は名前が画面の外
      x.fillStyle = col(250, 244, 214);
      for (const [cx, cy] of [[100, 200], [280, 200], [460, 200], [460, 1230]]) { x.beginPath(); x.arc(cx, cy, 65, 0, Math.PI * 2); x.fill(); }
      return { c, W, H, d: x.getImageData(0, 0, W, H).data };
    };
    for (const fade of [false, true]) {
      const P = synth(fade);
      const cards = Screens.detectRecipeCards(P), cells = Screens.detectBagCells(P);
      check(`${fade ? "薄いJPEG相当" : "PNG相当"}:料理カード3枚を見つけ、下の1枚を「切れている」とする`, cards.length === 3 && cards.filter(k => k.cut).length === 1 && cards[2].cut);
      check(`${fade ? "薄いJPEG相当" : "PNG相当"}:食材の丸4つを見つけ、名前が外の1つを「切れている」とする`, cells.length === 4 && cells.filter(k => k.cut).length === 1);
    }

    section("15. PWA(ホーム画面に追加・オフライン)");
    const sw = await getText("../sw.js");
    const shell = JSON.parse(sw.match(/const SHELL = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"'));
    const html = await getText("../index.html");
    const local = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map(m => m[1]).filter(u => !/^https?:/.test(u) && !u.startsWith("ocr/"));
    const missing = local.filter(u => !shell.includes(u));
    check("index.html が読むファイルは、すべて SHELL に入っている", !missing.length, missing.join("、"));
    const v2src = await getText("../js/ui/box-v2.js"), ykLoader = await getText("../vendor/yumekui/v1/yumekui.js");
    const ykFiles = [...ykLoader.matchAll(/'((?:data|js|css)\/[^']+)'/g)].map(m => "vendor/yumekui/v1/" + m[1]).concat(["vendor/yumekui/v1/yumekui.js", "js/ui/box-v2.js"]);
    const v2css = [...((v2src.match(/const CSS = \[([^\]]+)\]/) || [])[1] || "").matchAll(/"(css\/[a-z]+\.css)"/g)].map(m => "vendor/yumekui/v1/" + m[1]);
    check(`BOXの表示 v2 の部品(${new Set(ykFiles).size}ファイル)も SHELL に入っている・読み込む CSS は読み込み口と同じ7つ`, ykFiles.every(u => shell.includes(u)) && v2css.length === 7 && v2css.every(u => ykFiles.includes(u)), ykFiles.filter(u => !shell.includes(u)).join("、"));
    const wsrc = await getText("../js/worker.js");
    // Worker が読むもの:importScripts の全部(../nito・../engine・js/ の同じ場所のファイル)と fetch するデータ
    const wimp = [...((wsrc.match(/importScripts\(([^)]*)\)/) || [])[1] || "").matchAll(/"([^"]+)"/g)].map(m => m[1]);
    const wfiles = wimp.concat([...wsrc.matchAll(/fetch\("([^"]+)"/g)].map(m => m[1])).map(u => u.startsWith("../") ? u.slice(3) : "js/" + u).concat(["js/worker.js"]);
    check("Worker が読むファイルも SHELL に入っている", wfiles.every(u => shell.includes(u)), wfiles.filter(u => !shell.includes(u)).join("、"));
    const bad = [];
    for (const u of shell) { const r = await fetch("../" + (u === "./" ? "" : u), { method: "HEAD", cache: "no-store" }); if (!r.ok) bad.push(u); }
    check(`SHELL の${shell.length}ファイルがすべて取れる`, !bad.length, bad.join("、"));
    const m = await getJson("../manifest.webmanifest");
    const iconsOk = (await Promise.all(m.icons.map(i => fetch("../" + i.src, { method: "HEAD" }).then(r => r.ok)))).every(Boolean);
    check("manifest:名前・start_url・standalone・アイコン(192・512・maskable)", m.short_name && m.start_url === "./" && m.display === "standalone" && m.icons.some(i => i.purpose === "maskable") && iconsOk);
    const ocrJs = await getText("../js/ui/ocr.js");
    const list = [...ocrJs.matchAll(/"(ocr\/[^"]+)"/g)].map(x => x[1]);
    const badO = [];
    for (const u of list) { const r = await fetch("../" + u, { method: "HEAD", cache: "no-store" }); if (!r.ok) badO.push(u); }
    check(`読み取りの部品(${list.length}ファイル)がすべて取れる`, !badO.length && list.some(u => u.includes("jpn.traineddata")), badO.join("、"));
    const appJs = await getText("../js/app.js");
    check("オフライン用の保存先の名前が sw.js と同じ", (sw.match(/OCR_VERSION = "([^"]+)"/) || [])[1] === (appJs.match(/OCR_CACHE = "([^"]+)"/) || [])[1]);

    section("16. 料理一覧・食材の画面・ホーム画面の読み取り(iPhone 6枚・Android〔Pixel 9a〕3枚。項目ごとの正解数)");
    if (!document.getElementById("runScreens").checked) { T.log("skip", "「画面の読み取り」にチェックを入れると行います"); return; }
    const variants = [["PNG", false], ["薄いJPEG", true], ["縮めた薄いJPEG(幅641)", 641]];
    const sets = [
      ["iPhone(1170x2532)", await getJson("ocr-samples/screens/truth-screens.json"), ScreensEval.DIR],
      ["Android(Pixel 9a 1080x2424)", (await getJson("ocr-samples/android/truth-android.json")).screens, "../tests/ocr-samples/android/"]];
    window.__screensResults = {};
    for (const [setName, truth, dir] of sets) {
      const results = [];
      for (const [label, fade] of variants) {
        document.getElementById("summary").textContent = `画面の読み取り:${setName} ${label}`;
        results.push([label, await ScreensEval.run(truth, fade, () => {}, dir)]);
      }
      const keys = [...new Set(results.flatMap(([, r]) => Object.keys(r.tally)))];
      T.log("ok", `${setName}:項目ごとの正解数`, keys.map(k => `${k}  ` + results.map(([l, r]) => { const t = r.tally[k]; return t ? `${l} ${t.ok}/${t.n}` : `${l} -`; }).join("  ")).join("\n"));
      window.__screensResults[setName] = results;
      for (const [label, r] of results) {
        const bad = Object.entries(r.tally).filter(([, t]) => t.ok < t.n);
        check(`${setName} ${label}:すべての項目が正解`, !bad.length, r.misses.join("\n"));
      }
    }
  }
  return { run };
})();
