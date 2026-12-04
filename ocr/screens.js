/* 食材の画面(バッグ→食材)・料理一覧(レシピ)・ホーム画面の読み取り。
 * 見つけ方は元ツール(engine/optimizer.js v6.10 の ocrDetectRecipeCards / ocrDetectBagCells / ocrIdentifyRecipe)を参考にした:
 *  ・料理カード … 左上のオレンジの「Lv.○○」の札を色で探し、名前と右上の表示エナジーの位置を決める
 *  ・食材のマス … 薄い黄色の丸を色で探し、右下の「x68」と下の食材名の位置を決める
 *  ・料理は、表示エナジー(料理とレベルで決まる)から特定する。名前とLvの読みは補助
 * このアプリで変えたところ:
 *  ・色の判定に幅を持たせた(チャット経由の色の薄いJPEG)
 *  ・下で切れたカード・マス(名前や数字が画面の外・下の帯にかかる)は使わない
 *  ・画面上部から、料理のジャンル・なべ容量・総エナジー(料理一覧)、時刻と総エナジー(ホーム)を読む
 *  ・確認画面用の切り抜きと、自信の度合いを返す
 *  ・位置の割合と色の範囲は、iPhone の見本(幅1170。料理一覧2枚・食材の画面2枚・ホーム画面1枚、2026-12-01)で合わせ直した。
 *    正解表は tests/ocr-samples/screens/truth-screens.json、比べ方は tests/screens-eval.js
 *  ・幅が 1053 より小さい画像は 1170 に拡大してから読む
 *    カレー・シチューの料理一覧1枚(2行の料理名を含む)も追加で確かめた。
 *  ・Android の見本(Google Pixel 9a、1080x2424。料理一覧・食材の画面・ホーム画面 各1枚、2026-12-02、tests/ocr-samples/android)でも確かめた。
 *    幅に対する割合は iPhone と同じだった。足したのは、上の帯で丸の上が隠れた段の食材(clippedTopRows)と、
 *    一覧の下の線をカードの縁と取り違えない判定(listBottom)。Android のスクショには時刻が写らないので、時刻はファイル名から(timeFromName)
 * 【未確認】チャット経由の本物の JPEG、iPad・横長の画面、Android のほかの機種。
 * 先に ocr/reader.js(Tesseract の準備)を読み込むこと。 */
"use strict";
const Screens = (() => {
  const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

  // 幅が 1053 より小さい画像(チャット経由で縮んだ JPEG など)は、幅 1170 に拡大してから読む(詳細画面の読み取りと同じ)
  function loadPixels(img) {
    const c = document.createElement("canvas");
    const f = img.naturalWidth < 1053 ? 1170 / img.naturalWidth : 1;
    c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    return { c, W: c.width, H: c.height, d };
  }

  // 色でかたまりを探す(元ツールの ocrBlobs と同じ)。
  // thin>0 のときは、上下左右 thin 画素先も同じ色の画素だけを使う(細い枠線で札とカードの縁がつながるのを切る)。箱は thin だけ広げて返す
  function blobs(P, pred, thin = 0) {
    const { W, H, d } = P, N = W * H;
    let mask = new Uint8Array(N);
    for (let i = 0; i < N; i++) { const o = i * 4; if (pred(d[o], d[o + 1], d[o + 2])) mask[i] = 1; }
    if (thin > 0) {
      const m2 = new Uint8Array(N), k = thin, kW = thin * W;
      for (let y = k; y < H - k; y++) for (let x = k; x < W - k; x++) {
        const i = y * W + x;
        if (mask[i] && mask[i - k] && mask[i + k] && mask[i - kW] && mask[i + kW]) m2[i] = 1;
      }
      mask = m2;
    }
    const seen = new Uint8Array(N), boxes = [], stack = [];
    for (let s = 0; s < N; s++) {
      if (!mask[s] || seen[s]) continue;
      let x0 = W, y0 = H, x1 = 0, y1 = 0, area = 0;
      stack.length = 0; stack.push(s); seen[s] = 1;
      while (stack.length) {
        const p = stack.pop(), x = p % W, y = (p - x) / W;
        area++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
        if (x < W - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
        if (y > 0 && mask[p - W] && !seen[p - W]) { seen[p - W] = 1; stack.push(p - W); }
        if (y < H - 1 && mask[p + W] && !seen[p + W]) { seen[p + W] = 1; stack.push(p + W); }
      }
      boxes.push(thin > 0 ? { x0: Math.max(0, x0 - thin), y0: Math.max(0, y0 - thin), x1: Math.min(W, x1 + 1 + thin), y1: Math.min(H, y1 + 1 + thin), area }
        : { x0, y0, x1: x1 + 1, y1: y1 + 1, area });
    }
    return boxes;
  }

  // 一覧の下の端:ここより下は帯やボタンで隠れている。
  //  料理一覧 … 一覧と「とじる」の間の灰色の横線 / 食材の画面 … 下のオレンジの帯
  // 画面の中ほどから下へ、横幅の 85% 以上が灰色の線か、オレンジの帯(8行以上続く。カードの縁の細い線は数えない)になる最初の行。
  // 見つからなければ画面の下の 8% を除く
  function listBottom(P) {
    const { W, H, d } = P, xa = Math.round(0.06 * W), xb = Math.round(0.94 * W), need = 0.85 * (xb - xa);
    const isGrey = o => { const r = d[o], g = d[o + 1], b = d[o + 2]; return Math.max(r, g, b) - Math.min(r, g, b) < 14 && r > 170 && r < 234; };
    // 料理一覧の灰色の線は、カード(画面の幅の 10%〜90%)より外の、画面の端近く(5〜9%・91〜95%)まで伸びている。
    // カードの縁の灰色の行と見分けるため、両端の部分も灰色であることを求める(Android の見本で、カードの縁を線と取り違えた)。
    // 縮んだ画像では線がぼやけて薄くなるので、全体は 6 割で数える
    const span = (y, x0, x1) => { let n = 0; for (let x = Math.round(x0 * W); x < x1 * W; x++) if (isGrey((y * W + x) * 4)) n++; return n / Math.max(1, Math.round((x1 - x0) * W)); };
    let run = 0;
    for (let y = Math.round(0.5 * H); y < H; y++) {
      let grey = 0, orange = 0;
      for (let x = xa; x < xb; x++) {
        const o = (y * W + x) * 4, r = d[o], g = d[o + 1], b = d[o + 2];
        if (isGrey(o)) grey++;
        else if (r > 200 && r - b > 90 && r - g > 15 && g > 120) orange++;
      }
      if (grey >= 0.6 * (xb - xa) && span(y, 0.05, 0.09) >= 0.6 && span(y, 0.91, 0.95) >= 0.6) return y;
      run = orange >= need ? run + 1 : 0;
      if (run >= 8) return y - 7;
    }
    return Math.round(H * 0.92);
  }

  // 元ツール:Lvの札 (254,187,68)±。薄いJPEGでもオレンジに見える範囲まで広げる
  const isLvTag = (r, g, b) => r > 200 && r - b > 110 && r - g > 30 && r - g < 110 && g > 140;
  // 元ツール:食材の丸 r≥246, 236≤g≤254, 200≤b≤234, r−b≥16。薄いJPEGでは白に寄るので下限を下げる
  const isCream = (r, g, b) => r >= 238 && g >= 225 && g <= 255 && b >= 185 && b <= 238 && r - b >= 14 && r - b <= 60;

  // 札の中の白い字で分かれたかけらをつなぐ:すき間が gap 以下で、つないでも札の大きさ(maxW × maxH)を超えないものだけ
  function joinNear(boxes, gap, maxW, maxH) {
    const out = boxes.map(b => ({ ...b }));
    let merged = true;
    while (merged) {
      merged = false;
      for (let i = 0; i < out.length && !merged; i++) for (let j = i + 1; j < out.length && !merged; j++) {
        const a = out[i], b = out[j];
        const gx = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1), gy = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1);
        if (gx > gap || gy > gap) continue;
        const u = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), area: a.area + b.area };
        if (u.x1 - u.x0 > maxW || u.y1 - u.y0 > maxH) continue;
        out[i] = u; out.splice(j, 1); merged = true;
      }
    }
    return out;
  }

  // 札の上はカードの外の白(料理の絵の中のオレンジを札と間違えないため)
  function whiteAbove(P, t, dy) {
    const y = t.y0 - dy;
    if (y < 0) return false;
    let n = 0, all = 0;
    for (let x = t.x0; x < t.x1; x++) { const o = (y * P.W + x) * 4; all++; if (Math.min(P.d[o], P.d[o + 1], P.d[o + 2]) > 225) n++; }
    return n >= 0.8 * all;
  }

  // 寸法は iPhone の見本(幅1170)で測った値を、幅に対する割合で持つ(s = W/1170)。
  // 料理カード:札の左上を基準に、カードの下の縁まで 207、名前は札の右 43〜、表示エナジー(白い字)は 0.7735W〜0.89W
  function detectRecipeCards(P) {
    const { W, H } = P, s = W / 1170, bottom = listBottom(P);
    const tags = joinNear(blobs(P, isLvTag, Math.max(2, Math.round(3 * s))).filter(b => b.x0 < 0.45 * W && b.area >= 20), 24 * s, 150 * s, 50 * s)
      .filter(t => { const w = t.x1 - t.x0, h = t.y1 - t.y0; return w >= 90 * s && w <= 150 * s && h >= 28 * s && h <= 50 * s && t.x0 < 0.4 * W && t.area > 0.25 * w * h && whiteAbove(P, t, Math.round(5 * s)); })
      .sort((a, b) => a.y0 - b.y0);
    return tags.map(t => {
      const card = {
        lv: { x0: t.x0, y0: t.y0, x1: t.x1, y1: t.y1 },
        name: { x0: Math.round(t.x1 + 30 * s), y0: Math.round(t.y0 + 22 * s), x1: Math.round(0.73 * W), y1: Math.round(t.y0 + 132 * s) },
        energy: { x0: Math.round(0.7735 * W), y0: Math.round(t.y0 + 6 * s), x1: Math.round(0.89 * W), y1: Math.round(t.y0 + 60 * s) },
        whole: { x0: 0, y0: Math.max(0, Math.round(t.y0 - 8 * s)), x1: W, y1: Math.min(H, Math.round(t.y0 + 212 * s)) },
        // 確認画面に出す切り抜き:Lvの札と料理名のところだけ(カード全体より文字が大きく見える)
        label: { x0: Math.max(0, Math.round(t.x0 - 10 * s)), y0: Math.max(0, Math.round(t.y0 - 8 * s)), x1: Math.round(0.75 * W), y1: Math.min(H, Math.round(t.y0 + 136 * s)) }
      };
      // カードの下の縁(札の上から 207)が一覧の下の端より下なら、切れている
      card.cut = t.y0 + 207 * s > bottom;
      if (card.cut) card.whole.y1 = Math.min(card.whole.y1, bottom);
      return card;
    });
  }

  // 食材のマス:丸(直径 208)の右下に白い札「x68」、丸の下に食材名(1〜2行)
  function detectBagCells(P) {
    const { W, H } = P, s = W / 1170, bottom = listBottom(P);
    const all = blobs(P, isCream);
    const circles = all
      .filter(c => { const w = c.x1 - c.x0, h = c.y1 - c.y0; return w >= 160 * s && w <= 255 * s && h >= 160 * s && h <= 255 * s && Math.abs(w - h) < 38 * s; })
      .sort((a, b) => a.y0 - b.y0);
    circles.push(...clippedTopRows(all, circles, s));
    circles.sort((a, b) => a.y0 - b.y0);
    // 同じ段(上端の差が 0.05W 以内)ごとに、左から並べる
    const rows = [];
    for (const c of circles) { const r = rows.find(r => Math.abs(r[0].y0 - c.y0) < 0.05 * W); if (r) r.push(c); else rows.push([c]); }
    return rows.flatMap(r => r.sort((a, b) => a.x0 - b.x0)).map(c => {
      const w = c.x1 - c.x0;
      const cell = {
        circle: { x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 }, clipped: !!c.clipped,
        count: { x0: Math.round(c.x0 + 0.56 * w), y0: Math.round(c.y1 - 0.15 * w), x1: Math.round(c.x1 + 0.08 * w), y1: Math.round(c.y1 + 0.03 * w) },
        name: { x0: Math.round(c.x0 - 0.14 * w), y0: Math.round(c.y1 + 0.13 * w), x1: Math.round(c.x1 + 0.14 * w), y1: Math.round(c.y1 + 0.56 * w) },
        whole: { x0: Math.max(0, Math.round(c.x0 - 0.16 * w)), y0: Math.max(0, c.y0), x1: Math.min(W, Math.round(c.x1 + 0.16 * w)), y1: Math.min(H, Math.round(c.y1 + 0.6 * w)) }
      };
      // 名前と個数の両方が写っているマスだけ使う
      cell.cut = cell.name.y1 > bottom || cell.count.y1 > bottom || cell.name.x0 < 0 || cell.name.x1 > W;
      return cell;
    });
  }

  // 一覧の上の帯で丸の上が隠れた段(スクロールの途中。Android の見本で見つかった):
  // 完全な丸から、丸の直径・列の位置・段の間隔を決め、その上の段で、丸の下の縁がそろうかけらがある列を、隠れた丸とみなす。
  // 丸の下側(個数の札と名前)は写っているので、そのまま読める
  function clippedTopRows(all, circles, s) {
    if (circles.length < 2) return [];
    const med = a => a.slice().sort((p, q) => p - q)[a.length >> 1];
    const D = med(circles.map(c => c.x1 - c.x0)), tol = 10 * s;
    const ys = [...new Set(circles.map(c => c.y1))].sort((a, b) => a - b);
    const rowY = []; for (const y of ys) if (!rowY.length || y - rowY[rowY.length - 1] > 0.3 * D) rowY.push(y);
    if (rowY.length < 2) return [];
    const pitch = med(rowY.slice(1).map((y, i) => y - rowY[i]));
    const cols = []; for (const x of circles.map(c => c.x0).sort((a, b) => a - b)) if (!cols.length || x - cols[cols.length - 1] > 0.3 * D) cols.push(x);
    const out = [];
    for (let y1 = rowY[0] - pitch; y1 > 0.45 * D; y1 -= pitch) {
      for (const x0 of cols) {
        const parts = all.filter(b => Math.abs(b.y1 - y1) <= tol && b.x0 >= x0 - tol && b.x1 <= x0 + D + tol && b.area >= 400 * s * s);
        if (!parts.length) continue;
        const top = Math.min(...parts.map(b => b.y0)), bot = Math.max(...parts.map(b => b.y1));
        if (bot - top < 0.45 * D) continue;   // 個数の札まで写っていない
        out.push({ x0, x1: x0 + D, y0: bot - D, y1: bot, clipped: true });
      }
    }
    return out;
  }

  // 料理一覧の上のオレンジの見出し(ジャンル名と「容量 81個」が乗っている)
  function recipeBand(P) {
    const { W, H } = P;
    return blobs(P, isLvTag, Math.max(2, Math.round(3 * W / 1170)))
      .filter(b => b.x1 - b.x0 > 0.8 * W && b.y1 - b.y0 > 0.06 * W && b.y1 - b.y0 < 0.14 * W && b.y0 < 0.35 * H)
      .sort((a, b) => a.y0 - b.y0)[0] || null;
  }

  // 白黒にして拡大(元ツールの ocrCropCanvas をもとに)。字を黒、地を白にする。mode:
  //  "dark"  … 濃い字(明るさ 140 未満)
  //  "white" … 色の地に白い字(どの色も 215 より明るい)。元ツールは地を黒にしていたが、ここでは字を黒にする
  //  "below" … 地より暗い字。切り抜きの明るさの中央(地)と、暗いほう 3%(字)の間で分ける(暗くなった画面の上部など)。
  //            色の濃いもの(総エナジーの左の炎)は字にしない
  //  "above" … 地より明るい字。中央と、明るいほう 3% の間で分ける
  function cropCanvas(P, box, mode, targetH) {
    const x0 = Math.max(0, Math.round(box.x0)), y0 = Math.max(0, Math.round(box.y0)), x1 = Math.min(P.W, Math.round(box.x1)), y1 = Math.min(P.H, Math.round(box.y1));
    const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
    let thr = 0;
    if (mode === "below" || mode === "above") {
      const a = [];
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const o = (y * P.W + x) * 4; a.push(luma(P.d[o], P.d[o + 1], P.d[o + 2])); }
      a.sort((p, q) => p - q);
      const med = a[a.length >> 1];
      thr = mode === "below" ? (med + a[Math.floor(a.length * 0.03)]) / 2 : (med + a[Math.floor(a.length * 0.97)]) / 2;
    }
    const src = document.createElement("canvas"); src.width = w; src.height = h;
    const sctx = src.getContext("2d"), id = sctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = ((y0 + y) * P.W + x0 + x) * 4, r = P.d[o], g = P.d[o + 1], b = P.d[o + 2];
      const ink = mode === "dark" ? luma(r, g, b) < 140 : mode === "white" ? Math.min(r, g, b) > 215
        : mode === "below" ? luma(r, g, b) < thr && Math.max(r, g, b) - Math.min(r, g, b) < 60 : luma(r, g, b) > thr;
      const v = ink ? 0 : 255, q = (y * w + x) * 4;
      id.data[q] = id.data[q + 1] = id.data[q + 2] = v; id.data[q + 3] = 255;
    }
    sctx.putImageData(id, 0, 0);
    const f = Math.max(1, targetH / h), pad = 14;
    const out = document.createElement("canvas");
    out.width = Math.round(w * f) + pad * 2; out.height = Math.round(h * f) + pad * 2;
    const octx = out.getContext("2d");
    octx.fillStyle = "#fff"; octx.fillRect(0, 0, out.width, out.height);
    octx.drawImage(src, pad, pad, Math.round(w * f), Math.round(h * f));
    return out;
  }
  function snap(P, box, maxH = 70) {
    const x0 = Math.max(0, box.x0), y0 = Math.max(0, box.y0), w = Math.min(P.W, box.x1) - x0, h = Math.min(P.H, box.y1) - y0;
    if (w < 2 || h < 2) return "";
    const s = Math.min(1, maxH / h), c = document.createElement("canvas");
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    const ctx = c.getContext("2d"); ctx.imageSmoothingQuality = "high";
    ctx.drawImage(P.c, x0, y0, w, h, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  }

  // ---------- 照合(元ツールの ocrNorm / ocrBestMatch / ocrIdentifyRecipe と同じ考え方) ----------
  function norm(s) {
    return String(s || "").normalize("NFKC")
      .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
      .replace(/[—―－−一‐-]/g, "ー").replace(/[\s・.,，、。:：_~〜'’"“”()（）\[\]]/g, "").toLowerCase();
  }
  function lev(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  function bestMatch(text, names) {
    const nt = norm(text);
    if (nt.length < 2) return null;
    let best = null;
    names.forEach((name, i) => {
      const nn = norm(name);
      let sc = 1 - lev(nt, nn) / Math.max(nt.length, nn.length);
      if (nt.length >= 4 && nn.length > nt.length && nn.startsWith(nt)) sc = Math.max(sc, 0.85);
      if (nn.length >= 5 && nt.length > nn.length && nt.includes(nn)) sc = Math.max(sc, 0.9);
      if (!best || sc > best.score || (sc === best.score && nn.length < best.len)) best = { i, name, score: sc, len: nn.length };
    });
    return best && best.score >= 0.72 ? best : null;
  }
  // 食材名のゆるい照合:濁点・半濁点を外して比べ、いちばん近い名前が2番目より十分近いときだけ採る(縮んだ画像で「ずっしり」を「まずまっしり」と読んだ例)
  const plain = s => norm(s).normalize("NFD").replace(/[゙゚]/g, "");
  function looseMatch(text, names) {
    const nt = plain(text);
    if (nt.length < 3) return null;
    const sc = names.map((name, i) => { const nn = plain(name); return { i, name, score: 1 - lev(nt, nn) / Math.max(nt.length, nn.length) }; }).sort((a, b) => b.score - a.score);
    return sc[0].score >= 0.55 && sc[0].score - (sc[1] ? sc[1].score : 0) >= 0.2 ? { ...sc[0], loose: true } : null;
  }
  const digitsOf = s => String(s).normalize("NFKC").replace(/[Oo〇]/g, "0").replace(/[lI|｜]/g, "1");

  // recipes: [{ jp, lv0 }]、bonus: ENERGY.recipeLevelBonusPercent(Lv1〜70)
  const expectedEnergy = (r, lv, bonus) => r.lv0 + Math.round(r.lv0 * bonus[lv - 1] / 100);
  function identifyRecipe(recipes, bonus, energy, nameText, lvNum) {
    const names = recipes.map(r => r.jp);
    const nb = nameText ? bestMatch(nameText, names) : null;
    const maxLv = bonus.length;
    const lvOf = (ri, tol) => {
      if (!(energy >= 100)) return null;
      let best = null;
      for (let lv = 1; lv <= maxLv; lv++) { const d = Math.abs(expectedEnergy(recipes[ri], lv, bonus) - energy); if (d <= tol && (!best || d < best.d)) best = { lv, d }; }
      return best ? best.lv : null;
    };
    if (nb) { const lv = lvOf(nb.i, 1); if (lv) return { r: nb.i, lv, how: "名前+エナジー", sure: !lvNum || lvNum === lv }; }
    if (energy >= 100) {
      let cands = [];
      for (const tol of [0, 1]) { for (let r = 0; r < recipes.length; r++) { const lv = lvOf(r, tol); if (lv) cands.push({ r, lv }); } if (cands.length) break; }
      const byLv = lvNum ? cands.filter(c => c.lv === lvNum) : [];
      const pick = byLv.length ? byLv : cands;
      const kinds = new Set(pick.map(c => c.r));
      if (kinds.size === 1) return { r: pick[0].r, lv: pick[0].lv, how: "エナジー", sure: !!byLv.length };
      if (nb && pick.some(c => c.r === nb.i)) return { r: nb.i, lv: pick.find(c => c.r === nb.i).lv, how: "エナジー+名前", sure: true };
    }
    if (nb && lvNum >= 1 && lvNum <= maxLv) return { r: nb.i, lv: lvNum, how: "名前+Lv", sure: false };
    if (nb) return { r: nb.i, lv: null, how: "名前だけ", sure: false };
    return null;
  }

  // ---------- 画面上部(ヘッダー)の文字 ----------
  // 料理一覧:「容量 81個」、ジャンル名、総エナジー
  function parseRecipeHeader(text) {
    const t = digitsOf(text).replace(/\s/g, "");
    const cap = t.match(/容量(\d{1,3})個?/) || t.match(/(\d{2,3})個/);
    const genre = /カレー|シチュー/.test(t) ? "カレー" : /サラダ/.test(t) ? "サラダ" : /デザート|ドリンク/.test(t) ? "デザート" : null;
    return { pot: cap ? Number(cap[1]) : null, genre, total: totalFrom(t) };
  }
  // 総エナジー:3桁ごとのカンマが入った、いちばん大きな数
  function totalFrom(text) {
    const t = digitsOf(text);
    const nums = (t.match(/\d{1,3}(?:[,，]\d{3})+|\d{4,9}/g) || []).map(s => Number(s.replace(/[,，]/g, "")));
    return nums.length ? Math.max(...nums) : null;
  }
  // ステータスバーの時刻「21:37」
  function clockFrom(text) {
    const m = digitsOf(text).match(/([01]?\d|2[0-3])[:：;.]([0-5]\d)/);
    return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
  }

  // ファイル名の日時(Android のスクショ「Screenshot_20261202-103241.png」など。Android のスクショにはステータスバーの時刻が写らない)
  function timeFromName(name) {
    const m = String(name || "").match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})[-_ T.]?(\d{2})[-_.:]?(\d{2})/);
    if (!m) return null;
    const [, y, mo, d, h, mi] = m.map(Number);
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
    const p2 = n => String(n).padStart(2, "0");
    return { date: `${y}-${p2(mo)}-${p2(d)}`, time: `${p2(h)}:${p2(mi)}` };
  }

  // ---------- 読み取り ----------
  async function withParams(worker, params, restore, fn) {
    await worker.setParameters(params);
    try { return await fn(); } finally { await worker.setParameters(restore); }
  }
  const ocrText = async (w, canvas) => (await w.recognize(canvas)).data.text;
  const DIG_RESTORE = { tessedit_char_whitelist: "x0123456789" };
  const readDigits = (digits, canvas, wl) => withParams(digits, { tessedit_char_whitelist: wl }, DIG_RESTORE, () => ocrText(digits, canvas));
  const readJpn = (jpn, canvas, psm = "7") => psm === "7" ? ocrText(jpn, canvas)
    : withParams(jpn, { tessedit_pageseg_mode: psm }, { tessedit_pageseg_mode: "7" }, () => ocrText(jpn, canvas));

  // 画面上部:ステータスバーの時刻と、カビゴンの総エナジー(ホーム画面・料理一覧で同じ位置。幅1170で測った値)
  const clockBox = W => ({ x0: 0.06 * W, y0: 0.04 * W, x1: 0.25 * W, y1: 0.095 * W });
  const totalBox = W => ({ x0: 0.655 * W, y0: 0.17 * W, x1: 0.915 * W, y1: 0.235 * W });
  // 字が地より明るいか暗いか:明るさの中央から、明るいほう・暗いほうのどちらの端が遠いか
  function polarity(P, box) {
    const a = [];
    for (let y = Math.round(box.y0); y < box.y1; y += 2) for (let x = Math.round(box.x0); x < box.x1; x += 2) { const o = (y * P.W + x) * 4; a.push(luma(P.d[o], P.d[o + 1], P.d[o + 2])); }
    a.sort((p, q) => p - q);
    const med = a[a.length >> 1];
    return med - a[Math.floor(a.length * 0.03)] > a[Math.floor(a.length * 0.97)] - med ? "below" : "above";
  }
  async function readClock(P, digits) {
    const box = clockBox(P.W), first = polarity(P, box);
    let text = "";
    const other = first === "below" ? "above" : "below";
    for (const [mode, h] of [[first, 90], [first, 0], [other, 90], [other, 0]]) {
      text = await readDigits(digits, cropCanvas(P, box, mode, h || (box.y1 - box.y0)), "0123456789:");
      const c = clockFrom(text);
      if (c) return { clock: c, text };
    }
    return { clock: null, text };
  }
  // 総エナジー:暗くなった画面では字と地の差が小さく、拡大すると「3」を「5」と読むことがあった。
  // 拡大せず(幅1170で字の高さ約47画素)、切り抜きを少しずつ変えた3通りで読んで多数決
  async function readTotal(P, digits) {
    const W = P.W, base = totalBox(W), up = Math.max(1, 1170 / W);
    const boxes = [base, { x0: 0.66 * W, y0: 0.175 * W, x1: 0.91 * W, y1: 0.228 * W }, { x0: 0.65 * W, y0: 0.165 * W, x1: 0.92 * W, y1: 0.24 * W }];
    const reads = [];
    for (const b of boxes) {
      const text = await readDigits(digits, cropCanvas(P, b, "below", (b.y1 - b.y0) * up), "0123456789,");
      reads.push({ text, total: totalFrom(text) });
    }
    const count = new Map();
    for (const r of reads) if (r.total != null) count.set(r.total, (count.get(r.total) || 0) + 1);
    let best = null;
    for (const [v, n] of count) if (!best || n > best.n) best = { v, n };
    return { total: best ? best.v : null, text: reads.map(r => r.text.trim()).join(" / "), sure: !!best && best.n >= 2 };
  }

  // 料理一覧。recipes: engine の RECIPES、bonus: ENERGY.recipeLevelBonusPercent
  async function readRecipeScreen(img, recipes, bonus) {
    const P = loadPixels(img);
    const { digits, jpn } = await Reader.getWorkers();
    const { W } = P, band = recipeBand(P);
    let genreText = "", potText = "";
    if (band) {
      const bh = band.y1 - band.y0, yy = { y0: band.y0 + 0.22 * bh, y1: band.y0 + 0.78 * bh };
      genreText = await readJpn(jpn, cropCanvas(P, { x0: 0.14 * W, x1: 0.64 * W, ...yy }, "white", 70));
      // 容量:縮んだ画像では拡大すると字がつぶれたので、拡大しないもの → 少し拡大 → 濃い字だけ、の順に読めるまで試す
      const pb = { x0: 0.705 * W, x1: 0.875 * W, ...yy };
      for (const [mode, h] of [["below", 0], ["below", 50], ["dark", 0]]) {
        potText = await readJpn(jpn, cropCanvas(P, pb, mode, h || (pb.y1 - pb.y0)));
        if (parseRecipeHeader(potText).pot) break;
      }
    }
    const ck = await readClock(P, digits), tt = await readTotal(P, digits);
    const hp = parseRecipeHeader(genreText + "\n" + potText);
    const header = { pot: hp.pot, genre: hp.genre, total: tt.total, totalSure: tt.sure, clock: ck.clock, text: `${genreText} ${potText}`.replace(/\s+/g, " ").trim() };
    const cards = detectRecipeCards(P), items = [];
    for (const c of cards) {
      if (c.cut) { items.push({ cut: true, crop: snap(P, c.whole) }); continue; }
      const lvT = await readDigits(digits, cropCanvas(P, c.lv, "above", 90), "0123456789Lv.");
      const enT = await readDigits(digits, cropCanvas(P, c.energy, "above", 90), "0123456789,");
      const nmT = await readJpn(jpn, cropCanvas(P, c.name, "below", 80), "6");
      const lvM = digitsOf(lvT).replace(/^[^0-9]*[Vv]\.?/, "").replace(/[^0-9]/g, ""), lvNum = lvM.length >= 1 && lvM.length <= 2 ? Number(lvM) : 0;
      const energy = Number(digitsOf(enT).replace(/[^0-9]/g, "")) || 0;
      const hit = identifyRecipe(recipes, bonus, energy, nmT.replace(/\s+/g, ""), lvNum);
      items.push({ cut: false, lvText: lvT.trim(), lvNum, energy, nameText: nmT.replace(/\s+/g, ""), hit, recipe: hit ? recipes[hit.r].jp : null, lv: hit ? hit.lv : (lvNum || null), crop: snap(P, c.label, 150) });
    }
    // ジャンルが読めなければ、特定できた料理のジャンルから
    if (!header.genre) {
      const g = items.filter(it => it.hit).map(it => recipes[it.hit.r].genre).filter(Boolean);
      if (g.length && g.every(x => x === g[0])) { header.genre = g[0]; header.genreFrom = "料理"; }
    }
    return { kind: "recipe", header, items, found: cards.length };
  }

  // 食材の画面。ings: 食材名の配列(20種)
  async function readBagScreen(img, ings) {
    const P = loadPixels(img);
    const { digits, jpn } = await Reader.getWorkers();
    const cells = detectBagCells(P), items = [];
    for (const c of cells) {
      if (c.cut) { items.push({ cut: true, crop: snap(P, c.whole) }); continue; }
      const ctT = await readDigits(digits, cropCanvas(P, c.count, "dark", 90), "0123456789xX");
      const nmT = await readJpn(jpn, cropCanvas(P, c.name, "below", 80), "6");
      const n = parseInt(digitsOf(ctT).replace(/^[^0-9]*[xX]/, "").replace(/[^0-9]/g, ""), 10);
      const b = bestMatch(nmT, ings) || looseMatch(nmT, ings);
      items.push({ cut: false, countText: ctT.trim(), count: Number.isFinite(n) ? n : null, nameText: nmT.replace(/\s+/g, ""), ing: b ? b.name : null, score: b ? b.score : 0, crop: snap(P, c.whole) });
    }
    return { kind: "bag", items, found: cells.length };
  }

  // ホーム画面:ステータスバーの時刻と、上部の「総エナジー」
  async function readHomeScreen(img) {
    const P = loadPixels(img);
    const { digits } = await Reader.getWorkers();
    const ck = await readClock(P, digits), tt = await readTotal(P, digits);
    return { kind: "home", clock: ck.clock, total: tt.total, totalSure: tt.sure, text: `${ck.text} ${tt.text}`.replace(/\s+/g, " ").trim(),
      crop: snap(P, { x0: 0, y0: 0, x1: P.W, y1: Math.round(P.W * 0.3) }, 160) };
  }

  // どの画面かを見分ける(料理カード・食材のマスの数)。どれでもなければホーム画面とみなす
  function guessKind(img) {
    const P = loadPixels(img);
    const nc = detectRecipeCards(P).length, nb = detectBagCells(P).length;
    if (nc >= 2 && nc >= nb) return "recipe";
    if (nb >= 4) return "bag";
    return "home";
  }

  // ---------- まとめ ----------
  // 食材:複数枚を食材名でまとめる。写っていない食材は0個(持っていない食材は表示されない)
  function mergeBag(results, ings) {
    const out = {}, conflicts = [];
    for (const r of results) for (const it of r.items) {
      if (it.cut || !it.ing || it.count == null) continue;
      if (out[it.ing] != null && out[it.ing] !== it.count) conflicts.push(`${it.ing}:${out[it.ing]} と ${it.count}`);
      out[it.ing] = Math.max(out[it.ing] ?? 0, it.count);
    }
    const stock = Object.fromEntries(ings.map(n => [n, out[n] ?? 0]));
    return { stock, seen: Object.keys(out), conflicts };
  }
  // 料理:料理名でまとめる。違うレベルが出たら、確かなほう→大きいほう
  function mergeRecipes(results) {
    const out = {}, conflicts = [];
    let pot = null, genre = null, total = null;
    for (const r of results) {
      if (r.header) {
        pot = pot ?? r.header.pot; total = total ?? r.header.total;
        // ジャンルが違う画面がまじっていたら(別の週のスクショなど)、ジャンルは決めない
        if (r.header.genre && genre && r.header.genre !== genre && genre !== "?") { conflicts.push(`ジャンル:${genre} と ${r.header.genre}(今週のジャンルは条件タブで選んでください)`); genre = "?"; }
        else if (r.header.genre && !genre) genre = r.header.genre;
      }
      for (const it of r.items) {
        if (it.cut || !it.recipe || !it.lv) continue;
        const prev = out[it.recipe];
        if (prev && prev.lv !== it.lv) conflicts.push(`${it.recipe}:Lv${prev.lv} と Lv${it.lv}`);
        if (!prev || (it.hit && it.hit.sure && !prev.sure) || (!!(it.hit && it.hit.sure) === prev.sure && it.lv > prev.lv)) out[it.recipe] = { lv: it.lv, sure: !!(it.hit && it.hit.sure), how: it.hit ? it.hit.how : "" };
      }
    }
    return { levels: out, pot, genre: genre === "?" ? null : genre, total, conflicts };
  }

  // 文字で入力:「料理名 レベル」「食材名 個数」を1行ずつ(元ツールの parseTextImport と同じ形)
  function parseText(text, ings, recipeNames) {
    const stock = {}, recipes = {}, bad = [];
    for (const raw of String(text || "").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const m = line.normalize("NFKC").match(/^(.+?)[\s,:=\t]*(?:[Ll][Vv]\.?)?\s*[xX×]?\s*(\d+)\s*(?:個|こ)?$/);
      if (!m) { bad.push(line); continue; }
      const bi = bestMatch(m[1], ings), br = bestMatch(m[1], recipeNames), n = parseInt(m[2], 10);
      if (br && (!bi || br.score >= bi.score)) recipes[br.name] = n;
      else if (bi) stock[bi.name] = n;
      else bad.push(line);
    }
    return { stock, recipes, bad };
  }

  return { loadPixels, blobs, listBottom, recipeBand, cropCanvas, detectRecipeCards, detectBagCells, readRecipeScreen, readBagScreen, readHomeScreen, guessKind,
    identifyRecipe, expectedEnergy, bestMatch, looseMatch, timeFromName, parseRecipeHeader, totalFrom, clockFrom, mergeBag, mergeRecipes, parseText, isLvTag, isCream };
})();
