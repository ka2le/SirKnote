import { ui } from "./language.js";

// A second view on the same live fields and writer. Never start another notebook
// session or clone a stale draft back over the main window on close.
export function floatingEditor(host, getNote, notify) {
  let win, id;
  const close = () => { if (win && !win.closed) win.close(); win = null; };
  window.addEventListener("pagehide",close);
  const fieldFor = (root, el) => [...root.querySelectorAll("[data-field]")].find(node =>
    el.dataset.field === node.dataset.field && el.dataset.id === node.dataset.id && el.dataset.part === node.dataset.part);
  const size = node => { node.style.height="auto"; node.style.height=node.scrollHeight+"px"; };
  function render() {
    if (!win || win.closed) return;
    if (getNote()?.id !== id) { close(); return; }
    let doc;
    try {doc=win.document;} catch {win=null; return;}
    const y = win.scrollY;
    const page = host.querySelector(".editor").cloneNode(true);
    page.querySelectorAll("details,.blank-switch,.meta-edit,.attached-file,.photos,.stamp-fields,.row-remove,.row-settings,.grip,.search,.storage-themes,.route,.editor-toolbar,.edit-tag,.title-line .tool,.box-theme").forEach(el => el.remove());
    page.querySelectorAll(".search-mirror").forEach(el => el.remove());
    page.querySelectorAll(".mirrored").forEach(el => el.classList.remove("mirrored"));
    const quit = doc.createElement("button");
    quit.className = "tool";
    quit.textContent = "×";
    quit.ariaLabel = ui("Close floating editor");
    quit.onclick = close;
    page.querySelector(".title-line").append(quit);
    doc.body.replaceChildren(page);
    for (const el of doc.querySelectorAll("textarea")) size(el);
    win.scrollTo(0,y);
  }
  function sync(el) {
    if (!win || win.closed) return;
    let other;
    try {other=fieldFor(win.document,el);} catch {win=null; return;}
    if (other && el.value!==other.value) { other.value=el.value; size(other); }
    const bar=win.document.querySelector(".bottom-undo");
    if (bar) bar.innerHTML=host.querySelector(".bottom-undo").innerHTML;
  }
  async function open() {
    close();
    id=getNote().id;
    try {
      win = window.documentPictureInPicture ?
        await window.documentPictureInPicture.requestWindow({width:390,height:265}) :
        window.open("","_blank","popup,width=390,height=300");
      if (!win) throw Error();
    } catch { notify("Allow pop-ups to open the floating editor."); return; }
    const doc=win.document;
    doc.title="Sir Knote";
    doc.documentElement.lang=document.documentElement.lang;
    const css=doc.createElement("link");
    css.rel="stylesheet"; css.href=new URL("style.css",document.baseURI).href;
    css.onload=render;
    doc.head.append(css);
    doc.body.className="floating";
    doc.addEventListener("input",e=>{
      if (!e.target.matches("textarea")) return;
      const main=fieldFor(host,e.target);
      if (!main) return;
      main.value=e.target.value;
      main.dispatchEvent(new Event("input",{bubbles:true}));
      size(e.target);
    });
    doc.addEventListener("change",e=>{
      if (!e.target.matches('input[type="checkbox"]')) return;
      const main=fieldFor(host,e.target);
      if (!main) return;
      main.checked=e.target.checked;
      main.dispatchEvent(new Event("change",{bubbles:true}));
    });
    doc.addEventListener("click",e=>{
      const button=e.target.closest("[data-action]");
      if (!button) return;
      const source=[...host.querySelectorAll(".editor [data-action]")].find(el=>
        el.dataset.id===button.dataset.id && el.dataset.action===button.dataset.action && el.dataset.part===button.dataset.part);
      source?.click();
      if (document.activeElement?.matches("textarea")) fieldFor(doc,document.activeElement)?.focus();
    });
    doc.addEventListener("keydown",e=>{
      if (e.key==="Escape") { close(); return; }
      if (!e.target.matches("textarea") || e.isComposing || e.shiftKey || !["Backspace","Enter"].includes(e.key)) return;
      const main=fieldFor(host,e.target);
      if (!main) return;
      main.setSelectionRange(e.target.selectionStart,e.target.selectionEnd);
      if (!main.dispatchEvent(new KeyboardEvent("keydown",{key:e.key,bubbles:true,cancelable:true}))) {
        e.preventDefault();
        const next=document.activeElement;
        if (next.matches("textarea")) {
          const field=fieldFor(doc,next);
          field?.focus(); field?.setSelectionRange(next.selectionStart,next.selectionEnd);
        }
      }
    });
    win.addEventListener("resize",()=>doc.querySelectorAll("textarea").forEach(size));
    render();
  }
  return {open,render,sync};
}
