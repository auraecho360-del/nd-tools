
/* ND TOOLS - IMAGE TOOLS
   All image processing happens locally in the browser.
*/

(() => {
  "use strict";

  if (window.ndImageToolsLoaded) return;
  window.ndImageToolsLoaded = true;

  const tools = [
    ["resize", "Image Resizer"],
    ["crop", "Image Cropper"],
    ["compress", "Image Compressor"],
    ["convert", "Image Format Converter"],
    ["rotate", "Image Rotator"],
    ["flip", "Image Flipper"],
    ["grayscale", "Grayscale Converter"],
    ["blur", "Image Blur Tool"],
    ["filters", "Image Filters"],
    ["watermark", "Image Watermark Tool"]
  ];

  function initializeImageTools() {
    if (document.querySelector(".nd-image-dialog")) return;

    const style = document.createElement("style");

    style.textContent = `
      .nd-image-dialog {
        width: min(950px, 94vw);
        max-width: 950px;
        max-height: 90vh;
        padding: 0;
        border: 1px solid var(--border, #444);
        border-radius: 18px;
        background: var(--card, #171717);
        color: var(--text, #fff);
        overflow: auto;
        z-index: 99999;
      }

      .nd-image-dialog::backdrop {
        background: rgba(0,0,0,.78);
        backdrop-filter: blur(5px);
      }

      .nd-image-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        padding: 18px;
        border-bottom: 1px solid var(--border, #444);
      }

      .nd-image-header h2 {
        margin: 0;
        font-size: 22px;
      }

      .nd-image-close {
        min-width: 44px;
        min-height: 44px;
        border: 0;
        background: transparent;
        color: inherit;
        font-size: 27px;
        cursor: pointer;
      }

      .nd-image-content {
        padding: 18px;
      }

      .nd-image-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
        gap: 14px;
      }

      .nd-image-field {
        display: flex;
        flex-direction: column;
        gap: 7px;
        min-width: 0;
      }

      .nd-image-field label {
        font-size: 14px;
        font-weight: 600;
      }

      .nd-image-field input,
      .nd-image-field select {
        width: 100%;
        min-height: 42px;
        padding: 9px 11px;
        border: 1px solid var(--border, #555);
        border-radius: 9px;
        background: var(--surface, #222);
        color: var(--text, #fff);
        font: inherit;
        box-sizing: border-box;
      }

      .nd-image-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        margin-top: 16px;
      }

      .nd-image-actions button {
        min-height: 44px;
        padding: 11px 17px;
        border: 0;
        border-radius: 9px;
        cursor: pointer;
        font-weight: 600;
        background: var(--primary, #5865f2);
        color: white;
      }

      .nd-image-actions button:disabled {
        opacity: .5;
        cursor: not-allowed;
      }

      .nd-image-secondary {
        background: var(--surface, #333) !important;
        border: 1px solid var(--border, #555) !important;
        color: var(--text, #fff) !important;
      }

      .nd-image-preview {
        margin-top: 18px;
        min-height: 160px;
        display: flex;
        justify-content: center;
        align-items: center;
        padding: 12px;
        border: 1px dashed var(--border, #555);
        border-radius: 12px;
        background: var(--surface, #222);
        overflow: auto;
      }

      .nd-image-stage {
        position: relative;
        display: inline-block;
        max-width: 100%;
        line-height: 0;
      }

      .nd-image-stage canvas {
        display: block;
        max-width: 100%;
        max-height: 430px;
        object-fit: contain;
      }

      .nd-watermark-preview {
        position: absolute;
        z-index: 5;
        left: 80%;
        top: 85%;
        transform: translate(-50%, -50%);
        max-width: 95%;
        color: white;
        font-family: Arial, sans-serif;
        font-weight: bold;
        line-height: 1.2;
        white-space: nowrap;
        text-shadow:
          -1px -1px 2px #222,
          1px -1px 2px #222,
          -1px 1px 2px #222,
          1px 1px 2px #222;
        cursor: grab;
        user-select: none;
        -webkit-user-select: none;
        touch-action: none;
      }

      .nd-watermark-preview:active {
        cursor: grabbing;
      }

      .nd-watermark-preview[hidden] {
        display: none;
      }

      .nd-image-status {
        margin-top: 12px;
        font-size: 14px;
        color: var(--muted, #aaa);
        overflow-wrap: anywhere;
      }

      .nd-image-status.error {
        color: #ff7777;
      }

      .nd-image-hint {
        margin: 12px 0;
        color: var(--muted, #aaa);
        font-size: 13px;
      }

      @media(max-width: 600px) {
        .nd-image-dialog {
          width: 96vw;
          max-height: 94vh;
        }

        .nd-image-content {
          padding: 12px;
        }

        .nd-image-header h2 {
          font-size: 18px;
        }

        .nd-image-stage canvas {
          max-height: 350px;
        }
      }
    `;

    document.head.appendChild(style);

    const dialog = document.createElement("dialog");
    dialog.className = "nd-image-dialog";
    dialog.setAttribute("aria-label", "ND TOOLS Image Tools");

    dialog.innerHTML = `
      <div class="nd-image-header">
        <h2>🖼️ ND TOOLS Image Tools</h2>

        <button class="nd-image-close" type="button"
          aria-label="Close Image Tools">×</button>
      </div>

      <div class="nd-image-content">

        <div class="nd-image-grid">
          <div class="nd-image-field">
            <label for="nd-image-file">Choose an image</label>
            <input id="nd-image-file" type="file"
              accept="image/png,image/jpeg,image/webp,image/gif">
          </div>

          <div class="nd-image-field">
            <label for="nd-image-tool">Select Image Tool</label>
            <select id="nd-image-tool">
              ${tools.map(t =>
                `<option value="${t[0]}">${t[1]}</option>`
              ).join("")}
            </select>
          </div>
        </div>

        <p class="nd-image-hint">
          🔒 Your image is processed locally in your browser.
          It is not uploaded to a server.
        </p>

        <div id="nd-image-options" class="nd-image-grid"></div>

        <div class="nd-image-actions">
          <button id="nd-image-apply" type="button" disabled>
            Apply Tool
          </button>

          <button id="nd-image-reset"
            class="nd-image-secondary" type="button" disabled>
            Reset Image
          </button>

          <button id="nd-image-download"
            class="nd-image-secondary" type="button" disabled>
            Download Image
          </button>
        </div>

        <div class="nd-image-preview" id="nd-image-preview">
          <span>Select an image to get started.</span>
        </div>

        <div class="nd-image-status" id="nd-image-status"
          role="status" aria-live="polite"></div>

      </div>
    `;

    document.body.appendChild(dialog);

    const $ = id => dialog.querySelector("#" + id);

    const fileInput = $("nd-image-file");
    const toolSelect = $("nd-image-tool");
    const options = $("nd-image-options");
    const preview = $("nd-image-preview");
    const status = $("nd-image-status");
    const applyButton = $("nd-image-apply");
    const resetButton = $("nd-image-reset");
    const downloadButton = $("nd-image-download");
    const closeButton = dialog.querySelector(".nd-image-close");

    let originalImage = null;
    let canvas = document.createElement("canvas");

    let originalMime = "image/png";
    let outputMime = "image/png";
    let outputQuality = 0.92;
    let currentName = "image";
    let loadToken = 0;

    // Watermark position uses normalized image coordinates.
    let watermarkPosition = {
      x: 0.8,
      y: 0.85
    };

    let watermarkApplied = false;
    let imageStage = null;
    let watermarkOverlay = null;

    function setStatus(message, error = false) {
      status.textContent = message;
      status.classList.toggle("error", error);
    }

    function updateWatermarkPreview() {
      if (!watermarkOverlay || !canvas.width) return;

      const isWatermark = toolSelect.value === "watermark";

      if (!isWatermark || watermarkApplied) {
        watermarkOverlay.hidden = true;
        return;
      }

      const textInput =
        options.querySelector('[name="watermark"]');

      const sizeInput =
        options.querySelector('[name="size"]');

      const opacityInput =
        options.querySelector('[name="opacity"]');

      const text = textInput ? textInput.value : "ND TOOLS";
      const size = sizeInput ? Number(sizeInput.value) : 32;
      const opacity = opacityInput
        ? Number(opacityInput.value)
        : 50;

      const rect = canvas.getBoundingClientRect();

      const scale = rect.width / canvas.width;

      watermarkOverlay.textContent = text || "ND TOOLS";

      watermarkOverlay.style.left =
        `${watermarkPosition.x * 100}%`;

      watermarkOverlay.style.top =
        `${watermarkPosition.y * 100}%`;

      watermarkOverlay.style.fontSize =
        `${Math.max(8, size * scale)}px`;

      watermarkOverlay.style.opacity =
        String(Math.max(0.05, Math.min(1, opacity / 100)));

      watermarkOverlay.hidden = false;
    }

    function showCanvas() {
      preview.replaceChildren();

      imageStage = document.createElement("div");
      imageStage.className = "nd-image-stage";

      watermarkOverlay = document.createElement("div");
      watermarkOverlay.className = "nd-watermark-preview";
      watermarkOverlay.setAttribute("role", "button");
      watermarkOverlay.setAttribute(
        "aria-label",
        "Drag to move watermark"
      );
      watermarkOverlay.setAttribute("tabindex", "0");

      imageStage.appendChild(canvas);
      imageStage.appendChild(watermarkOverlay);

      preview.appendChild(imageStage);

      // Drag watermark with mouse or touch.
      let dragging = false;

      watermarkOverlay.addEventListener("pointerdown", event => {
        if (toolSelect.value !== "watermark") return;
        if (watermarkApplied) return;

        event.preventDefault();

        dragging = true;

        watermarkOverlay.setPointerCapture(event.pointerId);

        setStatus("Move the watermark to your preferred position.");
      });

      watermarkOverlay.addEventListener("pointermove", event => {
        if (!dragging) return;

        const rect = canvas.getBoundingClientRect();

        if (!rect.width || !rect.height) return;

        const x = (event.clientX - rect.left) / rect.width;
        const y = (event.clientY - rect.top) / rect.height;

        watermarkPosition.x = Math.max(0, Math.min(1, x));
        watermarkPosition.y = Math.max(0, Math.min(1, y));

        watermarkApplied = false;

        updateWatermarkPreview();
      });

      function stopDragging() {
        if (!dragging) return;

        dragging = false;

        setStatus("Watermark position updated.");
      }

      watermarkOverlay.addEventListener(
        "pointerup",
        stopDragging
      );

      watermarkOverlay.addEventListener(
        "pointercancel",
        stopDragging
      );

      watermarkOverlay.addEventListener(
        "lostpointercapture",
        stopDragging
      );

      // Keyboard movement for accessibility.
      watermarkOverlay.addEventListener("keydown", event => {
        if (toolSelect.value !== "watermark") return;

        const step = event.shiftKey ? 0.05 : 0.01;

        let moved = true;

        if (event.key === "ArrowLeft") {
          watermarkPosition.x -= step;
        } else if (event.key === "ArrowRight") {
          watermarkPosition.x += step;
        } else if (event.key === "ArrowUp") {
          watermarkPosition.y -= step;
        } else if (event.key === "ArrowDown") {
          watermarkPosition.y += step;
        } else {
          moved = false;
        }

        if (moved) {
          event.preventDefault();

          watermarkPosition.x = Math.max(
            0,
            Math.min(1, watermarkPosition.x)
          );

          watermarkPosition.y = Math.max(
            0,
            Math.min(1, watermarkPosition.y)
          );

          watermarkApplied = false;

          updateWatermarkPreview();
        }
      });

      updateWatermarkPreview();
    }

    function createCanvas(width, height) {
      const output = document.createElement("canvas");

      output.width = Math.max(1, Math.round(width));
      output.height = Math.max(1, Math.round(height));

      return output;
    }

    function field(label, name, type, value, extra = "") {
      return `
        <div class="nd-image-field">
          <label for="nd-option-${name}">${label}</label>
          <input id="nd-option-${name}"
            type="${type}"
            name="${name}"
            value="${value}"
            ${extra}>
        </div>
      `;
    }

    function selectField(label, name, items, selected) {
      return `
        <div class="nd-image-field">
          <label for="nd-option-${name}">${label}</label>

          <select id="nd-option-${name}" name="${name}">
            ${items.map(item => `
              <option value="${item[0]}"
                ${item[0] === selected ? "selected" : ""}>
                ${item[1]}
              </option>
            `).join("")}
          </select>
        </div>
      `;
    }

    function renderOptions() {
      const tool = toolSelect.value;
      let html = "";

      if (tool === "resize") {
        html =
          field("Width (px)", "width", "number",
            canvas.width, 'min="1" max="10000"') +
          field("Height (px)", "height", "number",
            canvas.height, 'min="1" max="10000"');
      }

      else if (tool === "crop") {
        html =
          field("X position", "x", "number",
            "0", 'min="0"') +
          field("Y position", "y", "number",
            "0", 'min="0"') +
          field("Crop width", "width", "number",
            canvas.width, 'min="1"') +
          field("Crop height", "height", "number",
            canvas.height, 'min="1"');
      }

      else if (tool === "compress") {
        html = field("Image quality (%)", "quality",
          "number", "80", 'min="10" max="100"');
      }

      else if (tool === "convert") {
        html = selectField("Output format", "format", [
          ["image/png", "PNG"],
          ["image/jpeg", "JPEG"],
          ["image/webp", "WebP"]
        ], "image/png");
      }

      else if (tool === "rotate") {
        html = field("Rotation angle (degrees)", "angle",
          "number", "90", 'min="-360" max="360"');
      }

      else if (tool === "flip") {
        html = selectField("Flip direction", "direction", [
          ["horizontal", "Horizontal"],
          ["vertical", "Vertical"]
        ], "horizontal");
      }

      else if (tool === "blur") {
        html = field("Blur amount (px)", "amount",
          "number", "3", 'min="0" max="30" step="0.5"');
      }

      else if (tool === "filters") {
        html = selectField("Choose a filter", "filter", [
          ["none", "Normal"],
          ["grayscale(100%)", "Grayscale"],
          ["sepia(100%)", "Sepia"],
          ["brightness(120%)", "Bright"],
          ["contrast(140%)", "High Contrast"],
          ["saturate(180%)", "Saturation"],
          ["invert(100%)", "Invert"],
          ["hue-rotate(90deg)", "Hue Rotate"]
        ], "sepia(100%)");
      }

      else if (tool === "watermark") {
        html =
          field("Watermark text", "watermark",
            "text", "ND TOOLS") +
          field("Text size (px)", "size",
            "number", "32", 'min="8" max="200"') +
          field("Opacity (%)", "opacity",
            "number", "50", 'min="5" max="100"');
      }

      options.innerHTML = html;

      updateWatermarkPreview();
    }

    function getNumber(name, fallback) {
      const input = options.querySelector(`[name="${name}"]`);

      if (!input || input.value.trim() === "") {
        return fallback;
      }

      const value = Number(input.value);

      return Number.isFinite(value) ? value : fallback;
    }

    function drawFiltered(filter) {
      const output = createCanvas(canvas.width, canvas.height);
      const ctx = output.getContext("2d");

      ctx.filter = filter;
      ctx.drawImage(canvas, 0, 0);

      return output;
    }

    function applyTool() {
      if (!canvas.width || !canvas.height) {
        setStatus("Please choose an image first.", true);
        return;
      }

      const tool = toolSelect.value;
      let output;

      try {
        if (tool === "resize") {
          const width = getNumber("width", canvas.width);
          const height = getNumber("height", canvas.height);

          if (
            width < 1 || height < 1 ||
            width > 10000 || height > 10000
          ) {
            throw new Error("Enter a valid width and height.");
          }

          output = createCanvas(width, height);

          output.getContext("2d").drawImage(
            canvas, 0, 0, width, height
          );
        }

        else if (tool === "crop") {
          const x = getNumber("x", 0);
          const y = getNumber("y", 0);
          const width = getNumber("width", canvas.width);
          const height = getNumber("height", canvas.height);

          if (
            x < 0 || y < 0 ||
            width < 1 || height < 1 ||
            x + width > canvas.width ||
            y + height > canvas.height
          ) {
            throw new Error(
              "Crop area must be inside the image."
            );
          }

          output = createCanvas(width, height);

          output.getContext("2d").drawImage(
            canvas,
            x, y, width, height,
            0, 0, width, height
          );
        }

        else if (tool === "compress") {
          const quality = getNumber("quality", 80);

          if (quality < 10 || quality > 100) {
            throw new Error(
              "Quality must be between 10 and 100."
            );
          }

          output = canvas;
          outputMime = "image/jpeg";
          outputQuality = quality / 100;
        }

        else if (tool === "convert") {
          output = canvas;

          outputMime =
            options.querySelector('[name="format"]').value;

          outputQuality = 0.92;
        }

        else if (tool === "rotate") {
          const angle = getNumber("angle", 90);

          if (Math.abs(angle) > 360) {
            throw new Error(
              "Rotation must be between -360 and 360."
            );
          }

          const radians = angle * Math.PI / 180;

          const width = Math.ceil(
            Math.abs(canvas.width * Math.cos(radians)) +
            Math.abs(canvas.height * Math.sin(radians))
          );

          const height = Math.ceil(
            Math.abs(canvas.height * Math.cos(radians)) +
            Math.abs(canvas.width * Math.sin(radians))
          );

          output = createCanvas(width, height);

          const ctx = output.getContext("2d");

          ctx.translate(width / 2, height / 2);
          ctx.rotate(radians);

          ctx.drawImage(
            canvas,
            -canvas.width / 2,
            -canvas.height / 2
          );
        }

        else if (tool === "flip") {
          output = createCanvas(canvas.width, canvas.height);

          const ctx = output.getContext("2d");

          const direction =
            options.querySelector('[name="direction"]').value;

          if (direction === "horizontal") {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
          } else {
            ctx.translate(0, canvas.height);
            ctx.scale(1, -1);
          }

          ctx.drawImage(canvas, 0, 0);
        }

        else if (tool === "grayscale") {
          output = drawFiltered("grayscale(100%)");
        }

        else if (tool === "blur") {
          const amount = getNumber("amount", 3);

          if (amount < 0 || amount > 30) {
            throw new Error(
              "Blur amount must be between 0 and 30."
            );
          }

          output = drawFiltered(`blur(${amount}px)`);
        }

        else if (tool === "filters") {
          const filter =
            options.querySelector('[name="filter"]').value;

          output = drawFiltered(filter);
        }

        else if (tool === "watermark") {
          const watermark =
            options.querySelector('[name="watermark"]').value.trim();

          const size = getNumber("size", 32);
          const opacity = getNumber("opacity", 50);

          if (!watermark) {
            throw new Error("Enter watermark text.");
          }

          if (
            size < 8 || size > 200 ||
            opacity < 5 || opacity > 100
          ) {
            throw new Error(
              "Check the watermark size and opacity."
            );
          }

          output = createCanvas(canvas.width, canvas.height);

          const ctx = output.getContext("2d");

          ctx.drawImage(canvas, 0, 0);

          // Use the exact position selected in the preview.
          const x = watermarkPosition.x * canvas.width;
          const y = watermarkPosition.y * canvas.height;

          ctx.save();

          ctx.globalAlpha = opacity / 100;
          ctx.fillStyle = "#ffffff";
          ctx.strokeStyle = "#222222";
          ctx.lineWidth = Math.max(1, size / 15);
          ctx.font = `bold ${size}px Arial`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";

          ctx.strokeText(watermark, x, y);
          ctx.fillText(watermark, x, y);

          ctx.restore();

          watermarkApplied = true;
        }

        if (output) {
          canvas = output;

          if (
            tool !== "compress" &&
            tool !== "convert"
          ) {
            outputMime = "image/png";
            outputQuality = 0.92;
          }

          showCanvas();

          resetButton.disabled = false;
          downloadButton.disabled = false;

          setStatus(
            `Done! ${canvas.width} × ${canvas.height} pixels.`
          );
        }

      } catch (error) {
        setStatus(
          error.message || "Could not process this image.",
          true
        );
      }
    }

    function loadFile(file) {
      if (!file) return;

      const token = ++loadToken;

      if (!file.type.startsWith("image/")) {
        setStatus("Please select a valid image file.", true);
        return;
      }

      if (file.size > 20 * 1024 * 1024) {
        setStatus(
          "Please choose an image smaller than 20 MB.",
          true
        );
        return;
      }

      applyButton.disabled = true;
      resetButton.disabled = true;
      downloadButton.disabled = true;

      setStatus("Loading image...");

      const image = new Image();
      const objectURL = URL.createObjectURL(file);

      image.onload = () => {
        URL.revokeObjectURL(objectURL);

        if (token !== loadToken) return;

        if (image.width > 10000 || image.height > 10000) {
          setStatus(
            "This image is too large to process.",
            true
          );
          return;
        }

        originalImage = image;

        originalMime =
          file.type === "image/jpeg" ||
          file.type === "image/webp"
            ? file.type
            : "image/png";

        outputMime = originalMime;
        outputQuality = 0.92;

        currentName =
          file.name.replace(/\.[^.]+$/, "") || "image";

        canvas = createCanvas(image.width, image.height);

        canvas.getContext("2d").drawImage(image, 0, 0);

        watermarkPosition = {
          x: 0.8,
          y: 0.85
        };

        watermarkApplied = false;

        showCanvas();

        applyButton.disabled = false;
        resetButton.disabled = false;
        downloadButton.disabled = false;

        renderOptions();

        setStatus(
          `Image loaded: ${image.width} × ${image.height} pixels.`
        );
      };

      image.onerror = () => {
        URL.revokeObjectURL(objectURL);

        if (token !== loadToken) return;

        setStatus(
          "Could not open this image file.",
          true
        );
      };

      image.src = objectURL;
    }

    function resetImage() {
      if (!originalImage) return;

      canvas = createCanvas(
        originalImage.width,
        originalImage.height
      );

      canvas.getContext("2d").drawImage(
        originalImage, 0, 0
      );

      outputMime = originalMime;
      outputQuality = 0.92;

      watermarkPosition = {
        x: 0.8,
        y: 0.85
      };

      watermarkApplied = false;

      showCanvas();
      renderOptions();

      downloadButton.disabled = false;

      setStatus("Original image restored.");
    }

    function downloadImage() {
      if (!canvas.width || !canvas.height) return;

      downloadButton.disabled = true;
      setStatus("Preparing download...");

      canvas.toBlob(blob => {
        downloadButton.disabled = false;

        if (!blob) {
          setStatus(
            "Could not create the download image.",
            true
          );
          return;
        }

        const actualMime = blob.type || "image/png";

        const extension =
          actualMime === "image/jpeg" ? "jpg" :
          actualMime === "image/webp" ? "webp" : "png";

        const link = document.createElement("a");
        const objectURL = URL.createObjectURL(blob);

        link.href = objectURL;
        link.download = `${currentName}-edited.${extension}`;

        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => {
          URL.revokeObjectURL(objectURL);
        }, 1500);

        setStatus("Your image download is ready.");

      }, outputMime, outputQuality);
    }

    // Image controls.
    fileInput.addEventListener("change", () => {
      loadFile(fileInput.files[0]);
    });

    toolSelect.addEventListener("change", () => {
      watermarkApplied = false;
      renderOptions();
    });

    // Update the watermark preview when its settings change.
    options.addEventListener("input", event => {
      if (
        event.target.matches(
          '[name="watermark"], [name="size"], [name="opacity"]'
        )
      ) {
        watermarkApplied = false;
        updateWatermarkPreview();
      }
    });

    applyButton.addEventListener("click", applyTool);
    resetButton.addEventListener("click", resetImage);
    downloadButton.addEventListener("click", downloadImage);

    closeButton.addEventListener("click", () => {
      dialog.close();
    });

    dialog.addEventListener("click", event => {
      if (event.target === dialog) {
        dialog.close();
      }
    });

    // Open Image Tools from the category card.
    function openImageTools(event) {
      const target = event.target;

      if (!(target instanceof Element)) return;

      const card = target.closest(".category-card");

      if (!card) return;

      const heading = card.querySelector("h3");

      if (
        !heading ||
        heading.textContent.trim().toLowerCase() !== "image tools"
      ) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (!dialog.open) {
        dialog.showModal();
        renderOptions();
      }
    }

    document.addEventListener(
      "click",
      openImageTools,
      true
    );

    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && dialog.open) {
        dialog.close();
      }
    });

    console.log("ND TOOLS Image Tools loaded successfully.");
  }

  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      initializeImageTools,
      { once: true }
    );
  } else {
    initializeImageTools();
  }

})();
