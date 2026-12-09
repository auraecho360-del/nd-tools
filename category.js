
document.addEventListener("DOMContentLoaded", function () {
    const categoryCards = document.querySelectorAll(".category-card");

    const categoryTools = {
        "AI Tools": {
            status: "Coming Soon",
            description: "AI-powered tools are being planned for ND TOOLS."
        },
        "Image Tools": {
            status: "Available",
            description: "10 image editing and optimization tools are available."
        },
        "Text Tools": {
            status: "Available",
            description: "Word Counter is available."
        },
        "Productivity": {
            status: "Available",
            description: "Calculator is available."
        },
        "Other Tools": {
            status: "Available",
            description: "QR Generator and Scanner are available."
        }
    };

    const dialog = document.createElement("dialog");
    dialog.className = "nd-category-dialog";
    dialog.setAttribute("aria-labelledby", "ndCategoryTitle");

    dialog.innerHTML = `
        <div class="nd-category-header">
            <h2 id="ndCategoryTitle">Category</h2>
            <button type="button" class="nd-category-close"
                aria-label="Close category">✕</button>
        </div>
        <p class="nd-category-description"></p>
        <div class="nd-category-content"></div>
    `;

    document.body.appendChild(dialog);

    const style = document.createElement("style");
    style.textContent = `
        .nd-category-dialog {
            width: min(480px, calc(100% - 28px));
            max-height: 85vh;
            overflow-y: auto;
            margin: auto;
            padding: 25px;
            color: var(--text);
            background: var(--card);
            border: 1px solid var(--border);
            border-radius: 18px;
            box-shadow: 0 20px 70px rgba(0,0,0,.45);
        }

        .nd-category-dialog::backdrop {
            background: rgba(0,0,0,.75);
            backdrop-filter: blur(5px);
        }

        .nd-category-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 15px;
            margin-bottom: 15px;
        }

        .nd-category-header h2 {
            margin: 0;
            color: var(--text);
        }

        .nd-category-close {
            min-width: 44px;
            min-height: 44px;
            color: var(--text);
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 9px;
            cursor: pointer;
        }

        .nd-category-description {
            color: var(--muted);
            line-height: 1.6;
        }

        .nd-category-content {
            display: grid;
            gap: 10px;
            margin-top: 18px;
        }

        .nd-category-tool {
            display: block;
            width: 100%;
            padding: 14px;
            color: var(--text);
            text-align: left;
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 10px;
            font: inherit;
            cursor: pointer;
        }

        .nd-category-tool:hover {
            border-color: var(--primary);
        }

        .nd-category-status {
            padding: 14px;
            color: var(--muted);
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 10px;
            line-height: 1.6;
        }

        .category-card[role="button"] {
            cursor: pointer;
        }

        .category-card[role="button"]:focus-visible {
            outline: 3px solid var(--primary);
            outline-offset: 4px;
        }
    `;

    document.head.appendChild(style);

    const title = dialog.querySelector("#ndCategoryTitle");
    const description = dialog.querySelector(".nd-category-description");
    const content = dialog.querySelector(".nd-category-content");

    function openTool(id) {
        const tool = document.getElementById(id);

        if (tool) {
            dialog.close();
            tool.click();
        }
    }

    function showCategory(name) {
        const category = categoryTools[name];

        if (!category) return;

        title.textContent = name;
        description.textContent = category.description;
        content.innerHTML = "";

        if (name === "Image Tools") {
            const message = document.createElement("div");
            message.className = "nd-category-status";
            message.textContent =
                "🖼️ Image Tools are available. Click the Image Tools category to open the image editor.";
            content.appendChild(message);
        } else if (name === "Text Tools") {
            addToolButton("📝 Word Counter", "openWordCounter");
        } else if (name === "Productivity") {
            addToolButton("🧮 Calculator", "openCalculator");
        } else if (name === "Other Tools") {
            addToolButton("▦ QR Generator & Scanner", "openQRTool");
        } else if (name === "PDF Tools") {
            const link = document.createElement("a");
            link.className = "nd-category-tool";
            link.href = "pdf-tools.html";
            link.textContent = "📁 Open PDF Tools →";
            content.appendChild(link);
            return;
        }

        if (category.status === "Coming Soon") {
            const message = document.createElement("div");
            message.className = "nd-category-status";
            message.textContent =
                "🚧 Coming Soon — We are working on this category.";
            content.appendChild(message);
        }
    }

    function addToolButton(label, targetId) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "nd-category-tool";
        button.textContent = label;

        button.addEventListener("click", function () {
            openTool(targetId);
        });

        content.appendChild(button);
    }

    categoryCards.forEach(function (card) {
        const heading = card.querySelector("h3");
        if (!heading) return;

        const name = heading.textContent.trim();

        card.setAttribute("role", "button");
        card.setAttribute("tabindex", "0");
        card.setAttribute("aria-haspopup", "dialog");

        card.addEventListener("click", function (event) {
            if (event.target.closest("a")) return;

            // Image Tools is handled by image-tools.js.
            if (name === "Image Tools") return;

            showCategory(name);
            dialog.showModal();
        });

        card.addEventListener("keydown", function (event) {
            if (event.target !== card) return;

            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                card.click();
            }
        });
    });

    dialog.querySelector(".nd-category-close")
        .addEventListener("click", function () {
            dialog.close();
        });

    dialog.addEventListener("click", function (event) {
        if (event.target === dialog) {
            dialog.close();
        }
    });

    console.log("ND TOOLS Category Actions loaded.");
});
