/* スマホ向け簡易テンキー(カスタムキーパッド):
 *  ・数値入力欄(input[type="number"] / data-comma="1")をタップ・フォーカスすると画面下に小型キーパッドを出す
 *  ・タッチ端末ではOS標準キーボードを抑えて画面が隠れにくいようにし、PCでは物理キーボード入力もそのまま使える
 *  ・<dialog open> 内の入力欄でも前面に出るよう、開いている dialog に一時マウントする */
(function () {
  "use strict";
  const PKO = window.PKO;
  if (!PKO) return;

  let rootEl = null;
  let currentEl = null;
  let fresh = true;       // 開いた直後の最初の数字1打で既存値を上書きするフラグ
  let changed = false;    // 値が変わったときだけ確定時に change を発火
  let rawStr = "";
  let mountedParent = null;
  let initialized = false;

  // タッチで使うあいだは inputmode="none" にして OS のキーボードを出さない(T-054)。元の値(属性がなければ null)を覚えて、閉じたら戻す
  const origIm = new WeakMap();
  const imOf = el => origIm.has(el) ? origIm.get(el) : el.getAttribute("inputmode");
  function suppressKb(el) {
    if (!el || origIm.has(el)) return;
    origIm.set(el, el.getAttribute("inputmode"));
    el.setAttribute("inputmode", "none");
  }
  function restoreKb(el) {
    if (!el || !origIm.has(el)) return;
    const v = origIm.get(el);
    origIm.delete(el);
    if (v === null) el.removeAttribute("inputmode"); else el.setAttribute("inputmode", v);
  }
  const TAP_MOVE = 10, TAP_MS = 600;   // 指を離したときに、動きが10px以内・600ms未満ならタップ(スクロール・長押しでは開かない)
  let tap = null;   // タッチの押し始め { el, id, x, y, t }
  let noOpen = null;   // タップにならなかった欄 { el, t }:長押しのあとに入るフォーカスでは開かない
  const isComma = el => !!(el && el.dataset && el.dataset.comma === "1");
  const isDecimal = el => {
    if (!el || isComma(el)) return false;
    const step = String(el.getAttribute("step") || "").trim();
    if (step && step.includes(".")) return true;
    if (step === "any") return true;
    const im = String(imOf(el) || "").trim();   // "none" にしているあいだも元の値で決める
    return im === "decimal" && step !== "1";
  };
  const stepOf = el => {
    const s = Number(el && el.getAttribute("step"));
    return Number.isFinite(s) && s > 0 ? s : (isDecimal(el) ? 0.1 : 1);
  };
  const boundsOf = el => {
    const minAttr = el && el.getAttribute("min");
    const maxAttr = el && el.getAttribute("max");
    const min = minAttr !== null && minAttr !== "" && Number.isFinite(Number(minAttr)) ? Number(minAttr) : 0;
    const max = maxAttr !== null && maxAttr !== "" && Number.isFinite(Number(maxAttr)) ? Number(maxAttr) : Infinity;
    return { min, max };
  };
  const roundClean = v => Math.round(v * 10000) / 10000;
  const fmtComma = s => {
    const d = String(s || "").replace(/[^\d]/g, "");
    if (!d) return "";
    return Number(d).toLocaleString("ja-JP");
  };
  const isVisible = el => {
    if (!el || !el.isConnected) return false;
    if (el.closest(".hidden")) return false;
    const cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  function isTarget(el) {
    if (!el || el.tagName !== "INPUT") return false;
    if (el.disabled) return false;
    if (el.readOnly) return false;
    if (el.dataset && el.dataset.noNumpad !== undefined) return false;
    return el.type === "number" || isComma(el);
  }

  function labelOf(el) {
    if (!el) return "数値入力";
    if (el.dataset) {
      if (el.dataset.jp) return el.dataset.jp;
      if (el.dataset.stock) return (PKO.ingEmoji ? PKO.ingEmoji(el.dataset.stock) + " " : "") + el.dataset.stock;
      if (el.dataset.rbstock) return (PKO.ingEmoji ? PKO.ingEmoji(el.dataset.rbstock) + " " : "") + el.dataset.rbstock;
      if (el.dataset.bag) return (PKO.ingEmoji ? PKO.ingEmoji(el.dataset.bag) + " " : "") + el.dataset.bag;
    }
    const aria = el.getAttribute("aria-label");
    if (aria) return aria;
    const lbl = el.closest("label");
    if (lbl) {
      const sp = lbl.querySelector("span");
      if (sp && sp.textContent.trim()) return sp.textContent.trim();
    }
    const fld = el.closest(".field");
    if (fld) {
      const sp = fld.querySelector("span");
      if (sp && sp.textContent.trim()) return sp.textContent.trim();
    }
    return el.placeholder || "数値入力";
  }

  function ensureDom() {
    if (rootEl) return rootEl;
    rootEl = document.createElement("div");
    rootEl.id = "pkoNumpad";
    rootEl.className = "pko-numpad hidden";
    rootEl.setAttribute("role", "region");
    rootEl.setAttribute("aria-label", "簡易テンキー");
    rootEl.innerHTML = `
      <div class="np-head">
        <div class="np-meta">
          <span class="np-lbl" id="npLbl"></span>
          <span class="np-val" id="npVal" aria-live="polite"></span>
        </div>
        <button type="button" class="np-close" data-np-act="close" aria-label="テンキーを閉じる">✕</button>
      </div>
      <div class="np-quick" id="npQuick"></div>
      <div class="np-grid">
        <button type="button" class="np-key" data-np-key="7">7</button>
        <button type="button" class="np-key" data-np-key="8">8</button>
        <button type="button" class="np-key" data-np-key="9">9</button>
        <button type="button" class="np-key is-fn" data-np-act="bs" aria-label="1文字消す">⌫</button>
        <button type="button" class="np-key" data-np-key="4">4</button>
        <button type="button" class="np-key" data-np-key="5">5</button>
        <button type="button" class="np-key" data-np-key="6">6</button>
        <button type="button" class="np-key is-fn" data-np-act="clear" aria-label="クリア">C</button>
        <button type="button" class="np-key" data-np-key="1">1</button>
        <button type="button" class="np-key" data-np-key="2">2</button>
        <button type="button" class="np-key" data-np-key="3">3</button>
        <button type="button" class="np-key is-fn" data-np-act="next" id="npNextBtn" aria-label="次の入力欄へ">次へ→</button>
        <button type="button" class="np-key" data-np-key="0">0</button>
        <button type="button" class="np-key" data-np-alt id="npAltBtn">00</button>
        <button type="button" class="np-key is-ok" data-np-act="done" style="grid-column: span 2;">決定</button>
      </div>`;
    // テンキーを押しても入力欄のフォーカスが外れないようにする(PCでのキーボード併用・blur発火防止)
    rootEl.addEventListener("mousedown", ev => { ev.preventDefault(); });
    rootEl.addEventListener("click", onKeyClick);
    document.body.appendChild(rootEl);
    mountedParent = document.body;
    return rootEl;
  }

  function mountFor(el) {
    ensureDom();
    const dlg = el && el.closest("dialog[open]");
    const targetParent = dlg || document.body;
    if (mountedParent !== targetParent) {
      targetParent.appendChild(rootEl);
      mountedParent = targetParent;
    }
    rootEl.classList.toggle("in-dialog", !!dlg);
  }

  function readRaw(el) {
    if (!el) return "";
    const v = String(el.value ?? "").trim();
    return isComma(el) ? v.replace(/[^\d]/g, "") : v;
  }

  function renderDisplay() {
    if (!rootEl || !currentEl) return;
    const lbl = rootEl.querySelector("#npLbl");
    const val = rootEl.querySelector("#npVal");
    if (lbl) lbl.textContent = labelOf(currentEl);
    const disp = isComma(currentEl) ? (fmtComma(rawStr) || "0") : (rawStr === "" ? (currentEl.placeholder || "0") : rawStr);
    if (val) {
      val.textContent = disp;
      val.classList.toggle("is-fresh", fresh && rawStr !== "");
      val.classList.toggle("is-empty", rawStr === "");
    }
  }

  function renderModeKeys() {
    if (!rootEl || !currentEl) return;
    const alt = rootEl.querySelector("#npAltBtn");
    const quick = rootEl.querySelector("#npQuick");
    const dec = isDecimal(currentEl);
    const comma = isComma(currentEl);
    if (alt) {
      if (dec) { alt.textContent = "."; alt.dataset.npKey = "."; alt.setAttribute("aria-label", "小数点"); }
      else { alt.textContent = "00"; alt.dataset.npKey = "00"; alt.setAttribute("aria-label", "00"); }
    }
    if (quick) {
      if (comma) {
        quick.innerHTML = [
          ["+1000", "+1k"],
          ["+10000", "+10k"],
          ["+100000", "+100k"],
          ["000", "000"]
        ].map(([d, l]) => d === "000"
          ? `<button type="button" class="np-qbtn" data-np-key="000">${l}</button>`
          : `<button type="button" class="np-qbtn" data-np-delta="${d}">${l}</button>`
        ).join("");
      } else if (dec) {
        const st = stepOf(currentEl);
        const big = st < 1 ? 1 : st * 10;
        quick.innerHTML = [
          [-big, `−${big}`],
          [-st, `−${st}`],
          [st, `+${st}`],
          [big, `+${big}`]
        ].map(([d, l]) => `<button type="button" class="np-qbtn" data-np-delta="${d}">${l}</button>`).join("");
      } else {
        quick.innerHTML = [
          [-10, "−10"],
          [-1, "−1"],
          [1, "+1"],
          [10, "+10"]
        ].map(([d, l]) => `<button type="button" class="np-qbtn" data-np-delta="${d}">${l}</button>`).join("");
      }
    }
    const nextBtn = rootEl.querySelector("#npNextBtn");
    if (nextBtn) {
      const hasNext = !!findNextInput(currentEl);
      nextBtn.textContent = hasNext ? "次へ→" : "完了";
    }
  }

  let selfInput = false;   // テンキーが自分で出した input(下の受け口で、打った文字を欄の値で上書きしない)
  function applyRaw(next) {
    if (!currentEl) return;
    rawStr = next;
    // 欄には、途中の小数点を除いた値を入れる(type="number" に "1." を入れると空になるため。T-054)。テンキーの表示は rawStr("1.")のまま
    const out = isComma(currentEl) ? fmtComma(rawStr) : rawStr.endsWith(".") ? rawStr.slice(0, -1) : rawStr;
    if (currentEl.value !== out) {
      currentEl.value = out;
      changed = true;
      selfInput = true;
      try { currentEl.dispatchEvent(new Event("input", { bubbles: true })); } finally { selfInput = false; }
    }
    renderDisplay();
  }

  function commit() {
    if (!currentEl) return;
    const el = currentEl;
    if (changed && el.isConnected) {
      changed = false;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function findNextInput(el) {
    if (!el || !el.isConnected) return null;
    const scope = el.closest("dialog[open]") || el.closest("section.tab") || document.body;
    const all = [...scope.querySelectorAll('input[type="number"], input[data-comma="1"]')].filter(x => isTarget(x) && isVisible(x));
    const idx = all.indexOf(el);
    return idx >= 0 && idx + 1 < all.length ? all[idx + 1] : null;
  }

  function open(el, opts) {
    if (!isTarget(el)) return;
    if (currentEl === el && rootEl && !rootEl.classList.contains("hidden")) return;   // 開いている欄をもう一度押しても、打った値は残す
    if (currentEl && currentEl !== el) {
      commit();
      currentEl.classList.remove("numpad-active");
      releaseKb(currentEl);
    }
    currentEl = el;
    rawStr = readRaw(el);
    fresh = true;
    changed = false;
    mountFor(el);
    renderModeKeys();
    renderDisplay();
    rootEl.classList.remove("hidden");
    document.body.classList.add("has-numpad");
    el.classList.add("numpad-active");
    if (!opts || opts.scroll !== false) {
      requestAnimationFrame(() => {
        if (!currentEl || !rootEl || rootEl.classList.contains("hidden")) return;
        const rect = currentEl.getBoundingClientRect();
        const padTop = rootEl.getBoundingClientRect().top;
        if (rect.bottom > padTop - 16 || rect.top < 72) {
          try { currentEl.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {}
        }
      });
    }
  }

  // タッチで抑えていた欄:フォーカスが残っていれば外してから、inputmode を元に戻す。PC(抑えていない欄)は何もしない
  function releaseKb(el) {
    if (!el || !origIm.has(el)) return;
    if (document.activeElement === el && el.blur) el.blur();
    restoreKb(el);
  }

  function close(skipCommit) {
    if (!rootEl) return;
    if (!skipCommit) commit();
    if (currentEl) {
      currentEl.classList.remove("numpad-active");
      releaseKb(currentEl);
      currentEl = null;
    }
    changed = false;
    rootEl.classList.add("hidden");
    document.body.classList.remove("has-numpad");
    if (mountedParent && mountedParent !== document.body) {
      document.body.appendChild(rootEl);
      mountedParent = document.body;
      rootEl.classList.remove("in-dialog");
    }
  }

  function pressKey(k) {
    if (!currentEl || !currentEl.isConnected) { close(true); return; }
    const dec = isDecimal(currentEl);
    if (k === ".") {
      if (!dec) return;
      if (fresh || rawStr === "") { fresh = false; applyRaw("0."); return; }
      if (rawStr.includes(".")) return;
      applyRaw(rawStr + ".");
      return;
    }
    let base = fresh ? "" : rawStr;
    fresh = false;
    if (base === "0" && k !== ".") base = "";
    const next = (base + k).replace(/^0+(?=\d)/, "");
    const digits = next.replace(/[^\d]/g, "");
    if (digits.length > 10) return;
    applyRaw(next === "" ? "0" : next);
  }

  function applyDelta(delta) {
    if (!currentEl || !currentEl.isConnected) { close(true); return; }
    fresh = false;
    const { min, max } = boundsOf(currentEl);
    const cur = rawStr === "" ? 0 : Number(rawStr);
    const base = Number.isFinite(cur) ? cur : 0;
    let next = roundClean(base + delta);
    if (Number.isFinite(min)) next = Math.max(min, next);
    if (Number.isFinite(max)) next = Math.min(max, next);
    applyRaw(String(next));
  }

  function onKeyClick(ev) {
    const btn = ev.target.closest("button");
    if (!btn) return;
    if (!currentEl || !currentEl.isConnected) { close(true); return; }
    if (btn.dataset.npKey !== undefined) {
      pressKey(btn.dataset.npKey);
      return;
    }
    if (btn.dataset.npDelta !== undefined) {
      applyDelta(Number(btn.dataset.npDelta) || 0);
      return;
    }
    const act = btn.dataset.npAct;
    if (act === "bs") {
      fresh = false;
      applyRaw(rawStr.length > 1 ? rawStr.slice(0, -1) : "");
    } else if (act === "clear") {
      fresh = false;
      applyRaw("");
    } else if (act === "done" || act === "close") {
      const el = currentEl;
      close(false);
      if (el && document.activeElement === el && el.blur) el.blur();
    } else if (act === "next") {
      const prevEl = currentEl;
      commit();
      const nxt = findNextInput(prevEl);
      if (nxt) {
        const touchUse = origIm.has(prevEl);   // タッチで使っていた(キーボードを抑えていた)か
        if (touchUse) suppressKb(nxt);
        open(nxt);   // 前の欄は open の中で inputmode を戻す
        if (nxt.focus) nxt.focus({ preventScroll: true });
      } else {
        close(true);
        if (prevEl && document.activeElement === prevEl && prevEl.blur) prevEl.blur();
      }
    }
  }

  function initNumpad() {
    if (initialized) return;
    initialized = true;
    ensureDom();

    // タッチ端末:押した時点で inputmode="none" にしておき(フォーカスはこのあとの click で入る)、指を離したときにタップなら開く。
    // スクロール・長押し・pointercancel なら開かず、inputmode を戻す。preventDefault はしない(click・focusin は、開いた欄なら何もしない)
    const endTap = (ok) => {
      const t = tap; tap = null;
      if (!t) return;
      if (ok) { open(t.el); return; }
      noOpen = { el: t.el, t: Date.now() };
      if (t.el !== currentEl) restoreKb(t.el);
    };
    document.addEventListener("pointerdown", ev => {
      if (rootEl && rootEl.contains(ev.target)) return;
      const inp = ev.target && ev.target.closest ? ev.target.closest("input") : null;
      if (inp && isTarget(inp)) {
        if (ev.pointerType === "touch") {
          if (tap) endTap(false);
          suppressKb(inp);
          tap = { el: inp, id: ev.pointerId, x: ev.clientX, y: ev.clientY, t: Date.now() };
        }
        return;
      }
      if (currentEl) close(false);
    }, true);
    document.addEventListener("pointermove", ev => {
      if (!tap || ev.pointerId !== tap.id) return;
      if (Math.hypot(ev.clientX - tap.x, ev.clientY - tap.y) > TAP_MOVE) endTap(false);
    }, true);
    document.addEventListener("pointerup", ev => {
      if (!tap || ev.pointerId !== tap.id) return;
      const ok = Math.hypot(ev.clientX - tap.x, ev.clientY - tap.y) <= TAP_MOVE && Date.now() - tap.t < TAP_MS;
      endTap(ok);
    }, true);
    document.addEventListener("pointercancel", ev => { if (tap && ev.pointerId === tap.id) endTap(false); }, true);

    // PC・キーボードフォーカス:物理キーボード入力を活かしつつ簡易テンキーも開く
    document.addEventListener("focusin", ev => {
      const el = ev.target;
      if (rootEl && rootEl.contains(el)) return;
      if (isTarget(el)) {
        if (tap && tap.el === el) return;   // タッチで押している最中(指を離したときに決める)
        if (noOpen && noOpen.el === el && Date.now() - noOpen.t < 1500) return;   // 長押し・スクロールのあとのフォーカス(OS の動きのまま)
        if (origIm.has(el) || currentEl === el) return;   // タッチで開いた欄・開いている欄
        open(el);
      } else if (currentEl) {
        close(false);
      }
    });

    // PCの物理キーボードで直接打ったときもテンキー表示を同期
    document.addEventListener("input", ev => {
      if (!currentEl || ev.target !== currentEl || selfInput) return;
      rawStr = readRaw(currentEl);
      fresh = false;
      renderDisplay();
    });

    document.addEventListener("keydown", ev => {
      if (!currentEl || !rootEl || rootEl.classList.contains("hidden")) return;
      if (ev.key === "Escape") {
        const el = currentEl;
        close(false);
        if (el && document.activeElement === el && el.blur) el.blur();
      } else if (ev.key === "Enter" && ev.target === currentEl) {
        close(false);
      }
    });

    // ダイアログが閉じたらテンキーも閉じる
    document.addEventListener("close", () => {
      if (currentEl && (!currentEl.isConnected || !currentEl.closest("dialog[open]"))) close(true);
    }, true);
  }

  PKO.initNumpad = initNumpad;
  PKO.numpad = {
    open, close, pressKey, applyDelta, isTarget, labelOf, isDecimal, isComma,
    isOpen: () => !!(rootEl && !rootEl.classList.contains("hidden")),
    current: () => currentEl
  };
})();
