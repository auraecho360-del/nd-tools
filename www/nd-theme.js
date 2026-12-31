/* =========================================================
   ND TOOLS — Shared theme toggle for subpages
   Mirrors the homepage behaviour (script.js):
   - restores saved theme from localStorage ("nd-tools-theme")
   - toggles body.light-mode and persists the choice
   ========================================================= */
(function () {
    "use strict";

    var STORAGE_KEY = "nd-tools-theme";

    function getSavedTheme() {
        try {
            return window.localStorage.getItem(STORAGE_KEY);
        } catch (error) {
            return null;
        }
    }

    function saveTheme(value) {
        try {
            window.localStorage.setItem(STORAGE_KEY, value);
        } catch (error) {
            /* Storage unavailable (private browsing) — theme still applies for this view. */
        }
    }

    function updateButton(button) {
        var isLight = document.body.classList.contains("light-mode");
        button.textContent = isLight ? "🌙 Dark Mode" : "☀ Light Mode";
        button.setAttribute("aria-pressed", String(isLight));
    }

    function init() {
        if (getSavedTheme() === "light") {
            document.body.classList.add("light-mode");
        }
        document.documentElement.style.colorScheme = document.body.classList.contains("light-mode") ? "light" : "dark";

        var buttons = document.querySelectorAll(".nd-theme-toggle, .theme-toggle[data-nd-theme]");
        buttons.forEach(function (button) {
            updateButton(button);
            button.addEventListener("click", function () {
                document.body.classList.toggle("light-mode");
                var isLight = document.body.classList.contains("light-mode");
                document.documentElement.style.colorScheme = isLight ? "light" : "dark";
                saveTheme(isLight ? "light" : "dark");
                buttons.forEach(updateButton);
            });
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
