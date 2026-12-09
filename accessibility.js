
/* =========================================
   ND TOOLS
   PHASE 2 - STEP 08
   ACTION 03 + ACTION 04
   Accessibility Improvements
========================================= */

document.addEventListener("DOMContentLoaded", function () {

    // -----------------------------------------
    // 1. TOOL CARD ACCESSIBLE NAMES
    // -----------------------------------------

    function improveToolCards() {
        document.querySelectorAll(".tool-card").forEach(function (card) {
            const title = card.querySelector("h3");
            const description = card.querySelector("p");
            const link = card.querySelector(".tool-link");

            if (!title || !link) return;

            const toolName = title.textContent.trim();
            const toolDescription = description
                ? description.textContent.trim()
                : "";

            link.setAttribute(
                "aria-label",
                toolDescription
                    ? toolName + ". " + toolDescription + ". Open tool."
                    : "Open " + toolName
            );
        });
    }

    improveToolCards();


    // -----------------------------------------
    // 2. DIALOG LABELS AND DESCRIPTIONS
    // -----------------------------------------

    const dialogDescriptions = [
        {
            dialog: "wordCounterDialog",
            description: "word-counter-description"
        },
        {
            dialog: "qrDialog",
            description: "qr-tool-description"
        },
        {
            dialog: "calculatorDialog",
            description: "calculator-description"
        }
    ];

    dialogDescriptions.forEach(function (item) {
        const dialog = document.getElementById(item.dialog);

        if (!dialog) return;

        const heading = dialog.querySelector("h2");

        if (heading) {
            if (!heading.id) {
                heading.id = item.dialog + "-heading";
            }

            dialog.setAttribute("aria-labelledby", heading.id);
        }

        const description = dialog.querySelector(
            ".wc-description, .qr-description, .calc-help"
        );

        if (description) {
            if (!description.id) {
                description.id = item.description;
            }

            dialog.setAttribute("aria-describedby", description.id);
        }

        dialog.setAttribute("aria-modal", "true");
    });


    // -----------------------------------------
    // 3. SHARED ACCESSIBLE TAB SYSTEM
    // -----------------------------------------

    function setupAccessibleTabs(tabList, tabs, panels) {
        if (!tabList || !tabs.length || !panels.length) return;

        tabs.forEach(function (tab, index) {
            if (!tab || !panels[index]) return;

            if (!tab.id) {
                tab.id = "nd-accessible-tab-" + index;
            }

            if (!panels[index].id) {
                panels[index].id = "nd-accessible-panel-" + index;
            }

            tab.setAttribute("role", "tab");
            tab.setAttribute("aria-controls", panels[index].id);

            panels[index].setAttribute("role", "tabpanel");
            panels[index].setAttribute("aria-labelledby", tab.id);
            panels[index].setAttribute("tabindex", "0");

            if (tab.dataset.accessibilityReady === "true") {
                return;
            }

            tab.dataset.accessibilityReady = "true";

            tab.addEventListener("keydown", function (event) {
                const currentIndex = tabs.indexOf(tab);
                let nextIndex = currentIndex;

                if (event.key === "ArrowRight") {
                    nextIndex = (currentIndex + 1) % tabs.length;
                } else if (event.key === "ArrowLeft") {
                    nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
                } else if (event.key === "Home") {
                    nextIndex = 0;
                } else if (event.key === "End") {
                    nextIndex = tabs.length - 1;
                } else {
                    return;
                }

                event.preventDefault();

                tabs[nextIndex].click();
                tabs[nextIndex].focus();
            });
        });

        function updateTabState() {
            tabs.forEach(function (tab) {
                const selected =
                    tab.getAttribute("aria-selected") === "true";

                tab.setAttribute("tabindex", selected ? "0" : "-1");
            });
        }

        tabs.forEach(function (tab) {
            if (tab.dataset.accessibilityClickReady === "true") return;

            tab.dataset.accessibilityClickReady = "true";
            tab.addEventListener("click", updateTabState);
        });

        updateTabState();
    }


    // -----------------------------------------
    // 4. QR GENERATOR AND SCANNER TABS
    // -----------------------------------------

    function improveQRTabs() {
        const qrTabList = document.querySelector("#qrDialog .qr-tabs");

        const generatorTab = document.getElementById("generatorTab");
        const scannerTab = document.getElementById("scannerTab");

        const generatorPanel = document.getElementById("generatorPanel");
        const scannerPanel = document.getElementById("scannerPanel");

        if (
            qrTabList &&
            generatorTab &&
            scannerTab &&
            generatorPanel &&
            scannerPanel
        ) {
            setupAccessibleTabs(
                qrTabList,
                [generatorTab, scannerTab],
                [generatorPanel, scannerPanel]
            );
        }
    }

    improveQRTabs();


    // -----------------------------------------
    // 5. LIVE STATUS ANNOUNCEMENTS
    // -----------------------------------------

    [
        "generatorStatus",
        "scannerStatus",
        "noResults",
        "wcWords",
        "wcCharacters",
        "wcSentences",
        "wcParagraphs",
        "wcNoSpaces",
        "wcReadingTime"
    ].forEach(function (id) {
        const element = document.getElementById(id);

        if (!element) return;

        element.setAttribute("aria-live", "polite");
        element.setAttribute("aria-atomic", "true");
    });

    const wordStats = document.querySelector(".wc-stats");

    if (wordStats) {
        wordStats.setAttribute("role", "status");
        wordStats.setAttribute("aria-live", "polite");
        wordStats.setAttribute("aria-atomic", "true");
    }

    const calculatorDisplay = document.querySelector(".calc-display");

    if (calculatorDisplay) {
        calculatorDisplay.setAttribute("role", "status");
        calculatorDisplay.setAttribute("aria-live", "polite");
        calculatorDisplay.setAttribute("aria-atomic", "true");
    }


    // -----------------------------------------
    // 6. CALCULATOR BUTTON ACCESSIBLE NAMES
    // -----------------------------------------

    document.querySelectorAll(".calc-key").forEach(function (button) {
        const action = button.dataset.action;
        const value = button.dataset.value;

        if (action === "clear") {
            button.setAttribute("aria-label", "Clear calculator");
        } else if (action === "backspace") {
            button.setAttribute("aria-label", "Delete last character");
        } else if (action === "equals") {
            button.setAttribute("aria-label", "Calculate result");
        } else if (value === "/") {
            button.setAttribute("aria-label", "Divide");
        } else if (value === "*") {
            button.setAttribute("aria-label", "Multiply");
        } else if (value === "-") {
            button.setAttribute("aria-label", "Subtract");
        } else if (value === "+") {
            button.setAttribute("aria-label", "Add");
        } else if (value === "%") {
            button.setAttribute("aria-label", "Percent");
        } else if (value !== undefined) {
            button.setAttribute("aria-label", value);
        }
    });


    // -----------------------------------------
    // 7. DYNAMIC DOCUMENT SCANNER ACCESSIBILITY
    // -----------------------------------------

    function improveScannerDialog() {
        const dialog = document.getElementById("ndDocumentScannerDialog");

        if (!dialog) return;

        const heading = dialog.querySelector("#ndScannerHeading");
        const intro = dialog.querySelector(".nd-scanner-intro");

        if (heading) {
            if (!heading.id) {
                heading.id = "ndScannerHeading";
            }

            dialog.setAttribute("aria-labelledby", heading.id);
        }

        if (intro) {
            if (!intro.id) {
                intro.id = "ndScannerDescription";
            }

            dialog.setAttribute("aria-describedby", intro.id);
        }

        dialog.setAttribute("aria-modal", "true");

        const tabList = dialog.querySelector(".nd-scanner-tabs");

        const cameraTab = dialog.querySelector("#ndCameraTab");
        const uploadTab = dialog.querySelector("#ndUploadTab");

        const cameraPanel = dialog.querySelector("#ndCameraPanel");
        const uploadPanel = dialog.querySelector("#ndUploadPanel");

        if (
            tabList &&
            cameraTab &&
            uploadTab &&
            cameraPanel &&
            uploadPanel
        ) {
            setupAccessibleTabs(
                tabList,
                [cameraTab, uploadTab],
                [cameraPanel, uploadPanel]
            );
        }

        [
            "ndScannerStatus",
            "ndPageCount",
            "ndPDFStatus"
        ].forEach(function (id) {
            const element = dialog.querySelector("#" + id);

            if (!element) return;

            element.setAttribute("aria-live", "polite");
            element.setAttribute("aria-atomic", "true");

            if (id === "ndScannerStatus") {
                element.setAttribute("role", "status");
            }
        });
    }

    improveScannerDialog();


    // -----------------------------------------
    // 8. DIALOG FOCUS MANAGEMENT
    // -----------------------------------------

    let lastFocusedOutsideDialog = null;

    const dialogOpeners = new WeakMap();

    function getFocusableElements(dialog) {
        return Array.from(
            dialog.querySelectorAll(
                'a[href], button:not([disabled]), input:not([disabled]), ' +
                'select:not([disabled]), textarea:not([disabled]), ' +
                '[tabindex]:not([tabindex="-1"])'
            )
        ).filter(function (element) {
            return (
                !element.hidden &&
                element.getAttribute("aria-hidden") !== "true" &&
                element.getClientRects().length > 0
            );
        });
    }

    function setupDialogFocus(dialog) {
        if (!(dialog instanceof HTMLDialogElement)) return;

        if (dialog.dataset.focusManagementReady === "true") return;

        dialog.dataset.focusManagementReady = "true";

        dialog.addEventListener("keydown", function (event) {
            if (event.key !== "Tab" || !dialog.open) return;

            const focusable = getFocusableElements(dialog);

            if (focusable.length === 0) {
                event.preventDefault();
                dialog.focus();
                return;
            }

            const first = focusable[0];
            const last = focusable[focusable.length - 1];

            if (
                event.shiftKey &&
                (
                    document.activeElement === first ||
                    !dialog.contains(document.activeElement)
                )
            ) {
                event.preventDefault();
                last.focus();
            } else if (
                !event.shiftKey &&
                (
                    document.activeElement === last ||
                    !dialog.contains(document.activeElement)
                )
            ) {
                event.preventDefault();
                first.focus();
            }
        });

        dialog.addEventListener("close", function () {
            const opener = dialogOpeners.get(dialog);

            if (
                opener &&
                opener.isConnected &&
                !opener.disabled
            ) {
                opener.focus();
            }

            dialogOpeners.delete(dialog);
        });
    }

    function setupAllDialogs() {
        document.querySelectorAll("dialog").forEach(function (dialog) {
            setupDialogFocus(dialog);
        });
    }

    document.addEventListener("focusin", function (event) {
        const target = event.target;

        if (!(target instanceof HTMLElement)) return;

        const insideOpenDialog = target.closest("dialog[open]");

        if (!insideOpenDialog) {
            lastFocusedOutsideDialog = target;
        }
    });

    function rememberDialogOpener(dialog) {
        if (!dialog.open) return;

        if (!dialogOpeners.has(dialog)) {
            dialogOpeners.set(
                dialog,
                lastFocusedOutsideDialog
            );
        }

        const activeElement = document.activeElement;

        if (!dialog.contains(activeElement)) {
            const focusable = getFocusableElements(dialog);

            if (focusable.length > 0) {
                focusable[0].focus();
            } else {
                dialog.setAttribute("tabindex", "-1");
                dialog.focus();
            }
        }
    }

    function checkOpenDialogs() {
        setupAllDialogs();

        document.querySelectorAll("dialog[open]").forEach(function (dialog) {
            rememberDialogOpener(dialog);
        });
    }

    checkOpenDialogs();


    // -----------------------------------------
    // 9. WATCH FOR DYNAMIC CONTENT
    // -----------------------------------------

    const accessibilityObserver = new MutationObserver(function () {
        improveScannerDialog();
        improveQRTabs();
        improveToolCards();
        checkOpenDialogs();
    });

    accessibilityObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["open"]
    });

});
