// 詳細画面の読み取り。画面の目印から位置を割り出し、文字はTesseract.jsで読む。
// 画像は端末の外へ出さない。位置は画面の横幅(W)を基準にした割合で持つ
//
// IVimporter(自作の別アプリ sleep-box-import の js/reader.js、版61 / 278e036)の写し。このアプリで変えたところ:
//  ・vendor の場所(このファイルと同じ ocr/ の下)
//  ・色の判定を「絶対値」から「色の差」に変えた(チャット経由で色が薄くなったJPEG対策)…「JPEG対策」の印
//  ・SP・おてつだい時間・最大所持数・性格の▲▲/▼▼の項目名を読む(readExtra)…「追加」の印
//  ・各項目の切り抜き位置(確認画面で画像と並べるため)を返す
'use strict';

const Reader = (() => {
  const base = new URL('./', document.currentScript.src);

  const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

  // 追加:縮小された画像(チャットで送ると幅が半分ほどになることがある)は、iPhone の標準の幅(1170)まで広げてから読む。
  // 小さいままだと、レベルの細い「1」が落ちて「14」が「4」になった(IMG_2475.jpg、幅641)
  const MIN_WIDTH = 1170;
  function getPixels(img) {
    const c = document.createElement('canvas');
    const s = img.naturalWidth < MIN_WIDTH * 0.9 ? MIN_WIDTH / img.naturalWidth : 1;
    c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    const W = c.width, H = c.height;
    const px = (x, y) => { const i = (Math.round(y) * W + Math.round(x)) * 4; return [data[i], data[i + 1], data[i + 2]]; };
    return { c, W, H, px };
  }

  // ---------- 画面の目印を探す ----------
  // JPEG対策:チャット経由のJPEGは色が薄くなる(白に寄る)。絶対値ではなく色どうしの差で見分ける。
  //   見出しの緑   PNG (26,214,104)  薄いJPEG (100,211,116)  … 元の条件 r<90 で外れていた
  //   スキル枠     PNG (243,184,68)  薄いJPEG (212,147,55)   … 元の条件 r>215, g>150 で外れていた
  //   名札の赤     PNG (254,121,88)  薄いJPEG (237,128,97)
  const isBandGreen = ([r, g, b]) => g > 160 && g - r > 80 && g - b > 60;                 // 見出しの濃い緑(おてつだい時間などの明るい緑の札も含むが、幅で見分ける)
  const isCardRed = ([r, g, b]) => r > 200 && r - g > 90 && r - b > 110 && g > 70;         // 上の名札の左端
  const isFrameOrange = ([r, g, b]) => r > 180 && r - b > 100 && r >= g && g > 120;        // メインスキルの枠(オレンジ〜黄)
  const isTextGreen = ([r, g, b]) => g > r + 30 && g > b + 30;         // 「Lv.」の文字
  const isPillGreen = ([r, g, b]) => g > 170 && g - r > 50 && g - b > 50;                 // 追加:おてつだい時間・最大所持数の札
  const isArrowUp = ([r, g, b]) => r > 180 && r - g > 70 && r - b > 100;                  // 追加:▲▲(赤橙)
  const isArrowDown = ([r, g, b]) => b > 170 && b - r > 90 && g - b < 20;                 // 追加:▼▼(青。薄いと水色になる)

  // 緑の見出し帯(メインスキル・サブスキル、詳細ステータス)
  function greenBands(P) {
    const { W, H } = P, bands = [];
    for (let y = 0; y < H; y++) {
      let n = 0, total = 0;
      for (let x = W * 0.12; x < W * 0.85; x += 6) { total++; if (isBandGreen(P.px(x, y))) n++; }
      if (n > total * 0.55) {
        const last = bands[bands.length - 1];
        if (last && y - last.b <= 2) last.b = y; else bands.push({ a: y, b: y });
      }
    }
    return bands.filter((b) => b.b - b.a >= W * 0.03);
  }

  function locate(P) {
    const { W, H } = P;
    const bands = greenBands(P);
    // 上に「おてつだい能力」の帯が写ることがある。メインスキルの枠が下に続く帯を探す
    const frameAt = (y) => [0.25, 0.5, 0.75].every((f) => isFrameOrange(P.px(W * f, y)));
    const first = bands.findIndex((band, i) => {
      const next = bands[i + 1];
      if (!next) return false;
      for (let y = band.b; y < next.a; y++) if (frameAt(y)) return true;
      return false;
    });
    if (first < 0) return null;
    const [skill, status] = bands.slice(first);

    let card = null;
    for (let y = 0; y < H * 0.3; y++) {
      if (isCardRed(P.px(W * 0.015, y))) { if (card) card.b = y; else card = { a: y, b: y }; }
    }
    if (!card) return null;

    // メインスキルの枠の下端。サブスキルの枠と違い、画面の中央まで続く
    let frameBottom = null;
    for (let y = skill.b; y < status.a; y++) if (isFrameOrange(P.px(W * 0.5, y))) frameBottom = y;
    if (frameBottom === null) return null;

    return { skill, status, card, frameBottom };
  }

  // ---------- 切り出し ----------
  // 背景との差を濃さにして、黒い文字と白い背景の画像にする。薄く表示された解放前の文字も読めるようにする
  function cropText(P, x0, y0, x1, y1, targetH = 72) {
    x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0));
    x1 = Math.min(P.W, Math.round(x1)); y1 = Math.min(P.H, Math.round(y1));
    const w = x1 - x0, h = y1 - y0, scale = targetH / h;
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale); c.height = targetH;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(P.c, x0, y0, w, h, 0, 0, c.width, c.height);
    const im = ctx.getImageData(0, 0, c.width, c.height), d = im.data;
    const lum = new Float32Array(d.length / 4);
    for (let i = 0; i < lum.length; i++) lum[i] = luma(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    const sorted = Array.from(lum).sort((a, b) => a - b);
    const bg = sorted[Math.floor(sorted.length * 0.7)];
    const ink = sorted[Math.floor(sorted.length * 0.01)];
    const range = Math.max(20, bg - ink);
    for (let i = 0; i < lum.length; i++) {
      const v = Math.max(0, Math.min(255, 255 * (1 - (bg - lum[i]) / range * 1.3)));
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
    }
    ctx.putImageData(im, 0, 0);
    // 余白があるほうが認識が安定する
    const out = document.createElement('canvas');
    out.width = c.width + 40; out.height = c.height + 24;
    const o = out.getContext('2d');
    o.fillStyle = '#fff'; o.fillRect(0, 0, out.width, out.height);
    o.drawImage(c, 20, 12);
    return out;
  }

  // サブスキルの背景色(白=銀、青、黄=金)。解放前は薄いが色味は残る
  function buttonColor(P, x, y) {
    const [r, , b] = P.px(x, y);
    if (r - b > 12) return 'gold';
    if (b - r > 6) return 'blue';
    return 'white';
  }

  // 食材枠の絵の比較。背景からの差の向きを比べるので、解放前の薄い絵と通常の絵でも比べられる。
  // 枠の位置は画面によって1〜2画素ずれ、瓶のように輪郭のはっきりした絵はそれだけで値が下がる。
  // 2つ目の絵を上下左右に少しずらして比べ、いちばん合う位置の値を使う
  function similarity(P, cx1, cx2, y0, y1) {
    const W = P.W, bgOf = (cx) => P.px(cx - W * 0.062, y0 + (y1 - y0) / 2);
    const b1 = bgOf(cx1), b2 = bgOf(cx2);
    const reach = Math.max(1, Math.round(W * 0.002));
    let best = null;
    for (let sy = -reach; sy <= reach; sy++) {
      for (let sx = -reach; sx <= reach; sx++) {
        let dot = 0, n1 = 0, n2 = 0;
        for (let y = y0; y < y1; y += 2) {
          for (let dx = -W * 0.05; dx < W * 0.03; dx += 2) {
            const p = P.px(cx1 + dx, y), q = P.px(cx2 + dx + sx, y + sy);
            for (let k = 0; k < 3; k++) {
              const u = p[k] - b1[k], v = q[k] - b2[k];
              dot += u * v; n1 += u * u; n2 += v * v;
            }
          }
        }
        if (n1 && n2) best = Math.max(best ?? -1, dot / Math.sqrt(n1 * n2));
      }
    }
    return best;
  }

  // ---------- 文字認識 ----------
  const LOAD_WAIT_MS = 180000;
  const LOAD_FAILED = '読み取り用データを読み込めませんでした。通信のよい場所で、もう一度画像を選んでください';
  let workers = null;
  let prepared = false;

  // Tesseract.js は言語データの読み込みに失敗すると、createWorker の Promise が終わらない。
  // errorHandler で失敗を受け取り、時間切れも設けて、読み取り中のまま止まらないようにする
  function startWorker(create, lang, opt, wait = LOAD_WAIT_MS) {
    return new Promise((ok, ng) => {
      setTimeout(() => ng(new Error('時間切れ')), wait);
      create(lang, { ...opt, errorHandler: ng }).then(ok, ng);
    });
  }

  function loadScript(src) {
    return new Promise((ok, ng) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ng(new Error('読み込み失敗')); document.head.append(s); });
  }
  function getWorkers() {
    workers ??= (async () => {
      if (!window.Tesseract) await loadScript(new URL('vendor/tesseract.min.js', base).href);
      const at = (p) => new URL(p, base).href;
      const opt = { workerPath: at('vendor/worker.min.js'), corePath: at('vendor/core'), langPath: at('vendor/lang'), workerBlobURL: false };
      const create = (lang, o) => Tesseract.createWorker(lang, 1, o);
      const digits = await startWorker(create, 'eng', opt);
      try {
        await digits.setParameters({ tessedit_char_whitelist: 'x0123456789', tessedit_pageseg_mode: '7' });
        const jpn = await startWorker(create, 'jpn', opt);
        await jpn.setParameters({ tessedit_pageseg_mode: '7' });
        prepared = true;
        return { digits, jpn };
      } catch (e) {
        digits.terminate();
        throw e;
      }
    })().catch(() => { throw new Error(LOAD_FAILED); });
    workers.catch(() => { workers = null; }); // 次に画像を選んだときに、もう一度読み込む
    return workers;
  }
  const ocr = async (worker, canvas) => (await worker.recognize(canvas)).data.text.replace(/\s/g, '');

  // 枠の右下の「x7」の数字を読む。細い「1」は大きさを変えると読めることがある
  async function readAmount(P, digits, x, y, halfH = 0.013) {
    const W = P.W;
    for (const [dx, h] of [[0.026, 60], [0.022, 96], [0.03, 44]]) {
      const t = await ocr(digits, cropText(P, x - W * dx, y - W * halfH, x + W * dx, y + W * halfH, h));
      const m = t.match(/(\d{1,2})$/);
      if (m) return Number(m[1]);
    }
    return null;
  }

  // 「Lv.1」の数字だけを読む。スキルレベルは1桁(1〜8)。
  // 切り抜きの幅で読み取りが揺れる。狭いと細い「1」が「5」になり、広いと「Lv.」の「v」が「7」になって「71」になる。
  // 幅を変えて5回読み、最後の1桁の多数決で決める。2回以上そろわなければ読めなかったことにする
  async function readSkillLevel(P, digits, x, y) {
    const W = P.W, votes = new Map();
    for (const [dx, h] of [[0.014, 60], [0.012, 96], [0.018, 44], [0.026, 60], [0.03, 44]]) {
      const n = Match.skillLevelFrom(await ocr(digits, cropText(P, x - W * dx, y - W * 0.018, x + W * dx, y + W * 0.018, h)));
      if (n !== null) votes.set(n, (votes.get(n) ?? 0) + 1);
    }
    const ranked = [...votes].sort((p, q) => q[1] - p[1]);
    return ranked.length && ranked[0][1] >= 2 && (ranked.length === 1 || ranked[0][1] > ranked[1][1]) ? ranked[0][0] : null;
  }

  // 「Lv. 23」の緑の文字の列(true/false の並び)から、数字の範囲と桁数 [始め, 終わり, 桁数] を返す。
  // 「.」と数字の間がいちばん広いすき間なので、それより右を数字とする。「v」を数字に含めない(「71」の誤読を防ぐ)。
  // 数字は離れていることが多いので、かたまりの数を桁数の下限に使う
  function levelDigitSpan(cols) {
    const runs = [];
    cols.forEach((on, i) => {
      if (!on) return;
      const last = runs[runs.length - 1];
      if (last && i - last[1] <= 1) last[1] = i; else runs.push([i, i]);
    });
    if (runs.length < 2) return null;
    let k = 1;
    for (let i = 2; i < runs.length; i++) if (runs[i][0] - runs[i - 1][1] > runs[k][0] - runs[k - 1][1]) k = i;
    return [runs[k][0], runs[runs.length - 1][1], runs.length - k];
  }

  // 数字の範囲を余白と大きさを変えて5回読み、2回以上そろって他より多い値にする。
  // 細い「1」を落として「19」を「9」と読むことがあるので、かたまりの数より桁の少ない読みは数えない
  // (数字どうしが接して1かたまりになることはあるので、かたまりの数は桁数の下限として使う)
  async function readLevel(P, digits, x0, x1, y0, y1, count) {
    const W = P.W, votes = new Map();
    for (const [pad, h] of [[0.006, 60], [0.01, 96], [0.004, 44], [0.014, 60], [0.008, 72]]) {
      const n = Match.levelFrom(await ocr(digits, cropText(P, x0 - W * pad, y0, x1 + W * pad, y1, h)));
      if (n !== null && String(n).length >= count) votes.set(n, (votes.get(n) ?? 0) + 1);
    }
    const ranked = [...votes].sort((p, q) => q[1] - p[1]);
    return ranked.length && ranked[0][1] >= 2 && (ranked.length === 1 || ranked[0][1] > ranked[1][1]) ? ranked[0][0] : null;
  }

  function iconOf(P, card) {
    const { W } = P, h = card.b - card.a;
    const c = document.createElement('canvas');
    c.width = c.height = 120;
    c.getContext('2d').drawImage(P.c, W * 0.055, card.a + h * 0.08, W * 0.14, W * 0.14, 0, 0, 120, 120);
    return c.toDataURL('image/png');
  }

  // メインスキルの名前。枠の左上の文字で、「Lv.1」と同じ高さ
  const readSkillName = (P, jpn, skill) => ocr(jpn, cropText(P, P.W * 0.25, skill.b + P.W * 0.1277 - P.W * 0.03, P.W * 0.8, skill.b + P.W * 0.1277 + P.W * 0.03));

  // 食材アイコンの色の特徴。背景からの差の向き(薄く表示された解放前の絵でも比べられる)を、絵の上下2か所について6つの数にする。
  // 名札や個数の札、鍵の札にかかる部分は除く。絵は復元できない粗さ。cx, cy は円の中心、R は円の半径(画素)
  function iconFeature(P, cx, cy, R) {
    const ctx = P.c.getContext('2d', { willReadFrequently: true });
    const x0 = Math.max(0, Math.round(cx - R)), y0 = Math.max(0, Math.round(cy - R));
    const size = Math.round(2 * R);
    const d = ctx.getImageData(x0, y0, Math.min(size, P.W - x0), Math.min(size, P.H - y0));
    const bg = P.px(cx - R * 0.8, cy + R * 0.1);
    const acc = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (let j = 0; j < d.height; j++) {
      for (let i = 0; i < d.width; i++) {
        const dx = x0 + i - cx, dy = y0 + j - cy;
        if (dx * dx + dy * dy > R * R * 0.78 || dy < -0.15 * R || (dx > 0.3 * R && dy > 0.4 * R)) continue;
        const a = acc[dy < 0.35 * R ? 0 : 1], k = (j * d.width + i) * 4;
        a[0] += d.data[k] - bg[0]; a[1] += d.data[k + 1] - bg[1]; a[2] += d.data[k + 2] - bg[2]; a[3]++;
      }
    }
    const v = acc.flatMap((a) => (a[3] ? [a[0] / a[3], a[1] / a[3], a[2] / a[3]] : [0, 0, 0]));
    const n = Math.hypot(...v) || 1;
    return v.map((t) => Math.round((t / n) * 100));
  }

  // ---------- 食材の絵の「上と下の主な色」 ----------
  // 円の中心で上下に分け、背景(円の地のクリーム色)を除いた画素を色の名前で数える。名前と割合を返す。
  // 解放前(鍵の付いた枠)の絵は「白に50%で重ねた色」になっているので、元の色に戻してから数える。
  // 境目は、手元のスクショの画素を見て決めた(measure/report-color.md)
  const CREAM = [[255, 250, 224], [252, 255, 240]]; // 円の地の色(中心寄りと縁寄り)
  function nearCream([r, g, b]) {
    const [a, c] = CREAM, v = c.map((t, i) => t - a[i]), w = [r - a[0], g - a[1], b - a[2]];
    const t = Math.max(0, Math.min(1, (w[0] * v[0] + w[1] * v[1] + w[2] * v[2]) / (v[0] ** 2 + v[1] ** 2 + v[2] ** 2)));
    return Math.hypot(...w.map((x, i) => x - t * v[i]));
  }
  function hsv([r, g, b]) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx / 255];
  }
  function colorName(p) {
    const [h, s, v] = hsv(p);
    if (v < 0.32) return '黒っぽい';
    if (s < 0.16) return v > 0.78 ? '白' : '灰';
    if (s < 0.30 && v > 0.80 && h >= 12 && h < 60) return '白'; // ごく薄いベージュ(卵の殻、ミルクの影、つや)は白
    if (h < 12 || h >= 340) return s < 0.45 && v > 0.8 ? 'ピンク' : '赤';
    if (h >= 300) return 'ピンク';
    if (h < 42) return v < 0.82 ? '茶' : s > 0.62 ? 'オレンジ' : 'うす茶'; // うす茶 = ポテトのような明るいベージュ茶
    if (h < 68) return '黄';
    if (h < 170) return '緑';
    if (h < 260) return '青';
    return '紫';
  }
  // cx, cy: 円の中心(画素)。half: 切り出す正方形の半分の幅(画素。詳細画面では 0.075W)。
  // locked: 鍵の付いた枠か。cardB: 名札の下端(画素)。1枠目で名札に隠れる部分を除くときだけ渡す
  function iconColors(P, cx, cy, half, { locked = false, cardB = null } = {}) {
    const S = 64, C = 31.5, R = 23.5;
    const c = document.createElement('canvas'); c.width = c.height = S;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(P.c, cx - half, cy - half, 2 * half, 2 * half, 0, 0, S, S);
    const d = ctx.getImageData(0, 0, S, S).data;
    const cardY = cardB === null ? -1 : (cardB - (cy - half)) / (2 * half) * S + 2;
    const cnt = [{}, {}], sums = [0, 0];
    for (let y = 0; y < S; y++) {
      if (y < cardY) continue;
      for (let x = 0; x < S; x++) {
        const dx = x - C, dy = y - C;
        if (dx * dx + dy * dy > R * R * 0.78 || (dx > 0.3 * R && dy > 0.4 * R) || y < 9) continue; // y<9 は鍵の札、右下は個数の札
        const k = (y * S + x) * 4;
        let p = [d[k], d[k + 1], d[k + 2]];
        if (locked) p = p.map((t) => Math.max(0, Math.min(255, (t - 127.5) / 0.5)));
        if (nearCream(p) < 12) continue; // 背景に近い画素は数えない
        const part = dy < 0 ? 0 : 1, n = colorName(p);
        cnt[part][n] = (cnt[part][n] ?? 0) + 1; sums[part]++;
      }
    }
    const top = (i) => {
      const r = Object.entries(cnt[i]).sort((a, b) => b[1] - a[1])[0];
      return r ? { name: r[0], pct: Math.round((r[1] / sums[i]) * 100) } : { name: 'なし', pct: 0 };
    };
    return { up: top(0), down: top(1) };
  }

  // 名札のポケモンの姿の画素を、Lab の色(明るさ・赤み・黄み)の並びにして返す(3つずつ並べた配列)。
  // 名札の白と円の地の色、下の20%(地面の影)は除く。2画素おきに数える
  function spriteLab(P, card) {
    const S = 96, W = P.W, h = card.b - card.a;
    const c = document.createElement('canvas'); c.width = c.height = S;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(P.c, W * 0.055, card.a + h * 0.08, W * 0.14, W * 0.14, 0, 0, S, S);
    const d = ctx.getImageData(0, 0, S, S).data;
    const at = (x, y) => { const k = (y * S + x) * 4; return [d[k], d[k + 1], d[k + 2]]; };
    const tally = {};
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const r = Math.hypot(x - 47.5, y - 47.5);
      if (r > 40 && r < 46) { const key = at(x, y).map((v) => v >> 3).join(); tally[key] = (tally[key] ?? 0) + 1; }
    }
    const top = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
    const circle = top ? top[0].split(',').map((v) => v * 8 + 4) : [255, 250, 224];
    const q = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const out = [];
    for (let y = 0; y < S * 0.8; y += 2) for (let x = 0; x < S; x += 2) {
      const p = at(x, y);
      if (q(p, [255, 255, 255]) < 22 || q(p, circle) < 22) continue;
      out.push(...Match.lab(p));
    }
    return out;
  }

  // きのみの絵の色の特徴(平均色の3つの数)。詳細画面では絵の下半分が名札に隠れるので、見えている上の部分だけを使う。
  // cx, cy は円の中心、R は円の半径(画素)。取れないときは null
  function berryFeatureAt(P, cx, cy, R) {
    const ctx = P.c.getContext('2d', { willReadFrequently: true });
    const x0 = Math.max(0, Math.round(cx - R)), y0 = Math.max(0, Math.round(cy - R));
    const d = ctx.getImageData(x0, y0, Math.min(Math.round(2 * R), P.W - x0), Math.min(Math.round(R * 0.8), P.H - y0));
    const bg = P.px(cx - R * 0.8, cy - R * 0.45);
    let n = 0;
    const sum = [0, 0, 0];
    for (let j = 0; j < d.height; j++) {
      for (let i = 0; i < d.width; i++) {
        const dx = x0 + i - cx, dy = y0 + j - cy;
        if (dx * dx + dy * dy > R * R) continue;
        const k = (j * d.width + i) * 4;
        if (Math.abs(d.data[k] - bg[0]) + Math.abs(d.data[k + 1] - bg[1]) + Math.abs(d.data[k + 2] - bg[2]) > 45) {
          n++; sum[0] += d.data[k]; sum[1] += d.data[k + 1]; sum[2] += d.data[k + 2];
        }
      }
    }
    return n > 30 ? sum.map((t) => Math.round(t / n)) : null;
  }

  // 詳細画面のきのみ(1枠目の食材の真上)。位置は食材の絵からの距離で決まる
  const berryFeature = (P, iy) => berryFeatureAt(P, 0.4946 * P.W, iy - P.W * 0.2074, P.W * 0.052);

  // ---------- 追加:SP・おてつだい時間・最大所持数・性格の▲▲/▼▼ ----------
  // 確認画面で画像と並べるための切り抜き(画素の位置 → 小さな画像)
  function snap(P, x0, y0, x1, y1, maxH = 56) {
    x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0));
    x1 = Math.min(P.W, Math.round(x1)); y1 = Math.min(P.H, Math.round(y1));
    const w = x1 - x0, h = y1 - y0;
    if (w < 2 || h < 2) return '';
    const s = Math.min(1, maxH / h);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(P.c, x0, y0, w, h, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  }

  // 文字(濃い灰色)のある列の範囲。gap より広いすき間で切る(右の「i」の丸を入れない)
  function textSpan(P, x0, x1, y0, y1, gap) {
    let first = null, last = null;
    for (let x = Math.round(x0); x < x1; x++) {
      let on = false;
      for (let y = Math.round(y0); y < y1 && !on; y += 2) on = luma(...P.px(x, y)) < 130;
      if (on) { if (first === null) first = x; else if (x - last > gap) break; last = x; }
    }
    return first === null ? null : [first, last];
  }

  // 数字の多数決(2回以上そろって、ほかより多いもの)
  function majority(list) {
    const votes = new Map();
    for (const v of list) if (v !== null && v !== undefined) votes.set(v, (votes.get(v) ?? 0) + 1);
    const ranked = [...votes].sort((p, q) => q[1] - p[1]);
    if (!ranked.length) return { value: null, votes: 0 };
    const ok = ranked[0][1] >= 2 && (ranked.length === 1 || ranked[0][1] > ranked[1][1]);
    return { value: ok ? ranked[0][0] : null, votes: ranked[0][1], top: ranked[0][0] };
  }

  // SPの数字。「6,121」のようにカンマが入る。カンマのない読み(カンマを落とした)も受ける
  const spFrom = (t) => {
    t = String(t).replace(/[^0-9,]/g, '').replace(/^,+|,+$/g, '');
    if (/^\d{1,3}(,\d{3})+$/.test(t) || /^\d{1,5}$/.test(t)) { const n = Number(t.replace(/,/g, '')); return n > 0 && n < 100000 ? n : null; }
    return null;
  };
  async function readSp(P, digits, card) {
    const W = P.W, h = card.b - card.a;
    const y0 = card.a + h * 0.17, y1 = card.a + h * 0.48;
    const span = textSpan(P, W * 0.285, W * 0.565, y0, y1, W * 0.03);
    const xa = span ? span[0] : W * 0.3, xb = span ? span[1] : W * 0.55;
    await digits.setParameters({ tessedit_char_whitelist: '0123456789,' });
    const reads = [];
    try {
      for (const [pad, hh] of [[0.006, 60], [0.01, 96], [0.004, 44], [0.014, 60], [0.008, 72]]) {
        reads.push(spFrom(await ocr(digits, cropText(P, xa - W * pad, y0, xb + W * pad, y1, hh))));
      }
    } finally {
      await digits.setParameters({ tessedit_char_whitelist: 'x0123456789' });
    }
    const m = majority(reads);
    return { value: m.value, guess: m.top ?? null, votes: m.votes, crop: snap(P, W * 0.2, y0, W * 0.565, y1) };
  }

  // おてつだい時間・最大所持数の札(明るい緑)の行。名札の下からメインスキルの見出しまでを探す
  function pillRows(P, card, skill) {
    const W = P.W, rows = [];
    // 札の白い文字の行で途切れるので、何か所かで見て、短いすき間はつなぐ
    for (let y = Math.round(card.b + 2); y < skill.a - 2; y++) {
      if ([0.1, 0.15, 0.3, 0.34].filter((f) => isPillGreen(P.px(W * f, y))).length >= 2) {
        const last = rows[rows.length - 1];
        if (last && y - last.b <= W * 0.025) last.b = y; else rows.push({ a: y, b: y });
      }
    }
    // 名札に下半分が隠れた「食材」の札は高さが足りないので除く
    const ok = rows.filter((r) => r.b - r.a >= W * 0.035).map((r) => (r.a + r.b) / 2);
    // 見つからなければ、見出しからの距離(手元のスクショで一定)を使う
    if (ok.length >= 2) return ok.slice(-2);
    return [skill.a - W * 0.268, skill.a - W * 0.1427];
  }
  const normDigits = (t) => String(t).normalize('NFKC').replace(/[OoＯ〇]/g, '0').replace(/[lI|｜]/g, '1').replace(/\s/g, '');
  const timeFrom = (t) => {
    t = normDigits(t);
    const m = t.match(/(?:(\d{1,2})時間?)?(\d{1,2})分(\d{1,2})秒/);
    if (!m) return null;
    const s = (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]);
    return Number(m[2]) < 60 && Number(m[3]) < 60 && s > 0 ? s : null;
  };
  const invFrom = (t) => { const m = normDigits(t).match(/(\d{1,3})個/); return m ? Number(m[1]) : null; };
  async function readValueRow(P, jpn, cy, parse) {
    const W = P.W, y0 = cy - W * 0.026, y1 = cy + W * 0.026;
    const span = textSpan(P, W * 0.40, W * 0.95, y0, y1, W * 0.03);
    if (!span) return { value: null, crop: snap(P, W * 0.07, y0, W * 0.95, y1), text: '' };
    const reads = [], texts = [];
    for (const [pad, hh] of [[0.008, 72], [0.014, 60], [0.004, 96]]) {
      const t = await ocr(jpn, cropText(P, span[0] - W * pad, y0, span[1] + W * pad, y1, hh));
      texts.push(t); reads.push(parse(t));
    }
    const m = majority(reads);
    // 3回のうち1回しか読めなくても、ほかが読めていなければ使う(確認画面で印を付ける)
    const single = reads.filter((v) => v !== null);
    const value = m.value ?? (single.length === 1 ? single[0] : null);
    return { value, sure: m.value !== null, text: texts[0], crop: snap(P, W * 0.07, y0, Math.min(W, span[1] + W * 0.02), y1) };
  }

  // 性格の▲▲/▼▼:右側の2行。矢印の色で上がる・下がるを決め、項目名を読む
  const EFFECT_LABELS = [['おてつだいスピード', 's'], ['げんき回復量', 'e'], ['食材おてつだい確率', 'f'], ['メインスキル発生確率', 'k'], ['EXP獲得量', 'x']];
  async function readNatureEffects(P, jpn, status) {
    const W = P.W, out = { up: null, down: null, rows: [] };
    for (const off of [0.153, 0.215]) {
      const cy = status.a + W * off, y0 = cy - W * 0.022, y1 = cy + W * 0.022;
      if (y1 > P.H) continue;
      let up = 0, down = 0, ax = null;
      // 項目名が短い(「EXP獲得量」など)と矢印は左に寄るので、項目名のすぐ右から探す
      for (let x = W * 0.6; x < W * 0.97; x += 2) {
        for (let y = y0; y < y1; y += 2) {
          const p = P.px(x, y);
          if (isArrowUp(p)) { up++; ax ??= x; } else if (isArrowDown(p)) { down++; ax ??= x; }
        }
      }
      if (up + down < 6 || ax === null) continue;
      const text = await ocr(jpn, cropText(P, W * 0.5, y0, ax - W * 0.008, y1));
      const m = Match.best(text, EFFECT_LABELS.map((e) => e[0]), (len) => Math.max(2, Math.floor(len / 2)));
      const code = m ? EFFECT_LABELS.find((e) => e[0] === m.value)[1] : null;
      const row = { dir: up > down ? 'up' : 'down', label: m ? m.value : '', code, text, crop: snap(P, W * 0.5, y0, W * 0.97, y1) };
      out.rows.push(row);
      if (row.dir === 'up' && !out.up) out.up = row; else if (row.dir === 'down' && !out.down) out.down = row;
    }
    return out;
  }

  // ---------- JPEG対策:色の戻し ----------
  // 目印の4色(見出しの緑・名札の赤・スキル枠のオレンジ・白)の実際の色を測り、PNGでの色に戻す一次式を求めて、画像全体に当てる。
  // 色が薄くなったJPEGでも、食材の絵・ポケモンの姿・▲▲/▼▼の色の比較が PNG と同じ条件になる
  const median = (list) => { if (!list.length) return null; const s = [0, 1, 2].map((k) => list.map((p) => p[k]).sort((a, b) => a - b)); const m = Math.floor(list.length / 2); return [s[0][m], s[1][m], s[2][m]]; };
  // スキル枠のオレンジは場所でばらつく(グラデーション)ので、戻しの基準には文字の濃い灰色を使う
  function refColors(P, loc) {
    const { W } = P, { card, skill } = loc, h = card.b - card.a;
    const take = (x0, x1, y0, y1, pred) => { const out = []; for (let y = Math.round(y0); y <= y1; y += 2) for (let x = Math.round(x0); x <= x1; x += 3) { const p = P.px(x, y); if (!pred || pred(p)) out.push(p); } return median(out); };
    const timeY = pillRows(P, card, skill)[0];
    return {
      band: take(W * 0.62, W * 0.9, skill.a + (skill.b - skill.a) * 0.25, skill.a + (skill.b - skill.a) * 0.75, isBandGreen),
      card: take(W * 0.004, W * 0.025, card.a + h * 0.3, card.a + h * 0.7, isCardRed),
      ink: take(W * 0.42, W * 0.72, timeY - W * 0.012, timeY + W * 0.012, (p) => luma(...p) < 150),
      white: take(W * 0.4, W * 0.6, skill.a - W * 0.06, skill.a - W * 0.03),
    };
  }
  // PNG の見本29枚で測った値(refColors の中央値)
  const REF_PNG = { band: [26, 213, 106], card: [254, 121, 88], ink: [79, 79, 79], white: [254, 254, 254] };
  function solve4(A, y) {
    const M = A.map((r, i) => [...r, y[i]]);
    for (let c = 0; c < 4; c++) {
      let p = c; for (let r = c + 1; r < 4; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-6) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < 4; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 5; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((r, i) => r[4] / r[i]);
  }
  // 戻した画像の P と、戻したかどうかを返す。目印の色が PNG とほぼ同じなら何もしない
  function restoreColors(P, loc) {
    const got = refColors(P, loc), keys = ['band', 'card', 'ink', 'white'];
    if (keys.some((k) => !got[k])) return { P, restored: false, got };
    const dev = Math.max(...keys.map((k) => Math.max(...[0, 1, 2].map((i) => Math.abs(got[k][i] - REF_PNG[k][i])))));
    if (dev < 25) return { P, restored: false, got, dev };
    const A = keys.map((k) => [...got[k], 1]);
    const coef = [0, 1, 2].map((ch) => solve4(A, keys.map((k) => REF_PNG[k][ch])));
    if (coef.some((c) => !c)) return { P, restored: false, got, dev };
    const ctx = P.c.getContext('2d', { willReadFrequently: true });
    const im = ctx.getImageData(0, 0, P.W, P.H), d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      for (let ch = 0; ch < 3; ch++) { const c = coef[ch]; d[i + ch] = Math.max(0, Math.min(255, Math.round(c[0] * r + c[1] * g + c[2] * b + c[3]))); }
    }
    ctx.putImageData(im, 0, 0);
    const data = im.data, W = P.W;
    const px = (x, y) => { const i = (Math.round(y) * W + Math.round(x)) * 4; return [data[i], data[i + 1], data[i + 2]]; };
    return { P: { c: P.c, W: P.W, H: P.H, px }, restored: true, got, dev };
  }

  async function analyze(img) {
    let P = getPixels(img);
    const { W } = P;
    let loc = locate(P);
    if (!loc) throw new Error('詳細画面の目印が見つかりません');
    const rc = restoreColors(P, loc);
    if (rc.restored) { P = rc.P; loc = locate(P) || loc; }
    const { digits, jpn } = await getWorkers();
    const { card, skill, status, frameBottom } = loc;
    const res = { sub: [], subColor: [], clues: {}, warnings: [], icon: iconOf(P, card), crops: { sub: [] }, extra: {}, colorRestored: rc.restored };
    if (rc.restored) res.warnings.push('色が薄い画像だったため、色を戻してから読み取りました');

    // 名前: 名札の下段で、緑の「Lv.xx」より右
    const h = card.b - card.a;
    const ny0 = card.a + h * 0.56, ny1 = card.a + h * 0.86;
    let nx = W * 0.2;
    for (let x = W * 0.2; x < W * 0.36; x++) {
      for (let y = ny0; y < ny1; y += 2) if (isTextGreen(P.px(x, y))) { nx = x; break; }
    }
    res.name = await ocr(jpn, cropText(P, nx + W * 0.008, ny0, W * 0.56, ny1));
    res.crops.name = snap(P, W * 0.2, ny0, W * 0.565, ny1);   // 追加:確認画面用(レベルと名前)
    res.crops.card = snap(P, 0, card.a, W * 0.57, card.b, 90);

    // ポケモンのレベル: 名札の緑の「Lv. 23」の数字だけを読む
    const x0 = Math.round(W * 0.2), cols = [];
    for (let x = x0; x <= nx; x++) {
      let on = false;
      for (let y = ny0; y < ny1 && !on; y++) on = isTextGreen(P.px(x, y));
      cols.push(on);
    }
    const span = levelDigitSpan(cols);
    res.level = span ? await readLevel(P, digits, x0 + span[0], x0 + span[1], ny0, ny1, span[2]) : null;
    if (res.level === null) res.warnings.push('レベルを読めませんでした(入れてください)');

    // メインスキルのレベル: 枠の右上の「Lv.1」の数字だけを読む。見出しの下端からの距離は一定
    res.skillLevel = await readSkillLevel(P, digits, W * 0.893, skill.b + W * 0.1277);
    if (res.skillLevel === null) res.warnings.push('スキルレベルを読めませんでした(1〜8で入れてください)');

    // メインスキルの名前: 枠の左上の文字(「Lv.1」と同じ高さ)。種族を絞る手がかりに使う
    res.skillName = await readSkillName(P, jpn, skill);
    res.crops.skill = snap(P, W * 0.2, skill.b + W * 0.1277 - W * 0.032, W * 0.95, skill.b + W * 0.1277 + W * 0.032);

    // サブスキル: 2列3段。メインスキルの枠の下端からの距離は説明文の行数によらない
    for (let i = 0; i < 5; i++) {
      const top = frameBottom + W * 0.0714 + Math.floor(i / 2) * W * 0.1575;
      const left = i % 2 === 0 ? W * 0.085 : W * 0.54;
      const cy = top + W * 0.045;
      res.subColor.push(buttonColor(P, left + W * 0.012, cy));
      res.sub.push(await ocr(jpn, cropText(P, left, cy - W * 0.024, left + W * 0.375, cy + W * 0.024)));
      res.crops.sub.push(snap(P, left - W * 0.01, cy - W * 0.05, left + W * 0.4, cy + W * 0.032));
    }

    // 性格: 詳細ステータスの見出しからの距離が一定
    const ny = status.a + W * 0.187;
    res.nature = await ocr(jpn, cropText(P, W * 0.1, ny - W * 0.025, W * 0.46, ny + W * 0.025));
    res.crops.nature = snap(P, W * 0.07, ny - W * 0.05, W * 0.97, Math.min(P.H, ny + W * 0.05), 70);

    // 食材: 文字がないので、個数と隣の枠との比較を手がかりとして返す(種族が決まってから判定する)
    const badgeY = skill.a - W * 0.3725;
    const badge = [0.541, 0.709, 0.873].map((f) => f * W);
    const icon = [0.4946, 0.660, 0.825].map((f) => f * W);
    const amount = [];
    for (const x of badge.slice(1)) {
      amount.push(await readAmount(P, digits, x, badgeY));
    }
    const iy = badgeY - W * 0.056;
    const stripTop = Math.max(card.b + W * 0.008, iy - W * 0.04);
    const stripBottom = iy + W * 0.05;
    const visible = stripBottom - stripTop > W * 0.012;
    res.clues = {
      amount,
      s21: visible ? similarity(P, icon[0], icon[1], stripTop, stripBottom) : null,
      s31: visible ? similarity(P, icon[0], icon[2], stripTop, stripBottom) : null,
      s32: similarity(P, icon[1], icon[2], iy - W * 0.04, stripBottom),
      // 2枠目・3枠目の食材の絵の、上下の主な色(1枠目は名札にかかることがあり、種族で決まるので使わない)。
      // 鍵の付いた枠(2枠目はLv30未満、3枠目はLv60未満)は、薄く表示されているので戻して数える。レベルが読めなければ鍵なしとみなす
      color: [1, 2].map((i) => iconColors(P, icon[i], iy + W * 0.005, W * 0.075, { locked: res.level !== null && res.level < (i === 1 ? 30 : 60) })),
      // ポケモンの姿の色(種族の候補を並べ替えるのに使う)
      sprite: spriteLab(P, card),
      // きのみの絵の色(確かなときだけ、タイプで絞るのに使う)
      berry: berryFeature(P, iy),
    };
    res.crops.ing = snap(P, W * 0.4, iy - W * 0.075, W * 0.93, badgeY + W * 0.02, 80);

    // 追加:SP・おてつだい時間・最大所持数・性格の▲▲/▼▼
    const sp = await readSp(P, digits, card);
    const [timeY, invY] = pillRows(P, card, skill);
    const time = await readValueRow(P, jpn, timeY, timeFrom);
    const inv = await readValueRow(P, jpn, invY, invFrom);
    const eff = await readNatureEffects(P, jpn, status);
    res.extra = { sp, time, inv, eff };
    res.crops.sp = sp.crop; res.crops.time = time.crop; res.crops.inv = inv.crop;
    return res;
  }

  // メインスキルの名前だけを読む(見本での確認用)
  async function readSkillNameOnly(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, ng) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ng(new Error('画像を開けませんでした')); im.src = url; });
      const P = getPixels(img), loc = locate(P);
      if (!loc) return null;
      return await readSkillName(P, (await getWorkers()).jpn, loc.skill);
    } finally { URL.revokeObjectURL(url); }
  }

  async function read(file) {
    const url = URL.createObjectURL(file);
    try {
      // img.decode() はタブが裏にあると止まることがあるので onload で待つ
      const img = await new Promise((ok, ng) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ng(new Error('画像を開けませんでした')); im.src = url; });
      return await analyze(img);
    } finally { URL.revokeObjectURL(url); }
  }

  return { read, readSkillNameOnly, iconFeature, iconColors, spriteLab, berryFeatureAt, berryFeature, analyze, locate, getPixels, startWorker, levelDigitSpan, isPrepared: () => prepared,
    getWorkers, pillRows, spFrom, timeFrom, invFrom, EFFECT_LABELS, refColors, restoreColors, REF_PNG,
    colors: { isBandGreen, isCardRed, isFrameOrange, isPillGreen, isArrowUp, isArrowDown } };
})();
