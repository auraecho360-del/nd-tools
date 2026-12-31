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


  // Give every native tool dialog the same reliable close and backdrop behavior.
  $$("dialog").forEach(dialog => {
    if (dialog.dataset.ndCloseBehavior === "ready") return;
    dialog.dataset.ndCloseBehavior = "ready";
    dialog.addEventListener("click", event => {
      if (event.target === dialog && dialog.open) dialog.close();
    });
    const closeButton = dialog.querySelector('button[id^="close"], .wc-close, .qr-close, .calc-close, .nd-html-close, .nd-code-close');
    if (closeButton && !closeButton.dataset.ndCloseBound) {
      closeButton.dataset.ndCloseBound = "true";
      closeButton.addEventListener("click", () => { if (dialog.open) dialog.close(); });
    }
  });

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

  // Morse / Binary / Hex / Text converter for ICT learning.
  const converterDialog = $("#codeConverterDialog");
  const converterInput = $("#codeInput");
  const converterOutput = $("#codeOutput");
  const converterFrom = $("#codeFrom");
  const converterTo = $("#codeTo");
  const converterStatus = $("#codeStatus");
  const morseMap = {
    A:".-",B:"-...",C:"-.-.",D:"-..",E:".",F:"..-.",G:"--.",H:"....",I:"..",J:".---",
    K:"-.-",L:".-..",M:"--",N:"-.",O:"---",P:".--.",Q:"--.-",R:".-.",S:"...",T:"-",
    U:"..-",V:"...-",W:".--",X:"-..-",Y:"-.--",Z:"--..",
    "0":"-----","1":".----","2":"..---","3":"...--","4":"....-","5":".....",
    "6":"-....","7":"--...","8":"---..","9":"----.",
    ".":".-.-.-",",":"--..--","?":"..--..","'":".----.","!":"-.-.--",
    "/":"-..-.","(":"-.--.",")":"-.--.-","&":".-...",
    ":":"---...",";":"-.-.-.","=":"-...-","+":".-.-.",
    "-":"-....-","_":"..--.-",'"':".-..-.","$":"...-..-","@":".--.-."
  };
  const reverseMorse = Object.fromEntries(Object.entries(morseMap).map(([character, code]) => [code, character]));
  const utf8Encoder = new TextEncoder();
  const utf8Decoder = new TextDecoder("utf-8", { fatal: true });
  const encodeBytes = text => Array.from(utf8Encoder.encode(text));
  const decodeBytes = bytes => utf8Decoder.decode(new Uint8Array(bytes));
  const encodeMorse = text => {
    const words = text.toUpperCase().trim().split(/\s+/);
    return words.map(word => Array.from(word).map(character => {
      if (!morseMap[character]) throw new Error("Morse supports A–Z, 0–9 and common punctuation only.");
      return morseMap[character];
    }).join(" ")).join(" / ");
  };
  const decodeMorse = value => {
    const normalized = value.trim();
    if (!normalized) return "";
    return normalized.split(/\s*\/\s*/).map(word => word.trim().split(/\s+/).map(code => {
      if (!reverseMorse[code]) throw new Error("Unknown Morse group: " + code);
      return reverseMorse[code];
    }).join("")).join(" ");
  };
  const numericBases = { binary: 2, decimal: 10, octal: 8, hex: 16 };
  const parseNumericValues = (value, format) => {
    const base = numericBases[format];
    if (!base) throw new Error("Choose a supported number format.");
    const tokens = value.trim().split(/[\s,;]+/).filter(Boolean);
    if (!tokens.length) return [];
    return tokens.map(token => {
      let clean = token;
      if (format === "hex") clean = clean.replace(/^0x/i, "");
      if (format === "binary") clean = clean.replace(/^0b/i, "");
      if (format === "octal") clean = clean.replace(/^0o/i, "");
      const patterns = { binary: /^[01]+$/, decimal: /^\d+$/, octal: /^[0-7]+$/, hex: /^[0-9a-f]+$/i };
      if (!patterns[format].test(clean)) throw new Error("Invalid " + format.toUpperCase() + " number: " + token);
      return BigInt(base === 16 ? "0x" + clean : base === 8 ? "0o" + clean : base === 2 ? "0b" + clean : clean);
    });
  };
  const decodeInput = (value, format) => {
    if (format === "text") return { kind: "text", value };
    if (format === "morse") return { kind: "text", value: decodeMorse(value) };
    if (numericBases[format]) return { kind: "numbers", value: parseNumericValues(value, format) };
    throw new Error("Choose a supported input format.");
  };
  const encodeOutput = (decoded, format) => {
    if (format === "morse") {
      const morseText = decoded.kind === "text"
        ? decoded.value
        : decoded.value.map(number => number.toString(10)).join(" ");
      return encodeMorse(morseText);
    }
    if (format === "text") {
      if (decoded.kind === "text") return decoded.value;
      const bytes = decoded.value.map(number => {
        if (number < 0n || number > 255n) throw new Error("To decode numbers as UTF-8 text, every value must be between 0 and 255.");
        return Number(number);
      });
      return decodeBytes(bytes);
    }
    if (!numericBases[format]) throw new Error("Choose a supported output format.");
    const base = numericBases[format];
    const values = decoded.kind === "text" ? encodeBytes(decoded.value).map(byte => BigInt(byte)) : decoded.value;
    return values.map(number => {
      let output = number.toString(base);
      if (format === "binary") output = output.padStart(8, "0");
      if (format === "octal") output = output.padStart(3, "0");
      if (format === "hex") output = output.padStart(2, "0").toUpperCase();
      return output;
    }).join(" ");
  };
  const convertCode = () => {
    if (!converterInput || !converterOutput) return;
    const value = converterInput.value;
    if (!value) {
      converterOutput.value = "";
      if (converterStatus) converterStatus.textContent = "Ready";
      return;
    }
    try {
      const decoded = decodeInput(value, converterFrom.value);
      converterOutput.value = encodeOutput(decoded, converterTo.value);
      if (converterStatus) converterStatus.textContent = "Converted successfully";
    } catch (error) {
      converterOutput.value = "";
      if (converterStatus) converterStatus.textContent = error.message;
    }
  };
  const openConverter = $("#openCodeConverter");
  openConverter?.addEventListener("click", event => {
    event.preventDefault();
    if (converterDialog?.showModal) converterDialog.showModal();
    else toast("Your browser does not support this converter window.");
  });
  $("#closeCodeConverter")?.addEventListener("click", () => converterDialog?.close());
  converterDialog?.addEventListener("click", event => {
    if (event.target === converterDialog) converterDialog.close();
  });
  converterInput?.addEventListener("input", convertCode);
  converterFrom?.addEventListener("change", convertCode);
  converterTo?.addEventListener("change", convertCode);
  $("#swapCodeFormats")?.addEventListener("click", () => {
    const previous = converterFrom.value;
    converterFrom.value = converterTo.value;
    converterTo.value = previous;
    convertCode();
  });
  $("#clearCodeConverter")?.addEventListener("click", () => {
    converterInput.value = "";
    converterOutput.value = "";
    converterStatus.textContent = "Ready";
    converterInput.focus();
  });
  $("#copyCodeOutput")?.addEventListener("click", () => {
    if (converterOutput?.value) copyText(converterOutput.value);
    else toast("There is no converted result to copy.");
  });



  // Safe, visual-only dog hearing frequency explorer. No audio is generated.
  const dogDialog = $("#dogHearingDialog");
  $("#openDogHearing")?.addEventListener("click", event => {
    event.preventDefault();
    if (dogDialog?.showModal) dogDialog.showModal();
    else toast("This browser does not support the explorer window.");
  });
  $("#closeDogHearing")?.addEventListener("click", () => dogDialog?.close());
  const dogSlider = $("#dogFrequencySlider");
  const dogValue = $("#dogFrequencyValue");
  const dogBand = $("#dogFrequencyBand");
  const updateDogFrequency = () => {
    if (!dogSlider || !dogValue || !dogBand) return;
    const hz = Number(dogSlider.value);
    dogValue.textContent = hz.toLocaleString() + " Hz";
    dogBand.textContent = hz < 20000 ? "High-frequency range" : "Near / above the commonly cited human upper range";
    dogSlider.style.setProperty("--frequency-progress", ((hz - 1000) / 21000 * 100) + "%");
  };
  dogSlider?.addEventListener("input", updateDogFrequency);
  updateDogFrequency();

  // Local browser-only LSB image steganography. Encoded PNGs use an NDST header + UTF-8 payload.
  const stegoDialog = $("#stegoDialog");
  const stegoOpen = $("#openStegoTool");
  stegoOpen?.addEventListener("click", event => {
    event.preventDefault();
    if (stegoDialog?.showModal) stegoDialog.showModal();
    else toast("This browser does not support the tool window.");
  });
  $("#closeStegoTool")?.addEventListener("click", () => stegoDialog?.close());

  const readImagePixels = file => new Promise((resolve, reject) => {
    if (!file) return reject(new Error("Please choose an image first."));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        resolve({ canvas, ctx, imageData: ctx.getImageData(0, 0, canvas.width, canvas.height) });
      } catch (error) { reject(new Error("Could not read this image. Please try another image.")); }
      finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not open this image file.")); };
    img.src = url;
  });
  const stegoBytes = text => new TextEncoder().encode(text);
  const stegoMagic = [78, 68, 83, 84]; // NDST
  const writeStegoBit = (data, bitIndex, bit) => {
    const pixelChannel = bitIndex;
    const dataIndex = Math.floor(pixelChannel / 3) * 4 + (pixelChannel % 3);
    data[dataIndex] = (data[dataIndex] & 254) | bit;
  };
  const readStegoBit = (data, bitIndex) => {
    const dataIndex = Math.floor(bitIndex / 3) * 4 + (bitIndex % 3);
    return data[dataIndex] & 1;
  };
  const byteBit = (byte, bit) => (byte >> (7 - bit)) & 1;
  const writeStegoBytes = (data, bytes) => {
    let pos = 0;
    for (const byte of bytes) for (let bit = 0; bit < 8; bit++) writeStegoBit(data, pos++, byteBit(byte, bit));
  };
  const readStegoBytes = (data, startBit, length) => {
    const out = new Uint8Array(length);
    let pos = startBit;
    for (let i = 0; i < length; i++) {
      let value = 0;
      for (let bit = 0; bit < 8; bit++) value = (value << 1) | readStegoBit(data, pos++);
      out[i] = value;
    }
    return out;
  };

  $("#stegoEncodeBtn")?.addEventListener("click", async () => {
    const status = $("#stegoEncodeStatus");
    const download = $("#stegoDownload");
    const file = $("#stegoEncodeImage")?.files?.[0];
    const message = $("#stegoMessage")?.value ?? "";
    if (download) download.hidden = true;
    if (!message) { if (status) status.textContent = "Please enter a message to hide."; return; }
    try {
      if (status) status.textContent = "Encoding image…";
      const { canvas, ctx, imageData } = await readImagePixels(file);
      const payload = stegoBytes(message);
      const header = new Uint8Array(8);
      header.set(stegoMagic, 0);
      new DataView(header.buffer).setUint32(4, payload.length, false);
      const packet = new Uint8Array(header.length + payload.length);
      packet.set(header); packet.set(payload, header.length);
      const capacity = Math.floor((imageData.data.length / 4 * 3) / 8);
      if (packet.length > capacity) throw new Error("Message is too large for this image. Choose a larger image or a shorter message.");
      writeStegoBytes(imageData.data, packet);
      ctx.putImageData(imageData, 0, 0);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Could not create the PNG image.");
      if (download) {
        if (download.dataset.objectUrl) URL.revokeObjectURL(download.dataset.objectUrl);
        const objectUrl = URL.createObjectURL(blob);
        download.dataset.objectUrl = objectUrl;
        download.href = objectUrl;
        download.hidden = false;
      }
      if (status) status.textContent = "Message hidden successfully. Download the PNG below.";
    } catch (error) { if (status) status.textContent = error.message || "Could not encode this image."; }
  });

  $("#stegoDecodeBtn")?.addEventListener("click", async () => {
    const status = $("#stegoDecodeStatus");
    const output = $("#stegoDecodedMessage");
    if (output) output.value = "";
    try {
      if (status) status.textContent = "Checking image…";
      const file = $("#stegoDecodeImage")?.files?.[0];
      const { imageData } = await readImagePixels(file);
      const data = imageData.data;
      const header = readStegoBytes(data, 0, 8);
      if (!stegoMagic.every((value, index) => header[index] === value)) throw new Error("No ND TOOLS hidden message was found in this image.");
      const length = new DataView(header.buffer).getUint32(4, false);
      const capacity = Math.floor((data.length / 4 * 3) / 8);
      if (!length || length > capacity - 8) throw new Error("The hidden message data appears invalid or incomplete.");
      const payload = readStegoBytes(data, 64, length);
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(payload);
      if (output) output.value = decoded;
      if (status) status.textContent = "Hidden message revealed successfully.";
    } catch (error) { if (status) status.textContent = error.message || "Could not decode this image."; }
  });

  // Mind-reading-style maths trick and static optical illusions (no flashing or afterimage effects).
  const mindIllusionDialog = $("#mindIllusionDialog");
  $("#openMindIllusion")?.addEventListener("click", event => {
    event.preventDefault();
    if (mindIllusionDialog?.showModal) mindIllusionDialog.showModal();
    else toast("This browser does not support the tool window.");
  });
  $("#closeMindIllusion")?.addEventListener("click", () => mindIllusionDialog?.close());
  $("#revealMindNumber")?.addEventListener("click", () => {
    const reveal = $("#mindNumberReveal");
    if (reveal) reveal.hidden = false;
  });


  // Sound Painting: unlimited text input, multi-line visual encoding, WAV generation and real FFT preview.
  const soundDialog = $("#soundPaintingDialog");
  $("#openSoundPainting")?.addEventListener("click", event => { event.preventDefault(); soundDialog?.showModal?.(); });
  $("#closeSoundPainting")?.addEventListener("click", () => soundDialog?.close());

  const fftMagnitude = (samples, sampleRate, fftSize, hopSize, minHz, maxHz, onFrame) => {
    const real = new Float64Array(fftSize), imag = new Float64Array(fftSize);
    const reverseBits = new Uint16Array(fftSize);
    let bits = 0; while ((1 << bits) < fftSize) bits++;
    for (let i = 0; i < fftSize; i++) {
      let v = i, r = 0;
      for (let b = 0; b < bits; b++) { r = (r << 1) | (v & 1); v >>>= 1; }
      reverseBits[i] = r;
    }
    const half = fftSize / 2;
    const minBin = Math.max(1, Math.floor(minHz * fftSize / sampleRate));
    const maxBin = Math.min(half - 1, Math.ceil(maxHz * fftSize / sampleRate));
    const bins = new Float32Array(90);
    const frameCount = Math.max(1, Math.ceil(Math.max(0, samples.length - fftSize) / hopSize) + 1);
    for (let frame = 0; frame < frameCount; frame++) {
      const start = frame * hopSize;
      for (let i = 0; i < fftSize; i++) {
        const sample = start + i < samples.length ? samples[start + i] : 0;
        real[i] = sample * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (fftSize - 1)));
        imag[i] = 0;
      }
      for (let i = 0; i < fftSize; i++) {
        const j = reverseBits[i];
        if (j > i) {
          let t = real[i]; real[i] = real[j]; real[j] = t;
          t = imag[i]; imag[i] = imag[j]; imag[j] = t;
        }
      }
      for (let size = 2; size <= fftSize; size *= 2) {
        const h = size / 2, angle = -2 * Math.PI / size;
        for (let base = 0; base < fftSize; base += size) {
          for (let j = 0; j < h; j++) {
            const wr = Math.cos(angle * j), wi = Math.sin(angle * j);
            const even = base + j, odd = even + h;
            const tr = wr * real[odd] - wi * imag[odd], ti = wr * imag[odd] + wi * real[odd];
            real[odd] = real[even] - tr; imag[odd] = imag[even] - ti;
            real[even] += tr; imag[even] += ti;
          }
        }
      }
      for (let y = 0; y < 90; y++) {
        const hz = maxHz - y * (maxHz - minHz) / 89;
        const bin = Math.max(minBin, Math.min(maxBin, Math.round(hz * fftSize / sampleRate)));
        bins[y] = Math.hypot(real[bin], imag[bin]) / fftSize;
      }
      onFrame(frame, bins);
    }
    return frameCount;
  };

  const paintSpectrogram = (canvas, frameCount, readFrame, minHz = 300, maxHz = 8000) => {
    const width = canvas.width, height = canvas.height;
    const left = 48, top = 14, plotWidth = width - 62, plotHeight = height - 48;
    const plot = document.createElement("canvas");
    plot.width = Math.max(1, frameCount); plot.height = 90;
    const pctx = plot.getContext("2d");
    const image = pctx.createImageData(plot.width, 90);
    for (let x = 0; x < frameCount; x++) {
      const bins = readFrame(x);
      for (let y = 0; y < 90; y++) {
        const level = Math.max(0, Math.min(1, (20 * Math.log10(bins[y] + 0.00001) + 76) / 58));
        const p = (y * frameCount + x) * 4;
        image.data[p] = Math.round(8 + 247 * level);
        image.data[p + 1] = Math.round(12 + 226 * Math.min(1, level * 1.15));
        image.data[p + 2] = Math.round(32 + 168 * (1 - level) + 42 * level);
        image.data[p + 3] = 255;
      }
    }
    pctx.putImageData(image, 0, 0);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#050817"; ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(plot, left, top, plotWidth, plotHeight);
    ctx.strokeStyle = "rgba(255,255,255,.22)"; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = top + plotHeight * i / 4;
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + plotWidth, y); ctx.stroke();
    }
    ctx.fillStyle = "#cbd5e1"; ctx.font = "12px Arial"; ctx.textAlign = "right";
    ctx.fillText(maxHz >= 1000 ? (maxHz / 1000) + " kHz" : maxHz + " Hz", left - 5, top + 5);
    ctx.fillText(minHz + " Hz", left - 5, top + plotHeight);
    ctx.textAlign = "right"; ctx.fillText("Time →", width - 8, height - 8);
  };

  $("#makeSoundPainting")?.addEventListener("click", () => {
    const status = $("#soundPaintingStatus"), link = $("#soundPaintingDownload"), preview = $("#soundPaintingSpectrogram");
    try {
      const typed = $("#soundPaintingText")?.value.trim() || "";
      if (!typed) throw new Error("Please type your message first.");
      if (!preview) throw new Error("Spectrogram preview is unavailable.");

      // Wrap text into readable rows. There is no maxlength on the input; each row becomes a time segment.
      const artWidth = 240, artHeight = 90, font = "bold 25px Arial";
      const measure = document.createElement("canvas").getContext("2d");
      measure.font = font;
      const words = typed.replace(/\s+/g, " ").split(" ");
      const lines = [];
      let line = "";
      for (const word of words) {
        let candidate = line ? line + " " + word : word;
        if (line && measure.measureText(candidate).width > 220) { lines.push(line); line = word; }
        else line = candidate;
        while (measure.measureText(line).width > 220 && line.length > 1) {
          let cut = line.length;
          while (cut > 1 && measure.measureText(line.slice(0, cut)).width > 220) cut--;
          lines.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      }
      if (line) lines.push(line);
      const columns = Math.max(artWidth, lines.length * artWidth);
      const sampleRate = 22050, samplesPerColumn = 1102;
      const totalSamples = columns * samplesPerColumn;
      if (!Number.isSafeInteger(totalSamples) || totalSamples > Math.floor((0xffffffff - 44) / 2)) throw new Error("This text is too large for the WAV audio format. Please divide it into smaller files.");
      const pcm = new Int16Array(totalSamples);
      // Render and encode one row at a time so very long text does not require one enormous canvas.
      const art = document.createElement("canvas");
      art.width = artWidth; art.height = artHeight;
      const artCtx = art.getContext("2d", { willReadFrequently: true });
      for (let rowIndex = 0; rowIndex < lines.length; rowIndex++) {
        artCtx.fillStyle = "#000"; artCtx.fillRect(0, 0, artWidth, artHeight);
        artCtx.fillStyle = "#fff"; artCtx.textAlign = "center"; artCtx.textBaseline = "middle"; artCtx.font = font;
        artCtx.fillText(lines[rowIndex], artWidth / 2, artHeight / 2);
        const pixels = artCtx.getImageData(0, 0, artWidth, artHeight).data;
        for (let localX = 0; localX < artWidth; localX++) {
          const tones = [];
          for (let y = 0; y < artHeight; y++) {
            if (pixels[(y * artWidth + localX) * 4] > 100) {
              const frequency = 300 + (89 - y) * (7700 / 89);
              tones.push(2 * Math.PI * frequency / sampleRate);
            }
          }
          const norm = tones.length ? Math.min(1, 2.2 / Math.sqrt(tones.length)) : 0;
          const base = (rowIndex * artWidth + localX) * samplesPerColumn;
          for (let n = 0; n < samplesPerColumn; n++) {
            let value = 0;
            for (const omega of tones) value += Math.sin(omega * (base + n));
            const fade = Math.min(1, n / 100, (samplesPerColumn - 1 - n) / 100);
            pcm[base + n] = Math.max(-32767, Math.min(32767, Math.round(value * norm * fade * 10500)));
          }
        }
      }

      const frameData = [];
      const frameCount = fftMagnitude(pcm, sampleRate, 2048, samplesPerColumn, 300, 8000, (frame, bins) => frameData.push(new Float32Array(bins)));
      paintSpectrogram(preview, frameCount, index => frameData[index]);
      const buffer = new ArrayBuffer(44 + pcm.length * 2), view = new DataView(buffer);
      const write = (offset, value) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
      write(0, "RIFF"); view.setUint32(4, 36 + pcm.length * 2, true);
      write(8, "WAVE"); write(12, "fmt "); view.setUint32(16, 16, true);
      view.setUint16(20, 1, true); view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true); view.setUint16(34, 16, true);
      write(36, "data"); view.setUint32(40, pcm.length * 2, true);
      for (let i = 0; i < pcm.length; i++) view.setInt16(44 + i * 2, pcm[i], true);
      const url = URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
      if (link.dataset.url) URL.revokeObjectURL(link.dataset.url);
      link.dataset.url = url; link.href = url; link.hidden = false;
      if (status) status.textContent = "WAV created with " + lines.length + " visual text row(s). Download it, then open it in the Audio Word Spectrogram Viewer.";
    } catch (error) {
      if (status) status.textContent = error.message || "Could not create the WAV.";
    }
  });

  // Audio Spectrogram Viewer: decode the selected audio and calculate its spectrum directly.
  const audioDialog = $("#audioSpectrogramDialog");
  const audioInput = $("#audioSpectrogramFile");
  const audioAnalyze = $("#analyzeAudioSpectrogram");
  const audioStatus = $("#audioSpectrogramStatus");
  const audioPlayer = $("#audioSpectrogramPlayer");
  const audioCanvas = $("#audioSpectrogramCanvas");
  const audioWordsInput = $("#audioSpectrogramWords");
  const audioWordFlow = $("#audioWordFlow");
  let selectedAudioFile = null, audioObjectUrl = null;
  let audioWordTokens = [], lastAudioWordIndex = -1;
  const renderAudioWordFlow = activeIndex => {
    if (!audioWordFlow || activeIndex === lastAudioWordIndex) return;
    lastAudioWordIndex = activeIndex;
    if (!audioWordTokens.length) {
      audioWordFlow.innerHTML = '<span class="nd-word-flow-empty">Add the matching words above to follow them with the audio.</span>';
      return;
    }
    audioWordFlow.innerHTML = audioWordTokens.map((word, index) =>
      '<span class="nd-audio-word' + (index === activeIndex ? ' is-current' : index < activeIndex ? ' is-past' : '') + '" aria-current="' + (index === activeIndex ? 'true' : 'false') + '">' + word.replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])) + '</span>'
    ).join("");
  };
  const refreshAudioWords = () => {
    audioWordTokens = (audioWordsInput?.value || "").trim().split(/\s+/).filter(Boolean);
    renderAudioWordFlow(0);
  };
  audioWordsInput?.addEventListener("input", refreshAudioWords);
  audioPlayer?.addEventListener("timeupdate", () => {
    if (!audioWordTokens.length || !Number.isFinite(audioPlayer.duration) || audioPlayer.duration <= 0) return;
    const index = Math.min(audioWordTokens.length - 1, Math.floor(audioPlayer.currentTime / audioPlayer.duration * audioWordTokens.length));
    renderAudioWordFlow(index);
  });
  audioPlayer?.addEventListener("ended", () => renderAudioWordFlow(Math.max(0, audioWordTokens.length - 1)));
  $("#openAudioSpectrogram")?.addEventListener("click", event => { event.preventDefault(); audioDialog?.showModal?.(); });
  $("#closeAudioSpectrogram")?.addEventListener("click", () => audioDialog?.close());
  audioInput?.addEventListener("change", () => {
    selectedAudioFile = audioInput.files?.[0] || null;
    audioAnalyze.disabled = !selectedAudioFile;
    if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl);
    audioObjectUrl = selectedAudioFile ? URL.createObjectURL(selectedAudioFile) : null;
    if (audioPlayer) {
      audioPlayer.hidden = !audioObjectUrl;
      if (audioObjectUrl) audioPlayer.src = audioObjectUrl;
      else audioPlayer.removeAttribute("src");
    }
    if (audioStatus) audioStatus.textContent = selectedAudioFile ? "Selected: " + selectedAudioFile.name + ". Press Analyze Audio to build its spectrogram." : "Choose a WAV or supported audio file to begin.";
  });
  audioAnalyze?.addEventListener("click", async () => {
    if (!selectedAudioFile) return;
    audioAnalyze.disabled = true;
    if (audioStatus) audioStatus.textContent = "Decoding audio and calculating its spectrogram…";
    let audioContext;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error("This browser does not support audio analysis.");
      audioContext = new AudioContextClass();
      const decoded = await audioContext.decodeAudioData(await selectedAudioFile.arrayBuffer());
      const channels = decoded.numberOfChannels, sourceLength = decoded.length;
      const targetRate = 22050, ratio = decoded.sampleRate / targetRate;
      const mono = new Float32Array(Math.ceil(sourceLength / ratio));
      for (let i = 0; i < mono.length; i++) {
        const sourceIndex = Math.floor(i * ratio);
        let sum = 0;
        for (let channel = 0; channel < channels; channel++) sum += decoded.getChannelData(channel)[sourceIndex] || 0;
        mono[i] = sum / channels;
      }
      const frames = [];
      const frameCount = fftMagnitude(mono, targetRate, 2048, 512, 80, 10000, (frame, bins) => {
        frames.push(new Float32Array(bins));
        if (frame % 500 === 0 && audioStatus) audioStatus.textContent = "Analyzing audio… " + Math.round(frame / Math.max(1, Math.ceil(mono.length / 512)) * 100) + "%";
      });
      paintSpectrogram(audioCanvas, frameCount, index => frames[index], 80, 10000);
      if (audioStatus) audioStatus.textContent = "Spectrogram ready. Audio length: " + decoded.duration.toFixed(1) + " seconds. Play the audio above while viewing the frequency image.";
    } catch (error) {
      if (audioStatus) audioStatus.textContent = error.message || "Could not analyze this audio file. Try a WAV, MP3 or OGG file supported by your browser.";
    } finally {
      if (audioContext) await audioContext.close().catch(() => {});
      audioAnalyze.disabled = !selectedAudioFile;
    }
  });

  // ND-SSTV: compact colour image/audio encoder and decoder using a documented 16-tone scan format.
  const sstvDialog = $("#sstvDialog");
  const sstvImageInput = $("#sstvImageInput");
  const sstvAudioInput = $("#sstvAudioInput");
  const sstvEncode = $("#sstvEncode");
  const sstvDecode = $("#sstvDecode");
  const sstvSource = $("#sstvSourceCanvas");
  const sstvResult = $("#sstvResultCanvas");
  const sstvEncodeStatus = $("#sstvEncodeStatus");
  const sstvDecodeStatus = $("#sstvDecodeStatus");
  const sstvRate = 22050, sstvWidth = 96, sstvHeight = 72;
  const sstvToneMs = 20, sstvToneSamples = Math.round(sstvRate * sstvToneMs / 1000);
  const sstvBaseHz = 900, sstvStepHz = 100;
  let sstvImage = null, sstvAudioUrl = null, sstvDecodeUrl = null;
  $("#openSSTV")?.addEventListener("click", event => { event.preventDefault(); sstvDialog?.showModal?.(); });
  $("#closeSSTV")?.addEventListener("click", () => sstvDialog?.close());

  const sstvWavBlob = (pcm, width, height) => {
    const meta = new ArrayBuffer(12), mv = new DataView(meta);
    mv.setUint8(0, 78); mv.setUint8(1, 68); mv.setUint8(2, 83); mv.setUint8(3, 84);
    mv.setUint16(4, width, true); mv.setUint16(6, height, true);
    mv.setUint16(8, sstvToneSamples, true); mv.setUint16(10, 1, true);
    const pad = meta.byteLength % 2;
    const dataBytes = pcm.length * 2;
    const buffer = new ArrayBuffer(12 + 8 + 16 + 8 + meta.byteLength + pad + 8 + dataBytes);
    const v = new DataView(buffer);
    const write = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
    write(0, "RIFF"); v.setUint32(4, buffer.byteLength - 8, true); write(8, "WAVE");
    write(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sstvRate, true); v.setUint32(28, sstvRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    let o = 36; write(o, "ndst"); v.setUint32(o + 4, meta.byteLength, true); o += 8;
    new Uint8Array(buffer, o, meta.byteLength).set(new Uint8Array(meta)); o += meta.byteLength + pad;
    write(o, "data"); v.setUint32(o + 4, dataBytes, true); o += 8;
    for (let i = 0; i < pcm.length; i++) v.setInt16(o + i * 2, pcm[i], true);
    return new Blob([buffer], { type: "audio/wav" });
  };

  sstvImageInput?.addEventListener("change", () => {
    const file = sstvImageInput.files?.[0];
    if (!file) { sstvImage = null; sstvEncode.disabled = true; return; }
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      const ctx = sstvSource.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, sstvWidth, sstvHeight); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      const scale = Math.min(sstvWidth / image.width, sstvHeight / image.height);
      const w = image.width * scale, h = image.height * scale;
      ctx.drawImage(image, (sstvWidth - w) / 2, (sstvHeight - h) / 2, w, h);
      sstvImage = ctx.getImageData(0, 0, sstvWidth, sstvHeight).data;
      sstvEncode.disabled = false;
      sstvEncodeStatus.textContent = "Image ready at 96 × 72 detail. Encoding creates a longer, clearer slow-scan WAV.";
      URL.revokeObjectURL(url);
    };
    image.onerror = () => { sstvEncodeStatus.textContent = "That image could not be opened."; URL.revokeObjectURL(url); };
    image.src = url;
  });

  sstvEncode?.addEventListener("click", async () => {
    if (!sstvImage) return;
    sstvEncode.disabled = true;
    sstvEncodeStatus.textContent = "Encoding image scan lines into audio tones…";
    await new Promise(resolve => setTimeout(resolve, 30));
    try {
      const components = sstvWidth * sstvHeight * 3;
      const pcm = new Int16Array(components * sstvToneSamples);
      let cursor = 0;
      for (let y = 0; y < sstvHeight; y++) {
        for (let x = 0; x < sstvWidth; x++) {
          const p = (y * sstvWidth + x) * 4;
          for (let channel = 0; channel < 3; channel++) {
            const level = Math.round(sstvImage[p + channel] / 255 * 15);
            const frequency = sstvBaseHz + level * sstvStepHz;
            const omega = 2 * Math.PI * frequency / sstvRate;
            for (let n = 0; n < sstvToneSamples; n++) {
              const fade = Math.min(1, n / 12, (sstvToneSamples - 1 - n) / 12);
              pcm[cursor++] = Math.round(Math.sin(omega * n) * fade * 14500);
            }
          }
        }
        if (y % 4 === 0) {
          sstvEncodeStatus.textContent = "Encoding scan line " + (y + 1) + " / " + sstvHeight + "…";
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      }
      const blob = sstvWavBlob(pcm, sstvWidth, sstvHeight);
      if (sstvAudioUrl) URL.revokeObjectURL(sstvAudioUrl);
      sstvAudioUrl = URL.createObjectURL(blob);
      const link = $("#sstvDownload");
      link.href = sstvAudioUrl; link.hidden = false;
      const player = $("#sstvEncodedPlayer"); player.src = sstvAudioUrl; player.hidden = false;
      sstvEncodeStatus.textContent = "ND-SSTV WAV ready. Download it, send it, or load it in the decoder below.";
    } catch (error) {
      sstvEncodeStatus.textContent = error.message || "Could not encode this image.";
    } finally { sstvEncode.disabled = false; }
  });

  sstvAudioInput?.addEventListener("change", () => {
    const file = sstvAudioInput.files?.[0];
    sstvDecode.disabled = !file;
    if (sstvDecodeUrl) URL.revokeObjectURL(sstvDecodeUrl);
    sstvDecodeUrl = file ? URL.createObjectURL(file) : null;
    const player = $("#sstvDecodePlayer");
    player.hidden = !file;
    if (file) player.src = sstvDecodeUrl;
  });

  sstvDecode?.addEventListener("click", async () => {
    const file = sstvAudioInput.files?.[0];
    if (!file) return;
    sstvDecode.disabled = true;
    sstvDecodeStatus.textContent = "Reading WAV and detecting the ND-SSTV scan format…";
    await new Promise(resolve => setTimeout(resolve, 20));
    try {
      const buffer = await file.arrayBuffer(), v = new DataView(buffer);
      const read = (o, n) => String.fromCharCode(...new Uint8Array(buffer, o, n));
      if (read(0, 4) !== "RIFF" || read(8, 4) !== "WAVE") throw new Error("Please choose a valid WAV file.");
      let offset = 12, dataOffset = -1, dataSize = 0, width = 0, height = 0, toneSamples = 0, format = 0, channels = 0, rate = 0, bits = 0;
      while (offset + 8 <= buffer.byteLength) {
        const id = read(offset, 4), size = v.getUint32(offset + 4, true), start = offset + 8;
        if (start + size > buffer.byteLength) throw new Error("The WAV file is incomplete or damaged.");
        if (id === "fmt ") { format = v.getUint16(start, true); channels = v.getUint16(start + 2, true); rate = v.getUint32(start + 4, true); bits = v.getUint16(start + 14, true); }
        if (id === "ndst" && size >= 12 && read(start, 4) === "NDST") {
          width = v.getUint16(start + 4, true); height = v.getUint16(start + 6, true);
          toneSamples = v.getUint16(start + 8, true);
        }
        if (id === "data") { dataOffset = start; dataSize = size; }
        offset = start + size + (size % 2);
      }
      if (!width || !height || !toneSamples || dataOffset < 0) throw new Error("This WAV does not contain ND-SSTV image data. Decode works with WAV files created by this ND TOOLS SSTV encoder.");
      if (format !== 1 || channels !== 1 || bits !== 16 || rate !== sstvRate) throw new Error("Unsupported ND-SSTV WAV audio format.");
      const expected = width * height * 3 * toneSamples;
      if (dataSize < expected * 2) throw new Error("The WAV audio is too short or incomplete for its image data.");
      const pixels = new Uint8ClampedArray(width * height * 4);
      const sampleAt = (index) => v.getInt16(dataOffset + index * 2, true) / 32768;
      const windowSize = toneSamples - 24;
      const startSample = 12;
      const previewBuffer = document.createElement("canvas");
      previewBuffer.width = width; previewBuffer.height = height;
      const previewBufferCtx = previewBuffer.getContext("2d");
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const pixel = (y * width + x) * 4;
          for (let channel = 0; channel < 3; channel++) {
            const component = (y * width * 3 + x * 3 + channel);
            const base = component * toneSamples + startSample;
            let bestLevel = 0, bestPower = -1;
            for (let level = 0; level < 16; level++) {
              const omega = 2 * Math.PI * (sstvBaseHz + level * sstvStepHz) / rate;
              const coeff = 2 * Math.cos(omega);
              let q0 = 0, q1 = 0, q2 = 0;
              for (let n = 0; n < windowSize; n++) {
                q0 = sampleAt(base + n) + coeff * q1 - q2;
                q2 = q1; q1 = q0;
              }
              const power = q1 * q1 + q2 * q2 - coeff * q1 * q2;
              if (power > bestPower) { bestPower = power; bestLevel = level; }
            }
            pixels[pixel + channel] = Math.round(bestLevel / 15 * 255);
          }
          pixels[pixel + 3] = 255;
        }
        if (y % 2 === 0) {
          const row = previewBufferCtx.createImageData(width, 1);
          row.data.set(pixels.subarray(y * width * 4, (y + 1) * width * 4));
          previewBufferCtx.putImageData(row, 0, y);
          const previewCtx = sstvResult.getContext("2d");
          previewCtx.imageSmoothingEnabled = false;
          previewCtx.clearRect(0, 0, sstvResult.width, sstvResult.height);
          previewCtx.drawImage(previewBuffer, 0, 0, sstvResult.width, sstvResult.height);
          sstvDecodeStatus.textContent = "Rebuilding picture… scan line " + (y + 1) + " / " + height;
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      }
      const ctx = sstvResult.getContext("2d");
      const temp = document.createElement("canvas"); temp.width = width; temp.height = height;
      temp.getContext("2d").putImageData(new ImageData(pixels, width, height), 0, 0);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high"; ctx.clearRect(0, 0, sstvResult.width, sstvResult.height);
      ctx.drawImage(temp, 0, 0, sstvResult.width, sstvResult.height);
      const imageDownload = $("#sstvImageDownload");
      if (imageDownload) {
        sstvResult.toBlob(blob => {
          if (!blob) return;
          if (imageDownload.dataset.url) URL.revokeObjectURL(imageDownload.dataset.url);
          imageDownload.dataset.url = URL.createObjectURL(blob);
          imageDownload.href = imageDownload.dataset.url;
          imageDownload.hidden = false;
        }, "image/png");
      }
      sstvDecodeStatus.textContent = "Clearer image reconstructed from ND-SSTV audio (" + width + " × " + height + "). You can now download it as PNG.";
    } catch (error) {
      sstvDecodeStatus.textContent = error.message || "Could not decode this audio.";
    } finally { sstvDecode.disabled = !sstvAudioInput.files?.[0]; }
  });

  // Kaleidoscope: mirror each pointer stroke across 8 or 12 radial segments.
  const kaleidoDialog=$("#kaleidoscopeDialog"), kaleido=$("#kaleidoscopeCanvas"), kctx=kaleido?.getContext("2d");
  $("#openKaleidoscope")?.addEventListener("click",e=>{e.preventDefault();kaleidoDialog?.showModal?.();});
  $("#closeKaleidoscope")?.addEventListener("click",()=>kaleidoDialog?.close());
  let kDrawing=false,kLast=null;
  const kClear=()=>{if(!kctx)return;kctx.fillStyle="#050817";kctx.fillRect(0,0,kaleido.width,kaleido.height);};
  kClear();
  const kPoint=e=>{const r=kaleido.getBoundingClientRect();return{x:(e.clientX-r.left)*kaleido.width/r.width,y:(e.clientY-r.top)*kaleido.height/r.height};};
  const kStroke=(p1,p2)=>{
    const cx=kaleido.width/2,cy=kaleido.height/2,segments=Number($("#kaleidoSegments")?.value||12),step=Math.PI*2/segments;
    const color=$("#kaleidoColor")?.value||"#31e7ff",size=Number($("#kaleidoSize")?.value||5);
    kctx.save();kctx.translate(cx,cy);kctx.strokeStyle=color;kctx.lineWidth=size;kctx.lineCap="round";kctx.lineJoin="round";kctx.shadowColor=color;kctx.shadowBlur=9;
    for(let i=0;i<segments;i++){kctx.save();kctx.rotate(i*step);for(const mirror of [1,-1]){kctx.save();kctx.scale(1,mirror);kctx.beginPath();kctx.moveTo((p1.x-cx), (p1.y-cy));kctx.lineTo((p2.x-cx),(p2.y-cy));kctx.stroke();kctx.restore();}kctx.restore();}
    kctx.restore();
  };
  if(kaleido){
    kaleido.addEventListener("pointerdown",e=>{kDrawing=true;kLast=kPoint(e);kaleido.setPointerCapture(e.pointerId);});
    kaleido.addEventListener("pointermove",e=>{if(!kDrawing)return;const p=kPoint(e);kStroke(kLast,p);kLast=p;});
    ["pointerup","pointercancel","lostpointercapture"].forEach(n=>kaleido.addEventListener(n,()=>{kDrawing=false;kLast=null;}));
  }
  $("#clearKaleidoscope")?.addEventListener("click",kClear);
  $("#downloadKaleidoscope")?.addEventListener("click",()=>{const a=document.createElement("a");a.download="nd-neon-mandala.png";a.href=kaleido.toDataURL("image/png");a.click();});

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


  // Voice Pitch & Speed Controller — browser-side audio rendering and WAV export.
  const voicePitchDialog = $("#voicePitchDialog");
  const voicePitchFile = $("#voicePitchFile");
  const voicePitchSpeed = $("#voicePitchSpeed");
  const voicePitchReverb = $("#voicePitchReverb");
  const voicePitchRender = $("#voicePitchRender");
  const voicePitchStatus = $("#voicePitchStatus");
  const voicePitchOriginal = $("#voicePitchOriginal");
  const voicePitchPreview = $("#voicePitchPreview");
  const voicePitchDownload = $("#voicePitchDownload");
  let voicePitchSourceFile = null, voicePitchOriginalUrl = null, voicePitchResultUrl = null;
  $("#openVoicePitch")?.addEventListener("click", event => { event.preventDefault(); voicePitchDialog?.showModal?.(); });
  $("#closeVoicePitch")?.addEventListener("click", () => voicePitchDialog?.close());
  const updatePitchLabels = () => {
    $("#voicePitchSpeedValue").textContent = Number(voicePitchSpeed.value).toFixed(2) + "×";
    $("#voicePitchReverbValue").textContent = Math.round(Number(voicePitchReverb.value) * 100) + "%";
  };
  voicePitchSpeed?.addEventListener("input", updatePitchLabels);
  voicePitchReverb?.addEventListener("input", updatePitchLabels);
  $$("[data-pitch-preset]").forEach(button => button.addEventListener("click", () => {
    const preset = button.dataset.pitchPreset;
    if (preset === "slowed") { voicePitchSpeed.value = "0.80"; voicePitchReverb.value = "0.35"; }
    if (preset === "nightcore") { voicePitchSpeed.value = "1.25"; voicePitchReverb.value = "0.04"; }
    if (preset === "normal") { voicePitchSpeed.value = "1.00"; voicePitchReverb.value = "0"; }
    updatePitchLabels();
  }));
  voicePitchFile?.addEventListener("change", () => {
    voicePitchSourceFile = voicePitchFile.files?.[0] || null;
    voicePitchRender.disabled = !voicePitchSourceFile;
    if (voicePitchOriginalUrl) URL.revokeObjectURL(voicePitchOriginalUrl);
    voicePitchOriginalUrl = voicePitchSourceFile ? URL.createObjectURL(voicePitchSourceFile) : null;
    voicePitchOriginal.hidden = !voicePitchOriginalUrl;
    if (voicePitchOriginalUrl) voicePitchOriginal.src = voicePitchOriginalUrl;
    if (voicePitchPreview) { voicePitchPreview.pause(); voicePitchPreview.removeAttribute("src"); voicePitchPreview.hidden = true; }
    voicePitchDownload.hidden = true;
    voicePitchStatus.textContent = voicePitchSourceFile ? "Selected: " + voicePitchSourceFile.name + ". Choose a preset and generate your remix." : "Choose an audio file to start.";
  });
  const encodePitchWav = audioBuffer => {
    const channels = Math.min(2, audioBuffer.numberOfChannels), frames = audioBuffer.length;
    const buffer = new ArrayBuffer(44 + frames * channels * 2), view = new DataView(buffer);
    const write = (offset, value) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
    write(0, "RIFF"); view.setUint32(4, buffer.byteLength - 8, true); write(8, "WAVE");
    write(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true);
    view.setUint32(24, audioBuffer.sampleRate, true); view.setUint32(28, audioBuffer.sampleRate * channels * 2, true);
    view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true); write(36, "data"); view.setUint32(40, frames * channels * 2, true);
    const input = Array.from({length: channels}, (_, channel) => audioBuffer.getChannelData(channel));
    let offset = 44;
    for (let frame = 0; frame < frames; frame++) for (let channel = 0; channel < channels; channel++) {
      const sample = Math.max(-1, Math.min(1, input[channel][frame]));
      view.setInt16(offset, sample < 0 ? sample * 32768 : sample * 32767, true); offset += 2;
    }
    return new Blob([buffer], {type:"audio/wav"});
  };
  const voicePitchProgress = $("#voicePitchProgress");
  const voicePitchProgressBar = $("#voicePitchProgressBar");
  const voicePitchProgressPercent = $("#voicePitchProgressPercent");
  const voicePitchProgressStage = $("#voicePitchProgressStage");
  const voicePitchProgressElapsed = $("#voicePitchProgressElapsed");
  const voicePitchProgressRemaining = $("#voicePitchProgressRemaining");
  let voicePitchProgressTimer = null, voicePitchRenderStarted = 0, voicePitchEstimatedSeconds = 0;
  const formatPitchTime = seconds => {
    const safe = Math.max(0, Math.ceil(seconds));
    return Math.floor(safe / 60) + ":" + String(safe % 60).padStart(2, "0");
  };
  const updateVoicePitchProgress = (percent, stage, remaining) => {
    const value = Math.max(0, Math.min(100, Math.round(percent)));
    voicePitchProgressBar.style.width = value + "%";
    voicePitchProgressBar.parentElement.setAttribute("aria-valuenow", String(value));
    voicePitchProgressPercent.textContent = value + "%";
    voicePitchProgressStage.textContent = stage;
    voicePitchProgressElapsed.textContent = formatPitchTime((Date.now() - voicePitchRenderStarted) / 1000);
    voicePitchProgressRemaining.textContent = remaining == null ? "Calculating…" : formatPitchTime(remaining);
  };
  const closeVoicePitchProgress = () => {
    if (voicePitchProgressTimer) clearInterval(voicePitchProgressTimer);
    voicePitchProgressTimer = null;
    voicePitchProgress.hidden = true;
  };
  voicePitchRender?.addEventListener("click", async () => {
    if (!voicePitchSourceFile) return;
    voicePitchRender.disabled = true;
    voicePitchRenderStarted = Date.now();
    voicePitchEstimatedSeconds = 0;
    voicePitchProgress.hidden = false;
    updateVoicePitchProgress(2, "Loading audio file…", null);
    voicePitchProgressTimer = setInterval(() => {
      const elapsed = (Date.now() - voicePitchRenderStarted) / 1000;
      if (!voicePitchEstimatedSeconds) {
        updateVoicePitchProgress(Math.min(18, 3 + elapsed * 2), "Loading and analysing audio…", null);
        return;
      }
      const fraction = Math.min(.94, elapsed / voicePitchEstimatedSeconds);
      const remaining = Math.max(0, voicePitchEstimatedSeconds - elapsed);
      updateVoicePitchProgress(18 + fraction * 76, "Generating your remix…", remaining);
    }, 250);
    voicePitchStatus.textContent = "Your remix is being generated…";
    let decodeContext = null;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      const OfflineContextClass = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!AudioContextClass || !OfflineContextClass) throw new Error("Your browser does not support offline audio processing. Try an updated Chrome or Edge.");
      decodeContext = new AudioContextClass();
      const decoded = await decodeContext.decodeAudioData(await voicePitchSourceFile.arrayBuffer());
      const speed = Number(voicePitchSpeed.value), reverb = Number(voicePitchReverb.value);
      const duration = decoded.duration / speed;
      if (!Number.isFinite(duration) || duration <= 0 || duration > 600) throw new Error("For browser performance, audio must be 10 minutes or shorter.");
      const sampleRate = Math.min(44100, Math.max(22050, decoded.sampleRate));
      const frameCount = Math.ceil(duration * sampleRate);
      const channels = Math.min(2, decoded.numberOfChannels);
      voicePitchEstimatedSeconds = Math.max(3, duration * (0.12 + reverb * 0.08) * (sampleRate / 22050) * (channels / 2) + 2);
      updateVoicePitchProgress(18, "Preparing audio effects…", voicePitchEstimatedSeconds);
      const offline = new OfflineContextClass(channels, frameCount, sampleRate);
      const source = offline.createBufferSource(); source.buffer = decoded; source.playbackRate.value = speed;
      const dry = offline.createGain(); dry.gain.value = 1 - reverb * 0.42;
      source.connect(dry); dry.connect(offline.destination);
      if (reverb > 0.001) {
        const convolver = offline.createConvolver();
        const impulseLength = Math.floor(sampleRate * (1.1 + reverb * 2.4));
        const impulse = offline.createBuffer(channels, impulseLength, sampleRate);
        for (let channel = 0; channel < channels; channel++) {
          const data = impulse.getChannelData(channel);
          for (let i = 0; i < impulseLength; i++) {
            const decay = Math.pow(1 - i / impulseLength, 2.8);
            data[i] = (Math.random() * 2 - 1) * decay;
          }
        }
        convolver.buffer = impulse;
        const wet = offline.createGain(); wet.gain.value = reverb * 0.75;
        source.connect(convolver); convolver.connect(wet); wet.connect(offline.destination);
      }
      source.start(0);
      voicePitchStatus.textContent = "Rendering " + duration.toFixed(1) + " seconds of audio…";
      const rendered = await offline.startRendering();
      updateVoicePitchProgress(97, "Finalising WAV file…", 1);
      const blob = encodePitchWav(rendered);
      if (voicePitchResultUrl) URL.revokeObjectURL(voicePitchResultUrl);
      voicePitchResultUrl = URL.createObjectURL(blob);
      voicePitchPreview.src = voicePitchResultUrl; voicePitchPreview.hidden = false;
      voicePitchDownload.href = voicePitchResultUrl; voicePitchDownload.hidden = false;
      updateVoicePitchProgress(100, "Remix complete!", 0);
      voicePitchStatus.textContent = "Remix ready! Duration: " + rendered.duration.toFixed(1) + " seconds. Preview it above or download the WAV.";
      if (voicePitchProgressTimer) clearInterval(voicePitchProgressTimer);
      voicePitchProgressTimer = null;
      setTimeout(closeVoicePitchProgress, 1400);
    } catch (error) {
      closeVoicePitchProgress();
      voicePitchStatus.textContent = error.message || "Could not process this audio file. Try another supported audio format.";
    } finally {
      if (decodeContext) await decodeContext.close().catch(() => {});
      voicePitchRender.disabled = !voicePitchSourceFile;
    }
  });
  // Preserve the user's reading position after file-picker changes and downloads.
  let filePickerScrollSnapshot = null;
  document.addEventListener("pointerdown", event => {
    if (event.target instanceof HTMLInputElement && event.target.type === "file") filePickerScrollSnapshot = rememberScroll();
  }, true);
  document.addEventListener("focusin", event => {
    if (event.target instanceof HTMLInputElement && event.target.type === "file") filePickerScrollSnapshot = rememberScroll();
  }, true);
  const rememberScroll = () => {
    const dialog = document.querySelector("dialog[open] .nd-code-dialog-inner");
    return { x: window.scrollX, y: window.scrollY, dialog, dialogTop: dialog?.scrollTop || 0 };
  };
  const restoreScroll = snapshot => {
    requestAnimationFrame(() => {
      window.scrollTo({ left: snapshot.x, top: snapshot.y, behavior: "instant" });
      if (snapshot.dialog?.isConnected) snapshot.dialog.scrollTop = snapshot.dialogTop;
    });
  };
  document.addEventListener("change", event => {
    if (event.target instanceof HTMLInputElement && event.target.type === "file") {
      const snapshot = filePickerScrollSnapshot || rememberScroll();
      filePickerScrollSnapshot = null;
      restoreScroll(snapshot);
      setTimeout(() => restoreScroll(snapshot), 80);
    }
  }, true);
  document.addEventListener("click", event => {
    const download = event.target.closest?.("a[download]");
    if (download) {
      const snapshot = rememberScroll();
      restoreScroll(snapshot);
      setTimeout(() => restoreScroll(snapshot), 80);
    }
  }, true);
})();
