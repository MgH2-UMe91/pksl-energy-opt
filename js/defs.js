/* 元ツール(engine/optimizer.js v6.10)の画面側にある定数の写し。
 * engine/optimizer-core.js には入らない部分なので、ここに同じ値を置く。
 * tests/index.html で engine/optimizer.js の値と一致するかを確かめている(元ツールが変わったら気づける)。 */
(function (root) {
  "use strict";
  const PKO = root.PKO = root.PKO || {};

  PKO.APP_NAME = "pksl-energy-opt";
  PKO.ENGINE_VERSION = "v6.10";
  PKO.BOX_MAX = 300;
  PKO.PAPA_MAX = 200;           // 元ツールの保存上限(PKS.SAVED_MAX)
  PKO.STOCK_MAX = 800;          // 元ツールの週末備蓄の上限

  // フィールドごとの好物のきのみ(optimizer.js の FIELD_FAVS)
  PKO.FIELD_FAVS = {
    f_sian:  ["みず", "ひこう", "フェアリー"],
    f_tope:  ["じめん", "いわ", "ほのお"],
    f_uno:   ["こおり", "あく", "ノーマル"],
    f_lapis: ["くさ", "かくとう", "エスパー"],
    f_gold:  ["でんき", "はがね", "ゴースト"],
    f_amber: ["ドラゴン", "どく", "むし"]
  };
  // フィールドの選択欄は、マップ名だけを出す(好物のきのみは選んだあとに決まる)
  PKO.MODES = [
    ["normal", "ワカクサ本島"],
    ["f_sian", "シアンの砂浜"],
    ["f_tope", "トープ洞窟"],
    ["f_uno", "ウノハナ雪原"],
    ["f_lapis", "ラピスラズリ湖畔"],
    ["f_gold", "ゴールド旧発電所"],
    ["f_amber", "アンバー渓谷"],
    ["wakakusa", "ワカクサ本島EX"],
    ["cyan", "シアンの砂浜EX"],
    ["tope_ex", "トープ洞窟EX(仮)"],
    ["uno_ex", "ウノハナ雪原EX(仮)"],
    ["lapis_ex", "ラピスラズリ湖畔EX(仮)"]
  ];
  // ゲーム未実装のEX(仮):シアンの砂浜EXの補正を流用する。favs は選んだときに入れるメイン・サブ1・サブ2(あとから変えられる)
  PKO.EX_KARI = {
    tope_ex:  { name: "トープ洞窟EX", favs: ["じめん", "いわ", "ほのお"] },
    uno_ex:   { name: "ウノハナ雪原EX", favs: ["こおり", "あく", "ノーマル"] },
    lapis_ex: { name: "ラピスラズリ湖畔EX", favs: ["エスパー", "くさ", "かくとう"] }
  };
  PKO.exKariNote = m => PKO.EX_KARI[m] ? `${PKO.EX_KARI[m].name}はゲーム未実装のため、シアンの砂浜EXと同じ補正(メイン時間−20%・スキルLv+1・所持+5／好物以外+35%)で仮計算しています` : "";
  PKO.isExMode = m => m === "wakakusa" || m === "cyan" || !!PKO.EX_KARI[m];
  PKO.GENRES = [["カレー", "カレー・シチュー"], ["サラダ", "サラダ"], ["デザート", "デザート・ドリンク"]];

  // せいかく → [上昇, 下降](optimizer.js の NATURE_EFFECT。s=おてスピ e=げんき f=食材 k=スキル x=EXP)
  PKO.NATURE_EFFECT = {
    "さみしがり":["s","e"],"いじっぱり":["s","f"],"やんちゃ":["s","k"],"ゆうかん":["s","x"],
    "ずぶとい":["e","s"],"わんぱく":["e","f"],"のうてんき":["e","k"],"のんき":["e","x"],
    "ひかえめ":["f","s"],"おっとり":["f","e"],"おおっとり":["f","e"],"うっかりや":["f","k"],"うっとりや":["f","k"],"れいせい":["f","x"],
    "おだやか":["k","s"],"おとなしい":["k","e"],"しんちょう":["k","f"],"なまいき":["k","x"],
    "おくびょう":["x","s"],"せっかち":["x","e"],"ようき":["x","f"],"むじゃき":["x","k"],
    "がんばりや":[],"すなお":[],"きまぐれ":[],"てれや":[],"まじめ":[]
  };
  // サブスキルの正式名 → 元ツールの略称(optimizer.js の SUB_NAME_MAP)
  PKO.SUB_NAME_MAP = {
    "おてつだいスピードM":"おてスピM","おてつだいスピードS":"おてスピS","おてつだいボーナス":"おてぼ",
    "食材確率アップM":"食材確率M","食材確率アップS":"食材確率S","スキル確率アップM":"スキル確率M","スキル確率アップS":"スキル確率S"
  };

  // ゲームにあるサブスキルの正式名(ocr/data/dict.js の SUBSKILLS と同じ並び。BOX の編集の選択肢に使う。計算に効かないもの=経験値ボーナスなども含む)
  PKO.SUB_FORMAL = [
    "きのみの数S", "ゆめのかけらボーナス", "げんき回復ボーナス", "おてつだいボーナス", "リサーチEXPボーナス", "睡眠EXPボーナス",
    "スキルレベルアップS", "スキルレベルアップM", "スキル確率アップS", "スキル確率アップM", "おてつだいスピードS", "おてつだいスピードM",
    "食材確率アップS", "食材確率アップM", "最大所持数アップS", "最大所持数アップM", "最大所持数アップL"
  ];

  // イベント効果の種類(optimizer.js の EV_KINDS)
  PKO.EV_KINDS = {
    dishMult:  { label: "料理エナジー ×倍",                 target: false, def: 1.5, step: 0.1 },
    potAdd:    { label: "鍋の容量 +個",                    target: false, def: 30,  step: 1 },
    potMult:   { label: "鍋の容量 ×倍(日曜の2倍に重なる)", target: false, def: 1.5, step: 0.1 },
    skillLv:   { label: "メインスキルレベル +(レベル)", target: true, def: 1, step: 1, tdef: "all" },
    ingPlus:   { label: "食材獲得数 +個",                  target: true,  def: 1,   step: 1,   tdef: "spec:食材" },
    invPlus:   { label: "最大所持数 +個",                  target: true,  def: 10,  step: 1,   tdef: "spec:食材" },
    skillRate: { label: "スキル発生確率 ×倍",               target: true,  def: 1.25, step: 0.05, tdef: "spec:スキル" },
    extraDrop: { label: "追加で拾う食材(1回のお手伝いごと・個数)", target: true, def: 1, step: 1, tdef: "spec:食材", ing: true },
    ingSel:    { label: "食材セレクトの食材数 ×倍",         target: true,  def: 1.5, step: 0.1, tdef: "all" },
    cookHeal:  { label: "料理のたびに全員のげんき回復 +",   target: false, def: 5,   step: 1 },
    ingBoost:  { label: "特定の食材のエナジー ×倍(その食材を含む料理と、追加分)", target: false, def: 1.5, step: 0.1, ing: true }
  };

  // イベントのプリセット(選ぶと、そのイベントの代表的な効果をまとめて入れる)
  PKO.EV_PRESETS = [
    {
      id: "holiday2026",
      label: "ホリデー2026（こおり強化）",
      effects: [
        { kind: "ingPlus",   target: "type:こおり", value: 1,    ing: "" },
        { kind: "skillRate", target: "type:こおり", value: 1.25, ing: "" },
        { kind: "skillLv",   target: "type:こおり", value: 3,    ing: "" }
      ]
    },
    {
      id: "newyear2027w1",
      label: "ニューイヤー2027 1週目（スキル強化）",
      effects: [
        { kind: "skillRate", target: "all", value: 1.25, ing: "" },
        { kind: "skillLv",   target: "all", value: 1,    ing: "" }
      ]
    },
    {
      id: "newyear2027w2",
      label: "ニューイヤー2027 2週目（料理強化）",
      effects: [
        { kind: "dishMult", target: "all", value: 1.25, ing: "" }
      ]
    }
  ];

  PKO.DAY_NAMES = ["月", "火", "水", "木", "金", "土", "日"];
  PKO.BLOCK_LABELS = ["朝〜昼", "昼〜夜", "睡眠中"];
  PKO.MEAL_NAMES = ["朝", "昼", "夜"];
  PKO.MEAL_ICONS = ["🌅", "☀️", "🌙"];
  PKO.MEAL_T = [1, 7, 13];                 // 起床後の料理の時刻(時間)。optimizer.js の MEAL_T
  PKO.BLOCK_START = [0, 7.75, 15.5];       // 起床後の時間帯の始まり。optimizer.js の SIM_BLOCKS
  PKO.OCR_CACHE = "pkopt-ocr-2026-12-30a"; // sw.js の OCR_VERSION と一致させる

  // 計算の速さ(4択)。計算メニューと結果の表示で共有する。50匹の目安(PC)
  PKO.EFFORT_MODES = [
    { id: "quick",  name: "さくっとフーディン", time: "50匹で約15〜20秒目安", rec: false },
    { id: "fast",   name: "はやおきネイティオ", time: "50匹で約50秒目安",     rec: true },
    { id: "normal", name: "いつものメタグロス", time: "50匹で約1分目安",      rec: false },
    { id: "deep",   name: "ゆっくりヤドキング", time: "50匹で約1分15秒目安",  rec: false }
  ];
  PKO.effortModeOf = id => PKO.EFFORT_MODES.find(m => m.id === id) || null;

  // 全20食材の絵文字マップ(BOXカード・立て直し在庫チップ・食材集計で共通使用)
  PKO.ING_EMOJI = {
    "とくせんリンゴ": "🍎", "モーモーミルク": "🥛", "ワカクサ大豆": "🫘", "あまいミツ": "🍯",
    "マメミート": "🍖", "あったかジンジャー": "🫚", "あんみんトマト": "🍅", "とくせんエッグ": "🥚",
    "ピュアなオイル": "🍾", "ほっこりポテト": "🥔", "げきからハーブ": "🍁", "ワカクサコーン": "🌽",
    "リラックスカカオ": "🍫", "めざましコーヒー": "☕", "つやつやアボカド": "🥑", "あじわいキノコ": "🍄‍🟫",
    "ふといナガネギ": "🎍", "ずっしりカボチャ": "🎃", "おいしいしっぽ": "🍤", "ひとくちナッツ": "🥜"
  };
  PKO.ingEmoji = name => {
    if (!name) return "🍽";
    if (PKO.ING_EMOJI[name]) return PKO.ING_EMOJI[name];
    const k = String(name).replace(/\s+/g, "");
    for (const [n, e] of Object.entries(PKO.ING_EMOJI)) if (n === k || n.toLowerCase() === k.toLowerCase()) return e;
    return "🍽";
  };

  // レシピの略称マップ(1週間タブの曜日カードなどで見やすく表示)
  PKO.RECIPE_SHORT = {
    // カレー
    "とくせんリンゴカレー": "リンゴカレー",
    "あぶりテールカレー": "テールカレー",
    "サンパワートマトカレー": "トマトカレー",
    "ぜったいねむりバターカレー": "バターカレー",
    "からくちネギもりカレー": "ネギもりカレー",
    "キノコのほうしカレー": "キノコカレー",
    "おやこあいカレー": "おやこあいカレー",
    "満腹チーズバーグカレー": "チーズバーグ",
    "ほっこりホワイトシチュー": "ホワイトシチュー",
    "たんじゅんホワイトシチュー": "たんじゅんシチュー",
    "マメバーグカレー": "マメバーグ",
    "ベイビィハニーカレー": "ハニーカレー",
    "ニンジャカレー": "ニンジャカレー",
    "ワカクサカレーパン": "カレーパン",
    "ひでりカツレツカレー": "カツレツカレー",
    "とけるオムカレー": "オムカレー",
    "ビルドアップマメカレー": "マメカレー",
    "じゅうなんコーンシチュー": "コーンシチュー",
    "れんごくコーンキーマカレー": "れんごくキーマ",
    "ピヨピヨパンチ辛口カレー": "ピヨピヨカレー",
    "めざめるパワーシチュー": "めざパシチュー",
    "いあいぎりすき焼きカレー": "すき焼きカレー",
    "なりきりバケッチャシチュー": "バケッチャシチュー",
    "とびはねるカレーうどん": "カレーうどん",
    "しんりょくアボカドグラタン": "アボカドグラタン",
    "タネばくだんナンカレー": "ナンカレー",
    // サラダ
    "とくせんリンゴサラダ": "リンゴサラダ",
    "マメハムサラダ": "マメハムサラダ",
    "あんみんトマトサラダ": "トマトサラダ",
    "ゆきかきシーザーサラダ": "シーザーサラダ",
    "ねっぷうとうふサラダ": "ねっぷうとうふ",
    "うるおいとうふサラダ": "うるおいとうふ",
    "みだれづきコーンサラダ": "コーンサラダ",
    "メロメロりんごのチーズサラダ": "りんごチーズサラダ",
    "めんえきネギサラダ": "ネギサラダ",
    "モーモーカプレーゼ": "カプレーゼ",
    "ばかぢからワイルドサラダ": "ワイルドサラダ",
    "ムラっけチョコミートサラダ": "チョコミート",
    "くいしんぼうポテトサラダ": "ポテトサラダ",
    "オーバーヒートサラダ": "オバヒサラダ",
    "キノコのほうしサラダ": "キノコサラダ",
    "ヤドンテールのペッパーサラダ": "ペッパーサラダ",
    "めいそうスイートサラダ": "スイートサラダ",
    "ニンジャサラダ": "ニンジャサラダ",
    "ワカクササラダ": "ワカクササラダ",
    "クロスチョップドサラダ": "チョップドサラダ",
    "まけんきコーヒーサラダ": "コーヒーサラダ",
    "ごろごろねっとうサラダ": "ねっとうサラダ",
    "じならしワカモレチップス": "ワカモレチップス",
    "りんごさんヨーグルトサラダ": "ヨーグルトサラダ",
    "はなふぶきミモザサラダ": "ミモザサラダ",
    "くだけるアボカドサラダ": "アボカドサラダ",
    "くさむすびサラダラップ": "サラダラップ",
    // デザート
    "みつあつめチョコワッフル": "チョコワッフル",
    "ドキドキこわいかおパンケーキ": "こわいかおパンケーキ",
    "ドオーのエクレア": "ドオーエクレア",
    "スパークスパイスコーラ": "スパイスコーラ",
    "フラワーギフトマカロン": "マカロン",
    "おちゃかいコーンスコーン": "コーンスコーン",
    "グラスミキサースムージー": "グラスミキサー",
    "プリンのプリンアラモード": "プリンアラモード",
    "かたやぶりコーンティラミス": "コーンティラミス",
    "はやおきコーヒーゼリー": "コーヒーゼリー",
    "だいばくはつポップコーン": "ポップコーン",
    "ちからもちソイドーナッツ": "ソイドーナッツ",
    "ネロリのデトックスティー": "デトックスティー",
    "ふくつのジンジャークッキー": "ジンジャークッキー",
    "あくまのキッスフルーツオレ": "フルーツオレ",
    "あまいかおりチョコケーキ": "チョコケーキ",
    "はなびらのまいチョコタルト": "チョコタルト",
    "はりきりプロテインスムージー": "プロテインスムージー",
    "おおきいマラサダ": "マラサダ",
    "マイペースやさいジュース": "やさいジュース",
    "かるわざソイケーキ": "ソイケーキ",
    "ひのこのジンジャーティー": "ジンジャーティー",
    "じゅくせいスイートポテト": "スイートポテト",
    "ねがいごとアップルパイ": "アップルパイ",
    "クラフトサイコソーダ": "サイコソーダ",
    "とくせんリンゴジュース": "リンゴジュース",
    "モーモーホットミルク": "ホットミルク",
    "おいしいシッポロールケーキ": "シッポロールケーキ"
  };
  PKO.shortRecipe = name => {
    if (!name) return "";
    if (PKO.RECIPE_SHORT[name]) return PKO.RECIPE_SHORT[name];
    return String(name).length > 10 ? String(name).slice(0, 9) + "…" : String(name);
  };

  // ---- 種族名マスキング表示(ニックネームを隠す設定) ----
  PKO.isMaskSpecies = function () {
    if (PKO.state && typeof PKO.state.maskSpecies === "boolean") return PKO.state.maskSpecies;
    if (typeof PKO.load === "function") {
      const ui = PKO.load("ui", null);
      if (ui && typeof ui === "object") return !!ui.maskSpecies;
    }
    return false;
  };
  // 個体の表示名。マスキングOFF時は従来通りニックネームのまま、ON時は種族名に置換し、
  // opts.hasLevel が偽(元々レベル表示がない箇所)のときのみ " Lv.XX" を補完する。
  PKO.formatPokeName = function (item, opts) {
    if (!item || typeof item !== "object") return "";
    opts = opts || {};
    let species = item.p || item.name || "";
    let lv = item.lv != null ? item.lv : item.level;
    const box = Array.isArray(opts.box) ? opts.box : (PKO.state && Array.isArray(PKO.state.box) ? PKO.state.box : null);
    if ((!species || lv == null) && box) {
      const found = (item.id != null ? box.find(b => b && b.id === item.id) : null)
        || (item.label ? box.find(b => b && b.label === item.label) : null);
      if (found) {
        if (!species) species = found.p || found.name || "";
        if (lv == null) lv = found.lv != null ? found.lv : found.level;
      }
    }
    const masked = opts.mask !== undefined ? !!opts.mask : PKO.isMaskSpecies();
    const label = item.label || "";
    if (!masked) {
      if (opts.boxDisplay) {
        const def = species && lv != null ? `${species} Lv${lv}` : "";
        return (label && label !== def) ? label : (species || label);
      }
      return label || species;
    }
    // 種族名が分からないときは、隠す設定が ON ならニックネームを出さない(古い結果で、BOXから消えた子など)
    const base = species || (label ? "(不明)" : "");
    if (!base) return "";
    if (opts.hasLevel) return base;
    const nLv = Number(lv);
    return (lv !== "" && lv != null && Number.isFinite(nLv)) ? `${base} Lv.${nLv}` : base;
  };
  // 注意欄(r.warnings)内の個体名をマスキング置換する
  PKO.maskWarningText = function (text, r, opts) {
    const s = String(text ?? "");
    const masked = opts && opts.mask !== undefined ? !!opts.mask : PKO.isMaskSpecies();
    if (!masked || !s || !r) return s;
    const list = [];
    if (Array.isArray(r.pokes)) list.push(...r.pokes);
    if (r.whistle && Array.isArray(r.whistle.members)) list.push(...r.whistle.members);
    if (!list.length) return s;
    const map = new Map();
    for (const p of list) {
      if (!p || !p.label) continue;
      const rep = PKO.formatPokeName(p, opts);
      if (rep && !map.has(p.label)) map.set(p.label, rep);
    }
    if (!map.size) return s;
    // ① 未登録データ・② スキル未対応の固定テンプレート
    const p1 = "食材確率またはスキル確率のデータが未登録のため、0として計算しています:";
    if (s.startsWith(p1)) {
      return p1 + s.slice(p1.length).split("、").map(tok => map.get(tok) || tok).join("、");
    }
    const p2 = "スキル効果を反映していない候補(実際より弱く評価されます):";
    if (s.startsWith(p2)) {
      return p2 + s.slice(p2.length).split("、").map(tok => {
        const m = /^(.+)(\([^()]+\))$/.exec(tok);
        return m && map.has(m[1]) ? map.get(m[1]) + m[2] : (map.get(tok) || tok);
      }).join("、");
    }
    // ③ 育成チーム同期の「いちばん低い子:LABEL 数値」
    if (s.includes("(いちばん低い子:")) {
      return s.replace(/(\(いちばん低い子:)(.+)( \d+\))/, (all, pre, lbl, suf) => map.has(lbl) ? pre + map.get(lbl) + suf : all);
    }
    // ④ ①〜③以外の文は置き換えない(「の」「幻」のような短いニックネームで、文が崩れるため)
    return s;
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
