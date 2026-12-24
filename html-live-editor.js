/* ND TOOLS — HTML Live Editor. Preview is isolated in a sandboxed iframe. */
(function(){
  "use strict";
  const dialog=document.getElementById("htmlLiveEditorDialog");
  if(!dialog)return;
  const open=document.getElementById("openHtmlLiveEditor");
  const close=document.getElementById("closeHtmlLiveEditor");
  const html=document.getElementById("htmlEditorMarkup");
  const css=document.getElementById("htmlEditorStyles");
  const jsCode=document.getElementById("htmlEditorScripts");
  const preview=document.getElementById("htmlEditorPreview");
  const status=document.getElementById("htmlEditorStatus");
  const run=document.getElementById("htmlEditorRun");
  const format=document.getElementById("htmlEditorFormat");
  const download=document.getElementById("htmlEditorDownload");
  const reset=document.getElementById("htmlEditorReset");
  if(!open||!close||!html||!css||!jsCode||!preview||!status||!run||!format||!download||!reset)return;
  const starter={html:"",css:"",js:""};
  let timer=0;
  function setStatus(message){status.textContent=message;}
  function buildDocument(){
    const safeCss=css.value.replace(/<\/style/gi,"<\\/style");
    const safeJs=jsCode.value.replace(/<\/script/gi,"<\\/script");
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+safeCss+'</style></head><body>'+html.value+'<script>'+safeJs+'</script></body></html>';
  }
  function render(){
    preview.srcdoc=buildDocument();
    setStatus("Preview updated · "+new Date().toLocaleTimeString());
  }
  function scheduleRender(){window.clearTimeout(timer);setStatus("Updating preview…");timer=window.setTimeout(render,350);}
  function resetEditors(){html.value=starter.html;css.value=starter.css;jsCode.value=starter.js;render();}
  open.addEventListener("click",function(event){event.preventDefault();dialog.showModal();render();});
  close.addEventListener("click",function(){dialog.close();});
  dialog.addEventListener("click",function(event){if(event.target===dialog)dialog.close();});
  [html,css,jsCode].forEach(function(editor){
    editor.addEventListener("input",scheduleRender);
    editor.addEventListener("keydown",function(event){
      if(event.key==="Tab"){
        event.preventDefault();
        const start=editor.selectionStart,end=editor.selectionEnd;
        editor.setRangeText("  ",start,end,"end");
        scheduleRender();
      }
    });
  });
  run.addEventListener("click",function(){window.clearTimeout(timer);render();});
  reset.addEventListener("click",function(){if(window.confirm("Clear all three editors?"))resetEditors();});
  format.addEventListener("click",function(){
    [html,css,jsCode].forEach(function(editor){
      editor.value=editor.value.replace(/>\s*</g,">\n<").replace(/;\s*/g,";\n").replace(/\{\s*/g,"{\n  ").replace(/\s*\}/g,"\n}").replace(/\n{3,}/g,"\n\n").trim();
    });
    render();
    setStatus("Basic formatting applied · Check the preview");
  });
  download.addEventListener("click",function(){
    const blob=new Blob([buildDocument()],{type:"text/html;charset=utf-8"});
    const url=URL.createObjectURL(blob);
    const link=document.createElement("a");
    link.href=url;link.download="nd-tools-project.html";
    document.body.appendChild(link);link.click();link.remove();
    window.setTimeout(function(){URL.revokeObjectURL(url);},1000);
    setStatus("HTML file download started");
  });
  resetEditors();
})();