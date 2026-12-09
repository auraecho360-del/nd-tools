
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

        if (heading && heading.id) {
            dialog.setAttribute("aria-labelledby", heading.id);
        }

        const description = dialog.querySelector(
            ".wc-description, .qr-description, .calc-help"
        );

        if (description) {
            if (!description.id) {
                description.id = item.description;
            }

            dialog.setAttribute(
                "aria-describedby",
                description.id
            );
        }

        dialog.setAttribute("aria-modal", "true");
    });

    // -----------------------------------------
    // 3. QR TABS AND TAB PANELS
    // -----------------------------------------

    const generatorTab = document.getElementById("generatorTab");
    const scannerTab = document.getElementById("scannerTab");

    const generatorPanel = document.getElementById("generatorPanel");
    const scannerPanel = document.getElementById("scannerPanel");

    if (
        generatorTab &&
        scannerTab &&
        generatorPanel &&
        scannerPanel
    ) {
        generatorTab.setAttribute("aria-controls", "generatorPanel");
        scannerTab.setAttribute("aria-controls", "scannerPanel");

        generatorPanel.setAttribute("role", "tabpanel");
        scannerPanel.setAttribute("role", "tabpanel");

        generatorPanel.setAttribute(
            "aria-labelledby",
            "generatorTab"
        );

        scannerPanel.setAttribute(
            "aria-labelledby",
            "scannerTab"
        );

        generatorTab.setAttribute("tabindex", "0");
        scannerTab.setAttribute("tabindex", "-1");

        function updateTabAccessibility() {
            const generatorActive =
                generatorTab.getAttribute("aria-selected") === "true";

            generatorTab.setAttribute(
                "tabindex",
                generatorActive ? "0" : "-1"
            );

            scannerTab.setAttribute(
                "tabindex",
                generatorActive ? "-1" : "0"
            );
        }

        generatorTab.addEventListener("click", updateTabAccessibility);
        scannerTab.addEventListener("click", updateTabAccessibility);

        [generatorTab, scannerTab].forEach(function (tab) {
            tab.addEventListener("keydown", function (event) {
                if (
                    event.key !== "ArrowLeft" &&
                    event.key !== "ArrowRight" &&
                    event.key !== "Home" &&
                    event.key !== "End"
                ) {
                    return;
                }

                event.preventDefault();

                let targetTab;

                if (event.key === "Home" || event.key === "ArrowLeft") {
                    targetTab = generatorTab;
                } else {
                    targetTab = scannerTab;
                }

                targetTab.click();
                targetTab.focus();
            });
        });

        updateTabAccessibility();
    }

    // -----------------------------------------
    // 4. LIVE STATUS ANNOUNCEMENTS
    // -----------------------------------------

    [
        "generatorStatus",
        "scannerStatus",
        "noResults"
    ].forEach(function (id) {
        const status = document.getElementById(id);

        if (!status) return;

        status.setAttribute("role", "status");
        status.setAttribute("aria-live", "polite");
        status.setAttribute("aria-atomic", "true");
    });

    // -----------------------------------------
    // 5. WORD COUNTER ANNOUNCEMENTS
    // -----------------------------------------

    const wordCount = document.getElementById("wcWords");

    if (wordCount) {
        wordCount.setAttribute("aria-live", "polite");
        wordCount.setAttribute("aria-atomic", "true");
        wordCount.setAttribute("aria-label", "Word count");
    }

    // -----------------------------------------
    // 6. DYNAMIC DOCUMENT SCANNER DIALOG
    // -----------------------------------------

    function improveScannerDialog() {
        const dialog = document.querySelector(".nd-scanner-dialog");

        if (!dialog) return;

        const heading = dialog.querySelector("h2");

        if (heading) {
            if (!heading.id) {
                heading.id = "nd-scanner-heading";
            }

            dialog.setAttribute("aria-labelledby", heading.id);
        }

        const intro = dialog.querySelector(".nd-scanner-intro");

        if (intro) {
            if (!intro.id) {
                intro.id = "nd-scanner-description";
            }

            dialog.setAttribute("aria-describedby", intro.id);
        }

        dialog.setAttribute("aria-modal", "true");

        dialog.querySelectorAll(
            ".nd-scanner-tab"
        ).forEach(function (tab) {
            if (!tab.hasAttribute("role")) {
                tab.setAttribute("role", "tab");
            }
        });

        dialog.querySelectorAll(
            ".nd-scanner-status, [data-scanner-status]"
        ).forEach(function (status) {
            status.setAttribute("role", "status");
            status.setAttribute("aria-live", "polite");
            status.setAttribute("aria-atomic", "true");
        });
    }

    improveScannerDialog();

    // Watch for dynamically created scanner elements.
    const scannerObserver = new MutationObserver(function () {
        improveScannerDialog();
        improveToolCards();
    });

    scannerObserver.observe(document.body, {
        childList: true,
        subtree: true
    });

});
