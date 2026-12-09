
/* =========================================
   ND TOOLS
   PHASE 2 - STEP 08
   ACTION 05 - MOBILE ACCESSIBILITY
========================================= */

(function () {
    "use strict";

    const mobileAccessibilityStyles = document.createElement("style");

    mobileAccessibilityStyles.id = "nd-mobile-accessibility";

    mobileAccessibilityStyles.textContent = `

        /* ---------------------------------
           1. RESPONSIVE VIEWPORT
        --------------------------------- */

        *,
        *::before,
        *::after {
            box-sizing: border-box;
        }

        img,
        video,
        canvas,
        iframe {
            max-width: 100%;
        }


        /* ---------------------------------
           2. TOUCH-FRIENDLY CONTROLS
        --------------------------------- */

        button,
        input,
        select,
        textarea {
            font: inherit;
        }

        button,
        a,
        input,
        select,
        textarea {
            touch-action: manipulation;
        }

        button,
        .tool-link {
            min-height: 44px;
        }

        button:focus-visible,
        a:focus-visible,
        input:focus-visible,
        select:focus-visible,
        textarea:focus-visible {
            outline: 3px solid #38bdf8 !important;
            outline-offset: 4px !important;
        }


        /* ---------------------------------
           3. DIALOG RESPONSIVENESS
        --------------------------------- */

        dialog {
            max-width: min(94vw, 760px);
            max-height: 88vh;
            max-height: 88dvh;
            overflow-x: hidden;
            overflow-y: auto;
            overscroll-behavior: contain;
        }

        dialog img,
        dialog video,
        dialog canvas {
            max-width: 100%;
            height: auto;
        }


        /* ---------------------------------
           4. MOBILE SCREEN
        --------------------------------- */

        @media (max-width: 768px) {

            html {
                scroll-padding-top: 20px;
            }

            body {
                overflow-x: hidden;
            }

            .container {
                max-width: 100%;
            }

            .tool-card,
            .donate-card {
                min-width: 0;
                overflow-wrap: anywhere;
            }

            .tool-link {
                display: inline-flex;
                align-items: center;
                justify-content: center;
            }

            dialog {
                width: 94%;
                max-width: 94%;
                max-height: 88vh;
                max-height: 88dvh;
                margin: auto;
                padding: 16px;
            }

            dialog button {
                min-height: 44px;
            }

            input,
            textarea,
            select {
                max-width: 100%;
                font-size: 16px;
            }

            .qr-tabs,
            .nd-scanner-tabs {
                max-width: 100%;
                overflow-x: auto;
                -webkit-overflow-scrolling: touch;
            }

            .qr-panel,
            .nd-scanner-panel {
                min-width: 0;
                overflow-wrap: anywhere;
            }
        }


        /* ---------------------------------
           5. SMALL MOBILE SCREEN
        --------------------------------- */

        @media (max-width: 480px) {

            dialog {
                width: 96%;
                max-width: 96%;
                padding: 13px;
            }

            button {
                max-width: 100%;
            }

            .tool-card {
                overflow-wrap: break-word;
            }
        }


        /* ---------------------------------
           6. REDUCED MOTION SUPPORT
        --------------------------------- */

        @media (prefers-reduced-motion: reduce) {

            *,
            *::before,
            *::after {
                scroll-behavior: auto !important;
                animation-duration: 0.01ms !important;
                animation-iteration-count: 1 !important;
                transition-duration: 0.01ms !important;
            }
        }

    `;

    if (!document.getElementById("nd-mobile-accessibility")) {
        document.head.appendChild(mobileAccessibilityStyles);
    }

})();
