(() => {
  const $ = id => document.getElementById(id);
  const statusText = $("statusText"), statusDot = $("statusDot");
  const localVideo = $("localVideo"), remoteVideo = $("remoteVideo");
  let localStream = null, peer = null, activeCall = null, pendingCall = null;
  let peerPromise = null, activeMode = "voice", localVideoTrack = null, cameraFacing = "user", cameraSwitchBusy = false;
  const TURN_CREDENTIALS_URL = "https://nd-tools.auraecho360.workers.dev/turn-credentials";

  let ringContext = null, ringTimer = null, ringOscillators = [];
  function stopRingtone() {
    if (ringTimer) clearInterval(ringTimer);
    ringTimer = null;
    ringOscillators.forEach(osc => { try { osc.stop(); } catch (_) {} });
    ringOscillators = [];
  }
  function ringPulse() {
    if (!ringContext || ringContext.state !== "running") return;
    const now = ringContext.currentTime;
    [0, 0.42].forEach(offset => {
      const osc = ringContext.createOscillator();
      const gain = ringContext.createGain();
      osc.type = "sine"; osc.frequency.value = 740;
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.11, now + offset + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.24);
      osc.connect(gain); gain.connect(ringContext.destination);
      osc.start(now + offset); osc.stop(now + offset + 0.26);
      ringOscillators.push(osc);
      osc.onended = () => { ringOscillators = ringOscillators.filter(item => item !== osc); };
    });
  }
  async function unlockCallAudio() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      if (!ringContext) ringContext = new AudioContextClass();
      if (ringContext.state === "suspended") await ringContext.resume();
    } catch (_) {}
  }
  function startRingtone() {
    stopRingtone();
    unlockCallAudio().then(() => {
      if (!ringContext || ringContext.state !== "running" || !pendingCall) return;
      ringPulse();
      ringTimer = setInterval(ringPulse, 1800);
    });
  }
  function playMessageTone() {
    unlockCallAudio().then(() => {
      if (!ringContext || ringContext.state !== "running") return;
      const now = ringContext.currentTime;
      const osc = ringContext.createOscillator(), gain = ringContext.createGain();
      osc.type = "sine"; osc.frequency.value = 920;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.07, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(gain); gain.connect(ringContext.destination);
      osc.start(now); osc.stop(now + 0.2);
    });
  }
  window.ND_CALL_START_RINGTONE = startRingtone;
  window.ND_CALL_STOP_RINGTONE = stopRingtone;
  window.ND_CALL_MESSAGE_TONE = playMessageTone;


  // Full-screen call stage shared by the website, Electron and Capacitor wrappers.
  const callStage = document.createElement("section");
  callStage.id = "ndCallStage";
  callStage.className = "nd-call-stage";
  callStage.setAttribute("aria-label", "Full-screen ND CALL");
  callStage.innerHTML = '<div class="nd-call-stage-top"><span>ND CALL</span><span id="ndCallStageStatus">Connecting…</span><button type="button" id="ndCallFullscreen" aria-label="Toggle full screen">⛶</button></div><button type="button" class="nd-call-stage-surface" id="ndCallStageSurface" aria-label="Show call controls"></button><div class="nd-call-stage-controls" id="ndCallStageControls"></div>';
  document.body.appendChild(callStage);
  const callVideoGrid = document.querySelector("#view-calls .video-grid");
  const callControls = document.querySelector("#view-calls .call-live-controls");
  // Keep incoming-call UI above every ND CALL view, including an open chat.
  const incomingPopup = $("incomingBox");
  if (incomingPopup) {
    incomingPopup.classList.add("nd-incoming-call-popup");
    incomingPopup.setAttribute("role", "alertdialog");
    incomingPopup.setAttribute("aria-live", "assertive");
    document.body.appendChild(incomingPopup);
  }
  const callStageSurface = $("ndCallStageSurface");
  const callStageControls = $("ndCallStageControls");
  if (callVideoGrid) callStage.insertBefore(callVideoGrid, callStageSurface);
  if (callControls) callStageControls.appendChild(callControls);
  let callControlsTimer = null;
  function showCallStage() {
    callStage.classList.add("active", "controls-visible");
    $("ndCallStageStatus").textContent = activeMode === "video" ? "Video call" : "Voice call";
    document.body.classList.add("nd-call-stage-open");
  }
  function hideCallStage() {
    callStage.classList.remove("active", "controls-visible");
    document.body.classList.remove("nd-call-stage-open");
    if (document.fullscreenElement === callStage) document.exitFullscreen?.().catch?.(()=>{});
    if (callControlsTimer) clearTimeout(callControlsTimer);
  }
  function revealCallControls() {
    callStage.classList.add("controls-visible");
    if (callControlsTimer) clearTimeout(callControlsTimer);
    callControlsTimer = setTimeout(() => {
      if (activeCall) callStage.classList.remove("controls-visible");
    }, 4500);
  }
  callStageSurface.addEventListener("click", revealCallControls);
  callStage.addEventListener("click", event => {
    if (event.target === callStage) revealCallControls();
  });
  $("ndCallFullscreen").addEventListener("click", event => {
    event.stopPropagation();
    if (!document.fullscreenElement) callStage.requestFullscreen?.().catch(()=>{});
    else document.exitFullscreen?.().catch(()=>{});
    revealCallControls();
  });
  callStageControls.addEventListener("click", event => event.stopPropagation());
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && callStage.classList.contains("active") && !document.fullscreenElement) revealCallControls();
  });


  const setStatus = (message, online = false) => {
    statusText.textContent = message;
    statusDot.classList.toggle("online", online);
  };
  const setHelp = message => { $("helpText").textContent = message; };
  function showLocalVideo(stream) {
    localVideo.srcObject = stream;
    $("localPlaceholder").hidden = !!stream.getVideoTracks().length && stream.getVideoTracks()[0].enabled;
  }
  function showRemoteVideo(stream) {
    remoteVideo.srcObject = stream;
    const hasVideo = !!stream.getVideoTracks().some(track => track.enabled);
    $("remotePlaceholder").textContent = hasVideo ? "" : "Voice call connected";
    $("remotePlaceholder").hidden = hasVideo;
    remoteVideo.play().catch(() => {});
  }
  function setCameraState(on) {
    $("localPlaceholder").hidden = !!on;
    $("toggleCamera").textContent = on ? "Turn video off" : "Turn video on";
  }
  function stopLocalMedia() {
    if (localStream) localStream.getTracks().forEach(track => { try { track.stop(); } catch (_) {} });
    localStream = null; localVideoTrack = null; localVideo.srcObject = null;
    $("localPlaceholder").hidden = false;
    $("enableDevices").textContent = "Enable camera & microphone";
    $("callFriend").disabled = !peer?.open;
    $("answerCall").disabled = false;
    $("toggleMic").disabled = true; $("toggleCamera").disabled = true; $("switchCamera").disabled = true; $("switchCamera").disabled = true;
  }
  function clearRemoteMedia() {
    remoteVideo.srcObject = null;
    $("remotePlaceholder").hidden = false;
  }
  function finishCall() {
    stopRingtone();
    hideCallStage();
    const call = activeCall; activeCall = null;
    if (call) call.close();
    clearRemoteMedia(); stopLocalMedia();
    $("endCall").disabled = true;
    $("toggleMic").disabled = true; $("toggleCamera").disabled = true;
    setStatus("Call ended", !!peer?.open);
    setHelp("Call ended. Your microphone and camera are off.");
  }
  function bindCall(call, mode) {
    activeCall = call; activeMode = mode || call.metadata?.mode || "voice";
    showCallStage();
    $("endCall").disabled = false;
    $("toggleMic").disabled = false; $("toggleCamera").disabled = false; $("switchCamera").disabled = !localVideoTrack;
    call.on("stream", showRemoteVideo);
    call.on("close", () => {
      if (activeCall === call) {
        activeCall = null; stopRingtone(); hideCallStage(); clearRemoteMedia(); stopLocalMedia();
        $("endCall").disabled = true;
        setStatus("Call ended", !!peer?.open);
        setHelp("The call ended. Your camera and microphone are off.");
      }
    });
    call.on("error", error => {
      setHelp(error.message || "The call could not connect.");
      if (activeCall === call) finishCall();
    });
  }
  async function setupPeer() {
    if (peer?.open) return peer;
    if (peerPromise) return peerPromise;
    const permanentId = window.ND_CALL_PERMANENT_ID;
    if (!/^\d{6}$/.test(String(permanentId || ""))) {
      throw new Error("Your permanent 6-digit ND CALL ID is not ready. Sign in again.");
    }
    peerPromise = (async () => {
      let config;
      try {
        const response = await fetch(TURN_CREDENTIALS_URL, {cache:"no-store"});
        if (!response.ok) throw new Error("TURN unavailable");
        const data = await response.json();
        if (Array.isArray(data.iceServers) && data.iceServers.length) config = {iceServers:data.iceServers,sdpSemantics:"unified-plan"};
      } catch { setHelp("Relay server unavailable. Trying a direct connection; some networks may not connect."); }
      return new Promise((resolve,reject) => {
        if (!window.Peer) { reject(new Error("Call service did not load. Refresh and try again.")); return; }
        const options = {host:"0.peerjs.com",port:443,path:"/",secure:true};
        if (config) options.config = config;
        const candidate = new Peer(String(permanentId), options);
        peer = candidate;
        candidate.on("open", id => {
          $("myId").textContent = id; $("copyId").disabled = false;
          $("callFriend").disabled = !localStream;
          setStatus("Online — permanent ID connected", true);
          resolve(candidate);
        });
        candidate.on("call", call => {
          pendingCall = call;
          startRingtone();
          const mode = call.metadata?.mode === "video" ? "video" : "voice";
          $("incomingText").textContent = "Incoming " + mode + " call from " + call.peer;
          $("incomingBox").hidden = false; setStatus("Incoming " + mode + " call");
        });
        candidate.on("error", error => {
          if (error.type === "unavailable-id") {
            reject(new Error("This permanent ID is already active on another device. Close ND CALL on that device, then retry."));
          } else reject(new Error(error.message || "Could not connect to the call service."));
        });
        candidate.on("disconnected", () => setStatus("Connection interrupted"));
        candidate.on("close", () => { if (peer === candidate) peer = null; });
      });
    })().finally(() => { peerPromise = null; });
    return peerPromise;
  }
  async function prepareMedia(mode) {
    await unlockCallAudio();
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera and microphone need the secure HTTPS ND CALL website.");
    }
    if (localStream) localStream.getTracks().forEach(t => t.stop());
    try {
      // A video track is negotiated at call start, then remains disabled for voice calls.
      // This permits an in-call video upgrade without restarting the call.
      localStream = await navigator.mediaDevices.getUserMedia({audio:true,video:true});
      localVideoTrack = localStream.getVideoTracks()[0] || null;
      if (localVideoTrack) localVideoTrack.enabled = mode === "video";
    } catch (error) {
      if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError")
        throw new Error("Allow camera and microphone access in your browser or Android app settings.");
      if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError")
        throw new Error("A camera or microphone was not found on this device.");
      throw new Error(error.message || "Could not start camera and microphone.");
    }
    showLocalVideo(localStream);
    setCameraState(mode === "video");
    $("enableDevices").textContent = "Camera & microphone ready";
    await setupPeer();
    $("callFriend").disabled = false;
  }
  async function startCall(id, mode) {
    if (!/^\d{6}$/.test(String(id || ""))) { setHelp("A valid permanent 6-digit contact ID is required."); return; }
    if (!localStream || !peer?.open) await prepareMedia(mode);
    if (String(id) === $("myId").textContent) { setHelp("You cannot call your own ID."); return; }
    activeMode = mode;
    if (window.ND_CALL_SEND_PUSH && window.ND_CALL_ACTIVE_CONVERSATION_ID) {
      try { await window.ND_CALL_SEND_PUSH("call", window.ND_CALL_ACTIVE_CONVERSATION_ID); }
      catch (error) { console.warn("ND CALL incoming-call alert:", error); }
    }
    const call = peer.call(String(id), localStream, {metadata:{mode}});
    if (!call) { setHelp("Could not start the call. Check the contact ID."); return; }
    bindCall(call, mode);
    setStatus((mode === "video" ? "Video" : "Voice") + " calling " + id + "…");
    $("incomingBox").hidden = true;
  }
  window.NDCall = { startCall };
  window.ND_CALL_WAKE_ON_OPEN = () => setupPeer();
  $("enableDevices").addEventListener("click", async () => {
    $("enableDevices").disabled = true; setStatus("Preparing call connection…");
    try { await prepareMedia("voice"); setHelp("Your permanent ND CALL ID is ready. You can make and receive calls."); }
    catch (error) { setStatus("Could not connect"); setHelp(error.message); }
    finally { $("enableDevices").disabled = false; }
  });
  $("friendId").addEventListener("input", e => e.target.value = e.target.value.replace(/\D/g,"").slice(0,6));
  $("callFriend").addEventListener("click", () => startCall($("friendId").value.trim(),"video").catch(e=>setHelp(e.message)));
  $("copyId").addEventListener("click", async () => {
    const id = $("myId").textContent; if (!/^\d{6}$/.test(id)) return;
    try { await navigator.clipboard.writeText(id); $("copyId").textContent="Copied"; }
    catch { setHelp("Your permanent ID is " + id + ". Copy it manually."); }
  });
  $("answerCall").addEventListener("click", async () => {
    if (!pendingCall) return;
    const call = pendingCall, mode = call.metadata?.mode === "video" ? "video" : "voice";
    pendingCall = null; stopRingtone(); $("incomingBox").hidden = true;
    try {
      if (!localStream) await prepareMedia(mode);
      call.answer(localStream); bindCall(call,mode);
      setStatus("Connected — " + mode + " call",true);
    } catch (error) { setHelp(error.message); call.close(); }
  });
  $("declineCall").addEventListener("click", () => {
    stopRingtone();
    if (pendingCall) pendingCall.close(); pendingCall=null;
    $("incomingBox").hidden=true; setStatus("Call declined",!!peer?.open);
  });
  $("toggleMic").addEventListener("click", () => {
    const tracks = localStream?.getAudioTracks() || [];
    if (!tracks.length) return;
    const enabled = !tracks[0].enabled; tracks.forEach(t=>t.enabled=enabled);
    $("toggleMic").textContent = enabled ? "Mute mic" : "Unmute mic";
    $("toggleMic").classList.toggle("is-off", !enabled);
  });
  async function switchCamera() {
    if (!localStream || !localVideoTrack || cameraSwitchBusy) return;
    cameraSwitchBusy = true;
    $("switchCamera").disabled = true;
    const oldTrack = localVideoTrack;
    const wasEnabled = oldTrack.enabled;
    try {
      const nextFacing = cameraFacing === "environment" ? "user" : "environment";
      let cameraStream;
      try {
        cameraStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: nextFacing } },
          audio: false
        });
      } catch (_) {
        const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
        const currentId = oldTrack.getSettings().deviceId;
        const nextDevice = devices.find(d => d.deviceId !== currentId);
        if (!nextDevice) throw new Error("A second camera is not available on this device.");
        cameraStream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: nextDevice.deviceId } },
          audio: false
        });
      }
      const nextTrack = cameraStream.getVideoTracks()[0];
      if (!nextTrack) throw new Error("Could not open the other camera.");
      nextTrack.enabled = wasEnabled;
      const sender = activeCall?.peerConnection?.getSenders?.().find(item => item.track?.kind === "video");
      if (sender) await sender.replaceTrack(nextTrack);
      localStream.removeTrack(oldTrack);
      localStream.addTrack(nextTrack);
      oldTrack.stop();
      localVideoTrack = nextTrack;
      cameraFacing = nextTrack.getSettings().facingMode || (cameraFacing === "user" ? "environment" : "user");
      showLocalVideo(localStream);
      setCameraState(wasEnabled);
      setHelp(cameraFacing === "environment" ? "Back camera selected." : "Front camera selected.");
    } catch (error) {
      setHelp(error.message || "Could not switch camera.");
    } finally {
      cameraSwitchBusy = false;
      $("switchCamera").disabled = !localVideoTrack;
    }
  }
  $("switchCamera").addEventListener("click", switchCamera);
  $("toggleCamera").addEventListener("click", () => {
    if (!localVideoTrack) { setHelp("Camera is not available on this device."); return; }
    const enabled = !localVideoTrack.enabled;
    localVideoTrack.enabled = enabled; setCameraState(enabled);
    $("toggleCamera").classList.toggle("is-off", !enabled);
    $("toggleCamera").disabled = false;
  });
  $("endCall").addEventListener("click", finishCall);
  function showView(name) {
    document.querySelectorAll(".wa-view").forEach(v=>v.classList.toggle("active",v.id==="view-"+name));
    document.querySelectorAll(".wa-nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.view===name));
  }
  document.querySelectorAll(".wa-nav-btn,.wa-profile-shortcut").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
  $("backToChats")?.addEventListener("click",()=>{ $("view-chats").classList.remove("chat-open"); });
  const choice=$("callChoice");
  function openCallChoice() {
    if (!window.ND_CALL_ACTIVE_FRIEND_ID) { setHelp("Open a conversation first."); return; }
    $("callChoiceContact").textContent="Calling ND CALL ID "+window.ND_CALL_ACTIVE_FRIEND_ID;
    choice.hidden=false;
  }
  $("chatCallShortcut").addEventListener("click",openCallChoice);
  $("closeCallChoice").addEventListener("click",()=>choice.hidden=true);
  $("startVoiceCall").addEventListener("click",async()=>{
    choice.hidden=true; showView("calls");
    try { await startCall(window.ND_CALL_ACTIVE_FRIEND_ID,"voice"); }
    catch(error){setHelp(error.message);}
  });
  $("startVideoCall").addEventListener("click",async()=>{
    choice.hidden=true; showView("calls");
    try { await startCall(window.ND_CALL_ACTIVE_FRIEND_ID,"video"); }
    catch(error){setHelp(error.message);}
  });
  $("contactCallBtn")?.addEventListener("click",()=>{
    const id=$("contactFriendId").value.trim();
    if(!/^\d{6}$/.test(id)){ $("contactFriendId").focus(); return; }
    window.ND_CALL_ACTIVE_FRIEND_ID=id; openCallChoice();
  });
  $("contactChatBtn")?.addEventListener("click",()=>{
    const id=$("contactFriendId").value.trim();
    if(/^\d{6}$/.test(id)) $("startChatButton").click();
  });
  window.addEventListener("beforeunload",()=>{
    if(activeCall)activeCall.close(); if(pendingCall)pendingCall.close();
    if(peer)peer.destroy(); stopLocalMedia();
  });
})();
