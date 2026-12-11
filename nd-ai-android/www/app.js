const API="https://nd-ai-api-github.auraecho360.workers.dev";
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
    const latest=releases.filter(r=>!r.draft&&!r.prerelease&&/^nd-ai-android-build-\\d+$/.test(r.tag_name))
      .sort((a,b)=>Number(b.tag_name.split("-").pop())-Number(a.tag_name.split("-").pop()))[0];
    const latestBuild=latest?Number(latest.tag_name.split("-").pop()):0;
    const apk=latest?.assets?.find(a=>a.name==="ND-AI-Android.apk");
    if(latestBuild>APP_BUILD&&apk){
      latestApkUrl=apk.browser_download_url;
      showUpdateToast("Update is available");
      if(manual){
        window.open(latestApkUrl,"_blank","noopener");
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
function message(role,text){const el=document.createElement("div");el.className="message "+role;el.textContent=text;$("messages").append(el);el.scrollIntoView({block:"nearest"});return el;}
$("chatForm").addEventListener("submit",async e=>{e.preventDefault();const text=$("chatInput").value.trim();if(!text)return;$("chatInput").value="";message("user",text);history.push({role:"user",content:text});const wait=message("assistant","Thinking…");$("chatInput").disabled=true;try{const d=await api("/chat",{messages:history.slice(-12)});const answer=d.response||"No response received.";wait.textContent=answer;history.push({role:"assistant",content:answer});}catch(err){wait.textContent="Error: "+err.message;history.pop();}finally{$("chatInput").disabled=false;$("chatInput").focus();}});
$("makeImage").addEventListener("click",async()=>{const prompt=$("imagePrompt").value.trim();$("imageError").textContent="";$("imageResult").hidden=true;if(!prompt){$("imageError").textContent="Enter an image description.";return;}const b=$("makeImage");b.disabled=true;b.textContent="Generating…";try{const d=await api("/generate",{prompt});$("generatedImage").src=d.image;$("saveImage").href=d.image;$("imageResult").hidden=false;}catch(e){$("imageError").textContent=e.message;}finally{b.disabled=false;b.textContent="Generate Image";}});
$("makeVideo").addEventListener("click",async()=>{const prompt=$("videoPrompt").value.trim();$("videoError").textContent="";$("videoResult").hidden=true;if(!prompt){$("videoError").textContent="Enter a video description.";return;}const b=$("makeVideo");b.disabled=true;b.textContent="Submitting…";try{const task=await api("/video/create",{prompt,seconds:$("videoDuration").value,aspect_ratio:$("videoRatio").value});if(!task.video_id)throw Error("Video service did not return a task ID.");b.textContent="Generating…";let url=null;for(let i=0;i<90;i++){await new Promise(r=>setTimeout(r,10000));const s=await api("/video/status?video_id="+encodeURIComponent(task.video_id));if(["completed","success","succeeded"].includes(String(s.status).toLowerCase())){url=s.video_url;break;}if(["failed","error"].includes(String(s.status).toLowerCase()))throw Error("Video generation failed at the provider.");}if(!url)throw Error("Video is taking longer than expected.");$("generatedVideo").src=url;$("saveVideo").href=url;$("videoResult").hidden=false;}catch(e){$("videoError").textContent=e.message;}finally{b.disabled=false;b.textContent="Generate Video";}});
\ndocument.getElementById("checkUpdates")?.addEventListener("click",()=>checkForUpdates(true));
checkForUpdates();\n