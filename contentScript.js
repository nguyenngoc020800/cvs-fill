(function () {
  function fireEvents(el) {
    // Kích hoạt các sự kiện để nhiều framework (React/Vue) bắt thay đổi
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // Tìm input theo nhiều heuristics
  function findByHeuristics(key) {
    const k = key?.toLowerCase().trim();
    if (!k) return null;

    // 1) id / name / placeholder chứa k
    let el = document.querySelector(
      `input#${CSS.escape(k)}, textarea#${CSS.escape(k)}, select#${CSS.escape(k)}`
    );
    if (el) return el;

    el = document.querySelector(
      `input[name="${CSS.escape(k)}"], textarea[name="${CSS.escape(k)}"], select[name="${CSS.escape(k)}"]`
    );
    if (el) return el;

    el = [...document.querySelectorAll("input,textarea,select")]
      .find(e => (e.getAttribute("placeholder") || "").toLowerCase().includes(k));
    if (el) return el;

    // 2) label[for] → input
    const lab = [...document.querySelectorAll("label")].find(l =>
      l.textContent.toLowerCase().includes(k)
    );
    if (lab) {
      const forId = lab.getAttribute("for");
      if (forId) {
        const byFor = document.getElementById(forId);
        if (byFor) return byFor;
      }
      // label bao quanh input
      const nested = lab.querySelector("input,textarea,select");
      if (nested) return nested;
    }

    // 3) aria-label
    el = [...document.querySelectorAll("input,textarea,select")]
      .find(e => (e.getAttribute("aria-label") || "").toLowerCase().includes(k));
    if (el) return el;

    return null;
  }

  function setValue(el, val) {
    if (!el) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === "select") {
      // chọn option theo value hoặc text
      const options = [...el.options];
      let opt = options.find(o => o.value == val);
      if (!opt) opt = options.find(o => o.textContent.trim().toLowerCase() === String(val).toLowerCase());
      if (opt) {
        el.value = opt.value;
        fireEvents(el);
        return true;
      }
      return false;
    }

    const type = (el.getAttribute("type") || "").toLowerCase();
    if (type === "checkbox") {
      el.checked = (val === true || String(val).toLowerCase() === "true" || val === "1" || val === 1 || val === "yes");
      fireEvents(el);
      return true;
    }
    if (type === "radio") {
      const group = document.querySelectorAll(`input[type="radio"][name="${el.name}"]`);
      const target = [...group].find(r => r.value == val);
      if (target) {
        target.checked = true;
        fireEvents(target);
        return true;
      }
      return false;
    }

    // input/textarea
    el.value = val ?? "";
    fireEvents(el);
    return true;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.ping) return sendResponse({ ok: true });

    if (msg?.type === "CSV_FILL") {
      const { row, mapping, headers } = msg;
      const report = { filled: [], missed: [] };

      // 1) điền theo mapping tường minh trước
      for (const [col, selector] of Object.entries(mapping || {})) {
        if (!(col in row)) continue;
        const el = document.querySelector(selector) || findByHeuristics(col);
        const ok = setValue(el, row[col]);
        (ok ? report.filled : report.missed).push({ col, selector, ok });
      }

      // 2) thử điền các cột chưa mapping bằng heuristics theo header
      for (const col of headers) {
        if (mapping && mapping[col]) continue; // đã xử lý ở trên
        const el = findByHeuristics(col);
        if (!el) { report.missed.push({ col, ok: false }); continue; }
        const ok = setValue(el, row[col]);
        (ok ? report.filled : report.missed).push({ col, ok });
      }

      sendResponse(report);
    }
  });
})();
