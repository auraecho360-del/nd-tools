const API="https://nd-tools2.auraecho360.workers.dev";
const APP_BUILD=Number("__ND_AI_BUILD_NUMBER__");
const RELEASES_API="https://api.github.com/repos/auraecho360-del/nd-tools/releases?per_page=30";
let latestApkUrl="";
let updateToastTimer=null;
function showUpdateToast(message){
  const toast=document.getElementById("updateToast");
  if(!toast)return;
  toast.textContent=message;
  toast.hidden=false;
  if(updateToastTimer)clearTimeout(updateToastTimer);
  updateToastTimer=setTimeout(()=>{toast.hidden=true;},3000);
}
async function checkForUpdates(manual=false){
  const button=document.getElementById("checkUpdates");
  if(manual&&button){button.disabled=true;button.textContent="Checking…";}
  try{
    const response=await fetch(RELEASES_API,{headers:{Accept:"application/vnd.github+json"}});
    if(!response.ok)throw new Error("Update check unavailable");
    const releases=await response.json();
    const latest=releases.filter(r=>!r.draft&&!r.prerelease&&/^nd-ai-android-build-\d+$/.test(r.tag_name))
      .sort((a,b)=>Number(b.tag_name.split("-").pop())-Number(a.tag_name.split("-").pop()))[0];
    const latestBuild=latest?Number(latest.tag_name.split("-").pop()):0;
    const apk=latest?.assets?.find(a=>a.name==="ND-AI-Android.apk");
    if(latestBuild>APP_BUILD&&apk){
      latestApkUrl=apk.browser_download_url;
      showUpdateToast("Update is available");
      if(manual){
        window.location.href=latestApkUrl;
      }
      return true;
    }
    latestApkUrl="";
    if(manual)showUpdateToast("ND AI is up to date");
    return false;
  }catch(error){
    console.warn("ND AI update check:",error);
    if(manual)showUpdateToast("Could not check for updates. Check your internet.");
    return false;
  }finally{
    if(manual&&button){button.disabled=false;button.textContent="Check for Updates";}
  }
}
const $=id=>document.getElementById(id);const history=[];
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===b));document.querySelectorAll(".page").forEach(p=>p.classList.toggle("active",p.id===b.dataset.page));}));
async function api(path,body){const r=await fetch(API+path,{method:body?"POST":"GET",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"ND AI service error ("+r.status+")");return d;}
api("/health").then(()=> $("status").textContent="● Connected").catch(()=> $("status").textContent="● Service unavailable");
function buildPreviewDocument(answer){
  if(typeof answer!=="string")return null;
  const re=/\x60{3}([^\r\n]*)\r?\n?([\s\S]*?)\x60{3}/g;
  const blocks=[...answer.matchAll(re)].map(m=>({lang:(m[1]||"").trim().toLowerCase().split(/\s+/)[0],code:m[2].replace(/^\r?\n|\r?\n$/g,"")}));
  if(!blocks.length)return null;
  const html=blocks.find(b=>["html","htm","html5","xhtml"].includes(b.lang))||blocks.find(b=>/<!doctype\s+html|<html[\s>]|<body[\s>]/i.test(b.code));
  if(!html)return null;
  let page=html.code;
  const cssBlock=blocks.find(b=>b.lang==="css"),jsBlock=blocks.find(b=>["js","javascript"].includes(b.lang));
  if(cssBlock&&!/<style[\s>]/i.test(page)){const style="<style>"+cssBlock.code.replace(/<\/style/gi,"<\\/style")+"</style>";page=/<\/head>/i.test(page)?page.replace(/<\/head>/i,style+"</head>"):style+page;}
  if(jsBlock&&!/<script[\s>]/i.test(page)){const script="<script>"+jsBlock.code.replace(/<\/script/gi,"<\\/script")+"</script>";page=/<\/body>/i.test(page)?page.replace(/<\/body>/i,script+"</body>"):page+script;}
  const policy='<meta http-equiv="Content-Security-Policy" content="default-src data: blob:; img-src data: blob: https:; media-src data: blob: https:; font-src data: blob: https:; style-src \'unsafe-inline\' data: blob: https:; script-src \'unsafe-inline\' blob: https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; connect-src \'none\'; form-action \'none\'; base-uri \'none\'">';
  if(/<head[^>]*>/i.test(page)){if(!/Content-Security-Policy/i.test(page))page=page.replace(/<head[^>]*>/i,t=>t+policy);}
  else page="<!doctype html><html><head>"+policy+"</head><body>"+page+"</body></html>";
  return page;
}
function openPreview(page,button){
  const overlay=document.createElement("div");overlay.className="nd-preview-overlay";overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");
  const dialog=document.createElement("section");dialog.className="nd-preview-dialog";
  const bar=document.createElement("header");bar.className="nd-preview-topbar";
  const title=document.createElement("strong");title.textContent="ND AI · Live Preview";
  const actions=document.createElement("div");actions.className="nd-preview-actions";
  const run=document.createElement("button");run.type="button";run.textContent="↻ Run again";
  const closeButton=document.createElement("button");closeButton.type="button";closeButton.textContent="✕ Close";closeButton.className="nd-preview-close";
  const frame=document.createElement("iframe");frame.className="nd-preview-popup-frame";frame.title="Interactive game preview";frame.setAttribute("sandbox","allow-scripts allow-forms allow-modals allow-pointer-lock");frame.setAttribute("referrerpolicy","no-referrer");frame.allow="autoplay; fullscreen";frame.srcdoc=page;
  const close=()=>{overlay.remove();document.removeEventListener("keydown",onKey);button?.focus();};const onKey=e=>{if(e.key==="Escape")close();};
  closeButton.addEventListener("click",close);run.addEventListener("click",()=>{frame.srcdoc=page;});overlay.addEventListener("click",e=>{if(e.target===overlay)close();});document.addEventListener("keydown",onKey);
  actions.append(run,closeButton);bar.append(title,actions);const hint=document.createElement("div");hint.className="nd-preview-hint";hint.textContent="Play the game inside this window. External network requests are restricted for safety.";
  dialog.append(bar,frame,hint);overlay.append(dialog);document.body.append(overlay);closeButton.focus();
}
function message(role,text){
  const el=document.createElement("div");el.className="message "+role;
  if(role==="assistant"){
    const re=/\x60{3}([^\r\n]*)\r?\n?([\s\S]*?)\x60{3}/g;let cursor=0,match;
    while((match=re.exec(text))!==null){
      if(match.index>cursor){const p=document.createElement("div");p.textContent=text.slice(cursor,match.index).trim();el.append(p);}
      const lang=(match[1]||"code").trim().split(/\s+/)[0]||"code";const code=match[2].replace(/^\r?\n|\r?\n$/g,"");
      const section=document.createElement("section");section.className="assistant-code-block";
      const label=document.createElement("div");label.className="assistant-code-label";label.textContent=lang.toUpperCase();
      const pre=document.createElement("pre"),codeEl=document.createElement("code");codeEl.textContent=code;pre.append(codeEl);section.append(label,pre);el.append(section);cursor=re.lastIndex;
    }
    if(cursor<text.length||!el.childNodes.length){const p=document.createElement("div");p.textContent=text.slice(cursor).trim();if(p.textContent)el.append(p);}
    const page=buildPreviewDocument(text);
    if(page){const panel=document.createElement("section");panel.className="inline-code-preview";const heading=document.createElement("strong");heading.textContent="LIVE CODE PREVIEW";
      const button=document.createElement("button");button.type="button";button.className="preview-button";button.textContent="▶ Preview";button.addEventListener("click",()=>openPreview(page,button));
      panel.append(heading,button);el.append(panel);}
  }else el.textContent=text;
  $("messages").append(el);el.scrollIntoView({block:"nearest"});return el;
}
$("chatForm").addEventListener("submit",async e=>{e.preventDefault();const text=$("chatInput").value.trim();if(!text)return;$("chatInput").value="";message("user",text);history.push({role:"user",content:text});const wait=message("assistant","Thinking…");$("chatInput").disabled=true;try{const d=await api("/chat",{messages:history.slice(-12)});const answer=d.response||"No response received.";wait.textContent=answer;history.push({role:"assistant",content:answer});}catch(err){wait.textContent="Error: "+err.message;history.pop();}finally{$("chatInput").disabled=false;$("chatInput").focus();}});
$("makeImage").addEventListener("click",async()=>{const prompt=$("imagePrompt").value.trim();$("imageError").textContent="";$("imageResult").hidden=true;if(!prompt){$("imageError").textContent="Enter an image description.";return;}const b=$("makeImage");b.disabled=true;b.textContent="Generating…";try{const d=await api("/generate",{prompt});$("generatedImage").src=d.image;$("saveImage").href=d.image;$("imageResult").hidden=false;}catch(e){$("imageError").textContent=e.message;}finally{b.disabled=false;b.textContent="Generate Image";}});
$("makeVideo").addEventListener("click",async()=>{const prompt=$("videoPrompt").value.trim();$("videoError").textContent="";$("videoResult").hidden=true;if(!prompt){$("videoError").textContent="Enter a video description.";return;}const b=$("makeVideo");b.disabled=true;b.textContent="Submitting…";try{const task=await api("/video/create",{prompt,seconds:$("videoDuration").value,aspect_ratio:$("videoRatio").value});let url=task.video_data||task.video_url||null;if(!url&&task.video_id){b.textContent="Generating…";for(let i=0;i<90;i++){await new Promise(r=>setTimeout(r,10000));const s=await api("/video/status?video_id="+encodeURIComponent(task.video_id));if(s.video_data||s.video_url){url=s.video_data||s.video_url;break;}if(["failed","error"].includes(String(s.status).toLowerCase()))throw Error("Pollinations could not complete this video.");}}if(!url)throw Error("Video is taking longer than expected.");$("generatedVideo").src=url;$("saveVideo").href=url;$("videoResult").hidden=false;}catch(e){$("videoError").textContent=e.message;}finally{b.disabled=false;b.textContent="Generate Video";}});

document.getElementById("checkUpdates")?.addEventListener("click",()=>checkForUpdates(true));
checkForUpdates();


/* ND AI unified live support for Android. */
let supportSession=null,supportConversationId=localStorage.getItem("nd-ai-support-conversation")||"",supportPollTimer=null,supportEmailPending="";
try{supportSession=JSON.parse(localStorage.getItem("nd-ai-support-session")||"null");}catch(_){supportSession=null;}
async function supportAuth(path,body){
  const cfg=window.ND_SUPABASE_CONFIG||{};
  const response=await fetch(cfg.url.replace(/\/$/,"")+path,{method:"POST",headers:{apikey:cfg.anonKey,"Content-Type":"application/json"},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.msg||data.message||data.error_description||"Account verification failed.");
  return data;
}
async function refreshSupportSession(){
  if(!supportSession?.refresh_token)throw new Error("Please sign in again.");
  const cfg=window.ND_SUPABASE_CONFIG||{};
  const response=await fetch(cfg.url.replace(/\/$/,"")+"/auth/v1/token?grant_type=refresh_token",{method:"POST",headers:{apikey:cfg.anonKey,"Content-Type":"application/json"},body:JSON.stringify({refresh_token:supportSession.refresh_token})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.access_token)throw new Error("Your support session expired. Please sign in again.");
  supportSession=data;localStorage.setItem("nd-ai-support-session",JSON.stringify(supportSession));return supportSession;
}
async function supportApi(path,body){
  if(!supportSession?.access_token)throw new Error("Please sign in first.");
  const send=()=>fetch(API+path,{method:body?"POST":"GET",headers:{"Content-Type":"application/json",Authorization:"Bearer "+supportSession.access_token},body:body?JSON.stringify(body):undefined});
  let response=await send();
  if(response.status===401&&supportSession.refresh_token){await refreshSupportSession();response=await send();}
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||"Live Support is unavailable.");
  return data;
}
function supportError(message){$("supportError").textContent=message||"";}
$("supportSendCode")?.addEventListener("click",async()=>{
  try{supportEmailPending=$("supportEmail").value.trim();if(!supportEmailPending)throw new Error("Enter your account email.");await supportAuth("/auth/v1/otp",{email:supportEmailPending,create_user:true});supportError("Verification code sent. Check your email.");}
  catch(e){supportError(e.message);}
});
$("supportVerify")?.addEventListener("click",async()=>{
  try{
    supportSession=await supportAuth("/auth/v1/verify",{email:supportEmailPending,token:$("supportCode").value.trim(),type:"email"});
    if(!supportSession.access_token)throw new Error("Email verification failed.");
    localStorage.setItem("nd-ai-support-session",JSON.stringify(supportSession));
    $("supportLogin").hidden=true;$("supportChat").hidden=false;
    $("supportSignedIn").textContent="Signed in as "+(supportSession.user?.email||supportEmailPending);
    supportError("");if(supportConversationId)await refreshSupportMessages();
    if(supportPollTimer)clearInterval(supportPollTimer);
    supportPollTimer=setInterval(()=>refreshSupportMessages().catch(e=>supportError(e.message)),7000);
  }catch(e){supportError(e.message);}
});
async function refreshSupportMessages(){
  if(!supportConversationId)return;
  const d=await supportApi("/api/support/messages?conversation_id="+encodeURIComponent(supportConversationId));
  const box=$("supportMessages");box.replaceChildren();
  (d.messages||[]).forEach(m=>{const el=document.createElement("div");el.className="message "+m.sender_type;el.textContent=(m.sender_type==="agent"?"LIVE AGENT: ":m.sender_type==="ai"?"ND AI: ":"")+m.body;box.append(el);});
  box.scrollTop=box.scrollHeight;
}
$("supportSend")?.addEventListener("click",async()=>{
  const message=$("supportText").value.trim();if(!message)return;
  const button=$("supportSend");button.disabled=true;
  try{
    const d=await supportApi("/api/support/request",{channel:"apk",message});
    supportConversationId=d.conversation_id;localStorage.setItem("nd-ai-support-conversation",supportConversationId);
    $("supportText").value="";supportError("Message sent. You can continue chatting here.");await refreshSupportMessages();
  }catch(e){supportError(e.message);}finally{button.disabled=false;}
});
// Restore a previously verified customer session and support conversation.
if(supportSession?.access_token){
  $("supportLogin").hidden=true;$("supportChat").hidden=false;
  $("supportSignedIn").textContent="Signed in as "+(supportSession.user?.email||"ND AI account");
  if(supportConversationId)refreshSupportMessages().catch(e=>supportError(e.message));
  supportPollTimer=setInterval(()=>refreshSupportMessages().catch(e=>supportError(e.message)),7000);
}

