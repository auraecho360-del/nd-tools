
/* =========================================
   ND TOOLS
   ACTION 03 - SCREEN READER IMPROVEMENTS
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
            description: "Word counter instructions"
        },
        {
            dialog: "qrDialog",
            description: "QR tool instructions"
        },
        {
            dialog: "calculatorDialog",
            description: "Calculator instructions"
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
    // 3. SHARED TAB KEYBOARD ACCESSIBILITY
    // -----------------------------------------

    function setupAccessibleTabs(tabList, tabs, panels) {
        if (!tabList || !tabs.length || !panels.length) return;

        tabs.forEach(function (tab, index) {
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
    // 8. WATCH FOR DYNAMICALLY CREATED CONTENT
    // -----------------------------------------

    const accessibilityObserver = new MutationObserver(function () {
        improveScannerDialog();
        improveToolCards();
    });

    accessibilityObserver.observe(document.body, {
        childList: true,
        subtree: true
    });

});
