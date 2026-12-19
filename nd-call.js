(() => {
  const $ = id => document.getElementById(id);
  const statusText = $("statusText"), statusDot = $("statusDot");
  const localVideo = $("localVideo"), remoteVideo = $("remoteVideo");
  let localStream = null, peer = null, activeCall = null, pendingCall = null;
  let peerPromise = null, attempts = 0;
  const TURN_CREDENTIALS_URL = "https://nd-tools.auraecho360.workers.dev/turn-credentials";

  const setStatus = (message, online = false) => {
    statusText.textContent = message;
    statusDot.classList.toggle("online", online);
  };
  const setHelp = message => { $("helpText").textContent = message; };

  function showLocalVideo(stream) {
    localVideo.srcObject = stream;
    $("localPlaceholder").hidden = true;
  }
  function showRemoteVideo(stream) {
    remoteVideo.srcObject = stream;
    $("remotePlaceholder").hidden = true;
    remoteVideo.play().catch(() => {});
  }
  function stopLocalMedia() {
    if (localStream) {
      localStream.getTracks().forEach(track => {
        try { track.stop(); } catch (_) {}
      });
      localStream = null;
    }
    localVideo.srcObject = null;
    $("localPlaceholder").hidden = false;
    $("enableDevices").textContent = "Enable camera & microphone";
    $("callFriend").disabled = !peer?.open;
    $("answerCall").disabled = false;
  }

  function clearRemoteMedia() {
    remoteVideo.srcObject = null;
    $("remotePlaceholder").hidden = false;
  }

  function finishCall() {
    const call = activeCall;
    activeCall = null;
    if (call) call.close();
    clearRemoteMedia();
    stopLocalMedia();
    $("endCall").disabled = true;
    setStatus("Call ended — camera and microphone are off", !!peer?.open);
    setHelp("Call ended. Your camera and microphone have been turned off.");
  }
  function bindCall(call) {
    activeCall = call;
    $("endCall").disabled = false;
    call.on("stream", showRemoteVideo);
    call.on("close", () => {
      if (activeCall === call) {
        activeCall = null;
        clearRemoteMedia();
        stopLocalMedia();
        $("endCall").disabled = true;
        setStatus("Call ended — camera and microphone are off", !!peer?.open);
        setHelp("The call ended. Your camera and microphone have been turned off.");
      }
    });
    call.on("error", error => {
      setHelp(error.message || "The call could not connect.");
      if (activeCall === call) finishCall();
    });
  }

  function setupPeer() {
    if (peer?.open) return Promise.resolve(peer);
    if (peerPromise) return peerPromise;
    peerPromise = (async () => {
      let peerConfig = null;
      try {
        const turnResponse = await fetch(TURN_CREDENTIALS_URL, { cache: "no-store" });
        if (!turnResponse.ok) throw new Error("TURN credentials unavailable");
        const turnData = await turnResponse.json();
        if (!Array.isArray(turnData.iceServers) || !turnData.iceServers.length) {
          throw new Error("Invalid TURN settings");
        }
        peerConfig = { iceServers: turnData.iceServers, sdpSemantics: "unified-plan" };
      } catch {
        setHelp("TURN relay is not configured yet. Trying a direct connection; some networks may still fail.");
      }
      return await new Promise((resolve, reject) => {
      if (!window.Peer) {
        reject(new Error("Connection service did not load. Refresh and try again."));
        return;
      }
      attempts = 0;
      const createId = () => {
        attempts += 1;
        if (attempts > 40) {
          peerPromise = null;
          reject(new Error("Could not get a free 6-digit ID. Please try again."));
          return;
        }
        const id = String(100000 + Math.floor(Math.random() * 900000));
        const peerOptions = {host:"0.peerjs.com", port:443, path:"/", secure:true};
        if (peerConfig) peerOptions.config = peerConfig;
        const candidate = new Peer(id, peerOptions);
        peer = candidate;
        candidate.on("open", openedId => {
          if (!/^[0-9]{6}$/.test(openedId)) {
            candidate.destroy();
            peer = null;
            peerPromise = null;
            reject(new Error("The service did not accept a 6-digit ID. Please retry."));
            return;
          }
          peerPromise = null;
          $("myId").textContent = openedId;
          const profileId = $("profileId");
          if (profileId) profileId.textContent = openedId;
          $("copyId").disabled = false;
          $("callFriend").disabled = false;
          setStatus("Connected — your ID is ready", true);
          resolve(candidate);
        });
        candidate.on("call", call => {
          pendingCall = call;
          $("incomingText").textContent = "Incoming call from " + call.peer;
          $("incomingBox").hidden = false;
          setStatus("Incoming call");
        });
        candidate.on("error", error => {
          if (error.type === "unavailable-id") {
            candidate.destroy();
            if (peer === candidate) peer = null;
            createId();
            return;
          }
          if (peer === candidate) peer = null;
          peerPromise = null;
          reject(new Error(error.message || "Could not connect to the call service."));
          setStatus("Connection error");
        });
        candidate.on("disconnected", () => setStatus("Connection interrupted — reconnecting…"));
        candidate.on("close", () => {
          if (peer === candidate) peer = null;
        });
      };
      createId();
      });
    })().finally(() => { peerPromise = null; });
    return peerPromise;
  }

  async function enableDevices() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera and microphone require the HTTPS website. Open https://nd-tools.vercel.app/nd-call.html in Chrome or Edge.");
    }
    if (!localStream) {
      try {
        localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      } catch (error) {
        if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
          throw new Error("Camera or microphone permission was blocked. In your browser address bar, open Site settings → Camera and Microphone → Allow, then reload ND CALL.");
        }
        if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
          throw new Error("No camera or microphone was found. Connect or enable a camera and microphone, then try again.");
        }
        if (error.name === "NotReadableError" || error.name === "TrackStartError") {
          throw new Error("Your camera or microphone may be in use by another app. Close apps using them and try again.");
        }
        throw new Error(error.message || "Could not start the camera and microphone.");
      }
      showLocalVideo(localStream);
    }
    $("enableDevices").textContent = "Camera & microphone enabled";
    await setupPeer();
    setHelp("Your 6-digit ID is ready. Share it with your friend to receive or make a call.");
  }

  function callFriend() {
    const id = $("friendId").value.trim();
    if (!/^[0-9]{6}$/.test(id)) {
      setHelp("Please enter exactly 6 numbers for your friend's ID.");
      return;
    }
    if (!localStream || !peer?.open) {
      setHelp("First enable your camera and microphone.");
      return;
    }
    if (id === $("myId").textContent) {
      setHelp("You cannot call your own ID.");
      return;
    }
    const call = peer.call(id, localStream);
    if (!call) {
      setHelp("Could not start the call. Check the 6-digit ID.");
      return;
    }
    bindCall(call);
    setStatus("Calling " + id + "…");
  }

  $("enableDevices").addEventListener("click", async () => {
    $("enableDevices").disabled = true;
    setStatus("Preparing camera, microphone and your 6-digit ID…");
    try {
      await enableDevices();
    } catch (error) {
      setStatus("Could not connect");
      setHelp(error.message || "Allow camera and microphone access, then try again.");
    } finally {
      $("enableDevices").disabled = false;
    }
  });

  $("friendId").addEventListener("input", event => {
    event.target.value = event.target.value.replace(/\D/g, "").slice(0, 6);
  });
  $("callFriend").addEventListener("click", callFriend);
  $("copyId").addEventListener("click", async () => {
    const id = $("myId").textContent;
    if (!/^[0-9]{6}$/.test(id)) return;
    try {
      await navigator.clipboard.writeText(id);
      $("copyId").textContent = "Copied";
      setTimeout(() => { $("copyId").textContent = "Copy ID"; }, 1500);
    } catch {
      setHelp("Your ID is " + id + ". Select it and copy manually.");
    }
  });
  $("answerCall").addEventListener("click", () => {
    if (!pendingCall || !localStream) {
      setHelp("Enable your camera and microphone before answering.");
      return;
    }
    const call = pendingCall;
    pendingCall = null;
    $("incomingBox").hidden = true;
    call.answer(localStream);
    bindCall(call);
    setStatus("Connecting call…");
  });
  $("declineCall").addEventListener("click", () => {
    if (pendingCall) pendingCall.close();
    pendingCall = null;
    $("incomingBox").hidden = true;
    setStatus("Call declined", !!peer?.open);
  });
  $("endCall").addEventListener("click", finishCall);
  window.addEventListener("beforeunload", () => {
    if (activeCall) activeCall.close();
    if (pendingCall) pendingCall.close();
    if (peer) peer.destroy();
    stopLocalMedia();
  });
  if (!window.isSecureContext) {
    setHelp("Open ND CALL through its HTTPS website address to use your camera and microphone.");
  }

  // Workspace navigation
  function showView(name) {
    document.querySelectorAll(".wa-view").forEach(view => {
      view.classList.toggle("active", view.id === "view-" + name);
    });
    document.querySelectorAll(".wa-nav-btn").forEach(button => {
      button.classList.toggle("active", button.dataset.view === name);
    });
  }
  document.querySelectorAll(".wa-nav-btn, .wa-profile-shortcut").forEach(button => {
    button.addEventListener("click", () => showView(button.dataset.view));
  });
  document.querySelectorAll("[data-go]").forEach(button => {
    button.addEventListener("click", () => showView(button.dataset.go));
  });
  const contactId = $("contactFriendId");
  const contactCallButton = $("contactCallBtn");
  if (contactId) {
    contactId.addEventListener("input", () => {
      contactId.value = contactId.value.replace(/\D/g, "").slice(0, 6);
    });
  }
  if (contactCallButton) {
    contactCallButton.addEventListener("click", () => {
      const value = contactId.value.trim();
      if (!/^[0-9]{6}$/.test(value)) {
        contactId.focus();
        return;
      }
      $("friendId").value = value;
      showView("calls");
      if (!$("callFriend").disabled) callFriend();
      else setHelp("First enable your camera and microphone to start a call.");
    });
  }
  const sideSearch = $("sideSearch");
  if (sideSearch) {
    sideSearch.addEventListener("input", () => {
      const empty = document.querySelector(".wa-empty-list");
      if (empty) empty.style.opacity = sideSearch.value.trim() ? "0.55" : "1";
    });
  }

})();