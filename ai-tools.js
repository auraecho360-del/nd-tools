
(() => {
    "use strict";

    const API_URL =
        "https://nd-tools-ai-backend.auraecho360.workers.dev/api/ai";

    const tools = [
        { id: "writing", name: "AI Writing Assistant", icon: "✍️", description: "Create clear and original writing." },
        { id: "summarizer", name: "AI Text Summarizer", icon: "📝", description: "Summarize long text into key points." },
        { id: "grammar", name: "AI Grammar Checker", icon: "📚", description: "Check grammar, spelling and punctuation." },
        { id: "rewriter", name: "AI Text Rewriter", icon: "🔄", description: "Rewrite text while keeping its meaning." },
        { id: "translator", name: "AI Translator", icon: "🌍", description: "Translate text into another language." },
        { id: "chat", name: "AI Chat Assistant", icon: "💬", description: "Ask questions and get helpful answers." },
        { id: "study", name: "AI Study Helper", icon: "🎓", description: "Understand lessons and difficult topics." },
        { id: "email", name: "AI Email Writer", icon: "✉️", description: "Create clear and polite emails." },
        { id: "code", name: "AI Code Helper", icon: "💻", description: "Get help understanding programming code." },
        { id: "ideas", name: "AI Idea Generator", icon: "💡", description: "Generate creative and practical ideas." }
    ];

    const style = document.createElement("style");

    style.textContent = `
        .nd-ai-dialog {
            width: min(900px, calc(100% - 24px));
            max-height: 90vh;
            overflow-y: auto;
            margin: auto;
            padding: 25px;
            color: var(--text);
            background: var(--card);
            border: 1px solid var(--border);
            border-radius: 18px;
            box-shadow: 0 20px 70px rgba(0,0,0,.45);
        }

        .nd-ai-dialog::backdrop {
            background: rgba(0,0,0,.8);
            backdrop-filter: blur(5px);
        }

        .nd-ai-dialog h2,
        .nd-ai-dialog h3 {
            color: var(--text);
        }

        .nd-ai-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            margin-bottom: 20px;
        }

        .nd-ai-header h2 {
            margin: 0;
        }

        .nd-ai-close,
        .nd-ai-back {
            padding: 9px 14px;
            color: var(--text);
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 8px;
            cursor: pointer;
            font: inherit;
        }

        .nd-ai-intro {
            color: var(--muted);
            margin-bottom: 20px;
        }

        .nd-ai-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 13px;
        }

        .nd-ai-tool {
            padding: 17px;
            text-align: left;
            color: var(--text);
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 12px;
            cursor: pointer;
            font: inherit;
            transition: border-color .2s, transform .2s;
        }

        .nd-ai-tool:hover {
            border-color: var(--primary);
            transform: translateY(-2px);
        }

        .nd-ai-tool:focus-visible,
        .nd-ai-close:focus-visible,
        .nd-ai-back:focus-visible,
        .nd-ai-submit:focus-visible,
        .nd-ai-copy:focus-visible,
        .nd-ai-text:focus-visible,
        .nd-ai-instruction:focus-visible {
            outline: 3px solid var(--primary);
            outline-offset: 3px;
        }

        .nd-ai-tool-icon {
            display: block;
            margin-bottom: 9px;
            font-size: 27px;
        }

        .nd-ai-tool strong {
            display: block;
            margin-bottom: 6px;
        }

        .nd-ai-tool span:last-child {
            color: var(--muted);
            font-size: 13px;
        }

        .nd-ai-label {
            display: block;
            margin: 17px 0 8px;
            color: var(--text);
            font-weight: 600;
        }

        .nd-ai-text,
        .nd-ai-instruction {
            display: block;
            width: 100%;
            padding: 13px;
            color: var(--text);
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 10px;
            font: inherit;
        }

        .nd-ai-text {
            min-height: 180px;
            resize: vertical;
            line-height: 1.6;
        }

        .nd-ai-instruction {
            min-height: 48px;
        }

        .nd-ai-submit,
        .nd-ai-copy {
            margin-top: 16px;
            padding: 12px 19px;
            color: white;
            background: var(--primary);
            border: 0;
            border-radius: 9px;
            cursor: pointer;
            font: inherit;
        }

        .nd-ai-submit:disabled {
            opacity: .6;
            cursor: wait;
        }

        .nd-ai-result {
            margin-top: 22px;
            padding: 17px;
            color: var(--text);
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 12px;
        }

        .nd-ai-result[hidden] {
            display: none;
        }

        .nd-ai-answer {
            white-space: pre-wrap;
            overflow-wrap: anywhere;
            line-height: 1.7;
        }

        .nd-ai-status {
            margin-top: 13px;
            color: var(--muted);
            font-size: 14px;
            overflow-wrap: anywhere;
        }

        .nd-ai-status.error {
            color: #e05252;
        }

        @media (max-width: 600px) {
            .nd-ai-dialog {
                padding: 18px;
            }

            .nd-ai-grid {
                grid-template-columns: 1fr;
            }
        }

        @media (prefers-reduced-motion: reduce) {
            .nd-ai-dialog *,
            .nd-ai-dialog *::before,
            .nd-ai-dialog *::after {
                animation: none !important;
                transition: none !important;
            }
        }
    `;

    document.head.appendChild(style);

    const dialog = document.createElement("dialog");
    dialog.className = "nd-ai-dialog";
    dialog.setAttribute("aria-labelledby", "nd-ai-heading");

    dialog.innerHTML = `
        <div class="nd-ai-header">
            <h2 id="nd-ai-heading">🤖 ND TOOLS AI</h2>
            <button type="button" class="nd-ai-close">Close ✕</button>
        </div>

        <div class="nd-ai-home">
            <p class="nd-ai-intro">
                Choose one of our 10 AI-powered tools.
            </p>
            <div class="nd-ai-grid"></div>
        </div>

        <div class="nd-ai-editor" hidden>
            <button type="button" class="nd-ai-back">← All AI Tools</button>

            <h3 class="nd-ai-selected-title"></h3>
            <p class="nd-ai-intro nd-ai-selected-description"></p>

            <form class="nd-ai-form">
                <label class="nd-ai-label" for="nd-ai-text">
                    Enter your text or question
                </label>

                <textarea
                    id="nd-ai-text"
                    class="nd-ai-text"
                    maxlength="12000"
                    required
                    placeholder="Type or paste your text here..."></textarea>

                <label class="nd-ai-label" for="nd-ai-instruction">
                    Additional instruction (optional)
                </label>

                <input
                    id="nd-ai-instruction"
                    class="nd-ai-instruction"
                    maxlength="1000"
                    placeholder="Example: Translate into Sinhala">

                <button type="submit" class="nd-ai-submit">
                    ✨ Generate with AI
                </button>
            </form>

            <div class="nd-ai-status" role="status" aria-live="polite"></div>

            <section class="nd-ai-result" hidden>
                <h3>AI Result</h3>
                <div class="nd-ai-answer"></div>
                <button type="button" class="nd-ai-copy">Copy Result</button>
            </section>
        </div>
    `;

    document.body.appendChild(dialog);

    const home = dialog.querySelector(".nd-ai-home");
    const editor = dialog.querySelector(".nd-ai-editor");
    const grid = dialog.querySelector(".nd-ai-grid");
    const form = dialog.querySelector(".nd-ai-form");
    const textInput = dialog.querySelector(".nd-ai-text");
    const instructionInput = dialog.querySelector(".nd-ai-instruction");
    const submitButton = dialog.querySelector(".nd-ai-submit");
    const status = dialog.querySelector(".nd-ai-status");
    const resultBox = dialog.querySelector(".nd-ai-result");
    const answerBox = dialog.querySelector(".nd-ai-answer");

    let selectedTool = null;
    let lastAnswer = "";

    tools.forEach(tool => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "nd-ai-tool";

        const icon = document.createElement("span");
        icon.className = "nd-ai-tool-icon";
        icon.textContent = tool.icon;

        const name = document.createElement("strong");
        name.textContent = tool.name;

        const description = document.createElement("span");
        description.textContent = tool.description;

        button.append(icon, name, description);

        button.addEventListener("click", () => {
            selectedTool = tool;

            home.hidden = true;
            editor.hidden = false;

            dialog.querySelector(".nd-ai-selected-title").textContent =
                tool.icon + " " + tool.name;

            dialog.querySelector(".nd-ai-selected-description").textContent =
                tool.description;

            textInput.value = "";
            instructionInput.value = "";
            status.textContent = "";
            status.classList.remove("error");
            resultBox.hidden = true;
            lastAnswer = "";

            textInput.focus();
        });

        grid.appendChild(button);
    });

    function showToolList() {
        editor.hidden = true;
        home.hidden = false;
        selectedTool = null;
        grid.querySelector("button")?.focus();
    }

    dialog.querySelector(".nd-ai-close").addEventListener("click", () => {
        dialog.close();
    });

    dialog.querySelector(".nd-ai-back").addEventListener("click", showToolList);

    dialog.querySelector(".nd-ai-copy").addEventListener("click", async () => {
        if (!lastAnswer) return;

        try {
            if (!(await window.ndCopyText(lastAnswer))) throw new Error("Clipboard unavailable");
            status.textContent = "Result copied successfully.";
            status.classList.remove("error");
        } catch {
            status.textContent = "Could not copy automatically. Please select and copy the result.";
            status.classList.add("error");
        }
    });

    form.addEventListener("submit", async event => {
        event.preventDefault();

        if (!selectedTool) return;

        const userText = textInput.value.trim();
        const instruction = instructionInput.value.trim();

        if (!userText) {
            status.textContent = "Please enter some text first.";
            status.classList.add("error");
            textInput.focus();
            return;
        }

        if (userText.length > 12000 || instruction.length > 1000) {
            status.textContent = "Your input is too long.";
            status.classList.add("error");
            return;
        }

        submitButton.disabled = true;
        submitButton.textContent = "⏳ Working...";
        status.textContent = "Connecting to ND TOOLS AI...";
        status.classList.remove("error");
        resultBox.hidden = true;
        lastAnswer = "";

        try {
            const response = await fetch(API_URL, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    tool: selectedTool.id,
                    text: userText,
                    instruction
                })
            });

            let data;

            try {
                data = await response.json();
            } catch {
                throw new Error("The AI server returned an invalid response.");
            }

            if (!response.ok || !data.success) {
                throw new Error(
                    data.error || "The AI service could not complete your request."
                );
            }

            if (typeof data.answer !== "string" || !data.answer.trim()) {
                throw new Error("The AI returned an empty response.");
            }

            lastAnswer = data.answer.trim();
            answerBox.textContent = lastAnswer;
            resultBox.hidden = false;
            status.textContent = "Your AI result is ready.";

        } catch (error) {
            status.textContent = error.message ||
                "Could not connect to the AI service. Please try again.";
            status.classList.add("error");

        } finally {
            submitButton.disabled = false;
            submitButton.textContent = "✨ Generate with AI";
        }
    });

    function isAIToolsCard(element) {
        const card = element.closest(".category-card");

        if (!card) return false;

        const heading = card.querySelector("h3");

        return heading &&
            heading.textContent.trim().toLowerCase() === "ai tools";
    }

    function openAITools(event) {
        if (!isAIToolsCard(event.target)) return;

        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        if (!dialog.open) {
            showToolList();
            dialog.showModal();
        }
    }

    document.addEventListener("click", openAITools, true);

    document.addEventListener("keydown", event => {
        if (
            (event.key === "Enter" || event.key === " ") &&
            isAIToolsCard(event.target)
        ) {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();

            if (!dialog.open) {
                showToolList();
                dialog.showModal();
            }
        }
    }, true);

})();
