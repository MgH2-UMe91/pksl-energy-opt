/* =====================================================================
 * extract-core.js — engine/optimizer.js(元ツール)から計算部分だけを名前で抜き出し、
 *                   engine/optimizer-core.js を作る。optimizer.js 自体は書き換えない。
 *
 * 使い方
 *   ・Node があるとき:  node tools/extract-core.js
 *   ・Node がないとき:  python tools/serve.py → ブラウザで /tools/extract-core.html を開く
 *
 * 抜き出しのきまり
 *   1. CORE_FUNCS(依頼書の一覧)と EXTRA_FUNCS(一覧にないが計算に必要だった関数)を抜く
 *   2. 抜いた関数が使っているトップレベルの定数・変数(const / let)は自動で一緒に抜く
 *   3. 一覧にない関数を使っていたらエラーで止める(黙って増やさない)
 *   4. document / localStorage / sessionStorage / window を使っていたらエラーで止める
 *   5. getSettings / runOptimizer を使っていたらエラーで止める(こちらで作り直すため)
 * ===================================================================== */
(function (root) {
  "use strict";

  // 依頼書の一覧(この順に意味はない。出力は元ファイルの順)
  const CORE_FUNCS = [
    "ensureEnergyDefaults", "buildEnergyIndexes", "genkiMult", "buildSteps", "targetMatch", "modsFor",
    "berryEnergyEach", "berryBaseOf", "detectSkillKind", "skillParams", "prepCandidate", "applySkill",
    "simulate", "expectedGreatSuccess", "mealCapacities", "lpMaximize", "pivot", "simplex",
    "buildMealClasses", "solveDishes", "solveExtrasFixed", "pickSwap", "finalizeDishes", "assignMeals",
    "recipeEnergy", "buildTimeline", "tlEval", "planTimeline", "timelinePlan", "evaluatePlan", "makeRng",
    "proposeMove", "changeCount", "createSearch", "isCoreRole", "strictTotal"
  ];
  // 一覧にはないが、上の関数から呼ばれている/元ツールの探索の流れに必要な関数(理由は報告に書く)
  const EXTRA_FUNCS = [
    "clampLv",    // recipeEnergy が使う(レシピLvを1〜70に丸める)
    "withStock",  // evaluatePlan / timelinePlan が使う(手入力の備蓄を足す)
    "roundToSum", // finalizeDishes が使う(合計を保ったまま整数に丸める)
    "refineGen",  // 探索の仕上げ(runOptimizer → fullGen → refineGen)
    "fullGen",    // 探索の本体(固定5体の山登り → 入れ替え探索 → 仕上げ)
    "bothGen"     // 探索範囲「両方試す」(元ツールの既定値)
  ];
  const EXCLUDED_FUNCS = ["getSettings", "runOptimizer"];
  const FORBIDDEN = ["document", "localStorage", "sessionStorage", "window"];

  /* ---------- 字句の走査(文字列・テンプレート・コメント・正規表現を読み飛ばす) ---------- */
  const ID_START = /[A-Za-z_$]/, ID_PART = /[A-Za-z0-9_$]/;
  const REGEX_AFTER_WORD = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"]);

  // src を走査して「コードの字句」の列を返す。{ t:"id"|"p"(記号)|"str"|"tpl"|"re", v, s(開始), e(終了), d(開始時の括弧の深さ) }
  function tokenize(src) {
    const toks = [];
    let i = 0, depth = 0;
    const n = src.length;
    const tplStack = [];   // テンプレートの ${ } の中にいるとき、その時点の depth を積む
    const prevSig = () => toks.length ? toks[toks.length - 1] : null;
    const regexAllowed = () => {
      const p = prevSig();
      if (!p) return true;
      if (p.t === "id") return REGEX_AFTER_WORD.has(p.v);
      if (p.t === "p") return !(p.v === ")" || p.v === "]" || p.v === "}" || p.v === "++" || p.v === "--");
      return false;
    };
    const readTemplate = (start) => {   // start は ` の位置。` か ${ の直後までを読む
      let j = start + 1;
      while (j < n) {
        const c = src[j];
        if (c === "\\") { j += 2; continue; }
        if (c === "`") return { end: j + 1, open: false };
        if (c === "$" && src[j + 1] === "{") return { end: j + 2, open: true };
        j++;
      }
      throw new Error("テンプレート文字列が閉じていません(位置 " + start + ")");
    };
    while (i < n) {
      const c = src[i];
      if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === "﻿") { i++; continue; }
      if (c === "/" && src[i + 1] === "/") { const j = src.indexOf("\n", i); i = j < 0 ? n : j; continue; }
      if (c === "/" && src[i + 1] === "*") { const j = src.indexOf("*/", i + 2); if (j < 0) throw new Error("コメントが閉じていません"); i = j + 2; continue; }
      if (c === "'" || c === '"') {
        let j = i + 1;
        while (j < n && src[j] !== c) { if (src[j] === "\\") j++; if (src[j] === "\n") throw new Error("文字列が閉じていません(位置 " + i + ")"); j++; }
        toks.push({ t: "str", v: src.slice(i, j + 1), s: i, e: j + 1, d: depth }); i = j + 1; continue;
      }
      if (c === "`") {
        const r = readTemplate(i);
        toks.push({ t: "tpl", s: i, e: r.end, d: depth });
        if (r.open) { tplStack.push(depth); depth++; }
        i = r.end; continue;
      }
      if (c === "}" && tplStack.length && depth - 1 === tplStack[tplStack.length - 1]) {
        // テンプレートの ${ ... } が閉じた。続きを読む
        depth--; tplStack.pop();
        const r = readTemplate(i);   // src[i] は } だが readTemplate は1文字目を飛ばすので同じ扱いでよい
        toks.push({ t: "tpl", s: i, e: r.end, d: depth });
        if (r.open) { tplStack.push(depth); depth++; }
        i = r.end; continue;
      }
      if (c === "/" && regexAllowed()) {
        let j = i + 1, inClass = false;
        while (j < n) {
          const ch = src[j];
          if (ch === "\\") { j += 2; continue; }
          if (ch === "\n") throw new Error("正規表現が閉じていません(位置 " + i + ")");
          if (inClass) { if (ch === "]") inClass = false; }
          else if (ch === "[") inClass = true;
          else if (ch === "/") break;
          j++;
        }
        j++;
        while (j < n && ID_PART.test(src[j])) j++;   // フラグ
        toks.push({ t: "re", s: i, e: j, d: depth }); i = j; continue;
      }
      if (ID_START.test(c)) {
        let j = i + 1;
        while (j < n && ID_PART.test(src[j])) j++;
        toks.push({ t: "id", v: src.slice(i, j), s: i, e: j, d: depth }); i = j; continue;
      }
      if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1]))) {
        let j = i + 1;
        while (j < n && /[0-9A-Za-z_.]/.test(src[j])) j++;
        toks.push({ t: "num", s: i, e: j, d: depth }); i = j; continue;
      }
      // 記号
      const three = src.substr(i, 3), two = src.substr(i, 2);
      let v = c;
      if (["...", "===", "!==", "**=", "<<=", ">>=", ">>>", "&&=", "||=", "??="].includes(three)) v = three;
      else if (["=>", "==", "!=", "<=", ">=", "&&", "||", "??", "?.", "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<", ">>", "**"].includes(two)) v = two;
      if (v === "{" || v === "(" || v === "[") { toks.push({ t: "p", v, s: i, e: i + 1, d: depth }); depth++; i++; continue; }
      if (v === "}" || v === ")" || v === "]") { depth--; if (depth < 0) throw new Error("括弧の対応がおかしい(位置 " + i + ")"); toks.push({ t: "p", v, s: i, e: i + 1, d: depth }); i++; continue; }
      toks.push({ t: "p", v, s: i, e: i + v.length, d: depth }); i += v.length;
    }
    if (depth !== 0) throw new Error("ファイルの終わりで括弧が閉じていません(深さ " + depth + ")");
    return toks;
  }

  /* ---------- トップレベルの文に分ける ---------- */
  // 返り値: [{ kind:"function"|"const"|"let"|"var"|"other", names:[...], s, e, toks:[...] }]
  function splitTopLevel(src, toks) {
    const stmts = [];
    let k = 0;
    while (k < toks.length) {
      const t0 = toks[k];
      let kind = "other", names = [], endK = -1;
      let q = k;
      if (t0.t === "id" && t0.v === "async" && toks[k + 1] && toks[k + 1].v === "function") q = k + 1;
      if (toks[q].t === "id" && toks[q].v === "function") {
        kind = "function";
        let r = q + 1;
        if (toks[r].v === "*") r++;
        names = [toks[r].v];
        // 本体の { を探し、対応する } まで
        while (!(toks[r].t === "p" && toks[r].v === "{" && toks[r].d === 0)) r++;
        r++;
        while (!(toks[r].t === "p" && toks[r].v === "}" && toks[r].d === 0)) r++;
        endK = r;
      } else {
        if (t0.t === "id" && (t0.v === "const" || t0.v === "let" || t0.v === "var")) {
          kind = t0.v;
          // 宣言する名前:単純な名前、または { a, b } / [a, b] の分割代入
          const nx = toks[k + 1];
          if (nx.t === "id") {
            // const A = ..., B = ...; にも対応(深さ0のカンマのあとの名前)
            names.push(nx.v);
          } else if (nx.t === "p" && (nx.v === "{" || nx.v === "[")) {
            let r = k + 2;
            while (!(toks[r].t === "p" && (toks[r].v === "}" || toks[r].v === "]") && toks[r].d === 0)) {
              const tk = toks[r];
              // 「名前: 別名」のときは別名を、それ以外は名前を取る
              if (tk.t === "id" && tk.d === 1) {
                const after = toks[r + 1];
                if (!(after && after.v === ":")) names.push(tk.v);
              }
              r++;
            }
          }
        }
        // 深さ0の ; まで。if/for などのブロック文は、深さ0の } で終わる
        let r = k, sawBlock = false;
        while (r < toks.length) {
          const tk = toks[r];
          if (tk.d === 0 && tk.t === "p" && tk.v === ";") { endK = r; break; }
          if (tk.d === 0 && tk.t === "p" && tk.v === "}") {
            sawBlock = true;
            const nx = toks[r + 1];
            if (kind === "other" && !(nx && nx.t === "id" && nx.v === "else")) { endK = r; break; }
          }
          // const/let で、深さ0のカンマのあとに続く名前
          if ((kind === "const" || kind === "let" || kind === "var") && tk.d === 0 && tk.t === "p" && tk.v === "," && toks[r + 1] && toks[r + 1].t === "id" && toks[r + 2] && toks[r + 2].v === "=") names.push(toks[r + 1].v);
          r++;
        }
        if (endK < 0) endK = toks.length - 1;
      }
      // 直前のコメント行(空行をはさまない連続した // や /* */)も一緒に持っていく
      let s = toks[k].s;
      const lineStart = src.lastIndexOf("\n", s - 1) + 1;
      let cs = lineStart;
      for (;;) {
        if (cs === 0) break;
        const prevEnd = cs - 1;                       // 前の行の \n の位置
        const prevStart = src.lastIndexOf("\n", prevEnd - 1) + 1;
        const line = src.slice(prevStart, prevEnd).replace(/\r$/, "");
        if (/^\s*\/\//.test(line) || /^\s*\/\*.*\*\/\s*$/.test(line)) { cs = prevStart; continue; }
        break;
      }
      // コメントの開始位置が前の文の終わりより後ろのときだけ採用
      const prevE = stmts.length ? stmts[stmts.length - 1].e : 0;
      const commentStart = cs >= prevE ? cs : lineStart;
      const e = toks[endK].e;
      stmts.push({ kind, names, s: toks[k].s, cs: commentStart, e, toks: toks.slice(k, endK + 1) });
      k = endK + 1;
    }
    return stmts;
  }

  // 文の中で使われている名前(プロパティ名 a.b の b や、オブジェクトのキー { b: 1 } の b は除く)
  function usedNames(stmt) {
    const out = new Set();
    const ts = stmt.toks;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (t.t !== "id") continue;
      const prev = ts[i - 1], next = ts[i + 1];
      if (prev && prev.t === "p" && (prev.v === "." || prev.v === "?.")) continue;
      if (next && next.t === "p" && next.v === ":" && prev && prev.t === "p" && (prev.v === "{" || prev.v === ",")) {
        // { key: value } のキー。ただし三項演算子 a ? b : c の b はここに来ない(prev が ? のため)
        continue;
      }
      out.add(t.v);
    }
    return out;
  }

  /* ---------- 本体 ---------- */
  function extractCore(src, meta) {
    meta = meta || {};
    const toks = tokenize(src);
    const stmts = splitTopLevel(src, toks);
    const declOf = new Map();   // 名前 → 文
    for (const st of stmts) for (const nm of st.names) {
      if (declOf.has(nm)) throw new Error("トップレベルで同じ名前が2回宣言されています: " + nm);
      declOf.set(nm, st);
    }
    const errors = [], notes = [];
    let wanted = CORE_FUNCS.concat(EXTRA_FUNCS);
    const nested = [];   // ほかの関数の中で定義されている関数(外側を抜けば一緒に入る)
    for (const nm of wanted) {
      const st = declOf.get(nm);
      if (st) { if (st.kind !== "function") errors.push(nm + " は関数ではありません(" + st.kind + ")"); continue; }
      const host = stmts.find(s => s.kind === "function" && s.toks.some((t, i) => t.t === "id" && t.v === "function" && s.toks[i + 1] && s.toks[i + 1].v === nm));
      if (host && wanted.includes(host.names[0])) { nested.push(nm); notes.push(nm + " は " + host.names[0] + " の中の関数なので、" + host.names[0] + " と一緒に入ります"); }
      else errors.push("関数が見つかりません: " + nm);
    }
    wanted = wanted.filter(nm => !nested.includes(nm));
    if (errors.length) return { ok: false, errors, notes };

    // 必要な文を、使っている名前をたどって集める
    const picked = new Map();   // 文 → 理由
    const autoConsts = [];      // [名前, 使っている側]
    const queue = [];
    for (const nm of wanted) { const st = declOf.get(nm); if (!picked.has(st)) { picked.set(st, CORE_FUNCS.includes(nm) ? "一覧" : "追加"); queue.push(st); } }
    const usedBy = new Map();   // 外部の名前 → 使っている関数
    while (queue.length) {
      const st = queue.shift();
      const owner = st.names.join(",");
      for (const u of usedNames(st)) {
        if (FORBIDDEN.includes(u)) errors.push(owner + " が " + u + " を使っています");
        if (EXCLUDED_FUNCS.includes(u)) errors.push(owner + " が、抜かない関数 " + u + " を使っています");
        const d = declOf.get(u);
        if (!d) { if (!usedBy.has(u)) usedBy.set(u, new Set()); usedBy.get(u).add(owner); continue; }
        if (picked.has(d)) continue;
        if (d.kind === "function") { errors.push(owner + " が、一覧にない関数 " + u + " を使っています"); continue; }
        if (d.kind === "other") { errors.push(owner + " が使う " + u + " の宣言の形が想定外です"); continue; }
        picked.set(d, "自動(" + owner + " が使う)");
        autoConsts.push([d.names.join(","), owner]);
        queue.push(d);
      }
    }
    if (errors.length) return { ok: false, errors, notes };

    // 元ファイルの順に並べて出力
    const order = stmts.filter(st => picked.has(st));
    const header = [
      "/* =====================================================================",
      " * optimizer-core.js — 自動生成。手で書き換えないこと(tools/extract-core.js で作り直す)",
      " * 元:engine/optimizer.js" + (meta.version ? "(" + meta.version + ")" : "") + " 豆腐メンタルパパさん「エナジー最適化ツール」",
      " *     https://simulator.tofumentalpapa.com/optimizer.html",
      meta.generatedAt ? " * 生成:" + meta.generatedAt : null,
      " * 先に engine/calc.js(PKS)を読み込むこと。",
      " * 外から入れる値:pokemonDB(pokemon_data.json の配列)、ENERGY(energy_data.json)、campTicket",
      " *   → ENERGY を入れたら buildEnergyIndexes() を呼ぶ",
      " * ===================================================================== */",
      ""
    ].filter(x => x !== null).join("\n");
    const body = order.map(st => src.slice(st.cs, st.e)).join("\n\n");
    const code = header + body + "\n";

    // 最後に、出力そのものをもう一度走査して、禁止の名前がないか確かめる(コメント・文字列は除く)
    const outToks = tokenize(code);
    for (const t of outToks) if (t.t === "id" && FORBIDDEN.includes(t.v)) {
      const prev = outToks[outToks.indexOf(t) - 1];
      if (!(prev && prev.t === "p" && (prev.v === "." || prev.v === "?."))) errors.push("出力に " + t.v + " が残っています");
    }
    if (errors.length) return { ok: false, errors, notes };

    const JS_GLOBALS = new Set(["Math", "Number", "Array", "Object", "Float64Array", "Int32Array", "Uint8Array", "Set", "Map", "JSON", "String", "Boolean", "Infinity", "NaN", "undefined", "Error", "isFinite", "parseInt", "parseFloat",
      "const", "let", "var", "function", "return", "if", "else", "for", "of", "in", "while", "do", "break", "continue", "switch", "case", "default", "new", "typeof", "instanceof", "true", "false", "null", "this", "yield", "throw", "try", "catch", "finally", "delete", "void", "async", "await", "arguments"]);
    const externals = [...usedBy.keys()].filter(nm => !JS_GLOBALS.has(nm)).sort();
    return {
      ok: true, code, errors, notes,
      report: {
        listed: CORE_FUNCS.slice(),
        notes,
        extraFuncs: EXTRA_FUNCS.slice(),
        autoConsts,
        // 宣言がトップレベルにない名前(関数の中の変数名・引数を含む。PKS などの外部の名前の確認用)
        externalOrLocalNames: externals,
        statements: order.map(st => ({ names: st.names, kind: st.kind, reason: picked.get(st), line: src.slice(0, st.s).split("\n").length })),
        lines: code.split("\n").length
      }
    };
  }

  const api = { extractCore, tokenize, splitTopLevel, CORE_FUNCS, EXTRA_FUNCS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.ExtractCore = api;

  // Node から直接実行したとき
  if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
    const fs = require("fs"), path = require("path");
    const base = path.join(__dirname, "..", "engine");
    const src = fs.readFileSync(path.join(base, "optimizer.js"), "utf8");
    let version = "";
    try { version = JSON.parse(fs.readFileSync(path.join(base, "SOURCE.json"), "utf8")).optimizerVersion || ""; } catch (e) { /* なくてもよい */ }
    const r = extractCore(src, { version, generatedAt: new Date().toISOString() });
    if (!r.ok) { console.error("抜き出しを止めました:\n  " + r.errors.join("\n  ")); process.exit(1); }
    fs.writeFileSync(path.join(base, "optimizer-core.js"), r.code, "utf8");
    fs.writeFileSync(path.join(__dirname, "extract-report.json"), JSON.stringify(r.report, null, 2), "utf8");
    console.log("engine/optimizer-core.js を作りました(" + r.report.lines + " 行)");
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
