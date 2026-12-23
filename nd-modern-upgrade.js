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


  // Sound Painting: render text or user drawing as frequency bands in a downloadable WAV.
  const soundDialog = $("#soundPaintingDialog");
  $("#openSoundPainting")?.addEventListener("click", event => { event.preventDefault(); soundDialog?.showModal?.(); });
  $("#closeSoundPainting")?.addEventListener("click", () => soundDialog?.close());
  const soundCanvas = $("#soundPaintingCanvas");
  const soundCtx = soundCanvas?.getContext("2d");
  let soundDrawing = false, soundHasDrawing = false;
  if (soundCtx) {
    soundCtx.fillStyle = "#07101f"; soundCtx.fillRect(0,0,soundCanvas.width,soundCanvas.height);
    soundCtx.strokeStyle = "#ffffff"; soundCtx.lineWidth = 7; soundCtx.lineCap = "round"; soundCtx.lineJoin = "round";
    const point = e => { const r=soundCanvas.getBoundingClientRect(); return {x:(e.clientX-r.left)*soundCanvas.width/r.width,y:(e.clientY-r.top)*soundCanvas.height/r.height}; };
    soundCanvas.addEventListener("pointerdown", e => { soundDrawing=true; soundHasDrawing=true; soundCanvas.setPointerCapture(e.pointerId); const p=point(e); soundCtx.beginPath(); soundCtx.moveTo(p.x,p.y); soundCtx.lineTo(p.x+0.1,p.y+0.1); soundCtx.stroke(); });
    soundCanvas.addEventListener("pointermove", e => { if(!soundDrawing)return; const p=point(e); soundCtx.lineTo(p.x,p.y); soundCtx.stroke(); });
    ["pointerup","pointercancel","lostpointercapture"].forEach(n=>soundCanvas.addEventListener(n,()=>soundDrawing=false));
  }
  $("#clearSoundPainting")?.addEventListener("click",()=>{ if(!soundCtx)return; soundCtx.fillStyle="#07101f";soundCtx.fillRect(0,0,soundCanvas.width,soundCanvas.height);soundHasDrawing=false; });
  $("#makeSoundPainting")?.addEventListener("click",()=>{
    const status=$("#soundPaintingStatus"), link=$("#soundPaintingDownload");
    try {
      if(!soundCtx) throw new Error("Drawing canvas is unavailable.");
      const typed=$("#soundPaintingText")?.value.trim()||"";
      if(!typed&&!soundHasDrawing) throw new Error("Type a word or draw something first.");
      const art=document.createElement("canvas"); art.width=240; art.height=90;
      const a=art.getContext("2d",{willReadFrequently:true}); a.fillStyle="#000";a.fillRect(0,0,240,90);
      if(typed){a.fillStyle="#fff";a.textAlign="center";a.textBaseline="middle";a.font="bold 30px Arial";let t=typed;while(a.measureText(t).width>226){t=t.slice(0,-1);}a.fillText(t,120,45);}
      else {a.drawImage(soundCanvas,0,0,240,90);}
      const pixels=a.getImageData(0,0,240,90).data;
      const sampleRate=22050, samplesPerColumn=1102, columns=240, total=columns*samplesPerColumn;
      const pcm=new Int16Array(total);
      for(let x=0;x<columns;x++){
        const tones=[];
        for(let y=0;y<90;y++){const i=(y*240+x)*4;if(pixels[i]>100){const freq=300+(89-y)*(7700/89);tones.push(2*Math.PI*freq/sampleRate);}}
        for(let n=0;n<samplesPerColumn;n++){
          let v=0;const t=(x*samplesPerColumn+n)/sampleRate;
          for(const w of tones)v+=Math.sin(w*(x*samplesPerColumn+n));
          const fade=Math.min(1,n/90,(samplesPerColumn-1-n)/90);
          const norm=tones.length?Math.min(1,4/Math.sqrt(tones.length)):0;
          pcm[x*samplesPerColumn+n]=Math.max(-32767,Math.min(32767,v*norm*fade*2600));
        }
      }
      const bytes=new ArrayBuffer(44+pcm.length*2), view=new DataView(bytes);
      const write=(o,s)=>{for(let i=0;i<s.length;i++)view.setUint8(o+i,s.charCodeAt(i));};
      write(0,"RIFF");view.setUint32(4,36+pcm.length*2,true);write(8,"WAVE");write(12,"fmt ");view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);write(36,"data");view.setUint32(40,pcm.length*2,true);
      for(let i=0;i<pcm.length;i++)view.setInt16(44+i*2,pcm[i],true);
      const blob=new Blob([bytes],{type:"audio/wav"}), url=URL.createObjectURL(blob);
      if(link.dataset.url)URL.revokeObjectURL(link.dataset.url);
      link.dataset.url=url;link.href=url;link.hidden=false;
      if(status)status.textContent="WAV created. Open it in a spectrogram and set the frequency range to about 300–8,000 Hz.";
    } catch(err){if(status)status.textContent=err.message||"Could not create the WAV.";}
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
})();