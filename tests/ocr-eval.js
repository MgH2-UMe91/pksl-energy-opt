/* OCRのテスト用の部品:画像の読み込み、色の薄いJPEGの再現、読み取りと正解の比べ方 */
"use strict";
const OcrEval = (() => {
  const loadImage = src => new Promise((ok, ng) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ng(new Error("画像を開けません: " + src)); im.src = src; });

  // チャット経由で色が薄くなったJPEGを再現する。依頼書の3色(PNG → 薄いJPEG)と白を通る、色ごとの一次式で変換してから JPEG にする
  const PAIRS = [
    [[26, 214, 104], [100, 211, 116]],   // 見出しの緑
    [[243, 184, 68], [212, 147, 55]],    // スキル枠のオレンジ
    [[254, 121, 88], [237, 128, 97]],    // 名札の赤
    [[255, 255, 255], [255, 255, 255]]   // 白
  ];
  function solve4(A, y) {   // 4x4 の連立一次方程式
    const M = A.map((r, i) => [...r, y[i]]);
    for (let c = 0; c < 4; c++) {
      let p = c; for (let r = c + 1; r < 4; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < 4; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 5; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((r, i) => r[4] / r[i]);
  }
  const A = PAIRS.map(([p]) => [p[0], p[1], p[2], 1]);
  const COEF = [0, 1, 2].map(ch => solve4(A, PAIRS.map(([, q]) => q[ch])));
  const fadePixel = (r, g, b) => COEF.map(c => Math.max(0, Math.min(255, Math.round(c[0] * r + c[1] * g + c[2] * b + c[3]))));

  // width を渡すと、その幅に縮めてから(チャット経由で縮んだ JPEG の再現)
  async function fadedJpeg(img, quality = 0.8, width = 0) {
    const c = document.createElement("canvas");
    const f = width && width < img.naturalWidth ? width / img.naturalWidth : 1;
    c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const im = ctx.getImageData(0, 0, c.width, c.height), d = im.data;
    for (let i = 0; i < d.length; i += 4) { const q = fadePixel(d[i], d[i + 1], d[i + 2]); d[i] = q[0]; d[i + 1] = q[1]; d[i + 2] = q[2]; }
    ctx.putImageData(im, 0, 0);
    const blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", quality));
    const url = URL.createObjectURL(blob);
    try { return await loadImage(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }

  // 正解(IVimporter の truth と、このアプリで足した SP・時間・所持数)と、下書きを項目ごとに比べる
  // 返り値 { 項目: true/false }(正解が分からない項目は入れない)
  function score(d, t) {
    const r = {};
    const want = t.species || t.pick || "";
    // 種族:同じ進化の系統なら正解(進化前の個体も、BOXには進化後で入れるため)
    if (want) r.species = !!d.shown && (d.shown === want || Match.line(want).includes(d.shown));
    if (t.nickname !== undefined && t.nickname !== "") r.nickname = d.nickname === t.nickname;
    if (t.level != null) r.level = Number(d.lv) === t.level;
    if (t.skillLevel != null) r.skillLevel = Number(d.sl) === t.skillLevel;
    if (t.nature) r.nature = d.nature === t.nature;
    if (t.nature) { const e = PKO.natureToNuNd(t.nature); r.nuNd = d.nu === e.nu && d.nd === e.nd; }
    if (t.sub) t.sub.forEach((s, i) => { r["sub" + i] = (d.subsRaw[i] || "") === s; });
    if (t.ing) t.ing.forEach((g, i) => { if (g) r["ing" + i] = d.ing[i] === g; });
    if (t.sp != null) r.sp = Number(d.sp) === t.sp;
    if (t.time != null) r.time = d.timeRead === t.time;
    if (t.inv != null) r.inv = d.invRead === t.inv;
    if (t.effUp !== undefined) { const e = d.read.extra.eff; r.effects = (e.up ? e.up.code : null) === t.effUp && (e.down ? e.down.code : null) === t.effDown; }
    return r;
  }
  return { loadImage, fadedJpeg, fadePixel, score, COEF };
})();
