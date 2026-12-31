import { readFileSync, existsSync } from "node:fs";

const read = (path) => {
  if (!existsSync(path)) throw new Error("Required file is missing: " + path);
  return readFileSync(path, "utf8");
};

const home = read("index.html");
const page = read("nd-engine.html");
const client = read("nd-engine-movie.js");
const runtime = read("nd-engine.js");
const cast = read("nd-engine-cast.js");
const stage = read("nd-engine-stage.html");
const worker = read("nd-engine-worker/src/index.js");
const movie = read("nd-engine-worker/src/movie-studio.js");
const sitemap = read("sitemap.xml");
const generateStart = client.indexOf("async function generateMovie()");
const generateEnd = client.indexOf("function resetStudio()", generateStart);
if (generateStart < 0 || generateEnd < 0) throw new Error("Could not locate the final movie render function.");
const generate = client.slice(generateStart, generateEnd);

const checks = [
  ["ND ENGINE homepage card", home.includes("ND ENGINE") && home.includes('href="nd-engine.html"')],
  ["movie studio assets", page.includes("nd-engine-movie.css") && page.includes("nd-engine-movie.js")],
  ["existing 3D stage iframe", page.includes("engineStageFrame") && page.includes("nd-engine-stage.html")],
  ["stage loads the existing runtime", stage.includes('./nd-engine.js') && stage.includes('id="engineViewport"')],
  ["multi-character GLB controls", stage.includes('id="modelFile"') && stage.includes('id="castModelFiles"') && stage.includes('id="clearCastModels"')],
  ["cast stage CSS is validly separated", stage.includes("display:none}\\n#castStatus") === false && stage.includes("display:none}\n#castStatus")],
  ["independent 3D actor runtime", cast.includes("export class NDActorStage") && cast.includes("new THREE.AnimationMixer(root)")],
  ["per-actor stage blocking and acting", cast.includes("applyStageBlocking(stageBlocking)") && cast.includes("applyPerformances(performances)")],
  ["speaker audio mouth animation", cast.includes("updateAudioLevel(characterId, level)") && runtime.includes("actorStage?.updateAudioLevel(activeSpeakerId, level)")],
  ["true skeletal rig validation", generate.includes('primary.id !== "char-1"') && generate.includes("Number(primary.bones) < 1") && generate.includes("Number(actor.bones) < 1")],
  ["AI-to-engine command bridge", runtime.includes('message.type === "nd-engine:apply"') && client.includes('type: "nd-engine:apply"')],
  ["cine-camera path controls", runtime.includes("function updateAICameraMotion") && runtime.includes("camera.fov = clamp")],
  ["recorded engine timeline", runtime.includes('message.type === "nd-engine:render-timeline"') && generate.includes("renderWithExistingEngine(commands)")],
  ["local MP4 conversion", generate.includes("convertEngineCaptureToMp4(webmBlob)") && client.includes("nd-engine-final.mp4")],
  ["one speaking character per planned dialogue shot", movie.includes("exactly ONE speaking character") && movie.includes("speaker_id")],
  ["independent actor storyboard", movie.includes("actor_performances") && client.includes("actor_performances: actorPerformances")],
  ["movie plan and Sinhala voice routes", movie.includes("/api/movie/plan") && movie.includes("/api/movie/tts") && movie.includes("/api/movie/voices")],
  ["hosted video generator removed", !movie.includes("handleVideoClip") && movie.includes("Hosted video clips are disabled")],
  ["hosted video lip-sync removed", !movie.includes("eleven_lipsync_v1") && movie.includes("Hosted video lip-sync is disabled")],
  ["Worker imports movie module", worker.includes('from "./movie-studio.js"') && worker.includes("handleMovieStudioRequest")],
  ["ND ENGINE guest mode has no account login", movie.includes("ND_ENGINE_GUEST_ENABLED") && movie.includes("login_required: false") && !movie.includes("authorizeMovieRequest") && !client.includes("getValidAuthSession") && !page.includes("signInLink")],
  ["guest endpoints enforce allowed website origin and per-IP limits", movie.includes("ND_ENGINE_ALLOWED_ORIGINS") && movie.includes("cf-connecting-ip") && movie.includes("GUEST_ROUTE_LIMITS")],
  ["ND ENGINE sitemap entry", sitemap.includes("/nd-engine.html")]
];

let failed = 0;
for (const [label, ok] of checks) {
  console.log((ok ? "PASS " : "FAIL ") + label);
  if (!ok) failed += 1;
}
console.log("\\n" + (checks.length - failed) + "/" + checks.length + " checks passed.");
if (failed) process.exit(1);
