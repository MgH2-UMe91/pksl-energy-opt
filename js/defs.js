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
    ["cyan", "シアンの砂浜EX"]
  ];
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

  PKO.DAY_NAMES = ["月", "火", "水", "木", "金", "土", "日"];
  PKO.BLOCK_LABELS = ["朝〜昼", "昼〜夜", "睡眠中"];
  PKO.MEAL_NAMES = ["朝", "昼", "夜"];
  PKO.MEAL_ICONS = ["🌅", "☀️", "🌙"];
  PKO.MEAL_T = [1, 7, 13];                 // 起床後の料理の時刻(時間)。optimizer.js の MEAL_T
  PKO.BLOCK_START = [0, 7.75, 15.5];       // 起床後の時間帯の始まり。optimizer.js の SIM_BLOCKS
  PKO.OCR_CACHE = "pkopt-ocr-2026-12-09a"; // sw.js の OCR_VERSION と一致させる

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
})(typeof globalThis !== "undefined" ? globalThis : this);
