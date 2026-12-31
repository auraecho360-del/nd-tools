import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { NDActorStage } from "./nd-engine-cast.js";

const $ = (id) => document.getElementById(id);
const viewport = $("engineViewport");
const statusNode = $("engineStatus");
const loadingNode = $("viewportLoading");
const errorNode = $("viewportError");
const modelNameNode = $("stageModelName");
const modelInfoNode = $("modelInfo");
const motionLabel = $("motionLabel");
const progressNode = $("timelineProgress");
const clockNode = $("timelineClock");

let renderer, scene, camera, orbit, clock, floor, grid;
let actorStage = null;
let activeSpeakerId = null;
let aiCameraMotion = null;
let activeRoot = null;
let mixer = null;
let importedClips = [];
let boneEntries = [];
let morphEntries = [];
let jawEntries = [];
let sampleFace = null;
let activeMotion = "idle";
let activeExpression = "neutral";
let expressionStrength = 0.7;
let motionPaused = false;
let audioContext = null;
let analyser = null;
let audioDestination = null;
let audioSource = null;
let audioData = null;
let mouthLevel = 0;
let speechActive = false;
let speechPulseUntil = 0;
let currentAudioUrl = null;
let recorder = null;
let recorderChunks = [];
let recordStream = null;
let modelObjectUrl = null;

const clockElapsed = () => clock ? clock.elapsedTime : 0;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function setStatus(message) {
  statusNode.textContent = message;
}

function showEngineError(message) {
  loadingNode.hidden = true;
  errorNode.hidden = false;
  errorNode.textContent = message;
  setStatus("3D engine unavailable");
}

function createMaterial(color, roughness = 0.72, metalness = 0.04) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function makePart(geometry, material, parent, position, scale, name) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(position[0], position[1], position[2]);
  mesh.scale.set(scale[0], scale[1], scale[2]);
  if (name) mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function createSampleCharacter() {
  const root = new THREE.Group();
  root.name = "ND ENGINE Sample Character";
  const bodyMat = createMaterial("#182a4c");
  const trimMat = createMaterial("#72dfff", 0.36, 0.28);
  const skinMat = createMaterial("#d7a987");
  const hairMat = createMaterial("#e9f4ff", 0.46);
  const darkMat = createMaterial("#07101f");
  const eyeMat = new THREE.MeshStandardMaterial({ color: "#6de7ff", emissive: "#1689ff", emissiveIntensity: 1.5 });

  makePart(new THREE.SphereGeometry(0.52, 28, 22), bodyMat, root, [0, 1.15, 0], [0.58, 0.76, 0.36], "Torso");
  makePart(new THREE.CylinderGeometry(0.18, 0.2, 0.24, 18), skinMat, root, [0, 1.83, 0], [1, 1, 1], "Neck");
  makePart(new THREE.SphereGeometry(0.49, 32, 24), skinMat, root, [0, 2.2, 0], [0.53, 0.59, 0.48], "Head");
  makePart(new THREE.SphereGeometry(0.49, 24, 18), hairMat, root, [0, 2.48, -0.04], [1.06, 0.55, 1.02], "Hair");

  const eyes = [];
  for (const side of [-1, 1]) {
    const eye = makePart(new THREE.SphereGeometry(0.065, 16, 12), eyeMat, root, [side * 0.19, 2.23, 0.435], [1, 1.15, 0.5], "Eye");
    eyes.push(eye);
    makePart(new THREE.SphereGeometry(0.027, 10, 8), darkMat, root, [side * 0.19, 2.23, 0.46], [1, 1, 0.55], "Pupil");
  }
  sampleFace = makePart(new THREE.SphereGeometry(0.11, 18, 12), darkMat, root, [0, 2.015, 0.448], [1.12, 0.16, 0.38], "Mouth");
  makePart(new THREE.TorusGeometry(0.16, 0.018, 8, 32), trimMat, root, [0, 1.95, 0.445], [1, 0.7, 0.5], "Collar");
  const chest = makePart(new THREE.BoxGeometry(0.38, 0.44, 0.035), trimMat, root, [0, 1.24, 0.34], [1, 1, 1], "ChestEmblem");
  chest.rotation.z = Math.PI / 4;

  const arms = {};
  const legs = {};
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.49, 1.52, 0);
    arm.name = side < 0 ? "LeftArm" : "RightArm";
    root.add(arm);
    makePart(new THREE.CylinderGeometry(0.105, 0.13, 0.72, 16), bodyMat, arm, [0, -0.34, 0], [1, 1, 1], "ArmSegment");
    makePart(new THREE.SphereGeometry(0.13, 14, 10), skinMat, arm, [0, -0.72, 0.015], [1, 1, 1], "Hand");
    arms[side < 0 ? "left" : "right"] = arm;

    const leg = new THREE.Group();
    leg.position.set(side * 0.2, 0.62, 0);
    leg.name = side < 0 ? "LeftLeg" : "RightLeg";
    root.add(leg);
    makePart(new THREE.CylinderGeometry(0.14, 0.16, 0.68, 16), bodyMat, leg, [0, -0.31, 0], [1, 1, 1], "LegSegment");
    legs[side < 0 ? "left" : "right"] = leg;
  }
  root.userData.sampleArms = arms;
  root.userData.sampleLegs = legs;
  root.userData.sampleEyes = eyes;
  const aura = new THREE.Mesh(
    new THREE.TorusGeometry(0.9, 0.018, 8, 80),
    new THREE.MeshBasicMaterial({ color: "#47bfff", transparent: true, opacity: 0.2, side: THREE.DoubleSide })
  );
  aura.rotation.x = Math.PI / 2;
  aura.position.y = 0.07;
  root.add(aura);
  root.userData.aura = aura;
  return root;
}

function disposeObject(object) {
  if (!object) return;
  object.traverse((node) => {
    if (node.geometry) node.geometry.dispose();
    if (node.material) {
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach((material) => {
        for (const value of Object.values(material)) {
          if (value && value.isTexture) value.dispose();
        }
        material.dispose();
      });
    }
  });
}

function clearCharacter() {
  if (activeRoot) {
    scene.remove(activeRoot);
    disposeObject(activeRoot);
  }
  if (mixer) mixer.stopAllAction();
  activeRoot = null;
  mixer = null;
  importedClips = [];
  boneEntries = [];
  morphEntries = [];
  jawEntries = [];
  sampleFace = null;
}

function fitModel(model) {
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const largest = Math.max(size.x, size.y, size.z) || 1;
  const scale = 2.8 / largest;
  model.scale.setScalar(scale);
  model.position.x -= center.x * scale;
  model.position.z -= center.z * scale;
  const fittedBox = new THREE.Box3().setFromObject(model);
  model.position.y -= fittedBox.min.y;
}

function collectRigData(root) {
  boneEntries = [];
  morphEntries = [];
  jawEntries = [];
  root.traverse((node) => {
    if (node.isBone) {
      const base = node.rotation.clone();
      const name = (node.name || "").toLowerCase();
      boneEntries.push({ node, base, name });
      if (name.includes("jaw")) jawEntries.push({ node, base });
    }
    if (node.isMesh && node.morphTargetDictionary && node.morphTargetInfluences) {
      for (const [name, index] of Object.entries(node.morphTargetDictionary)) {
        morphEntries.push({
          node,
          index,
          name: name.toLowerCase().replace(/[^a-z0-9]/g, ""),
          base: node.morphTargetInfluences[index] || 0
        });
      }
    }
  });
}

function populateClipSelect(clips) {
  const select = $("animationClip");
  select.replaceChildren();
  const presets = [
    ["idle", "Procedural idle"],
    ["walk", "Procedural walk"],
    ["wave", "Procedural wave"],
    ["dance", "Procedural dance"],
    ["run", "Procedural run"], ["jump", "Jump"], ["attack", "Attack"], ["fly", "Fly"], ["cast", "Cast energy"], ["hit", "Hit reaction"]
  ];
  presets.forEach(([value, label]) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  });
  clips.forEach((clip, index) => {
    const option = document.createElement("option");
    option.value = "clip:" + index;
    option.textContent = "Model clip: " + (clip.name || ("Animation " + (index + 1)));
    select.appendChild(option);
  });
}

function setModel(root, name, clips = [], actorId = "primary") {
  clearCharacter();
  activeRoot = root;
  activeRoot.position.set(0, 0, 0);
  fitModel(activeRoot);
  scene.add(activeRoot);
  collectRigData(activeRoot);
  sampleFace = activeRoot.getObjectByName("Mouth") || null;
  importedClips = clips;
  if (clips.length) mixer = new THREE.AnimationMixer(activeRoot);
  if (actorStage) {
    actorStage.clearExtras();
    actorStage.setPrimary(activeRoot, mixer, clips, actorId);
    if (window.parent !== window) window.parent.postMessage({
      type: "nd-engine:cast-ready",
      actors: actorStage.status()
    }, location.origin);
  }
  populateClipSelect(clips);
  $("animationClip").value = "idle";
  modelNameNode.textContent = name;
  modelInfoNode.textContent = clips.length ? clips.length + " animation clip(s) found" : "Model loaded · procedural motion";
  setStatus("3D character ready");
}

function applyMotion(value) {
  activeMotion = value;
  motionPaused = false;
  $("toggleMotion").textContent = "Pause motion";
  document.querySelectorAll("[data-motion]").forEach((button) => {
    button.classList.toggle("active", button.dataset.motion === value);
  });
  if (mixer) mixer.stopAllAction();
  if (value.startsWith("clip:") && mixer) {
    const index = Number(value.split(":")[1]);
    const clip = importedClips[index];
    if (clip) mixer.clipAction(clip).reset().fadeIn(0.2).play();
  }
  const label = value.startsWith("clip:")
    ? (importedClips[Number(value.split(":")[1])]?.name || "Model clip")
    : value.charAt(0).toUpperCase() + value.slice(1);
  motionLabel.textContent = label;
}

function applyExpression(name) {
  activeExpression = name;
  document.querySelectorAll("[data-expression]").forEach((button) => {
    button.classList.toggle("active", button.dataset.expression === name);
  });
}

function updateMouth(value) {
  mouthLevel = mouthLevel * 0.68 + value * 0.32;
  if (sampleFace) {
    const expressionBase = { neutral: 0.018, happy: 0.04, sad: 0.026, angry: 0.014, surprised: 0.065 };
    sampleFace.scale.x = activeExpression === "happy" ? 1.3 : 1.12;
    sampleFace.scale.y = (expressionBase[activeExpression] || 0.018) + mouthLevel * 0.13;
  }
  const mouthNames = ["mouthopen", "jawopen", "visemeaa", "moutha", "vrcvaa", "aa"];
  for (const entry of morphEntries) {
    if (mouthNames.some((candidate) => entry.name.includes(candidate))) {
      entry.node.morphTargetInfluences[entry.index] = Math.max(entry.base, mouthLevel);
    }
  }
  for (const jaw of jawEntries) jaw.node.rotation.x = jaw.base.x + mouthLevel * 0.22;
}

function updateExpressions() {
  if (activeRoot?.userData.sampleEyes) {
    const eyeScale = activeExpression === "surprised" ? 1.55 : activeExpression === "angry" ? 0.78 : activeExpression === "sad" ? 0.9 : 1.15;
    activeRoot.userData.sampleEyes.forEach((eye) => { eye.scale.y = eyeScale; });
  }
  const aliases = {
    happy: ["happy", "joy", "smile"],
    sad: ["sad", "sorrow"],
    angry: ["angry", "mad"],
    surprised: ["surprised", "astonished", "surprise"],
    neutral: []
  };
  for (const entry of morphEntries) {
    const matched = aliases[activeExpression]?.some((alias) => entry.name.includes(alias));
    const mouthMorph = ["mouthopen", "jawopen", "visemeaa", "moutha", "vrcvaa", "aa"].some((key) => entry.name.includes(key));
    if (!mouthMorph) entry.node.morphTargetInfluences[entry.index] = matched ? expressionStrength : entry.base;
  }
}

function animateProcedural(time) {
  if (!activeRoot || activeMotion.startsWith("clip:")) return;
  time *= aiMotionSpeed;
  const arms = activeRoot.userData.sampleArms;
  const legs = activeRoot.userData.sampleLegs;
  if (activeRoot.userData.aura) {
    activeRoot.userData.aura.rotation.z = time * 0.2;
    activeRoot.userData.aura.material.opacity = 0.13 + Math.sin(time * 1.6) * 0.04;
  }
  activeRoot.position.y = Math.sin(time * (activeMotion === "walk" ? 7 : 2.3)) * (activeMotion === "idle" ? 0.025 : 0.065) * aiMotionIntensity;
  if (activeMotion === "walk") {
    activeRoot.rotation.y = Math.sin(time * 3.5) * 0.12;
    if (arms?.left) arms.left.rotation.z = Math.sin(time * 7) * 0.22;
    if (arms?.right) arms.right.rotation.z = -Math.sin(time * 7) * 0.22;
    if (legs?.left) legs.left.rotation.x = Math.sin(time * 7) * 0.38;
    if (legs?.right) legs.right.rotation.x = -Math.sin(time * 7) * 0.38;
  } else if (activeMotion === "wave") {
    activeRoot.rotation.y = Math.sin(time * 0.7) * 0.08;
    if (arms?.right) arms.right.rotation.z = -0.25 - Math.max(0, Math.sin(time * 4.2)) * 0.7;
    if (arms?.left) arms.left.rotation.z = 0.12;
  } else if (activeMotion === "run") {
    const phase = time * 11;
    activeRoot.rotation.y = Math.sin(phase) * 0.16;
    activeRoot.position.y = Math.abs(Math.sin(phase)) * 0.12;
    if (arms?.left) arms.left.rotation.z = 0.25 + Math.sin(phase) * 0.48;
    if (arms?.right) arms.right.rotation.z = -0.25 - Math.sin(phase) * 0.48;
    if (legs?.left) legs.left.rotation.x = Math.sin(phase) * 0.62;
    if (legs?.right) legs.right.rotation.x = -Math.sin(phase) * 0.62;
  } else if (activeMotion === "jump") {
    activeRoot.position.y = Math.max(0, Math.sin(time * 3.2)) * 1.05;
    activeRoot.rotation.x = Math.sin(time * 3.2) * 0.08;
    if (arms?.left) arms.left.rotation.z = 0.75;
    if (arms?.right) arms.right.rotation.z = -0.75;
    if (legs?.left) legs.left.rotation.x = -0.3;
    if (legs?.right) legs.right.rotation.x = -0.3;
  } else if (activeMotion === "attack") {
    const strike = Math.max(0, Math.sin(time * 5));
    activeRoot.rotation.x = -0.12 - strike * 0.22;
    if (arms?.right) arms.right.rotation.x = -0.9 - strike * 0.9;
    if (arms?.right) arms.right.rotation.z = -0.35;
    if (arms?.left) arms.left.rotation.z = 0.45;
  } else if (activeMotion === "fly") {
    activeRoot.position.y = 1.1 + Math.sin(time * 2.5) * 0.16;
    activeRoot.rotation.x = -0.28;
    activeRoot.rotation.y = Math.sin(time * 0.7) * 0.12;
    if (arms?.left) arms.left.rotation.z = 0.95;
    if (arms?.right) arms.right.rotation.z = -0.95;
    if (legs?.left) legs.left.rotation.x = -0.22;
    if (legs?.right) legs.right.rotation.x = -0.22;
  } else if (activeMotion === "cast") {
    activeRoot.rotation.y = Math.sin(time * 1.2) * 0.1;
    if (arms?.right) arms.right.rotation.z = -1.05 - Math.sin(time * 4) * 0.12;
    if (arms?.left) arms.left.rotation.z = 0.2;
    if (activeRoot.userData.aura) activeRoot.userData.aura.material.opacity = 0.35 + Math.sin(time * 5) * 0.18;
  } else if (activeMotion === "hit") {
    activeRoot.rotation.x = -0.2 - Math.max(0, Math.sin(time * 7)) * 0.12;
    activeRoot.rotation.z = Math.sin(time * 7) * 0.14;
    if (arms?.left) arms.left.rotation.z = 0.65;
    if (arms?.right) arms.right.rotation.z = -0.65;
  } else if (activeMotion === "dance") {
    activeRoot.rotation.y = Math.sin(time * 2.1) * 0.35;
    if (arms?.left) arms.left.rotation.z = Math.sin(time * 4) * 0.55;
    if (arms?.right) arms.right.rotation.z = -Math.sin(time * 4 + 1) * 0.55;
    if (legs?.left) legs.left.rotation.x = Math.sin(time * 4) * 0.22;
    if (legs?.right) legs.right.rotation.x = -Math.sin(time * 4) * 0.22;
  } else if (activeMotion === "bow") {
    activeRoot.rotation.x = 0.22 + Math.sin(time * 1.4) * 0.025;
    if (arms?.left) arms.left.rotation.z = 0.18;
    if (arms?.right) arms.right.rotation.z = -0.18;
  } else if (activeMotion === "kneel") {
    activeRoot.position.y = -0.28;
    activeRoot.rotation.x = 0.08;
    if (arms?.left) arms.left.rotation.z = 0.28;
    if (arms?.right) arms.right.rotation.z = -0.28;
  } else if (activeMotion === "crouch") {
    activeRoot.position.y = -0.22 + Math.sin(time * 2) * 0.025;
    activeRoot.rotation.x = 0.16;
    if (legs?.left) legs.left.rotation.x = 0.5;
    if (legs?.right) legs.right.rotation.x = 0.5;
  } else if (activeMotion === "point") {
    activeRoot.rotation.y = Math.sin(time * 0.8) * 0.05;
    if (arms?.right) arms.right.rotation.z = -1.1;
    if (arms?.left) arms.left.rotation.z = 0.12;
  } else if (activeMotion === "cheer") {
    if (arms?.left) arms.left.rotation.z = 1.05 + Math.sin(time * 3) * 0.08;
    if (arms?.right) arms.right.rotation.z = -1.05 - Math.sin(time * 3 + 0.5) * 0.08;
    activeRoot.position.y = Math.abs(Math.sin(time * 3)) * 0.12;
  } else if (activeMotion === "lookaround") {
    activeRoot.rotation.y = Math.sin(time * 1.8) * 0.42;
  } else if (activeMotion === "sneak") {
    activeRoot.position.y = -0.12 + Math.sin(time * 4) * 0.025;
    activeRoot.rotation.x = 0.12;
    if (legs?.left) legs.left.rotation.x = Math.sin(time * 4) * 0.22;
    if (legs?.right) legs.right.rotation.x = -Math.sin(time * 4) * 0.22;
  } else if (activeMotion === "stretch") {
    if (arms?.left) arms.left.rotation.z = 0.82 + Math.sin(time * 1.5) * 0.05;
    if (arms?.right) arms.right.rotation.z = -0.82 - Math.sin(time * 1.5) * 0.05;
    activeRoot.rotation.x = -0.08;
  } else {
    activeRoot.rotation.y = Math.sin(time * 0.35) * 0.045;
    if (arms?.left) arms.left.rotation.z = 0.08 + Math.sin(time * 1.2) * 0.035;
    if (arms?.right) arms.right.rotation.z = -0.08 - Math.sin(time * 1.2) * 0.035;
    if (legs?.left) legs.left.rotation.x = 0;
    if (legs?.right) legs.right.rotation.x = 0;
  }

  for (const entry of boneEntries) {
    const name = entry.name;
    if (name.includes("head") || name.includes("neck")) entry.node.rotation.y = entry.base.y + Math.sin(time * 0.65) * 0.035;
    if (name.includes("upperarm") || name.includes("arm")) {
      if (activeMotion === "wave" && (name.includes("right") || name.includes("r_"))) {
        entry.node.rotation.z = entry.base.z - 0.55 - Math.max(0, Math.sin(time * 4)) * 0.55;
      } else if (activeMotion === "dance") {
        entry.node.rotation.z = entry.base.z + Math.sin(time * 4) * 0.28;
      } else {
        entry.node.rotation.z = entry.base.z;
      }
    }
    if (name.includes("thigh") || name.includes("upleg")) {
      const side = name.includes("left") || name.includes("l_") ? 1 : -1;
      entry.node.rotation.x = entry.base.x + (activeMotion === "walk" ? Math.sin(time * 7) * 0.3 * side : 0);
    }
  }
}

function readAudioLevel() {
  let level = 0;
  const audio = $("dialogueAudio");
  if (analyser && audioData && !audio.paused) {
    analyser.getByteTimeDomainData(audioData);
    let sum = 0;
    for (let i = 0; i < audioData.length; i++) {
      const sample = (audioData[i] - 128) / 128;
      sum += sample * sample;
    }
    const rms = Math.sqrt(sum / audioData.length);
    level = clamp((rms - 0.012) * 8.5, 0, 1);
  } else if (speechActive) {
    level = performance.now() < speechPulseUntil ? 0.78 : Math.abs(Math.sin(clockElapsed() * 11)) * 0.43;
  }
  if (activeSpeakerId && actorStage?.hasActor(activeSpeakerId) && !actorStage.isPrimary(activeSpeakerId)) {
    updateMouth(0);
  } else {
    updateMouth(level);
  }
  actorStage?.updateAudioLevel(activeSpeakerId, level);
}

function setEnvironment(mode) {
  if (!scene) return;
  const colors = {
    night: { background: 0x080f20, floor: 0x101d31, fog: 0x080f20 },
    sunset: { background: 0x27182e, floor: 0x261b32, fog: 0x27182e },
    studio: { background: 0x10141d, floor: 0x171c27, fog: 0x10141d }
  };
  const colorset = colors[mode] || colors.night;
  scene.background.setHex(colorset.background);
  scene.fog.color.setHex(colorset.fog);
  floor.material.color.setHex(colorset.floor);
}

let outputConfig = { resolution: "720p", aspectRatio: "16:9" };

function outputDimensions() {
  const base = outputConfig.resolution === "480p" ? 480 : 720;
  if (outputConfig.aspectRatio === "9:16") return { width: base, height: Math.round(base * 16 / 9) };
  if (outputConfig.aspectRatio === "1:1") return { width: base, height: base };
  return { width: Math.round(base * 16 / 9), height: base };
}

function configureOutput(resolution, aspectRatio) {
  outputConfig.resolution = resolution === "480p" ? "480p" : "720p";
  outputConfig.aspectRatio = ["16:9", "9:16", "1:1"].includes(aspectRatio) ? aspectRatio : "16:9";
  resizeRenderer();
}

function resizeRenderer() {
  if (!renderer || !camera) return;
  const dimensions = outputDimensions();
  renderer.setSize(dimensions.width, dimensions.height, false);
  camera.aspect = dimensions.width / dimensions.height;
  camera.updateProjectionMatrix();
}

function renderFrame() {
  if (!renderer || !scene) return;
  const delta = Math.min(clock.getDelta(), 0.05);
  if (!motionPaused) {
    if (mixer) mixer.update(delta);
    animateProcedural(clockElapsed());
  }
  actorStage?.update(delta, clockElapsed());
  updateAICameraMotion(delta);
  readAudioLevel();
  updateExpressions();
  orbit.update();
  renderer.render(scene, camera);
  const elapsed = clockElapsed();
  const seconds = Math.floor(elapsed % 60);
  const minutes = Math.floor(elapsed / 60);
  clockNode.textContent = String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0");
  progressNode.style.width = ((elapsed % 10) * 10) + "%";
}

function initScene() {
  scene = new THREE.Scene();
  actorStage = new NDActorStage(scene);
  window.ndEngineStatus = () => ({
    ready: Boolean(renderer && scene && camera),
    actors: actorStage?.status() || []
  });
  scene.background = new THREE.Color(0x080f20);
  scene.fog = new THREE.Fog(0x080f20, 8, 22);
  camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  camera.position.set(0, 2.7, 7.6);
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  viewport.prepend(renderer.domElement);

  orbit = new OrbitControls(camera, renderer.domElement);
  orbit.target.set(0, 1.35, 0);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.06;
  orbit.minDistance = 3;
  orbit.maxDistance = 12;
  orbit.maxPolarAngle = Math.PI * 0.49;

  scene.add(new THREE.HemisphereLight(0xb9dcff, 0x17213d, 2.0));
  const key = new THREE.DirectionalLight(0xffffff, 2.6);
  key.position.set(4, 7, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  scene.add(key);
  const rim = new THREE.PointLight(0x3d9dff, 24, 9);
  rim.position.set(-3, 2.6, -2);
  scene.add(rim);
  const violet = new THREE.PointLight(0x9563ff, 14, 8);
  violet.position.set(3, 1.8, 2);
  scene.add(violet);

  floor = new THREE.Mesh(new THREE.CircleGeometry(8, 64), createMaterial("#101d31", 0.88));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.025;
  floor.receiveShadow = true;
  scene.add(floor);
  grid = new THREE.GridHelper(12, 24, 0x4386c5, 0x243958);
  grid.position.y = 0.005;
  scene.add(grid);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.45, 0.012, 8, 96),
    new THREE.MeshBasicMaterial({ color: 0x45caff, transparent: true, opacity: 0.45 })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.015;
  scene.add(ring);

  resizeRenderer();
  clock = new THREE.Clock();
  setModel(createSampleCharacter(), "ND ENGINE Sample Character");
  loadingNode.hidden = true;
  setStatus("3D character ready");
  renderer.setAnimationLoop(renderFrame);
  if (window.parent !== window) window.parent.postMessage({ type: "nd-engine:ready" }, location.origin);
}

async function loadModel(file) {
  if (!file) return;
  const ext = file.name.toLowerCase().split(".").pop();
  if (!["glb", "gltf"].includes(ext)) {
    setStatus("Choose a GLB or GLTF model");
    return;
  }
  if (modelObjectUrl) URL.revokeObjectURL(modelObjectUrl);
  modelObjectUrl = URL.createObjectURL(file);
  setStatus("Loading 3D character…");
  modelInfoNode.textContent = "Loading model…";
  try {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(modelObjectUrl);
    const actorId = file.name.replace(/\.(glb|gltf)$/i, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
    setModel(gltf.scene, file.name, gltf.animations || [], actorId);
    if (ext === "gltf") modelInfoNode.textContent = "GLTF loaded · embedded assets recommended";
  } catch (error) {
    console.error("ND ENGINE model load failed:", error);
    modelInfoNode.textContent = "Could not load this model";
    setStatus("Model load failed");
    window.alert("This 3D file could not be opened. Please use a self-contained .GLB file if possible.");
  }
}

function populateVoices() {
  const select = $("voiceSelect");
  if (!("speechSynthesis" in window)) {
    select.innerHTML = '<option value="">Speech synthesis unavailable</option>';
    $("voiceStatus").textContent = "Text-to-speech is not available in this browser. Upload an audio file instead.";
    return;
  }
  const voices = window.speechSynthesis.getVoices();
  const sinhalaVoices = voices.filter((voice) => /^si([_-]|$)/i.test(voice.lang));
  select.replaceChildren();
  if (!voices.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "Device voices are loading…";
    select.appendChild(option);
    return;
  }
  voices.forEach((voice) => {
    const option = document.createElement("option");
    option.value = voice.name;
    option.textContent = voice.name + " (" + voice.lang + ")" + (voice.default ? " · Default" : "");
    select.appendChild(option);
  });
  if (sinhalaVoices.length) {
    select.value = sinhalaVoices[0].name;
    $("voiceStatus").textContent = sinhalaVoices.length + " Sinhala voice(s) available on this device.";
  } else {
    $("voiceStatus").textContent = "No suitable device voice was found. Upload an audio file for dialogue playback.";
  }
}

function speakSinhala() {
  const text = $("dialogueText").value.trim();
  if (!text) {
    $("voiceStatus").textContent = "Enter dialogue text first.";
    return;
  }
  if (!("speechSynthesis" in window)) {
    $("voiceStatus").textContent = "Voice generation is not available in this browser.";
    return;
  }
  const voices = window.speechSynthesis.getVoices();
  const chosen = voices.find((voice) => voice.name === $("voiceSelect").value);
  const sinhala = chosen && /^si([_-]|$)/i.test(chosen.lang)
    ? chosen
    : voices.find((voice) => /^si([_-]|$)/i.test(voice.lang));
  if (!sinhala) {
    $("voiceStatus").textContent = "No compatible text-to-speech voice was found. Upload an audio file instead.";
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = sinhala;
  utterance.lang = sinhala.lang || "si-LK";
  utterance.rate = 0.94;
  utterance.pitch = 1.0;
  utterance.onstart = () => {
    speechActive = true;
    speechPulseUntil = performance.now() + 120;
    $("voiceStatus").textContent = "Playing voice preview…";
  };
  utterance.onboundary = () => { speechPulseUntil = performance.now() + 150; };
  utterance.onend = () => {
    speechActive = false;
    $("voiceStatus").textContent = "Voice preview finished.";
  };
  utterance.onerror = () => {
    speechActive = false;
    $("voiceStatus").textContent = "Could not play the voice. Upload an audio file instead.";
  };
  window.speechSynthesis.speak(utterance);
}

async function ensureAudioGraph() {
  const audio = $("dialogueAudio");
  if (!audioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error("Web Audio is unavailable in this browser.");
    audioContext = new AudioContextClass();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.72;
    audioData = new Uint8Array(analyser.fftSize);
    audioDestination = audioContext.createMediaStreamDestination();
    audioSource = audioContext.createMediaElementSource(audio);
    audioSource.connect(analyser);
    analyser.connect(audioContext.destination);
    analyser.connect(audioDestination);
  }
  if (audioContext.state === "suspended") await audioContext.resume();
}

function loadAudio(file) {
  if (!file) return;
  if (!file.type.startsWith("audio/")) {
    $("audioStatus").textContent = "Choose an audio file.";
    return;
  }
  if (currentAudioUrl) URL.revokeObjectURL(currentAudioUrl);
  currentAudioUrl = URL.createObjectURL(file);
  const audio = $("dialogueAudio");
  audio.src = currentAudioUrl;
  audio.hidden = false;
  audio.load();
  $("removeAudio").disabled = false;
  $("audioStatus").textContent = file.name;
  setStatus("Dialogue audio loaded");
  audio.onplay = () => {
    ensureAudioGraph().catch((error) => {
      console.warn("Audio lip sync graph unavailable:", error);
      $("audioStatus").textContent = "Audio lip sync is unavailable in this browser.";
    });
  };
}

function removeAudio() {
  const audio = $("dialogueAudio");
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  audio.hidden = true;
  if (currentAudioUrl) URL.revokeObjectURL(currentAudioUrl);
  currentAudioUrl = null;
  $("audioFile").value = "";
  $("removeAudio").disabled = true;
  $("audioStatus").textContent = "No audio loaded";
  mouthLevel = 0;
}

function startRecording() {
  if (!renderer || !renderer.domElement.captureStream || !window.MediaRecorder) {
    $("recordStatus").textContent = "Video recording is not supported by this browser.";
    return Promise.resolve(false);
  }
  const begin = async () => {
    await ensureAudioGraph();
    if (audioContext && audioContext.state === "suspended") await audioContext.resume();
    const canvasStream = renderer.domElement.captureStream(24);
    const tracks = [...canvasStream.getVideoTracks()];
    if (audioDestination) tracks.push(...audioDestination.stream.getAudioTracks());
    recordStream = new MediaStream(tracks);
    const preferred = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    const mimeType = preferred.find((type) => MediaRecorder.isTypeSupported(type));
    recorderChunks = [];
    recorder = mimeType
      ? new MediaRecorder(recordStream, { mimeType, videoBitsPerSecond: outputConfig.resolution === "480p" ? 2600000 : 5200000 })
      : new MediaRecorder(recordStream);
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size) recorderChunks.push(event.data);
    };
    recorder.onstop = () => {
      const type = recorder.mimeType || "video/webm";
      const blob = new Blob(recorderChunks, { type });
      const url = URL.createObjectURL(blob);
      const link = $("downloadRecording");
      link.href = url;
      link.hidden = false;
      link.download = "nd-engine-animation-" + Date.now() + ".webm";
      $("recordStatus").textContent = "Recording ready · " + (blob.size / (1024 * 1024)).toFixed(1) + " MB · " + type;
      if (window.parent !== window) window.parent.postMessage({ type: "nd-engine:recording-ready", blob, mimeType: type }, location.origin);
      if (recordStream) recordStream.getTracks().forEach((track) => track.stop());
      recordStream = null;
    };
    recorder.start(500);
    if (window.parent !== window) window.parent.postMessage({ type: "nd-engine:recording-started" }, location.origin);
    $("startRecording").disabled = true;
    $("stopRecording").disabled = false;
    $("recordStatus").textContent = audioDestination
      ? "Recording viewport and imported dialogue audio…"
      : "Recording viewport. Upload dialogue audio to include sound.";
  };
  return begin().then(() => true).catch((error) => {
    console.error("ND ENGINE recording failed:", error);
    $("recordStatus").textContent = "Could not start recording in this browser.";
    return false;
  });
}

function stopRecording() {
  if (recorder && recorder.state !== "inactive") recorder.stop();
  $("startRecording").disabled = false;
  $("stopRecording").disabled = true;
}

function resetCamera() {
  if (!camera || !orbit) return;
  camera.position.set(0, 2.7, 7.6);
  orbit.target.set(0, 1.35, 0);
  orbit.update();
}

function bindControls() {
  $("modelFile").addEventListener("change", (event) => loadModel(event.target.files?.[0]));
  $("castModelFiles").addEventListener("change", async (event) => {
    const files = event.target.files;
    if (!files?.length || !actorStage) return;
    $("castStatus").textContent = "Loading independent 3D cast rigs…";
    const results = await actorStage.loadFiles(files);
    const ready = results.filter((item) => item.ok);
    const failed = results.filter((item) => !item.ok);
    $("castStatus").textContent = ready.length
      ? "Loaded " + ready.length + " cast rig(s): " + ready.map((item) => item.id + " (" + item.clips + " clips)").join(", ") + (failed.length ? " · " + failed.length + " skipped" : "")
      : "No cast rigs loaded. Use unique char-2.glb, char-3.glb… files with embedded animation clips.";
    if (window.parent !== window) window.parent.postMessage({
      type: "nd-engine:cast-ready",
      actors: actorStage.status()
    }, location.origin);
  });
  $("clearCastModels").addEventListener("click", () => {
    actorStage?.clearExtras();
    $("castModelFiles").value = "";
    $("castStatus").textContent = "Additional cast models cleared. Lead model remains loaded.";
    if (window.parent !== window) window.parent.postMessage({
      type: "nd-engine:cast-ready",
      actors: actorStage?.status() || []
    }, location.origin);
  });
  $("useSampleCharacter").addEventListener("click", () => {
    setModel(createSampleCharacter(), "ND ENGINE Sample Character");
    applyMotion("idle");
  });
  $("animationClip").addEventListener("change", (event) => applyMotion(event.target.value));
  document.querySelectorAll("[data-motion]").forEach((button) => {
    button.addEventListener("click", () => {
      $("animationClip").value = button.dataset.motion;
      applyMotion(button.dataset.motion);
    });
  });
  document.querySelectorAll("[data-expression]").forEach((button) => {
    button.addEventListener("click", () => applyExpression(button.dataset.expression));
  });
  $("expressionStrength").addEventListener("input", (event) => {
    expressionStrength = Number(event.target.value) / 100;
    $("expressionValue").textContent = event.target.value + "%";
  });
  $("backgroundSelect").addEventListener("change", (event) => setEnvironment(event.target.value));
  $("showGrid").addEventListener("change", (event) => { grid.visible = event.target.checked; });
  $("resetCamera").addEventListener("click", resetCamera);
  $("toggleMotion").addEventListener("click", () => {
    motionPaused = !motionPaused;
    $("toggleMotion").textContent = motionPaused ? "Resume motion" : "Pause motion";
  });
  $("fullscreenStage").addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) await viewport.requestFullscreen();
      else await document.exitFullscreen();
    } catch (_) { setStatus("Fullscreen is not available here"); }
  });
  $("speakSinhala").addEventListener("click", speakSinhala);
  $("stopSpeech").addEventListener("click", () => {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    speechActive = false;
    updateMouth(0);
    $("voiceStatus").textContent = "Voice stopped.";
  });
  $("audioFile").addEventListener("change", (event) => loadAudio(event.target.files?.[0]));
  $("removeAudio").addEventListener("click", removeAudio);
  $("startRecording").addEventListener("click", startRecording);
  $("stopRecording").addEventListener("click", stopRecording);
  window.addEventListener("resize", resizeRenderer);
  if ("speechSynthesis" in window) {
    populateVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", populateVoices);
    window.setTimeout(populateVoices, 700);
  }
}


let aiMotionSpeed = 1;
let aiMotionIntensity = 1;
let aiBeatTimers = [];

function inferEngineMotion(performancePlan) {
  const text = [
    performancePlan?.primary_action, performancePlan?.preparation,
    performancePlan?.body_language, performancePlan?.interaction,
    performancePlan?.recovery,
    ...(Array.isArray(performancePlan?.action_beats) ? performancePlan.action_beats.map(beat => [beat?.action, beat?.body_pose, beat?.gesture].join(" ")) : [])
  ].filter(Boolean).join(" ").toLowerCase();
  if (/fly|soar|take off|පියාසර|පියාඹ/.test(text)) return "fly";
  if (/jump|leap|spring into|පනි|පැන/.test(text)) return "jump";
  if (/run|sprint|chase|දිව|දුව/.test(text)) return "run";
  if (/attack|strike|sword|punch|kick|fight|සටන්|පහර|කඩුව/.test(text)) return "attack";
  if (/cast|spell|magic|summon|energy|මන්ත්‍ර|මැජික්|ශක්ති/.test(text)) return "cast";
  if (/hit|stagger|recoil|stumble|පහර වැදී/.test(text)) return "hit";
  if (/wave|greet|salute|අත වන|ආචාර/.test(text)) return "wave";
  if (/dance|celebrat|නට|නර්තන/.test(text)) return "dance";
  if (/bow|bend respectfully|නමස්කාර|හිස නම/.test(text)) return "bow";
  if (/kneel|one knee|දණ ගස/.test(text)) return "kneel";
  if (/crouch|duck down|squat|පහත් වෙ/.test(text)) return "crouch";
  if (/point|pointing|indicate|පෙන්ව|ඇඟිල්ල දිගු/.test(text)) return "point";
  if (/cheer|raise both arms|ප්‍රීති|ජයග්‍රහණ/.test(text)) return "cheer";
  if (/look around|search the area|scan the room|වටපිට|සොයමින් බල/.test(text)) return "lookaround";
  if (/sneak|tiptoe|move quietly|හොරෙන්|සෙමින් පියවර/.test(text)) return "sneak";
  if (/stretch|relax|yawn|දිග හැර|ඇඟ මැලි/.test(text)) return "stretch";
  if (/walk|approach|step forward|retreat|move toward|ඇවිද|ගමන්|ඉදිරියට|පසුපසට/.test(text)) return "walk";
  return "idle";
}

function applyAIMovementPath(path) {
  if (!activeRoot || !path || typeof path !== "object") return;
  const start = String(path.start_position || "").toLowerCase();
  const end = String(path.end_position || "").toLowerCase();
  const facing = String(path.facing_direction || "").toLowerCase();
  const travel = String(path.travel_style || "").toLowerCase();
  const positionFor = (value) => {
    const x = /far left|stage left|to the left|වම/.test(value) ? -2.2
      : /far right|stage right|to the right|දකුණ/.test(value) ? 2.2
      : /slightly left|left side/.test(value) ? -0.9
      : /slightly right|right side/.test(value) ? 0.9 : 0;
    const z = /back|behind|retreat|පසුපස/.test(value) ? -1.8
      : /front|forward|approach|ඉදිරිය/.test(value) ? 1.0 : 0;
    return { x, z };
  };
  const destination = positionFor(end);
  if (end && !/current position|hold position|stationary|same place/.test(end)) {
    activeRoot.position.x = destination.x;
    activeRoot.position.z = destination.z;
  } else if (start && /center|middle|centre/.test(start)) {
    activeRoot.position.x = 0;
    activeRoot.position.z = 0;
  }
  if (/left|වම/.test(facing)) activeRoot.rotation.y = -0.55;
  else if (/right|දකුණ/.test(facing)) activeRoot.rotation.y = 0.55;
  else if (/away|behind|පිටුපස/.test(facing)) activeRoot.rotation.y = Math.PI;
  else if (/camera|front|audience|කැමරා|ඉදිරි/.test(facing)) activeRoot.rotation.y = 0;
  if (/slow|careful|hesitant|gradual|සෙමින්/.test(travel)) aiMotionSpeed = Math.min(aiMotionSpeed, 0.78);
  else if (/fast|rapid|sprint|sudden|ඉක්මනින්/.test(travel)) aiMotionSpeed = Math.max(aiMotionSpeed, 1.25);
}

function findImportedClipForAction(actionText) {
  const text = String(actionText || '').toLowerCase();
  if (!Array.isArray(importedClips) || !importedClips.length) return null;
  const aliases = [
    ['walk', /walk|approach|step forward/],
    ['run', /run|sprint|chase/],
    ['jump', /jump|leap|hop/],
    ['idle', /idle|stand still|wait/],
    ['wave', /wave|greet/],
    ['dance', /dance/],
    ['sit', /sit|take a seat/],
    ['stand', /stand up|rise/],
    ['turn', /turn around|rotate/],
    ['look', /look around|search/],
    ['nod', /nod|agree/],
    ['bow', /bow/],
    ['fly', /fly|soar/],
    ['clap', /clap|applaud/],
    ['cheer', /cheer|celebrate/],
    ['sneak', /sneak|tiptoe/]
  ];
  const wanted = aliases.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  if (!wanted.length) return null;
  const index = importedClips.findIndex(clip => {
    const name = String(clip?.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
    return wanted.some(term => name.includes(term));
  });
  return index >= 0 ? 'clip:' + index : null;
}
function applyAICamera(direction, cinematic = {}) {
  if (!camera || !orbit || !direction) return;
  const size = String(direction.shot_size || "").toLowerCase();
  const angle = String(direction.angle || "").toLowerCase();
  const movement = String(direction.movement || "").toLowerCase();
  const path = String(cinematic.camera_path || "locked").toLowerCase();
  const distance = /extreme close|close.?up|close up/.test(size) ? 4.8
    : /wide|establishing|long shot/.test(size) ? 10.2 : 7.6;
  const from = camera.position.clone();
  const fromTarget = orbit.target.clone();
  const to = new THREE.Vector3(
    /left/.test(angle) ? -1.2 : /right/.test(angle) ? 1.2 : 0,
    /high|overhead|top.?down/.test(angle) ? 4.2 : /low/.test(angle) ? 1.35 : 2.7,
    distance
  );
  const toTarget = new THREE.Vector3(0, /close.?up/.test(size) ? 1.65 : 1.35, 0);
  if (/pan left/.test(movement) || path === "truck" && /left/.test(movement)) to.x -= 1.0;
  else if (/pan right/.test(movement) || path === "truck" && /right/.test(movement)) to.x += 1.0;
  if (path === "dolly") to.z *= 0.78;
  if (path === "truck") to.x += /left/.test(movement) ? -0.9 : 0.9;
  if (path === "orbit") {
    to.x += /left/.test(movement) ? -1.0 : 1.0;
    to.z *= 0.9;
  }
  if (path === "tilt") to.y += /down|low/.test(movement) ? -0.55 : 0.55;
  const focalLength = clamp(Number(cinematic.lens_mm) || 50, 18, 135);
  camera.fov = clamp(2 * Math.atan(24 / (2 * focalLength)) * 180 / Math.PI, 15, 75);
  camera.updateProjectionMatrix();
  camera.rotation.z = /dutch|tilt/.test(movement) ? (/left/.test(movement) ? 0.08 : -0.08) : 0;
  const duration = clamp(Number(cinematic.transition_seconds) || 0.8, 0.25, 3.0);
  aiCameraMotion = {
    from, to, fromTarget, toTarget, elapsed: 0, duration,
    active: path !== "locked" || from.distanceTo(to) > 0.05
  };
  if (!aiCameraMotion.active) {
    camera.position.copy(to);
    orbit.target.copy(toTarget);
  }
  orbit.update();
}

function updateAICameraMotion(delta) {
  if (!aiCameraMotion?.active) return;
  aiCameraMotion.elapsed += delta;
  const t = clamp(aiCameraMotion.elapsed / aiCameraMotion.duration, 0, 1);
  const eased = t * t * (3 - 2 * t);
  camera.position.lerpVectors(aiCameraMotion.from, aiCameraMotion.to, eased);
  orbit.target.lerpVectors(aiCameraMotion.fromTarget, aiCameraMotion.toTarget, eased);
  if (t >= 1) aiCameraMotion.active = false;
}

function applyAICommand(command) {
  if (!command || typeof command !== "object") return;
  activeSpeakerId = typeof command.speaker_id === "string" ? command.speaker_id : null;
  const motions = new Set(["idle", "walk", "wave", "dance", "run", "jump", "attack", "fly", "cast", "hit", "bow", "kneel", "crouch", "point", "cheer", "lookaround", "sneak", "stretch"]);
  const expressions = new Set(["neutral", "happy", "sad", "angry", "surprised"]);
  const environments = new Set(["night", "sunset", "studio"]);
  const basePerformancePlan = command.performance && typeof command.performance === "object" ? command.performance : null;
  const primaryId = actorStage?.getPrimaryId();
  const primaryActorPlan = Array.isArray(command.actor_performances)
    ? command.actor_performances.find((actor) => actor?.character_id === primaryId) || command.actor_performances[0]
    : null;
  const performancePlan = basePerformancePlan && primaryActorPlan
    ? {
        ...basePerformancePlan,
        primary_action: primaryActorPlan.primary_action || basePerformancePlan.primary_action,
        action_beats: Array.isArray(primaryActorPlan.action_beats) && primaryActorPlan.action_beats.length
          ? primaryActorPlan.action_beats : basePerformancePlan.action_beats,
        body_language: primaryActorPlan.body_language || basePerformancePlan.body_language,
        facial_acting: primaryActorPlan.facial_acting || basePerformancePlan.facial_acting,
        gaze_target: primaryActorPlan.gaze_target || basePerformancePlan.gaze_target
      }
    : basePerformancePlan;
  const inferredMotion = performancePlan ? inferEngineMotion(performancePlan) : command.motion;
  if (motions.has(inferredMotion)) applyMotion(inferredMotion);
  if (expressions.has(command.expression)) applyExpression(command.expression);
  if (performancePlan) {
    aiBeatTimers.forEach(timer => clearTimeout(timer));
    aiBeatTimers = [];
    const applyBeat = (beatText, intensityValue, facialText = "") => {
      const importedMotion = findImportedClipForAction(beatText);
      const beatMotion = importedMotion || inferEngineMotion({ primary_action: beatText });
      applyMotion(beatMotion);
      const intensity = Number(intensityValue);
      aiMotionIntensity = Number.isFinite(intensity) ? Math.max(0.2, Math.min(1, intensity)) : 0.75;
      aiMotionSpeed = /slow|careful|hesitant|gradual/i.test(beatText) ? 0.72
        : /fast|rapid|swift|sudden|quick/i.test(beatText) ? 1.35 : 1;
      const face = String(facialText || performancePlan.facial_acting || "").toLowerCase();
      if (/angry|furious|rage|කෝප/.test(face)) applyExpression("angry");
      else if (/sad|fearful|worried|දුක|බිය/.test(face)) applyExpression("sad");
      else if (/surpris|shock|wide eyes|පුදුම/.test(face)) applyExpression("surprised");
      else if (/smile|happy|joy|සතුට/.test(face)) applyExpression("happy");
      else if (/neutral|calm|relax/i.test(face)) applyExpression("neutral");
    };
    const beats = Array.isArray(performancePlan.action_beats) ? performancePlan.action_beats.slice(0, 5) : [];
    if (beats.length) {
      beats.forEach((beat, index) => {
        const text = [beat.action, beat.body_pose, beat.gesture].filter(Boolean).join(" ");
        const runBeat = () => applyBeat(text || performancePlan.primary_action, beat.intensity, performancePlan.facial_acting);
        const delay = Math.max(0, Math.min(30, Number(beat.offset_seconds) || 0)) * 1000;
        if (delay === 0 && index === 0) runBeat();
        else aiBeatTimers.push(window.setTimeout(runBeat, delay));
      });
    } else {
      applyBeat(performancePlan.primary_action || "", 0.75, performancePlan.facial_acting);
    }
  }
  if (Array.isArray(command.actor_performances)) actorStage?.applyPerformances(command.actor_performances);
  if (command.camera_direction) applyAICamera(command.camera_direction, command.cinematic || {});
  if (performancePlan?.movement_path) applyAIMovementPath(performancePlan.movement_path);
  if (command.stage_blocking) actorStage?.applyStageBlocking(command.stage_blocking);
  if (environments.has(command.environment)) {
    $("backgroundSelect").value = command.environment;
    setEnvironment(command.environment);
  }
  if (typeof command.grid === "boolean") {
    $("showGrid").checked = command.grid;
    if (grid) grid.visible = command.grid;
  }
  if (typeof command.dialogue === "string" && command.dialogue.length <= 1600) {
    $("dialogueText").value = command.dialogue;
  }
}

async function runEngineTimeline(shots) {
  const started = await startRecording();
  if (!started) {
    if (window.parent !== window) window.parent.postMessage({ type: "nd-engine:timeline-error", error: "Recording could not start." }, location.origin);
    return;
  }
  try {
    const timeline = shots.slice(0, 120);
    for (let index = 0; index < timeline.length; index += 1) {
      const shot = timeline[index];
      applyAICommand(shot);
      const seconds = Math.max(1, Math.min(30, Number(shot.duration_seconds) || 5));
      const audioBlob = shot.audio_blob instanceof Blob ? shot.audio_blob : null;
      if (audioBlob && audioBlob.size) {
        const file = new File([audioBlob], "nd-dialogue-" + (index + 1) + ".mp3", { type: audioBlob.type || "audio/mpeg" });
        loadAudio(file);
        const audio = $("dialogueAudio");
        await new Promise((resolve) => {
          let settled = false;
          let safetyTimer = null;
          const finish = () => {
            if (settled) return;
            settled = true;
            if (safetyTimer) clearTimeout(safetyTimer);
            audio.removeEventListener("error", finish);
            resolve();
          };
          const beginPlayback = async () => {
            const mediaDuration = Number.isFinite(audio.duration) ? audio.duration : 0;
            const holdMs = Math.max(seconds, mediaDuration) * 1000;
            safetyTimer = window.setTimeout(finish, Math.min(60000, holdMs + 250));
            try {
              await audio.play();
            } catch (error) {
              console.warn("ND ENGINE dialogue autoplay was blocked:", error);
              safetyTimer = window.setTimeout(finish, seconds * 1000);
            }
          };
          audio.addEventListener("error", finish, { once: true });
          if (audio.readyState >= 1) beginPlayback();
          else audio.addEventListener("loadedmetadata", beginPlayback, { once: true });
        });
      } else {
        await new Promise((resolve) => window.setTimeout(resolve, seconds * 1000));
      }
      if (window.parent !== window) window.parent.postMessage({
        type: "nd-engine:timeline-progress",
        index: index + 1,
        total: timeline.length
      }, location.origin);
    }
  } catch (error) {
    console.error("ND ENGINE timeline render failed:", error);
    if (window.parent !== window) window.parent.postMessage({
      type: "nd-engine:timeline-error",
      error: String(error?.message || error).slice(0, 240)
    }, location.origin);
  } finally {
    $("dialogueAudio").pause();
    stopRecording();
    if (window.parent !== window) window.parent.postMessage({ type: "nd-engine:timeline-complete" }, location.origin);
  }
}

window.addEventListener("message", (event) => {
  if (event.origin !== location.origin || event.source !== window.parent) return;
  const message = event.data;
  if (!message || typeof message !== "object") return;
  if (message.type === "nd-engine:configure-output") {
    configureOutput(message.resolution, message.aspect_ratio);
  } else if (message.type === "nd-engine:apply") {
    applyAICommand(message.command);
    window.parent.postMessage({ type: "nd-engine:applied", requestId: message.requestId || null }, location.origin);
  } else if (message.type === "nd-engine:record-start") {
    startRecording();
  } else if (message.type === "nd-engine:audio-unlock") {
    ensureAudioGraph().then(() => audioContext?.resume()).catch((error) => {
      console.warn("ND ENGINE audio unlock failed:", error);
    });
  } else if (message.type === "nd-engine:render-timeline" && Array.isArray(message.shots)) {
    runEngineTimeline(message.shots.slice(0, 120));
  } else if (message.type === "nd-engine:record-stop") {
    stopRecording();
  } else if (message.type === "nd-engine:timeline" && Array.isArray(message.shots)) {
    const shots = message.shots.slice(0, 120);
    let index = 0;
    const next = () => {
      if (index >= shots.length) {
        window.parent.postMessage({ type: "nd-engine:timeline-complete" }, location.origin);
        return;
      }
      const shot = shots[index++];
      applyAICommand(shot);
      const duration = Math.max(1, Math.min(30, Number(shot.duration_seconds) || 5));
      window.parent.postMessage({ type: "nd-engine:timeline-progress", index, total: shots.length }, location.origin);
      window.setTimeout(next, duration * 1000);
    };
    next();
  }
});

try {
  initScene();
  bindControls();
} catch (error) {
  console.error("ND ENGINE initialization failed:", error);
  showEngineError("The 3D engine could not start. Check WebGL support and internet access, then reload this page.");
}

window.addEventListener("beforeunload", () => {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  if (currentAudioUrl) URL.revokeObjectURL(currentAudioUrl);
  if (modelObjectUrl) URL.revokeObjectURL(modelObjectUrl);
  if (renderer) renderer.dispose();
});