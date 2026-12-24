document.addEventListener("DOMContentLoaded", function () {
  "use strict";

  const cards = document.querySelectorAll(".category-card");
  const categories = {
    "AI Tools": {
      description: "Create pictures and videos with the ND TOOLS AI studios.",
      links: [
        ["AI Picture Maker", "ai-picture-maker.html"],
        ["AI Video Maker", "ai-video-maker.html"]
      ]
    },
    "PDF Tools": {
      description: "Open the document workspace to merge, split, compress and convert PDFs.",
      links: [["Open PDF Tools", "pdf-tools.html"]]
    },
    "Image Tools": {
      description: "The standalone Image Tools card is currently hidden from the Tools section.",
      message: "This category is temporarily unavailable."
    },
    "Text Tools": {
      description: "Utilities for writing, counting and converting text.",
      buttons: [["Word Counter", "openWordCounter"], ["Morse / Binary / Hex Converter", "openCodeConverter"]]
    },
    "Productivity": {
      description: "Tools that help with calculations, development and everyday tasks.",
      buttons: [["Calculator", "openCalculator"], ["HTML Live Editor", "openHtmlLiveEditor"]]
    },
    "Other Tools": {
      description: "More useful utilities from ND TOOLS.",
      buttons: [["QR Generator & Scanner", "openQRTool"], ["Voice Pitch & Speed Controller", "openVoicePitch"]]
    }
  };

  const dialog = document.createElement("dialog");
  dialog.className = "nd-category-dialog";
  dialog.setAttribute("aria-labelledby", "ndCategoryTitle");
  dialog.innerHTML = `
    <div class="nd-category-header">
      <h2 id="ndCategoryTitle">Category</h2>
      <button type="button" class="nd-category-close" aria-label="Close category">×</button>
    </div>
    <p class="nd-category-description"></p>
    <div class="nd-category-content"></div>
  `;
  document.body.appendChild(dialog);

  const style = document.createElement("style");
  style.textContent = `
    .nd-category-dialog{width:min(480px,calc(100% - 28px));max-height:calc(100dvh - 28px);padding:24px;color:var(--text);background:var(--card);border:1px solid var(--border);border-radius:18px;box-shadow:0 20px 70px #0008;overflow:auto}
    .nd-category-dialog::backdrop{background:rgba(0,0,0,.76);backdrop-filter:blur(6px)}
    .nd-category-header{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:14px}
    .nd-category-header h2{margin:0;color:var(--text)}
    .nd-category-close{min-width:44px;min-height:44px;color:var(--text);background:var(--surface);border:1px solid var(--border);border-radius:10px;cursor:pointer}
    .nd-category-description{color:var(--muted);line-height:1.6}
    .nd-category-content{display:grid;gap:10px;margin-top:18px}
    .nd-category-tool{display:block;width:100%;padding:13px 14px;color:var(--text);text-align:left;background:var(--surface);border:1px solid var(--border);border-radius:10px;font:inherit;text-decoration:none;cursor:pointer}
    .nd-category-tool:hover{border-color:var(--primary)}
    .nd-category-status{padding:14px;color:var(--muted);background:var(--surface);border:1px solid var(--border);border-radius:10px;line-height:1.6}
    .category-card[role="button"]{cursor:pointer}
    .category-card[role="button"]:focus-visible{outline:3px solid var(--primary);outline-offset:4px}
  `;
  document.head.appendChild(style);

  const title=dialog.querySelector("#ndCategoryTitle");
  const description=dialog.querySelector(".nd-category-description");
  const content=dialog.querySelector(".nd-category-content");

  function addLink(label,url){
    const link=document.createElement("a");
    link.className="nd-category-tool";
    link.href=url;
    link.textContent=label+" →";
    content.appendChild(link);
  }
  function addButton(label,id){
    const target=document.getElementById(id);
    if(!target)return;
    const button=document.createElement("button");
    button.type="button";button.className="nd-category-tool";button.textContent=label+" →";
    button.addEventListener("click",()=>{dialog.close();target.click();});
    content.appendChild(button);
  }
  function showCategory(name){
    const item=categories[name];
    if(!item)return;
    title.textContent=name;description.textContent=item.description;content.replaceChildren();
    (item.links||[]).forEach(entry=>addLink(entry[0],entry[1]));
    (item.buttons||[]).forEach(entry=>addButton(entry[0],entry[1]));
    if(item.message){
      const note=document.createElement("div");note.className="nd-category-status";note.textContent=item.message;content.appendChild(note);
    }
    dialog.showModal();
  }

  cards.forEach(card=>{
    const heading=card.querySelector("h3");
    if(!heading)return;
    const name=heading.textContent.trim();
    card.setAttribute("role","button");card.setAttribute("tabindex","0");card.setAttribute("aria-haspopup","dialog");
    card.addEventListener("click",event=>{
      if(event.target instanceof Element && event.target.closest("a"))return;
      showCategory(name);
    });
    card.addEventListener("keydown",event=>{
      if(event.target!==card)return;
      if(event.key==="Enter"||event.key===" "){event.preventDefault();card.click();}
    });
  });

  dialog.querySelector(".nd-category-close").addEventListener("click",()=>dialog.close());
  dialog.addEventListener("click",event=>{if(event.target===dialog)dialog.close();});
  console.log("ND TOOLS Category Actions loaded.");
});
