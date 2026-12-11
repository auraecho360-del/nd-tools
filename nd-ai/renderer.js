const $ = (id) => document.getElementById(id);
const pages = { chat: $("chatPage"), image: $("imagePage"), video: $("videoPage") };
document.querySelectorAll(".nav").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll(".nav").forEach(item => item.classList.toggle("active", item === button));
  Object.entries(pages).forEach(([key, page]) => page.classList.toggle("active", key === button.dataset.page));
  $("pageTitle").textContent = button.textContent.trim();
}));

const history = [];
function addMessage(role, text) {
  const node = document.createElement("div");
  node.className = "message " + role;
  node.textContent = text;
  $("chatLog").appendChild(node);
  $("chatLog").scrollTop = $("chatLog").scrollHeight;
  return node;
}
$("chatForm").addEventListener("submit", async event => {
  event.preventDefault();
  const text = $("chatInput").value.trim();
  if (!text) return;
  $("chatInput").value = "";
  addMessage("user", text);
  history.push({ role: "user", content: text });
  const pending = addMessage("assistant", "Thinking…");
  $("chatInput").disabled = true;
  try {
    const result = await window.ndAI.chat(history.slice(-12));
    const answer = result.response || result.result || "The AI returned an empty response.";
    pending.textContent = answer;
    history.push({ role: "assistant", content: answer });
  } catch (error) {
    pending.remove();
    addMessage("assistant", "Error: " + (error.message || "Could not reach ND AI."));
    history.pop();
  } finally {
    $("chatInput").disabled = false;
    $("chatInput").focus();
  }
});

$("makeImage").addEventListener("click", async () => {
  const prompt = $("imagePrompt").value.trim();
  $("imageError").textContent = "";
  $("imageResult").hidden = true;
  if (!prompt) { $("imageError").textContent = "Enter an image description."; return; }
  const button = $("makeImage"); button.disabled = true; button.textContent = "Generating…";
  try {
    const result = await window.ndAI.generateImage(prompt);
    $("generatedImage").src = result.image;
    $("saveImage").href = result.image;
    $("imageResult").hidden = false;
  } catch (error) { $("imageError").textContent = error.message || "Image generation failed."; }
  finally { button.disabled = false; button.textContent = "Generate Image"; }
});

$("makeVideo").addEventListener("click", async () => {
  const prompt = $("videoPrompt").value.trim();
  $("videoError").textContent = "";
  $("videoResult").hidden = true;
  if (!prompt) { $("videoError").textContent = "Enter a video description."; return; }
  const button = $("makeVideo"); button.disabled = true; button.textContent = "Submitting…";
  try {
    const task = await window.ndAI.createVideo({
      prompt,
      seconds: $("videoDuration").value,
      aspect_ratio: $("videoRatio").value
    });
    if (!task.video_id) throw new Error("The video service did not return a task ID.");
    button.textContent = "Generating…";
    let videoUrl = null;
    for (let attempt = 0; attempt < 90; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10000));
      const status = await window.ndAI.getVideoStatus(task.video_id);
      if (["completed", "success", "succeeded"].includes(String(status.status).toLowerCase())) {
        videoUrl = status.video_url; break;
      }
      if (["failed", "error"].includes(String(status.status).toLowerCase())) throw new Error("The AI provider could not complete this video.");
    }
    if (!videoUrl) throw new Error("The video is taking longer than expected. Please try again later.");
    $("generatedVideo").src = videoUrl;
    $("saveVideo").href = videoUrl;
    $("videoResult").hidden = false;
  } catch (error) { $("videoError").textContent = error.message || "Video generation failed."; }
  finally { button.disabled = false; button.textContent = "Generate Video"; }
});
