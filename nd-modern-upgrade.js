/* ND TOOLS modern interaction layer - preserves existing site modules. */
(() => {
  "use strict";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const toast = (message = "Done!") => {
    let node = $("#ndToast");
    if (!node) {
      node = document.createElement("div");
      node.id = "ndToast";
      node.className = "nd-toast";
      node.setAttribute("role", "status");
      node.setAttribute("aria-live", "polite");
      document.body.appendChild(node);
    }
    node.textContent = message;
    node.classList.add("is-visible");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => node.classList.remove("is-visible"), 2300);
  };
  window.ndToast = toast;

  async function copyText(value) {
    const text = String(value ?? "");
    if (!text) return false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        if (!ok) throw new Error("Clipboard copy was blocked");
      }
      toast("Copied to clipboard!");
      return true;
    } catch (error) {
      toast("Copy was blocked by your browser.");
      return false;
    }
  }

  // Word counter actions.
  const wordInput = $("#wordCounterInput");
  const wordActions = [
    ["wcUppercase", () => { if (wordInput) wordInput.value = wordInput.value.toLocaleUpperCase(); }],
    ["wcLowercase", () => { if (wordInput) wordInput.value = wordInput.value.toLocaleLowerCase(); }],
    ["wcRemoveSpaces", () => { if (wordInput) wordInput.value = wordInput.value.replace(/[ \t]+/g, " ").replace(/[ \t]*\r?\n[ \t]*/g, "\n").trim(); }],
    ["wcCopyText", () => copyText(wordInput?.value || "")]
  ];
  wordActions.forEach(([id, action]) => {
    const button = document.getElementById(id);
    if (button) button.addEventListener("click", () => {
      action();
      if (id !== "wcCopyText" && typeof window.updateWordCounter === "function") window.updateWordCounter();
      if (id !== "wcCopyText") toast("Text updated.");
    });
  });

  // Search + category tabs. Existing relevance search remains in control of text matches.
  const grid = $(".tools-grid");
  const tabs = $$(".nd-category-tab");
  const search = $("#toolSearch");
  if (grid && tabs.length) {
    const cards = $$(".tool-card", grid);
    const classify = card => {
      const text = ((card.dataset.name || "") + " " + (card.querySelector("h3")?.textContent || "") + " " + (card.querySelector("p")?.textContent || "")).toLowerCase();
      if (/\b(ai|picture maker|video maker|writing assistant|summari[sz]er|translator|study assistant)\b/.test(text)) return "ai";
      if (/\b(pdf|document scanner)\b/.test(text)) return "pdf";
      if (/\b(image|photo|picture|compressor|resizer|crop)\b/.test(text)) return "image";
      if (/\b(word|text|qr|writing|character)\b/.test(text)) return "text";
      return "productivity";
    };
    let active = "all";
    const apply = () => {
      if (typeof window.searchTools === "function") window.searchTools();
      let visible = 0;
      cards.forEach(card => {
        const searchHidden = card.hidden;
        const categoryHidden = active !== "all" && classify(card) !== active;
        card.hidden = searchHidden || categoryHidden;
        if (!card.hidden) visible++;
      });
      const noResults = $("#noResults");
      if (noResults) {
        noResults.hidden = visible !== 0;
        if (!visible) noResults.textContent = "No tools match this search and category.";
      }
    };
    tabs.forEach(tab => tab.addEventListener("click", () => {
      active = tab.dataset.filter || "all";
      tabs.forEach(item => {
        const selected = item === tab;
        item.classList.toggle("is-active", selected);
        item.setAttribute("aria-pressed", String(selected));
      });
      apply();
    }));
    if (search) search.addEventListener("input", () => requestAnimationFrame(apply));
    apply();
  }

  // Modern toast for existing copy actions too.
  const scanCopy = $("#copyScanResult");
  if (scanCopy) scanCopy.addEventListener("click", () => setTimeout(() => toast("Scan result copied."), 100));
  const oldCopyButtons = $$("button").filter(button => /copy/i.test(button.textContent || ""));
  oldCopyButtons.forEach(button => {
    if (button.id === "wcCopyText") return;
    button.addEventListener("click", () => {
      if (/copy/i.test(button.textContent || "")) setTimeout(() => {
        if (!$("#ndToast")?.classList.contains("is-visible")) toast("Copy action selected.");
      }, 150);
    });
  });

  // Scientific calculator and calculation history.
  const historyList = $("#calcHistory");
  const history = [];
  const historyClear = $("#clearCalcHistory");
  if (historyClear && historyList) {
    historyClear.addEventListener("click", () => {
      history.length = 0;
      historyList.innerHTML = '<li class="nd-history-empty">Your calculations will appear here.</li>';
      toast("History cleared.");
    });
  }
  if (typeof window.runCalculator === "function") {
    window.runCalculator = function () {
      if (!window.calculatorInput) return;
      const expression = window.calculatorInput;
      try {
        if (typeof math === "undefined") throw new Error("Scientific calculator library unavailable");
        const result = math.evaluate(expression, { pi: Math.PI, e: Math.E });
        if (typeof result !== "number" || !Number.isFinite(result)) throw new Error("Invalid result");
        const formatted = typeof window.formatCalculatorResult === "function" ? window.formatCalculatorResult(result) : String(Number(result.toPrecision(12)));
        if (historyList) {
          history.unshift({ expression, result: formatted });
          history.splice(8);
          historyList.innerHTML = "";
          history.forEach(item => {
            const li = document.createElement("li");
            const exp = document.createElement("span");
            const val = document.createElement("strong");
            exp.textContent = item.expression;
            val.textContent = item.result;
            li.append(exp, val);
            historyList.appendChild(li);
          });
        }
        window.calcExpression.textContent = expression + " =";
        window.calculatorInput = formatted;
        window.calculatorFinished = true;
        window.updateCalculatorDisplay();
      } catch (error) {
        window.calcExpression.textContent = "Invalid calculation";
        window.calculatorInput = "";
        window.calculatorFinished = false;
        window.updateCalculatorDisplay();
        toast("Check the expression and try again.");
      }
    };
  }

  // Route known unfinished cards to the existing Coming Soon dialog.
  const comingDialog = $("#comingSoonDialog");
  const comingTitle = $("#comingSoonFeature");
  $$("[data-coming-soon]").forEach(link => {
    link.addEventListener("click", event => {
      event.preventDefault();
      const label = link.dataset.comingSoon || "This feature";
      if (comingTitle) comingTitle.textContent = label;
      if (comingDialog?.showModal) comingDialog.showModal();
      else toast(label + " is coming soon.");
    });
  });

  // Copy QR scan result through the shared toast helper.
  if (scanCopy) {
    scanCopy.addEventListener("click", () => {
      const value = $("#scanResultText")?.textContent || "";
      if (value) copyText(value);
    }, { once: true });
  }
})();