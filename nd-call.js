(() => {
  const $ = id => document.getElementById(id);
  const statusText=$("statusText"), statusDot=$("statusDot"), localVideo=$("localVideo"), remoteVideo=$("remoteVideo");
  let localStream=null, peer=null, activeCall=null, pendingCall=null;
  const setStatus=(message,online=false)=>{statusText.textContent=message;statusDot.classList.toggle("online",online)};
  const setHelp=message=>$("helpText").textContent=message;
  const peerOptions={host:"0.peerjs.com",port:443,path:"/",secure:true,debug:1};

  async function listDevices(){
    const devices=await navigator.mediaDevices.enumerateDevices();
    const fill=(id,kind,label)=>{const select=$(id),old=select.value;select.innerHTML="";devices.filter(d=>d.kind===kind).forEach((d,i)=>{const o=document.createElement("option");o.value=d.deviceId;o.textContent=d.label||label+" "+(i+1);select.appendChild(o)});if(old)select.value=old};
    fill("cameraSelect","videoinput","Camera");fill("micSelect","audioinput","Microphone");fill("speakerSelect","audiooutput","Speaker");
  }
  function attachRemote(stream){remoteVideo.srcObject=stream;$("remotePlaceholder").hidden=true;remoteVideo.play().catch(()=>{});}
  function clearCall(){if(activeCall){activeCall.close();activeCall=null}remoteVideo.srcObject=null;$("remotePlaceholder").hidden=false;$("endCall").disabled=true;setStatus("Ready for another call",!!peer?.open)}
  function setupPeer(){
    return new Promise((resolve,reject)=>{
      if(peer&&peer.open){resolve(peer);return}
      if(!window.Peer){reject(new Error("ND CALL connection library did not load. Refresh and try again."));return}
      peer=new Peer(String(Math.floor(100000+Math.random()*900000)),peerOptions);
      peer.on("open",id=>{$("myId").textContent=id;$("copyId").disabled=false;$("callFriend").disabled=false;$("startCall").disabled=false;setStatus("Connected to ND CALL network",true);resolve(peer)});
      peer.on("call",call=>{pendingCall=call;$("incomingText").textContent="Incoming call from "+call.peer;$("incomingBox").hidden=false;setStatus("Incoming call")});
      peer.on("error",err=>{if(err.type==="unavailable-id"){const oldPeer=peer;peer=null;if(oldPeer)oldPeer.destroy();setStatus("Choosing another 6-digit ID…");setupPeer().catch(e=>setHelp(e.message));return}setStatus("Connection error: "+err.type);setHelp(err.message||"Check your internet connection and try again.")});
      peer.on("disconnected",()=>setStatus("Signalling connection lost. Reconnecting…"));
      peer.on("close",()=>setStatus("ND CALL connection closed"));
    });
  }
  async function enableDevices(){
    if(!navigator.mediaDevices?.getUserMedia){throw new Error("Camera and microphone access needs a modern browser and HTTPS.")};
    const cameraId=$("cameraSelect").value,micId=$("micSelect").value;
    localStream=await navigator.mediaDevices.getUserMedia({video:cameraId?{deviceId:{exact:cameraId}}:true,audio:micId?{deviceId:{exact:micId}}:true});
    localVideo.srcObject=localStream;await listDevices();await setupPeer();
    $("enableDevices").textContent="Devices enabled";$("startCall").disabled=false;$("callFriend").disabled=false;
    setHelp("Share your ND CALL ID with your friend. They can call you using that ID.");
  }
  function startOutgoing(){
    const id=$("friendId").value.trim();if(!id){setHelp("Enter your friend's ND CALL ID first.");return}
    if(!localStream){setHelp("Enable your camera and microphone first.");return}
    const call=peer.call(id,localStream);if(!call){setHelp("Could not start the call. Check the ID.");return}
    bindCall(call);setStatus("Calling "+id+"…");
  }
  function bindCall(call){
    activeCall=call;call.on("stream",attachRemote);call.on("close",clearCall);call.on("error",e=>{setHelp(e.message||"Call failed.");clearCall()});
    $("endCall").disabled=false;
  }
  $("enableDevices").addEventListener("click",async()=>{try{await enableDevices()}catch(e){setStatus("Could not enable devices");setHelp(e.message||"Allow camera and microphone access, then try again.")}});
  $("startCall").addEventListener("click",async()=>{try{if(!localStream)await enableDevices();setHelp("Your call ID is ready. Share it with a friend or enter their ID below.")}catch(e){setHelp(e.message)}});
  $("callFriend").addEventListener("click",startOutgoing);
  $("endCall").addEventListener("click",()=>{clearCall();setStatus("Call ended")});
  $("copyId").addEventListener("click",async()=>{try{await navigator.clipboard.writeText($("myId").textContent);$("copyId").textContent="Copied";setTimeout(()=>$("copyId").textContent="Copy ID",1600)}catch(e){setHelp("Select and copy your call ID manually.")}});
  $("answerCall").addEventListener("click",()=>{if(!pendingCall||!localStream){setHelp("Enable your devices before answering.");return}const call=pendingCall;pendingCall=null;$("incomingBox").hidden=true;call.answer(localStream);bindCall(call);setStatus("Connecting call…")});
  $("declineCall").addEventListener("click",()=>{if(pendingCall)pendingCall.close();pendingCall=null;$("incomingBox").hidden=true;setStatus("Call declined")});
  $("speakerSelect").addEventListener("change",async()=>{if(typeof remoteVideo.setSinkId==="function"&&$("speakerSelect").value){try{await remoteVideo.setSinkId($("speakerSelect").value)}catch(e){setHelp("This browser does not allow selecting that speaker.")}}else{setHelp("Speaker selection is not supported by this browser; using the system default.")}});
  $("cameraSelect").addEventListener("change",async()=>{if(!localStream)return;try{const s=await navigator.mediaDevices.getUserMedia({video:$("cameraSelect").value?{deviceId:{exact:$("cameraSelect").value}}:true,audio:false});const track=s.getVideoTracks()[0],old=localStream.getVideoTracks()[0];if(activeCall?.peerConnection){const sender=activeCall.peerConnection.getSenders().find(x=>x.track?.kind==="video");if(sender)await sender.replaceTrack(track)}if(old){localStream.removeTrack(old);old.stop()}localStream.addTrack(track);localVideo.srcObject=localStream}catch(e){setHelp("Could not switch camera: "+e.message)}});
  $("micSelect").addEventListener("change",async()=>{if(!localStream)return;try{const s=await navigator.mediaDevices.getUserMedia({audio:$("micSelect").value?{deviceId:{exact:$("micSelect").value}}:true,video:false});const track=s.getAudioTracks()[0],old=localStream.getAudioTracks()[0];if(activeCall?.peerConnection){const sender=activeCall.peerConnection.getSenders().find(x=>x.track?.kind==="audio");if(sender)await sender.replaceTrack(track)}if(old){localStream.removeTrack(old);old.stop()}localStream.addTrack(track)}catch(e){setHelp("Could not switch microphone: "+e.message)}});
  window.addEventListener("beforeunload",()=>{if(activeCall)activeCall.close();if(peer)peer.destroy();if(localStream)localStream.getTracks().forEach(t=>t.stop())});
  if(!window.isSecureContext)setHelp("Open ND CALL using its HTTPS website address to allow camera and microphone access.");
})();