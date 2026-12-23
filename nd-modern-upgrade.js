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

  // Regenerate QR codes as text and colour choices change.
  const qrTextInput = $("#qrText");
  const qrForegroundInput = $("#qrForeground");
  const qrBackgroundInput = $("#qrBackground");
  const qrGenerateButton = $("#generateQR");
  const qrStatus = $("#generatorStatus");
  let qrLiveTimer = null;
  const queueLiveQR = () => {
    clearTimeout(qrLiveTimer);
    qrLiveTimer = setTimeout(() => {
      if (!qrTextInput?.value.trim() || !qrGenerateButton) return;
      let attempts = 0;
      const runWhenReady = () => {
        if (qrGenerateButton.disabled) {
          if (++attempts < 20) setTimeout(runWhenReady, 150);
          return;
        }
        qrGenerateButton.click();
      };
      runWhenReady();
    }, 450);
  };
  qrTextInput?.addEventListener("input", queueLiveQR);
  qrForegroundInput?.addEventListener("input", queueLiveQR);
  qrBackgroundInput?.addEventListener("input", queueLiveQR);
  if (qrStatus && typeof MutationObserver !== "undefined") {
    new MutationObserver(() => {
      if (/logo ready|logo removed/i.test(qrStatus.textContent || "")) queueLiveQR();
    }).observe(qrStatus, { childList: true, characterData: true, subtree: true });
  }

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

  // Use the shared clipboard helper for QR scan results.
  const scanCopy = $("#copyScanResult");
  if (scanCopy) scanCopy.addEventListener("click", event => {
    event.stopImmediatePropagation();
    copyText($("#scanResultText")?.textContent || "");
  }, true);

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
      if (!calculatorInput) return;
      const expression = calculatorInput;
      try {
        const result = typeof math !== "undefined"
          ? math.evaluate(expression, { pi: Math.PI, e: Math.E })
          : (/^[0-9+\-*/().%\s]+$/.test(expression) ? calculateExpression(expression) : (() => { throw new Error("Scientific calculator library unavailable"); })());
        if (typeof result !== "number" || !Number.isFinite(result)) throw new Error("Invalid result");
        const formatted = typeof formatCalculatorResult === "function" ? formatCalculatorResult(result) : String(Number(result.toPrecision(12)));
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
        calcExpression.textContent = expression + " =";
        calculatorInput = formatted;
        calculatorFinished = true;
        updateCalculatorDisplay();
      } catch (error) {
        calcExpression.textContent = "Invalid calculation";
        calculatorInput = "";
        calculatorFinished = false;
        updateCalculatorDisplay();
        toast("Check the expression and try again.");
      }
    };
  }

  // Open the existing browser-only image editor from its searchable tool card.
  const imageToolsLink = $("#openImageTools");
  if (imageToolsLink) imageToolsLink.addEventListener("click", event => {
    event.preventDefault();
    const dialog = $(".nd-image-dialog");
    if (dialog?.showModal) {
      if (!dialog.open) dialog.showModal();
    } else {
      toast("Image Tools are still loading. Please try again.");
    }
  });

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