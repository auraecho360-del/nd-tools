import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function actorIdFromFilename(name) {
  return String(name || "").replace(/\.(glb|gltf)$/i, "").trim().toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
}

function actionClipIndex(clips, description) {
  const text = String(description || "").toLowerCase();
  const aliases = [
    ["walk", /walk|approach|step forward/],
    ["run", /run|sprint|chase/],
    ["jump", /jump|leap|hop/],
    ["idle", /idle|stand still|wait|listen/],
    ["wave", /wave|greet/],
    ["dance", /dance/],
    ["sit", /sit|take a seat/],
    ["stand", /stand up|rise/],
    ["turn", /turn around|rotate/],
    ["look", /look around|search/],
    ["nod", /nod|agree/],
    ["bow", /bow/],
    ["fly", /fly|soar/],
    ["clap", /clap|applaud/],
    ["cheer", /cheer|celebrate/],
    ["sneak", /sneak|tiptoe/]
  ];
  const wanted = aliases.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  if (!wanted.length) return -1;
  return clips.findIndex((clip) => {
    const name = String(clip?.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ");
    return wanted.some((term) => name.includes(term));
  });
}

export class NDActorStage {
  constructor(scene) {
    this.scene = scene;
    this.loader = new GLTFLoader();
    this.actors = new Map();
    this.primaryId = "primary";
  }

  setPrimary(root, mixer, clips = [], actorId = "primary") {
    for (const [existingId, actor] of this.actors) {
      if (actor.primary) this.actors.delete(existingId);
    }
    const id = actorIdFromFilename(actorId) || "primary";
    this.primaryId = id;
    let boneCount = 0;
    root.traverse((node) => { if (node.isBone) boneCount += 1; });
    this.actors.set(id, {
      id, root, mixer, clips, bones: boneCount, primary: true, timers: [],
      playingClip: false, fallbackMotion: "idle", phase: Math.random() * Math.PI * 2,
      baseY: root.position.y, baseRotationY: root.rotation.y
    });
  }

  clearExtras() {
    for (const [id, actor] of this.actors) {
      if (actor.primary) continue;
      actor.timers.forEach((timer) => clearTimeout(timer));
      if (actor.mixer) actor.mixer.stopAllAction();
      this.scene.remove(actor.root);
      if (actor.objectUrl) URL.revokeObjectURL(actor.objectUrl);
      actor.root.traverse((node) => {
        if (node.geometry) node.geometry.dispose();
        if (node.material) {
          const materials = Array.isArray(node.material) ? node.material : [node.material];
          materials.forEach((material) => {
            Object.values(material).forEach((value) => {
              if (value && value.isTexture) value.dispose();
            });
            material.dispose();
          });
        }
      });
      this.actors.delete(id);
    }
  }

  async loadFiles(fileList) {
    const files = Array.from(fileList || []).slice(0, 7);
    const results = [];
    for (const file of files) {
      if (!/\.glb$/i.test(file.name)) {
        results.push({ name: file.name, ok: false, reason: "Use self-contained .GLB files." });
        continue;
      }
      const id = actorIdFromFilename(file.name);
      if (!id || id === this.primaryId || this.actors.has(id)) {
        results.push({ name: file.name, ok: false, reason: "The actor ID is empty or already loaded." });
        continue;
      }
      const objectUrl = URL.createObjectURL(file);
      try {
        const gltf = await this.loader.loadAsync(objectUrl);
        const root = gltf.scene;
        const box = new THREE.Box3().setFromObject(root);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const largest = Math.max(size.x, size.y, size.z) || 1;
        const scale = 2.8 / largest;
        root.scale.setScalar(scale);
        root.position.x -= center.x * scale;
        root.position.z -= center.z * scale;
        const fitted = new THREE.Box3().setFromObject(root);
        root.position.y -= fitted.min.y;
        root.position.x = (this.actors.size % 3 - 1) * 1.8;
        this.scene.add(root);
        const mixer = gltf.animations?.length ? new THREE.AnimationMixer(root) : null;
        const morphEntries = [];
        const jawEntries = [];
        const rigBones = [];
        let boneCount = 0;
        root.traverse((node) => {
          if (node.isBone) {
            boneCount += 1;
            const name = String(node.name || "").toLowerCase();
            rigBones.push({ node, name, base: node.rotation.clone() });
            if (name.includes("jaw")) jawEntries.push({ node, base: node.rotation.clone() });
          }
          if (node.isMesh && node.morphTargetDictionary && node.morphTargetInfluences) {
            for (const [name, morphIndex] of Object.entries(node.morphTargetDictionary)) {
              morphEntries.push({
                node, index: morphIndex,
                name: name.toLowerCase().replace(/[^a-z0-9]/g, ""),
                base: node.morphTargetInfluences[morphIndex] || 0
              });
            }
          }
        });
        this.actors.set(id, {
          id, root, mixer, clips: gltf.animations || [], bones: boneCount, morphEntries, jawEntries, rigBones, primary: false, timers: [],
          playingClip: false, fallbackMotion: "idle", phase: Math.random() * Math.PI * 2,
          baseY: root.position.y, baseRotationY: root.rotation.y, objectUrl
        });
        results.push({ name: file.name, id, ok: true, clips: gltf.animations?.length || 0 });
      } catch (error) {
        console.error("ND ENGINE cast actor load failed:", error);
        results.push({ name: file.name, id, ok: false, reason: "Could not load this GLB model." });
        URL.revokeObjectURL(objectUrl);
      }
    }
    return results;
  }

  getPrimaryId() {
    return this.primaryId;
  }

  hasActor(characterId) {
    return this.actors.has(actorIdFromFilename(characterId));
  }

  isPrimary(characterId) {
    return this.actors.get(actorIdFromFilename(characterId))?.primary === true;
  }

  applyActorExpression(actor, description = "") {
    if (!actor) return;
    const text = String(description || "").toLowerCase();
    const aliases = {
      happy: ["happy", "joy", "smile"],
      sad: ["sad", "sorrow", "worried"],
      angry: ["angry", "mad", "furious"],
      surprised: ["surprised", "astonished", "surprise"],
      neutral: []
    };
    const expression = /happy|joy|smile|සතුට/.test(text) ? "happy"
      : /sad|sorrow|worried|දුක|බිය/.test(text) ? "sad"
      : /angry|mad|furious|කෝප/.test(text) ? "angry"
      : /surpris|astonish|shock|පුදුම/.test(text) ? "surprised" : "neutral";
    actor.expression = expression;
    for (const entry of actor.morphEntries || []) {
      const isMouth = ["mouthopen", "jawopen", "visemeaa", "moutha", "vrcvaa", "aa"]
        .some((name) => entry.name.includes(name));
      if (isMouth) continue;
      const active = aliases[expression].some((alias) => entry.name.includes(alias));
      entry.node.morphTargetInfluences[entry.index] = active ? 0.68 : entry.base;
    }
  }

  updateAudioLevel(characterId, level) {
    const actor = this.resolveActor(characterId);
    if (!actor || actor.primary) return;
    const amount = clamp(Number(level) || 0, 0, 1);
    const mouthNames = ["mouthopen", "jawopen", "visemeaa", "moutha", "vrcvaa", "aa"];
    for (const entry of actor.morphEntries || []) {
      if (mouthNames.some((name) => entry.name.includes(name))) {
        entry.node.morphTargetInfluences[entry.index] = Math.max(entry.base, amount);
      }
    }
    for (const jaw of actor.jawEntries || []) {
      jaw.node.rotation.x = jaw.base.x + amount * 0.22;
    }
  }

  resolveActor(characterId, fallbackToPrimary = false) {
    const id = actorIdFromFilename(characterId);
    return this.actors.get(id) || (fallbackToPrimary ? this.actors.get(this.primaryId) : null);
  }

  applyStageBlocking(stageBlocking) {
    const entries = Array.isArray(stageBlocking?.actors) ? stageBlocking.actors.slice(0, 8) : [];
    if (!entries.length) return;
    const assigned = new Set();
    let primaryAssigned = false;
    for (const entry of entries) {
      let actor = this.resolveActor(entry.character_id);
      if (actor?.primary) primaryAssigned = true;
      if (!actor && !primaryAssigned) {
        actor = this.actors.get(this.primaryId);
        if (actor) primaryAssigned = true;
      }
      if (!actor || assigned.has(actor.id)) continue;
      assigned.add(actor.id);
      const x = clamp(Number(entry.screen_position?.x) || 0, -1, 1);
      const depth = clamp(Number(entry.screen_position?.depth) || 0, -1, 1);
      const position = { x: x * 2.25, z: -depth * 1.6 };
      actor.root.visible = true;
      actor.root.position.x = position.x;
      actor.root.position.z = position.z;
      const facing = String(entry.facing_target || "").toLowerCase();
      if (/camera|audience|front|කැමරා|ඉදිරි/.test(facing)) actor.root.rotation.y = 0;
      else {
        const target = entries.find((candidate) =>
          candidate.character_id !== entry.character_id &&
          (facing.includes(String(candidate.character_id).toLowerCase()) ||
           String(entry.relationship_to_other_actors || "").toLowerCase().includes(String(candidate.character_id).toLowerCase()))
        );
        if (target) {
          const targetX = clamp(Number(target.screen_position?.x) || 0, -1, 1) * 2.25;
          actor.root.rotation.y = targetX >= position.x ? 0.28 : -0.28;
        } else if (/left|වම/.test(facing)) actor.root.rotation.y = -0.4;
        else if (/right|දකුණ/.test(facing)) actor.root.rotation.y = 0.4;
        else {
          const nearest = entries
            .filter((candidate) => candidate.character_id !== entry.character_id)
            .sort((a, b) => Math.abs(clamp(Number(a.screen_position?.x) || 0, -1, 1) * 2.25 - position.x)
              - Math.abs(clamp(Number(b.screen_position?.x) || 0, -1, 1) * 2.25 - position.x))[0];
          if (nearest) {
            const targetX = clamp(Number(nearest.screen_position?.x) || 0, -1, 1) * 2.25;
            actor.root.rotation.y = targetX >= position.x ? 0.28 : -0.28;
          }
        }
      }
      actor.baseRotationY = actor.root.rotation.y;
    }
    for (const actor of this.actors.values()) {
      if (!actor.primary) actor.root.visible = assigned.has(actor.id);
    }
  }

  playActorPerformance(actor, performance) {
    if (!actor || actor.primary || !performance) return;
    actor.timers.forEach((timer) => clearTimeout(timer));
    actor.timers = [];
    const run = (description, intensity = 0.7) => {
      this.applyActorExpression(actor, performance.facial_acting || description);
      const clipIndex = actionClipIndex(actor.clips, description);
      if (actor.mixer) actor.mixer.stopAllAction();
      actor.playingClip = clipIndex >= 0 && Boolean(actor.mixer);
      if (actor.playingClip) actor.mixer.clipAction(actor.clips[clipIndex]).reset().fadeIn(0.18).play();
      actor.fallbackMotion = /run|sprint|දිව|දුව/i.test(description) ? "run"
        : /walk|approach|ගමන්|ඇවිද/i.test(description) ? "walk"
        : /jump|leap|පනි/i.test(description) ? "jump"
        : /fly|soar|පියාසර/i.test(description) ? "fly"
        : /dance|නට/i.test(description) ? "dance" : "idle";
      actor.intensity = clamp(Number(intensity) || 0.7, 0.2, 1);
    };
    const beats = Array.isArray(performance.action_beats) ? performance.action_beats.slice(0, 5) : [];
    if (!beats.length) {
      run(performance.primary_action || performance.body_language || "idle", 0.7);
      return;
    }
    beats.forEach((beat, index) => {
      const description = [beat.action, beat.body_pose, beat.gesture].filter(Boolean).join(" ");
      const delay = clamp(Number(beat.offset_seconds) || 0, 0, 30) * 1000;
      const play = () => run(description || performance.primary_action, beat.intensity);
      if (delay === 0 && index === 0) play();
      else actor.timers.push(window.setTimeout(play, delay));
    });
  }

  applyPerformances(performances) {
    if (!Array.isArray(performances)) return;
    let primaryAssigned = false;
    performances.slice(0, 8).forEach((performance) => {
      let actor = this.resolveActor(performance?.character_id);
      if (!actor && !primaryAssigned) {
        actor = this.actors.get(this.primaryId);
        if (actor) primaryAssigned = true;
      }
      if (actor?.primary) primaryAssigned = true;
      if (actor) this.playActorPerformance(actor, performance);
    });
  }

  update(delta, elapsed) {
    for (const actor of this.actors.values()) {
      if (actor.mixer && !actor.primary) actor.mixer.update(delta);
      if (actor.primary || actor.playingClip || !actor.root.visible) continue;
      const time = elapsed + actor.phase;
      const motion = actor.fallbackMotion;
      const phaseSpeed = motion === "run" ? 10 : motion === "walk" ? 6 : 2;
      const phase = time * phaseSpeed;
      actor.root.position.y = actor.baseY + (motion === "jump"
        ? Math.max(0, Math.sin(time * 3) * 0.55)
        : motion === "fly" ? 0.65 + Math.sin(time * 2) * 0.08 : Math.sin(time * 2) * 0.025);
      actor.root.rotation.y = actor.baseRotationY + (
        motion === "walk" || motion === "run" ? Math.sin(phase) * 0.035 * actor.intensity
          : motion === "dance" ? Math.sin(time * 2) * 0.18
            : motion === "idle" ? Math.sin(time * 0.7) * 0.012 : 0
      );
      const stride = motion === "run" ? 0.58 : motion === "walk" ? 0.34 : 0;
      for (const entry of actor.rigBones || []) {
        if (entry.name.includes("head") || entry.name.includes("neck")) {
          entry.node.rotation.y = entry.base.y + Math.sin(time * 0.8) * 0.035;
        } else if (entry.name.includes("thigh") || entry.name.includes("upleg")) {
          const side = entry.name.includes("left") || entry.name.includes("l_") ? 1 : -1;
          entry.node.rotation.x = entry.base.x + Math.sin(phase) * stride * side;
        } else if (entry.name.includes("upperarm") || entry.name.includes("arm")) {
          const side = entry.name.includes("left") || entry.name.includes("l_") ? 1 : -1;
          entry.node.rotation.x = entry.base.x + Math.sin(phase + Math.PI) * stride * 0.65 * side;
        }
      }
    }
  }

  status() {
    return Array.from(this.actors.values()).map((actor) => ({
      id: actor.id, primary: actor.primary, clips: actor.clips.length, bones: actor.bones || 0
    }));
  }
}
