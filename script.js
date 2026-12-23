
// =====================================
// ND TOOLS - JAVASCRIPT
// Theme Persistence
// Tool Search
// Word Counter
// QR Generator & Scanner
// Calculator
// ND DOCUMENT SCANNER
// =====================================


// =====================================
// DARK MODE / LIGHT MODE
// =====================================

const themeToggle = document.getElementById("themeToggle");
let savedTheme = null;
try {
    savedTheme = window.localStorage.getItem("nd-tools-theme");
} catch (error) {
    // Private browsing or browser policy may disable storage; use the default theme.
}

if (savedTheme === "light") {
    document.body.classList.add("light-mode");
}

function updateThemeButton() {
    const isLight = document.body.classList.contains("light-mode");

    themeToggle.textContent = isLight
        ? "🌙 Dark Mode"
        : "☀ Light Mode";

    themeToggle.setAttribute("aria-pressed", String(isLight));
}

updateThemeButton();

themeToggle.addEventListener("click", function () {
    document.body.classList.toggle("light-mode");

    const isLight = document.body.classList.contains("light-mode");

    try {
        window.localStorage.setItem(
            "nd-tools-theme",
            isLight ? "light" : "dark"
        );
    } catch (error) {
        // Theme still changes for this page view when storage is unavailable.
    }

    updateThemeButton();
});


// =====================================
// TOOL SEARCH
// =====================================

const toolSearch = document.getElementById("toolSearch");
const searchForm = document.getElementById("searchForm");
const toolsGrid = document.querySelector(".tools-grid");
const toolCards = Array.from(document.querySelectorAll(".tool-card"));
const noResults = document.getElementById("noResults");
const originalToolOrder = new Map(
    toolCards.map(function (card, index) {
        return [card, index];
    })
);

// Prioritize exact and close matches, while still allowing a one-letter match.
function getToolMatchScore(query, card) {
    const searchableText = (
        (card.dataset.name || "") + " " +
        (card.querySelector("h3")?.textContent || "") + " " +
        (card.querySelector("p")?.textContent || "")
    ).toLocaleLowerCase();

    if (!query) return 0;
    if (searchableText === query) return 1200;
    if (searchableText.startsWith(query)) return 1100;

    const exactPosition = searchableText.indexOf(query);
    if (exactPosition !== -1) return 1000 - Math.min(exactPosition, 100);

    // Ordered partial matching also helps with small spelling mistakes.
    let cursor = 0;
    let orderedMatches = 0;
    for (const character of query) {
        const nextPosition = searchableText.indexOf(character, cursor);
        if (nextPosition !== -1) {
            orderedMatches++;
            cursor = nextPosition + 1;
        }
    }
    if (orderedMatches === query.length) return 800;

    // If even one character matches, include the card with a lower score.
    const uniqueCharacters = Array.from(new Set(Array.from(query)));
    const matchedCharacters = uniqueCharacters.filter(function (character) {
        return searchableText.includes(character);
    }).length;
    if (matchedCharacters === 0) return -1;

    return 100 + (matchedCharacters / uniqueCharacters.length) * 100 +
        Math.min(matchedCharacters, 20);
}

function searchTools() {
    const searchText = toolSearch.value.toLocaleLowerCase().trim();
    const rankedCards = toolCards.map(function (card) {
        return {
            card: card,
            score: searchText ? getToolMatchScore(searchText, card) : 0
        };
    });

    rankedCards.sort(function (a, b) {
        return searchText
            ? b.score - a.score || originalToolOrder.get(a.card) - originalToolOrder.get(b.card)
            : originalToolOrder.get(a.card) - originalToolOrder.get(b.card);
    });

    let foundTools = 0;
    rankedCards.forEach(function (item) {
        const matches = searchText !== "" && item.score >= 0;
        item.card.hidden = searchText
            ? !matches
            : item.card.hasAttribute("data-search-only");
        if (!item.card.hidden && searchText) foundTools++;
    });

    rankedCards.forEach(function (item) {
        toolsGrid.appendChild(item.card);
    });

    noResults.hidden = !searchText || foundTools !== 0;
    noResults.textContent = foundTools === 0
        ? "No matching tools or downloads found."
        : "";
}

searchForm.addEventListener("submit", function (event) {
    event.preventDefault();
    searchTools();
});

toolSearch.addEventListener("input", searchTools);

noResults.hidden = true;


// =====================================
// WORD COUNTER
// =====================================

const wordCounterDialog = document.getElementById("wordCounterDialog");
const openWordCounter = document.getElementById("openWordCounter");
const closeWordCounter = document.getElementById("closeWordCounter");

const wordCounterInput = document.getElementById("wordCounterInput");
const clearWordCounter = document.getElementById("clearWordCounter");

const wcWords = document.getElementById("wcWords");
const wcCharacters = document.getElementById("wcCharacters");
const wcSentences = document.getElementById("wcSentences");
const wcParagraphs = document.getElementById("wcParagraphs");
const wcNoSpaces = document.getElementById("wcNoSpaces");
const wcReadingTime = document.getElementById("wcReadingTime");

openWordCounter.addEventListener("click", function (event) {
    event.preventDefault();
    wordCounterDialog.showModal();
    wordCounterInput.focus();
});

closeWordCounter.addEventListener("click", function () {
    wordCounterDialog.close();
});

function countCharacters(text) {
    if (typeof Intl.Segmenter === "function") {
        const segmenter = new Intl.Segmenter(undefined, {
            granularity: "grapheme"
        });

        return Array.from(segmenter.segment(text)).length;
    }

    return Array.from(text).length;
}

function countSentences(text) {
    const cleanText = text.trim();

    if (!cleanText) {
        return 0;
    }

    if (typeof Intl.Segmenter === "function") {
        const segmenter = new Intl.Segmenter(undefined, {
            granularity: "sentence"
        });

        return Array.from(segmenter.segment(cleanText))
            .filter(function (item) {
                return /[\p{L}\p{N}]/u.test(item.segment);
            }).length;
    }

    const sentences = cleanText.match(
        /[^.!?।]+(?:[.!?।]+|$)/gu
    ) || [];

    return sentences.filter(function (sentence) {
        return /[\p{L}\p{N}]/u.test(sentence);
    }).length;
}

function updateWordCounter() {
    const text = wordCounterInput.value;

    const words = text.match(
        /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu
    ) || [];

    const characters = countCharacters(text);

    const charactersWithoutSpaces = countCharacters(
        text.replace(/\s/gu, "")
    );

    const sentences = countSentences(text);

    const paragraphs = text.trim()
        ? text.trim().split(/\r?\n(?:[ \t]*\r?\n)+/u).length
        : 0;

    const readingMinutes = words.length === 0
        ? 0
        : Math.ceil(words.length / 200);

    wcWords.textContent = words.length;
    wcCharacters.textContent = characters;
    wcSentences.textContent = sentences;
    wcParagraphs.textContent = paragraphs;
    wcNoSpaces.textContent = charactersWithoutSpaces;
    wcReadingTime.textContent = readingMinutes + " min";
}

wordCounterInput.addEventListener("input", updateWordCounter);

clearWordCounter.addEventListener("click", function () {
    wordCounterInput.value = "";
    updateWordCounter();
    wordCounterInput.focus();
});

updateWordCounter();


// =====================================
// QR GENERATOR AND SCANNER
// =====================================

const qrDialog = document.getElementById("qrDialog");
const openQRTool = document.getElementById("openQRTool");
const closeQRTool = document.getElementById("closeQRTool");

const generatorTab = document.getElementById("generatorTab");
const scannerTab = document.getElementById("scannerTab");

const generatorPanel = document.getElementById("generatorPanel");
const scannerPanel = document.getElementById("scannerPanel");

const qrText = document.getElementById("qrText");
const generateQR = document.getElementById("generateQR");
const qrResult = document.getElementById("qrResult");
const qrCodeOutput = document.getElementById("qrCodeOutput");
const downloadQR = document.getElementById("downloadQR");
const generatorStatus = document.getElementById("generatorStatus");
const qrForeground = document.getElementById("qrForeground");
const qrBackground = document.getElementById("qrBackground");
const qrLogoFile = document.getElementById("qrLogoFile");
const qrLogoName = document.getElementById("qrLogoName");
const qrRemoveLogo = document.getElementById("qrRemoveLogo");
let qrLogoImage = null;
let qrDownloadCanvas = null;

qrLogoFile.addEventListener("change", function () {
    const file = qrLogoFile.files && qrLogoFile.files[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) {
        generatorStatus.textContent = "Choose a PNG, JPG, WEBP or SVG image.";
        qrLogoFile.value = "";
        return;
    }
    if (file.size > 2 * 1024 * 1024) {
        generatorStatus.textContent = "Please choose a logo smaller than 2 MB.";
        qrLogoFile.value = "";
        return;
    }
    const reader = new FileReader();
    reader.onload = function () {
        const image = new Image();
        image.onload = function () {
            qrLogoImage = image;
            qrLogoName.textContent = file.name;
            qrRemoveLogo.hidden = false;
            generatorStatus.textContent = "Logo ready. Generate your QR code to apply it.";
        };
        image.onerror = function () { generatorStatus.textContent = "Could not read that logo. Try another image."; };
        image.src = reader.result;
    };
    reader.onerror = function () { generatorStatus.textContent = "Could not read the selected logo."; };
    reader.readAsDataURL(file);
});
qrRemoveLogo.addEventListener("click", function () {
    qrLogoImage = null;
    qrLogoFile.value = "";
    qrLogoName.textContent = "No logo selected";
    qrRemoveLogo.hidden = true;
    generatorStatus.textContent = "Logo removed. Generate the QR code again to update it.";
});

function qrColorLuminance(hex) {
    const value = String(hex || "").replace("#", "");
    if (!/^[0-9a-f]{6}$/i.test(value)) return 0;
    const channels = [0, 2, 4].map(function (offset) {
        const channel = parseInt(value.slice(offset, offset + 2), 16) / 255;
        return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

generateQR.addEventListener("click", async function () {
    const value = qrText.value.trim();
    if (!value) {
        generatorStatus.textContent = "Please enter text or a website URL first.";
        qrText.focus();
        return;
    }
    if (typeof QRCode === "undefined") {
        generatorStatus.textContent = "QR generator library did not load. Check your internet connection and refresh.";
        return;
    }

    const foreground = qrForeground.value || "#111827";
    const background = qrBackground.value || "#ffffff";
    const contrast = (Math.max(qrColorLuminance(foreground), qrColorLuminance(background)) + 0.05) /
        (Math.min(qrColorLuminance(foreground), qrColorLuminance(background)) + 0.05);

    if (contrast < 4.5) {
        generatorStatus.textContent = "These colours are too similar. Choose a much darker QR colour and a lighter background so phones can scan it.";
        return;
    }

    generateQR.disabled = true;
    generatorStatus.textContent = "Creating your customized QR code…";
    qrResult.hidden = true;
    qrCodeOutput.replaceChildren();
    qrDownloadCanvas = null;

    try {
        const staging = document.createElement("div");
        staging.style.cssText = "position:fixed;left:-10000px;top:0;width:1024px;height:1024px;overflow:hidden;";
        document.body.appendChild(staging);

        try {
            new QRCode(staging, {
                text: value,
                width: 1024,
                height: 1024,
                colorDark: foreground,
                colorLight: background,
                correctLevel: QRCode.CorrectLevel.H
            });

            let sourceCanvas = null;
            for (let attempt = 0; attempt < 30 && !sourceCanvas; attempt++) {
                sourceCanvas = staging.querySelector("canvas");
                if (!sourceCanvas) {
                    const sourceImage = staging.querySelector("img");
                    if (sourceImage && sourceImage.complete && sourceImage.naturalWidth) {
                        sourceCanvas = document.createElement("canvas");
                        sourceCanvas.width = 1024;
                        sourceCanvas.height = 1024;
                        sourceCanvas.getContext("2d").drawImage(sourceImage, 0, 0, 1024, 1024);
                    }
                }
                if (!sourceCanvas) await new Promise(resolve => setTimeout(resolve, 50));
            }
            if (!sourceCanvas) throw new Error("QR image was not created.");

            const output = document.createElement("canvas");
            output.width = 1024;
            output.height = 1024;
            const context = output.getContext("2d");
            context.fillStyle = background;
            context.fillRect(0, 0, output.width, output.height);
            context.drawImage(sourceCanvas, 0, 0, output.width, output.height);

            if (qrLogoImage) {
                const logoSize = Math.round(output.width * 0.16);
                const padding = Math.round(logoSize * 0.16);
                const plateSize = logoSize + padding * 2;
                const x = (output.width - plateSize) / 2;
                const y = (output.height - plateSize) / 2;
                context.fillStyle = "#ffffff";
                context.beginPath();
                context.roundRect(x, y, plateSize, plateSize, 24);
                context.fill();
                const logoX = (output.width - logoSize) / 2;
                const logoY = (output.height - logoSize) / 2;
                context.save();
                context.beginPath();
                context.roundRect(logoX, logoY, logoSize, logoSize, 12);
                context.clip();
                context.drawImage(qrLogoImage, logoX, logoY, logoSize, logoSize);
                context.restore();
            }

            qrDownloadCanvas = output;
            const preview = document.createElement("img");
            preview.alt = "Customized QR code";
            preview.width = 320;
            preview.height = 320;
            preview.src = output.toDataURL("image/png");
            preview.style.cssText = "display:block;width:min(100%,320px);height:auto;margin:0 auto;background:#fff;padding:10px;border-radius:12px;";
            qrCodeOutput.appendChild(preview);
            qrResult.hidden = false;
            generatorStatus.textContent = qrLogoImage
                ? "Customized QR created. The small centre logo is added; scan reliability can vary by phone."
                : "Customized QR created successfully. Scan it with your phone to check.";
        } finally {
            staging.remove();
        }
    } catch (error) {
        console.error("QR generation error:", error);
        generatorStatus.textContent = "Could not create this QR code. Try shorter text or another colour combination.";
    } finally {
        generateQR.disabled = false;
    }
});

downloadQR.addEventListener("click", function () {
    if (!qrDownloadCanvas) {
        generatorStatus.textContent = "Generate your QR code before downloading.";
        return;
    }
    const link = document.createElement("a");
    link.download = "ND-TOOLS-Custom-QR.png";
    link.href = qrDownloadCanvas.toDataURL("image/png");
    link.click();
});


const startQRScanner = document.getElementById("startQRScanner");
const stopQRScanner = document.getElementById("stopQRScanner");
const qrImageFile = document.getElementById("qrImageFile");
const qrCameraSelect = document.getElementById("qrCameraSelect");

const scannerStatus = document.getElementById("scannerStatus");
const scanResult = document.getElementById("scanResult");
const scanResultText = document.getElementById("scanResultText");
const copyScanResult = document.getElementById("copyScanResult");

let qrScanner = null;
let scannerRunning = false;
let scannerStarting = false;
let scanLocked = false;
let lastScannedText = "";

openQRTool.addEventListener("click", function (event) {
    event.preventDefault();
    qrDialog.showModal();
});

closeQRTool.addEventListener("click", async function () {
    await stopScanner();
    qrDialog.close();
});

qrDialog.addEventListener("cancel", function () {
    stopScanner();
});

qrDialog.addEventListener("close", function () {
    stopScanner();
});

function showQRTab(tab) {
    const isGenerator = tab === "generator";
    generatorPanel.hidden = !isGenerator;
    scannerPanel.hidden = isGenerator;
    generatorTab.classList.toggle("active", isGenerator);
    scannerTab.classList.toggle("active", !isGenerator);
    generatorTab.setAttribute("aria-selected", String(isGenerator));
    scannerTab.setAttribute("aria-selected", String(!isGenerator));
    if (isGenerator) stopScanner();
}

generatorTab.addEventListener("click", function () { showQRTab("generator"); });
scannerTab.addEventListener("click", function () { showQRTab("scanner"); });

function createScanner() {
    if (typeof Html5Qrcode === "undefined") return null;
    if (!qrScanner) qrScanner = new Html5Qrcode("qrReader", { verbose: false });
    return qrScanner;
}

async function refreshQRCameras() {
    if (typeof Html5Qrcode === "undefined" || !qrCameraSelect) return;
    try {
        const cameras = await Html5Qrcode.getCameras();
        const previous = qrCameraSelect.value;
        qrCameraSelect.innerHTML = '<option value="">Automatic (recommended)</option>';
        cameras.forEach(function (camera, index) {
            const option = document.createElement("option");
            option.value = camera.id;
            option.textContent = camera.label || ("Camera " + (index + 1));
            qrCameraSelect.appendChild(option);
        });
        if (cameras.some(camera => camera.id === previous)) qrCameraSelect.value = previous;
        if (!cameras.length) scannerStatus.textContent = "No camera found. Check that a camera is connected and allowed.";
    } catch (error) {
        console.warn("Camera list is not available yet:", error);
    }
}

function displayScanResult(decodedText) {
    if (decodedText === undefined || decodedText === null || scanLocked) return;
    const result = String(decodedText);
    if (!result.length) return;

    scanLocked = true;
    lastScannedText = result;
    scanResultText.textContent = result;
    scanResult.hidden = false;
    scanResult.removeAttribute("hidden");
    scanResult.style.display = "block";
    scannerStatus.textContent = "QR Code scanned successfully!";
    scanResult.setAttribute("aria-live", "polite");

    // Stop the live camera after the result has been rendered.
    if (qrScanner) {
        window.setTimeout(async function () {
            try {
                if (scannerRunning) await qrScanner.stop();
            } catch (error) {
                console.warn("Could not stop QR camera after scan:", error);
            } finally {
                scannerRunning = false;
            }
        }, 150);
    }
}

startQRScanner.addEventListener("click", async function () {
    if (scannerRunning || scannerStarting) return;
    if (typeof Html5Qrcode === "undefined") {
        scannerStatus.textContent = "QR Scanner library could not load. Check your internet connection and refresh.";
        return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        scannerStatus.textContent = "Camera access is unavailable here. Use the HTTPS website or upload a QR image instead.";
        return;
    }

    scannerStarting = true;
    scanLocked = false;
    scanResult.hidden = true;
    scannerStatus.textContent = "Checking camera permission…";
    startQRScanner.disabled = true;

    try {
        const scanner = createScanner();
        if (!scanner) throw new Error("Scanner library did not initialize.");

        let cameraConfig = qrCameraSelect && qrCameraSelect.value
            ? qrCameraSelect.value
            : { facingMode: "environment" };

        try {
            await refreshQRCameras();
            if (qrCameraSelect && qrCameraSelect.value) cameraConfig = qrCameraSelect.value;
        } catch (_) {}

        const config = {
            fps: 12,
            qrbox: function (viewfinderWidth, viewfinderHeight) {
                const edge = Math.max(160, Math.min(300, Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.72)));
                return { width: edge, height: edge };
            },
            aspectRatio: 1,
            rememberLastUsedCamera: true
        };

        try {
            await scanner.start(cameraConfig, config, displayScanResult, function () {});
        } catch (firstError) {
            if (typeof cameraConfig === "string") throw firstError;
            // Some devices do not support facingMode=environment; retry with any available camera.
            const cameras = await Html5Qrcode.getCameras();
            if (!cameras.length) throw firstError;
            await scanner.start(cameras[0].id, config, displayScanResult, function () {});
        }

        scannerRunning = true;
        scannerStatus.textContent = "Camera is running. Hold the QR code steady inside the frame.";
        await refreshQRCameras();
    } catch (error) {
        scannerRunning = false;
        const message = String(error && error.message || error || "");
        if (/permission|denied|notallowed/i.test(message)) {
            scannerStatus.textContent = "Camera permission was blocked. Allow camera access for this site/app, then try again.";
        } else if (/notfound|no camera|device/i.test(message)) {
            scannerStatus.textContent = "No usable camera found. Connect or enable a camera, or upload a QR image.";
        } else {
            scannerStatus.textContent = "Could not start camera. Check camera permission, close other camera apps, or upload a QR image.";
        }
        console.error("QR camera start error:", error);
    } finally {
        scannerStarting = false;
        startQRScanner.disabled = false;
    }
});

async function stopScanner() {
    if (!qrScanner || !scannerRunning) {
        scannerRunning = false;
        return;
    }
    try {
        await qrScanner.stop();
        scannerStatus.textContent = "Camera stopped.";
    } catch (error) {
        console.warn("Could not stop QR scanner cleanly:", error);
        scannerStatus.textContent = "Camera stop requested.";
    } finally {
        scannerRunning = false;
    }
}

stopQRScanner.addEventListener("click", stopScanner);

async function showUploadedQRResult(decodedText) {
    const result = String(decodedText == null ? "" : decodedText).trim();
    if (!result) throw new Error("The QR code returned an empty result.");

    scanLocked = true;
    lastScannedText = result;
    scanResultText.textContent = result;
    scanResult.hidden = false;
    scanResult.removeAttribute("hidden");
    scanResult.style.setProperty("display", "block", "important");
    scanResult.setAttribute("aria-live", "polite");
    scannerStatus.textContent = "QR code found in the uploaded image!";
    scanResult.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

qrImageFile.addEventListener("change", async function () {
    const file = qrImageFile.files && qrImageFile.files[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
        scannerStatus.textContent = "Please choose a PNG, JPG or WEBP image containing a QR code.";
        qrImageFile.value = "";
        return;
    }
    if (file.size > 15 * 1024 * 1024) {
        scannerStatus.textContent = "Please choose an image smaller than 15 MB.";
        qrImageFile.value = "";
        return;
    }
    if (typeof Html5Qrcode === "undefined") {
        scannerStatus.textContent = "QR Scanner library did not load. Refresh the page or check your internet connection.";
        qrImageFile.value = "";
        return;
    }

    qrImageFile.disabled = true;
    scanLocked = false;
    lastScannedText = "";
    scanResult.hidden = true;
    scanResult.setAttribute("hidden", "");
    scanResult.style.removeProperty("display");
    scanResultText.textContent = "";
    scannerStatus.textContent = "Reading the uploaded image…";

    try {
        await stopScanner();

        // scanFile works on a still image and does not require camera permission.
        const scanner = createScanner();
        if (!scanner) throw new Error("QR scanner could not initialize.");

        let decodedText = "";
        try {
            decodedText = await scanner.scanFile(file, true);
        } catch (firstError) {
            // Retry without displaying the source image for browsers with rendering issues.
            decodedText = await scanner.scanFile(file, false);
        }

        await showUploadedQRResult(decodedText);
    } catch (error) {
        console.error("QR image scan error:", error);
        scanResult.hidden = true;
        scanResult.setAttribute("hidden", "");
        scanResult.style.removeProperty("display");
        const detail = String(error && error.message || "");
        scannerStatus.textContent = /not found|no qr|decode/i.test(detail)
            ? "No QR code was found. Try a clear, straight image with the entire QR code visible."
            : "Could not read this image. Try another PNG, JPG or WEBP image.";
    } finally {
        qrImageFile.disabled = false;
        qrImageFile.value = "";
    }
});

copyScanResult.addEventListener("click", async function () {
    if (!lastScannedText) return;
    try {
        if (!(await window.ndCopyText(lastScannedText))) throw new Error("Clipboard unavailable");
        scannerStatus.textContent = "Scan result copied to clipboard.";
    } catch (error) {
        scannerStatus.textContent = "Could not copy automatically. Select and copy the result manually.";
    }
});

// =====================================
// CALCULATOR
// =====================================

const calculatorDialog = document.getElementById("calculatorDialog");
const openCalculator = document.getElementById("openCalculator");
const closeCalculator = document.getElementById("closeCalculator");

const calculatorKeys = document.getElementById("calculatorKeys");
const calcExpression = document.getElementById("calcExpression");
const calcCurrent = document.getElementById("calcCurrent");

let calculatorInput = "";
let calculatorFinished = false;

openCalculator.addEventListener("click", function (event) {
    event.preventDefault();
    calculatorDialog.showModal();
});

closeCalculator.addEventListener("click", function () {
    calculatorDialog.close();
});

function updateCalculatorDisplay() {
    calcCurrent.textContent = calculatorInput || "0";
}

function clearCalculator() {
    calculatorInput = "";
    calculatorFinished = false;
    calcExpression.textContent = "Ready";
    updateCalculatorDisplay();
}

function addCalculatorValue(value) {
    const operators = ["+", "-", "*", "/"];

    if (calculatorFinished) {
        if (/[0-9.(]/.test(value)) {
            calculatorInput = "";
        }

        calculatorFinished = false;
    }

    const lastCharacter = calculatorInput.slice(-1);

    if (operators.includes(value)) {
        if (!calculatorInput && value !== "-") {
            return;
        }

        if (operators.includes(lastCharacter)) {
            calculatorInput = calculatorInput.slice(0, -1);
        }
    }

    if (value === ".") {
        const currentNumber = calculatorInput.split(/[+\-*/()%]/).pop();

        if (currentNumber.includes(".")) {
            return;
        }

        if (!currentNumber) {
            value = "0.";
        }
    }

    calculatorInput += value;
    updateCalculatorDisplay();
}

function tokenizeExpression(expression) {
    const tokens = [];
    const numberPattern = /^(?:\d+\.?\d*|\.\d+)/;

    let index = 0;

    while (index < expression.length) {
        const remaining = expression.slice(index);

        if (/\s/.test(expression[index])) {
            index++;
            continue;
        }

        const numberMatch = remaining.match(numberPattern);

        if (numberMatch) {
            tokens.push(Number(numberMatch[0]));
            index += numberMatch[0].length;
            continue;
        }

        const character = expression[index];

        if ("+-*/()%".includes(character)) {
            tokens.push(character);
            index++;
            continue;
        }

        throw new Error("Invalid character");
    }

    return tokens;
}

function calculateExpression(expression) {
    const tokens = tokenizeExpression(expression);

    let position = 0;

    function parseExpression() {
        let value = parseTerm();

        while (
            tokens[position] === "+" ||
            tokens[position] === "-"
        ) {
            const operator = tokens[position++];
            const right = parseTerm();

            value = operator === "+"
                ? value + right
                : value - right;
        }

        return value;
    }

    function parseTerm() {
        let value = parseUnary();

        while (
            tokens[position] === "*" ||
            tokens[position] === "/"
        ) {
            const operator = tokens[position++];
            const right = parseUnary();

            if (operator === "/" && right === 0) {
                throw new Error("Cannot divide by zero");
            }

            value = operator === "*"
                ? value * right
                : value / right;
        }

        return value;
    }

    function parseUnary() {
        if (tokens[position] === "+") {
            position++;
            return parseUnary();
        }

        if (tokens[position] === "-") {
            position++;
            return -parseUnary();
        }

        return parsePostfix();
    }

    function parsePostfix() {
        let value = parsePrimary();

        while (tokens[position] === "%") {
            position++;
            value = value / 100;
        }

        return value;
    }

    function parsePrimary() {
        const token = tokens[position];

        if (token === "(") {
            position++;

            const value = parseExpression();

            if (tokens[position] !== ")") {
                throw new Error("Missing closing bracket");
            }

            position++;

            return value;
        }

        if (typeof token === "number" && Number.isFinite(token)) {
            position++;
            return token;
        }

        throw new Error("Invalid expression");
    }

    if (tokens.length === 0) {
        throw new Error("Empty expression");
    }

    const result = parseExpression();

    if (position !== tokens.length) {
        throw new Error("Invalid expression");
    }

    if (!Number.isFinite(result)) {
        throw new Error("Result is too large");
    }

    return result;
}

function formatCalculatorResult(number) {
    if (Object.is(number, -0)) {
        number = 0;
    }

    return Number(number.toPrecision(12)).toString();
}

function runCalculator() {
    if (!calculatorInput) {
        return;
    }

    try {
        const result = calculateExpression(calculatorInput);

        calcExpression.textContent = calculatorInput + " =";

        calculatorInput = formatCalculatorResult(result);
        calculatorFinished = true;

        updateCalculatorDisplay();

    } catch (error) {
        calcExpression.textContent =
            error.message === "Cannot divide by zero"
                ? "Cannot divide by zero"
                : "Invalid calculation";

        calculatorInput = "";
        calculatorFinished = false;

        updateCalculatorDisplay();
    }
}

function backspaceCalculator() {
    if (calculatorFinished) {
        clearCalculator();
        return;
    }

    calculatorInput = calculatorInput.slice(0, -1);
    updateCalculatorDisplay();
}

calculatorKeys.addEventListener("click", function (event) {
    const button = event.target.closest("button");

    if (!button) {
        return;
    }

    const action = button.dataset.action;
    const value = button.dataset.value;

    if (action === "clear") {
        clearCalculator();
        return;
    }

    if (action === "backspace") {
        backspaceCalculator();
        return;
    }

    if (action === "equals") {
        runCalculator();
        return;
    }

    if (value !== undefined) {
        addCalculatorValue(value);
    }
});

document.addEventListener("keydown", function (event) {
    if (!calculatorDialog.open) {
        return;
    }

    if (/^[0-9.]$/.test(event.key)) {
        event.preventDefault();
        addCalculatorValue(event.key);
        return;
    }

    if (["+", "-", "*", "/", "(", ")", "%"].includes(event.key)) {
        event.preventDefault();
        addCalculatorValue(event.key);
        return;
    }

    if (event.key === "Enter" || event.key === "=") {
        event.preventDefault();
        runCalculator();
        return;
    }

    if (event.key === "Backspace") {
        event.preventDefault();
        backspaceCalculator();
        return;
    }

    if (event.key === "Escape") {
        event.preventDefault();
        clearCalculator();
    }
});

clearCalculator();


// =====================================
// ND DOCUMENT SCANNER
// =====================================

// This tool is added dynamically.
// Existing index.html and style.css remain unchanged.

(function initializeDocumentScanner() {

    const pdfCard = document.querySelector('.tool-card[data-name="pdf tools"]');

    if (!pdfCard) {
        console.error("ND Document Scanner: PDF Tools card was not found.");
        return;
    }

    pdfCard.dataset.name = "document scanner pdf scan camera";

    const cardTitle = pdfCard.querySelector("h3");
    const cardDescription = pdfCard.querySelector("p");
    const cardLink = pdfCard.querySelector(".tool-link");

    cardTitle.textContent = "ND Document Scanner";
    cardDescription.textContent =
        "Scan documents, crop pages and create PDF files.";

    cardLink.textContent = "Open Scanner →";
    cardLink.href = "#nd-document-scanner";

    // ---------------------------------
    // LOAD EXTERNAL LIBRARIES
    // ---------------------------------

    function loadScript(url, globalName) {

        if (window[globalName]) {
            return Promise.resolve(window[globalName]);
        }

        return new Promise(function (resolve, reject) {

            const existing = document.querySelector(
                'script[src="' + url + '"]'
            );

            if (existing) {
                existing.addEventListener("load", function () {
                    resolve(window[globalName]);
                });

                existing.addEventListener("error", reject);
                return;
            }

            const script = document.createElement("script");

            script.src = url;
            script.async = true;

            script.onload = function () {
                if (window[globalName]) {
                    resolve(window[globalName]);
                } else {
                    reject(new Error(globalName + " did not load."));
                }
            };

            script.onerror = function () {
                reject(new Error("Could not load " + globalName));
            };

            document.head.appendChild(script);
        });
    }

    function loadCropperCSS() {

        if (document.getElementById("ndCropperCSS")) {
            return;
        }

        const link = document.createElement("link");

        link.id = "ndCropperCSS";
        link.rel = "stylesheet";
        link.href =
            "https://cdnjs.cloudflare.com/ajax/libs/cropperjs/1.6.2/cropper.min.css";

        document.head.appendChild(link);
    }

    loadCropperCSS();

    // ---------------------------------
    // SCANNER STYLES
    // ---------------------------------

    const scannerStyles = document.createElement("style");

    scannerStyles.id = "ndScannerStyles";

    scannerStyles.textContent = `
        .nd-scanner-dialog {
            width: min(1000px, calc(100% - 24px));
            max-height: 92vh;
            overflow-y: auto;
            padding: 25px;
            margin: auto;
            color: var(--text);
            background: var(--card);
            border: 1px solid var(--border);
            border-radius: 18px;
            box-shadow: 0 20px 70px rgba(0,0,0,.45);
        }

        .nd-scanner-dialog::backdrop {
            background: rgba(0,0,0,.8);
            backdrop-filter: blur(5px);
        }

        .nd-scanner-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 15px;
            margin-bottom: 18px;
        }

        .nd-scanner-header h2 {
            margin: 0;
            font-size: 23px;
        }

        .nd-scanner-close {
            padding: 10px 14px;
            color: var(--text);
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 8px;
            cursor: pointer;
        }

        .nd-scanner-intro {
            color: var(--muted);
            line-height: 1.6;
        }

        .nd-scanner-tabs {
            display: flex;
            flex-wrap: wrap;
            gap: 9px;
            margin: 20px 0;
        }

        .nd-scanner-tab,
        .nd-scanner-button {
            padding: 11px 15px;
            color: var(--text);
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 9px;
            font: inherit;
            cursor: pointer;
        }

        .nd-scanner-tab.active,
        .nd-scanner-button.primary {
            color: white;
            background: var(--primary);
            border-color: var(--primary);
        }

        .nd-scanner-panel[hidden] {
            display: none !important;
        }

        .nd-scanner-actions {
            display: flex;
            flex-wrap: wrap;
            gap: 9px;
            margin: 15px 0;
        }

        .nd-scanner-button:disabled {
            opacity: .45;
            cursor: not-allowed;
        }

        .nd-scanner-camera {
            width: 100%;
            max-width: 680px;
            margin: 15px auto;
            overflow: hidden;
            background: #111;
            border-radius: 12px;
        }

        .nd-scanner-camera video {
            display: block;
            width: 100%;
            max-height: 460px;
            object-fit: contain;
        }

        .nd-scanner-upload {
            display: block;
            width: 100%;
            padding: 14px;
            margin: 15px 0;
            color: var(--text);
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 9px;
        }

        .nd-scanner-status {
            padding: 12px;
            margin: 12px 0;
            color: var(--muted);
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 9px;
            line-height: 1.5;
            overflow-wrap: anywhere;
        }

        .nd-scanner-editor {
            display: grid;
            grid-template-columns: minmax(0, 1.5fr) minmax(220px, .8fr);
            gap: 20px;
            margin-top: 18px;
        }

        .nd-scanner-image-area {
            min-width: 0;
            padding: 12px;
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 12px;
        }

        .nd-scanner-image-area img {
            display: block;
            max-width: 100%;
        }

        .nd-scanner-image-area .cropper-container {
            max-width: 100%;
        }

        .nd-scanner-controls {
            display: flex;
            flex-direction: column;
            gap: 10px;
        }

        .nd-scanner-controls h3 {
            margin: 0 0 5px;
        }

        .nd-scanner-controls label {
            color: var(--muted);
            font-size: 13px;
        }

        .nd-scanner-controls select {
            width: 100%;
            padding: 11px;
            color: var(--text);
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 8px;
            font: inherit;
        }

        .nd-scanner-page-list {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(125px, 1fr));
            gap: 12px;
            margin-top: 20px;
        }

        .nd-scanner-page {
            position: relative;
            min-width: 0;
            padding: 8px;
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 10px;
        }

        .nd-scanner-page img {
            display: block;
            width: 100%;
            aspect-ratio: 3 / 4;
            object-fit: contain;
            background: white;
            border-radius: 5px;
        }

        .nd-scanner-page span {
            display: block;
            padding-top: 7px;
            color: var(--text);
            font-size: 12px;
            text-align: center;
        }

        .nd-scanner-page button {
            width: 100%;
            margin-top: 7px;
            padding: 7px;
            color: white;
            background: #a83232;
            border: none;
            border-radius: 6px;
            cursor: pointer;
        }

        .nd-scanner-empty {
            padding: 22px;
            color: var(--muted);
            text-align: center;
            background: var(--surface);
            border: 1px dashed var(--border);
            border-radius: 10px;
        }

        .nd-scanner-footer {
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 12px;
            padding-top: 18px;
            margin-top: 20px;
            border-top: 1px solid var(--border);
        }

        .nd-scanner-count {
            color: var(--muted);
            font-size: 14px;
        }

        .nd-scanner-help {
            color: var(--muted);
            font-size: 12px;
            line-height: 1.6;
        }

        .nd-scanner-dialog button:focus-visible,
        .nd-scanner-dialog input:focus-visible,
        .nd-scanner-dialog select:focus-visible {
            outline: 3px solid var(--primary);
            outline-offset: 3px;
        }

        @media (max-width: 700px) {
            .nd-scanner-dialog {
                padding: 16px;
            }

            .nd-scanner-editor {
                grid-template-columns: 1fr;
            }

            .nd-scanner-header {
                align-items: flex-start;
            }

            .nd-scanner-actions .nd-scanner-button {
                flex: 1 1 130px;
            }
        }
    `;

    document.head.appendChild(scannerStyles);

    // ---------------------------------
    // CREATE SCANNER DIALOG
    // ---------------------------------

    const scannerDialog = document.createElement("dialog");

    scannerDialog.id = "ndDocumentScannerDialog";
    scannerDialog.className = "nd-scanner-dialog";

    scannerDialog.innerHTML = `
        <div class="nd-scanner-header">
            <h2 id="ndScannerHeading">📄 ND Document Scanner</h2>
            <button type="button" class="nd-scanner-close" id="ndScannerClose">
                Close ✕
            </button>
        </div>

        <p class="nd-scanner-intro">
            Scan documents with your camera or upload existing document photos.
            Crop, rotate, adjust and combine pages into one PDF.
        </p>

        <div class="nd-scanner-tabs" role="tablist" aria-label="Scanner options">
            <button type="button" class="nd-scanner-tab active" id="ndCameraTab" aria-selected="true">
                📷 Camera Scan
            </button>

            <button type="button" class="nd-scanner-tab" id="ndUploadTab" aria-selected="false">
                📁 Upload Images
            </button>
        </div>

        <section class="nd-scanner-panel" id="ndCameraPanel">

            <div class="nd-scanner-camera">
                <video id="ndScannerVideo" autoplay playsinline muted></video>
            </div>

            <div class="nd-scanner-actions">
                <button type="button" class="nd-scanner-button primary" id="ndStartCamera">
                    Start Camera
                </button>

                <button type="button" class="nd-scanner-button" id="ndCapturePage" disabled>
                    Capture Page
                </button>

                <button type="button" class="nd-scanner-button" id="ndStopCamera" disabled>
                    Stop Camera
                </button>
            </div>

            <p class="nd-scanner-help">
                Camera access requires permission. On phones, use HTTPS or localhost.
                For best results, place the document on a flat, well-lit surface.
            </p>
        </section>

        <section class="nd-scanner-panel" id="ndUploadPanel" hidden>

            <label for="ndScannerFiles">
                **Select one or more document images**
            </label>

            <input
                type="file"
                id="ndScannerFiles"
                class="nd-scanner-upload"
                accept="image/*"
                multiple>

            <p class="nd-scanner-help">
                JPG, PNG and other browser-supported image formats can be selected.
            </p>
        </section>

        <div class="nd-scanner-status" id="ndScannerStatus" role="status" aria-live="polite">
            Start the camera or upload document images to begin.
        </div>

        <section id="ndScannerEditor" hidden>

            <h3>✂️ Edit Document Page</h3>

            <div class="nd-scanner-editor">

                <div class="nd-scanner-image-area">
                    <img id="ndScannerEditImage" alt="Document image being cropped">
                </div>

                <div class="nd-scanner-controls">

                    <h3>Adjust Page</h3>

                    <label for="ndScannerFilter">Scan Filter</label>

                    <select id="ndScannerFilter">
                        <option value="original">Original</option>
                        <option value="grayscale">Grayscale</option>
                        <option value="bw">Black & White</option>
                    </select>

                    <button type="button" class="nd-scanner-button" id="ndRotateLeft">
                        ↶ Rotate Left
                    </button>

                    <button type="button" class="nd-scanner-button" id="ndRotateRight">
                        ↷ Rotate Right
                    </button>

                    <button type="button" class="nd-scanner-button primary" id="ndAddPage">
                        Add Page to Document
                    </button>

                    <button type="button" class="nd-scanner-button" id="ndCancelEdit">
                        Cancel Edit
                    </button>

                    <p class="nd-scanner-help">
                        Drag the crop area to select the document portion.
                        The selected area will be used in the PDF.
                    </p>

                </div>
            </div>
        </section>

        <section>
            <h3 style="margin-top:22px;">📚 Document Pages</h3>

            <div class="nd-scanner-count" id="ndPageCount">
                0 pages added
            </div>

            <div class="nd-scanner-page-list" id="ndScannerPageList">
                <div class="nd-scanner-empty">
                    No pages added yet.
                </div>
            </div>
        </section>

        <div class="nd-scanner-footer">

            <span class="nd-scanner-count" id="ndPDFStatus">
                Your document is ready when you add pages.
            </span>

            <button type="button" class="nd-scanner-button primary" id="ndDownloadPDF" disabled>
                ⬇ Download PDF
            </button>

        </div>
    `;

    document.body.appendChild(scannerDialog);

    // ---------------------------------
    // SCANNER ELEMENTS
    // ---------------------------------

    const scannerClose = scannerDialog.querySelector("#ndScannerClose");

    const cameraTab = scannerDialog.querySelector("#ndCameraTab");
    const uploadTab = scannerDialog.querySelector("#ndUploadTab");

    const cameraPanel = scannerDialog.querySelector("#ndCameraPanel");
    const uploadPanel = scannerDialog.querySelector("#ndUploadPanel");

    const video = scannerDialog.querySelector("#ndScannerVideo");

    const startCameraButton = scannerDialog.querySelector("#ndStartCamera");
    const captureButton = scannerDialog.querySelector("#ndCapturePage");
    const stopCameraButton = scannerDialog.querySelector("#ndStopCamera");

    const filesInput = scannerDialog.querySelector("#ndScannerFiles");

    const status = scannerDialog.querySelector("#ndScannerStatus");

    const editor = scannerDialog.querySelector("#ndScannerEditor");
    const editImage = scannerDialog.querySelector("#ndScannerEditImage");

    const filterSelect = scannerDialog.querySelector("#ndScannerFilter");

    const rotateLeftButton = scannerDialog.querySelector("#ndRotateLeft");
    const rotateRightButton = scannerDialog.querySelector("#ndRotateRight");

    const addPageButton = scannerDialog.querySelector("#ndAddPage");
    const cancelEditButton = scannerDialog.querySelector("#ndCancelEdit");

    const pageList = scannerDialog.querySelector("#ndScannerPageList");
    const pageCount = scannerDialog.querySelector("#ndPageCount");

    const downloadPDFButton = scannerDialog.querySelector("#ndDownloadPDF");
    const pdfStatus = scannerDialog.querySelector("#ndPDFStatus");

    let cameraStream = null;
    let cropper = null;

    let pages = [];
    let pendingImageURL = null;

    let currentPageSource = null;

    // ---------------------------------
    // OPEN / CLOSE
    // ---------------------------------

    cardLink.addEventListener("click", function (event) {
        event.preventDefault();

        scannerDialog.showModal();

        status.textContent =
            "Choose Camera Scan or Upload Images to begin.";
    });

    scannerClose.addEventListener("click", function () {
        closeDocumentScanner();
    });

    scannerDialog.addEventListener("cancel", function () {
        stopDocumentCamera();
    });

    scannerDialog.addEventListener("close", function () {
        stopDocumentCamera();
        destroyCropper();
    });

    async function closeDocumentScanner() {
        await stopDocumentCamera();
        destroyCropper();
        scannerDialog.close();
    }

    // ---------------------------------
    // CAMERA / UPLOAD TABS
    // ---------------------------------

    function setScannerTab(tab) {
        const isCamera = tab === "camera";

        cameraPanel.hidden = !isCamera;
        uploadPanel.hidden = isCamera;

        cameraTab.classList.toggle("active", isCamera);
        uploadTab.classList.toggle("active", !isCamera);

        cameraTab.setAttribute("aria-selected", String(isCamera));
        uploadTab.setAttribute("aria-selected", String(!isCamera));

        if (!isCamera) {
            stopDocumentCamera();
        }
    }

    cameraTab.addEventListener("click", function () {
        setScannerTab("camera");
    });

    uploadTab.addEventListener("click", function () {
        setScannerTab("upload");
    });

    // ---------------------------------
    // CAMERA
    // ---------------------------------

    async function startDocumentCamera() {

        if (!navigator.mediaDevices ||
            !navigator.mediaDevices.getUserMedia) {

            status.textContent =
                "Camera is not available. Use HTTPS or upload images instead.";

            return;
        }

        try {
            status.textContent = "Requesting camera permission...";

            cameraStream = await navigator.mediaDevices.getUserMedia({
                video: {
                    facingMode: {
                        ideal: "environment"
                    }
                },
                audio: false
            });

            video.srcObject = cameraStream;

            await video.play();

            captureButton.disabled = false;
            stopCameraButton.disabled = false;
            startCameraButton.disabled = true;

            status.textContent =
                "Camera is ready. Place your document in view and capture it.";

        } catch (error) {

            cameraStream = null;

            status.textContent =
                "Could not access the camera. Check browser permissions or upload an image.";

            console.error("Document camera error:", error);
        }
    }

    async function stopDocumentCamera() {

        if (cameraStream) {
            cameraStream.getTracks().forEach(function (track) {
                track.stop();
            });

            cameraStream = null;
        }

        video.srcObject = null;

        captureButton.disabled = true;
        stopCameraButton.disabled = true;
        startCameraButton.disabled = false;
    }

    startCameraButton.addEventListener("click", startDocumentCamera);

    stopCameraButton.addEventListener("click", async function () {
        await stopDocumentCamera();

        status.textContent = "Camera stopped.";
    });

    captureButton.addEventListener("click", function () {

        if (!video.videoWidth || !video.videoHeight) {
            status.textContent = "Camera image is not ready yet.";
            return;
        }

        const canvas = document.createElement("canvas");

        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;

        const context = canvas.getContext("2d");

        context.drawImage(
            video,
            0,
            0,
            canvas.width,
            canvas.height
        );

        const imageURL = canvas.toDataURL("image/jpeg", 0.95);

        openImageForEditing(imageURL);

        status.textContent =
            "Camera capture complete. Adjust the crop area and add the page.";
    });

    // ---------------------------------
    // IMAGE UPLOAD
    // ---------------------------------

    filesInput.addEventListener("change", async function () {

        const selectedFiles = Array.from(filesInput.files || []);

        if (!selectedFiles.length) {
            return;
        }

        const validFiles = selectedFiles.filter(function (file) {
            return file.type.startsWith("image/");
        });

        if (!validFiles.length) {
            status.textContent = "Please select supported image files.";
            filesInput.value = "";
            return;
        }

        for (const file of validFiles) {

            try {
                const imageURL = await readImageFile(file);

                openImageForEditing(imageURL);

                status.textContent =
                    "Editing " + file.name +
                    ". Crop and adjust it, then add it to your document.";

                break;

            } catch (error) {

                status.textContent =
                    "Could not read the selected image.";

                console.error(error);
            }
        }

        if (validFiles.length > 1) {
            status.textContent +=
                " Select the next image after adding this page.";
        }

        filesInput.value = "";
    });

    function readImageFile(file) {

        return new Promise(function (resolve, reject) {

            const reader = new FileReader();

            reader.onload = function () {
                resolve(reader.result);
            };

            reader.onerror = function () {
                reject(new Error("Could not read image."));
            };

            reader.readAsDataURL(file);
        });
    }

    // ---------------------------------
    // IMAGE EDITOR AND CROPPER
    // ---------------------------------

    async function openImageForEditing(imageURL) {

        try {

            await loadScript(
                "https://cdnjs.cloudflare.com/ajax/libs/cropperjs/1.6.2/cropper.min.js",
                "Cropper"
            );

        } catch (error) {

            status.textContent =
                "Image editor could not load. Check your internet connection.";

            console.error(error);
            return;
        }

        destroyCropper();

        if (pendingImageURL && pendingImageURL.startsWith("blob:")) {
            URL.revokeObjectURL(pendingImageURL);
        }

        pendingImageURL = imageURL;

        editor.hidden = false;

        editImage.onload = function () {

            if (cropper) {
                cropper.destroy();
            }

            cropper = new Cropper(editImage, {
                viewMode: 1,
                dragMode: "crop",
                autoCropArea: 0.9,
                responsive: true,
                background: false,
                movable: true,
                zoomable: true,
                rotatable: true,
                scalable: false,
                guides: true,
                center: true,
                highlight: true,
                cropBoxMovable: true,
                cropBoxResizable: true,
                toggleDragModeOnDblclick: false
            });
        };

        editImage.src = imageURL;
    }

    function destroyCropper() {

        if (cropper) {
            cropper.destroy();
            cropper = null;
        }
    }

    rotateLeftButton.addEventListener("click", function () {

        if (cropper) {
            cropper.rotate(-90);
        }
    });

    rotateRightButton.addEventListener("click", function () {

        if (cropper) {
            cropper.rotate(90);
        }
    });

    filterSelect.addEventListener("change", function () {
        // Filter is applied when the cropped page is saved.
    });

    // ---------------------------------
    // APPLY FILTERS
    // ---------------------------------

    function applyDocumentFilter(canvas, filter) {

        if (filter === "original") {
            return canvas;
        }

        const context = canvas.getContext("2d");

        const imageData = context.getImageData(
            0,
            0,
            canvas.width,
            canvas.height
        );

        const data = imageData.data;

        for (let i = 0; i < data.length; i += 4) {

            const red = data[i];
            const green = data[i + 1];
            const blue = data[i + 2];

            const gray = Math.round(
                0.299 * red +
                0.587 * green +
                0.114 * blue
            );

            if (filter === "grayscale") {

                data[i] = gray;
                data[i + 1] = gray;
                data[i + 2] = gray;

            } else if (filter === "bw") {

                const threshold = gray > 165 ? 255 : 0;

                data[i] = threshold;
                data[i + 1] = threshold;
                data[i + 2] = threshold;
            }
        }

        context.putImageData(imageData, 0, 0);

        return canvas;
    }

    // ---------------------------------
    // ADD DOCUMENT PAGE
    // ---------------------------------

    addPageButton.addEventListener("click", function () {

        if (!cropper) {
            status.textContent =
                "Please upload or capture an image first.";
            return;
        }

        try {

            const croppedCanvas = cropper.getCroppedCanvas({
                maxWidth: 2400,
                maxHeight: 3200,
                imageSmoothingEnabled: true,
                imageSmoothingQuality: "high"
            });

            if (!croppedCanvas) {
                throw new Error("Could not crop image.");
            }

            const filter = filterSelect.value;

            applyDocumentFilter(croppedCanvas, filter);

            const imageData = croppedCanvas.toDataURL(
                "image/jpeg",
                0.92
            );

            pages.push({
                id: Date.now() + Math.random(),
                image: imageData,
                width: croppedCanvas.width,
                height: croppedCanvas.height
            });

            renderDocumentPages();

            destroyCropper();

            editor.hidden = true;
            editImage.removeAttribute("src");

            status.textContent =
                "Page added successfully. You can scan or upload another page.";

            pdfStatus.textContent =
                "Your document has " + pages.length + " page(s).";

        } catch (error) {

            status.textContent =
                "Could not add this page. Try another image.";

            console.error("Document page error:", error);
        }
    });

    cancelEditButton.addEventListener("click", function () {

        destroyCropper();

        editor.hidden = true;
        editImage.removeAttribute("src");

        status.textContent =
            "Image editing cancelled.";
    });

    // ---------------------------------
    // PAGE LIST
    // ---------------------------------

    function renderDocumentPages() {

        pageList.innerHTML = "";

        pageCount.textContent =
            pages.length + (pages.length === 1 ? " page added" : " pages added");

        downloadPDFButton.disabled = pages.length === 0;

        if (!pages.length) {

            const emptyMessage = document.createElement("div");

            emptyMessage.className = "nd-scanner-empty";
            emptyMessage.textContent = "No pages added yet.";

            pageList.appendChild(emptyMessage);

            return;
        }

        pages.forEach(function (page, index) {

            const card = document.createElement("div");

            card.className = "nd-scanner-page";

            const image = document.createElement("img");

            image.src = page.image;
            image.alt = "Document page " + (index + 1);
            image.width = page.width;
            image.height = page.height;

            const label = document.createElement("span");

            label.textContent = "Page " + (index + 1);

            const removeButton = document.createElement("button");

            removeButton.type = "button";
            removeButton.textContent = "Remove Page";
            removeButton.setAttribute(
                "aria-label",
                "Remove page " + (index + 1)
            );

            removeButton.addEventListener("click", function () {

                pages = pages.filter(function (item) {
                    return item.id !== page.id;
                });

                renderDocumentPages();

                pdfStatus.textContent =
                    "Page removed. " + pages.length + " page(s) remain.";
            });

            card.appendChild(image);
            card.appendChild(label);
            card.appendChild(removeButton);

            pageList.appendChild(card);
        });
    }

    // ---------------------------------
    // EXPORT PDF
    // ---------------------------------

    downloadPDFButton.addEventListener("click", async function () {

        if (!pages.length) {
            pdfStatus.textContent =
                "Add at least one page before creating a PDF.";
            return;
        }

        downloadPDFButton.disabled = true;

        pdfStatus.textContent =
            "Preparing your PDF document...";

        try {

            await loadScript(
                "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
                "jspdf"
            );

            const jsPDF = window.jspdf.jsPDF;

            const pdf = new jsPDF({
                orientation: "portrait",
                unit: "mm",
                format: "a4",
                compress: true
            });

            for (let i = 0; i < pages.length; i++) {

                const page = pages[i];

                if (i > 0) {
                    pdf.addPage("a4", "portrait");
                }

                const pageWidth = 210;
                const pageHeight = 297;
                const margin = 8;

                const availableWidth = pageWidth - margin * 2;
                const availableHeight = pageHeight - margin * 2;

                const ratio = Math.min(
                    availableWidth / page.width,
                    availableHeight / page.height
                );

                const imageWidth = page.width * ratio;
                const imageHeight = page.height * ratio;

                const x = (pageWidth - imageWidth) / 2;
                const y = (pageHeight - imageHeight) / 2;

                pdf.addImage(
                    page.image,
                    "JPEG",
                    x,
                    y,
                    imageWidth,
                    imageHeight,
                    undefined,
                    "FAST"
                );
            }

            pdf.save("ND-TOOLS-Scanned-Document.pdf");

            pdfStatus.textContent =
                "PDF created successfully! " +
                pages.length + " page(s) exported.";

        } catch (error) {

            pdfStatus.textContent =
                "Could not create PDF. Check your internet connection and try again.";

            console.error("PDF export error:", error);

        } finally {

            downloadPDFButton.disabled = pages.length === 0;
        }
    });

    // ---------------------------------
    // INITIAL STATE
    // ---------------------------------

    renderDocumentPages();

    console.log("ND Document Scanner is ready!");

})();


// =====================================
// READY
// =====================================

console.log("ND TOOLS is ready!");
// =====================================
// MAKE THE ENTIRE TOOL CARD CLICKABLE
// =====================================

(function enableWholeToolCards() {

    function prepareToolCards() {
        document.querySelectorAll(".tool-card").forEach(function (card) {
            card.setAttribute("tabindex", "0");
            card.setAttribute("aria-keyshortcuts", "Enter Space");
        });
    }

    prepareToolCards();

    document.addEventListener("click", function (event) {

        const card = event.target.closest(".tool-card");

        if (!card) {
            return;
        }

        // Let links, buttons, form fields and other controls
        // keep their own normal behavior.
        if (event.target.closest(
            "a, button, input, textarea, select, label"
        )) {
            return;
        }

        const cardLink = card.querySelector(".tool-link");

        if (cardLink && !cardLink.hasAttribute("aria-disabled")) {
            cardLink.click();
        }
    });

    document.addEventListener("keydown", function (event) {

        const card = event.target.closest(".tool-card");

        if (!card || event.target !== card) {
            return;
        }

        if (event.key !== "Enter" && event.key !== " ") {
            return;
        }

        event.preventDefault();

        const cardLink = card.querySelector(".tool-link");

        if (cardLink && !cardLink.hasAttribute("aria-disabled")) {
            cardLink.click();
        }
    });

})();
// =====================================
// ACCESSIBILITY IMPROVEMENTS
// Keyboard Navigation + Visible Focus
// =====================================

document.querySelectorAll(".tool-card").forEach(function (card) {
    const link = card.querySelector(".tool-link");

    if (!link) return;

    card.setAttribute("tabindex", "0");
    card.setAttribute("role", "group");

    card.addEventListener("keydown", function (event) {
        if (
            event.target !== card ||
            (event.key !== "Enter" && event.key !== " ")
        ) {
            return;
        }

        event.preventDefault();
        link.click();
    });
});

const accessibilityStyle = document.createElement("style");

accessibilityStyle.textContent = `
    :focus-visible {
        outline: 3px solid #38bdf8 !important;
        outline-offset: 4px !important;
    }

    .tool-card:focus-visible {
        outline: 3px solid #38bdf8 !important;
        outline-offset: 5px !important;
    }

    .tool-link:focus-visible,
    button:focus-visible,
    input:focus-visible,
    textarea:focus-visible,
    select:focus-visible {
        outline: 3px solid #38bdf8 !important;
        outline-offset: 4px !important;
    }
`;

document.head.appendChild(accessibilityStyle);


// =====================================
// COMING SOON MODAL FOR UNFINISHED TOOLS
// =====================================
(function initComingSoonModal() {
    const dialog = document.getElementById("comingSoonDialog");
    const featureLabel = document.getElementById("comingSoonFeature");
    const closeButton = document.getElementById("closeComingSoon");
    if (!dialog || !featureLabel || !closeButton) return;

    document.addEventListener("click", function (event) {
        const link = event.target.closest("a.coming-soon-link");
        if (!link) return;
        event.preventDefault();
        featureLabel.textContent = link.dataset.feature || "This feature";
        if (typeof dialog.showModal === "function") dialog.showModal();
        else dialog.setAttribute("open", "");
    });

    closeButton.addEventListener("click", function () {
        if (typeof dialog.close === "function") dialog.close();
        else dialog.removeAttribute("open");
    });

    dialog.addEventListener("click", function (event) {
        if (event.target === dialog) dialog.close();
    });
})();
