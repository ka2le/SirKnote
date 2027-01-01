import { chooseKind, isFood, tintSection, checkedLabel, sections, populated, contents, editContents, checkItem, excerpt, standardRoute, sortShopping } from "./ledger.js";
import { previewPaste, deepCopy, transferable } from "./deep.js";
import { floatingEditor } from "./floating.js";
import { storageBox, storageTheme, sortNotes, sortChoices } from "./native-patterns.js";
import { ui, lang, chooseLanguage, themeLabel } from "./language.js";
import { createJournal, diffLines } from "./history.js";
import { icons } from "./icons.js";
import { read, write } from "./storage.js";
import {
  timestamp, validTimestamp, stampRows, sortTimestamps,
  emptyBook, catalog, hasTag, convertNote, listTypes,
  newNote,
  newItem,
  heading,
  matches,
  moveItem,
  plainText,
  palette,
  importBackup,
  validateBackup,
} from "./model.js";

const $ = (s, root = document) => root.querySelector(s);
const app = $("#app"),
  dialog = $("#dialog");
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (name) => icons[name] || icons.note;
const tool = (name, label, action, extra = "") =>
  `<button type="button" class="tool" aria-label="${esc(ui(label))}" title="${esc(ui(label))}" data-action="${action}" ${extra}>${icon(name)}</button>`;
const menuAction = (label, action, name, danger = false) =>
  `<button type="button" data-action="${action}" class="${danger ? "danger" : ""}">${name ? icon(name) : ""}${esc(ui(label))}</button>`;
const floating = floatingEditor(app, () => current(), notify);
let journal;
const visits = new Map(), folds = new Set();
let searchOrder, matchObserver;

let book,
  openId = null,
  query = "",
  filters = [],
  filterQuery = "",
  themeFilter = null,
  contextNoteId = null,
  selecting = false,
  selectedNotes = new Set(),
  selectionNotice = false,
  listQuery = "",
  undoStack = [],
  redoStack = [],
  noteTagQuery = "",
  undoGroup = "",
  undoTime = 0;
let saveTimer,
  saveRevision = 0,
  writtenRevision = 0,
  saving = Promise.resolve(),
  saveFailed = false,
  toastTimer;
let renderedNoteId = null;
const editorScrolls = new Map();
let overviewScroll = 0,
  drag = null,
  dialogContext = null,
  pendingPhotoNote = null;
let ignoreGripClickUntil = 0;
const current = () => book.notes.find((n) => n.id === openId);
const date = (stamp) => {
  const then = new Date(stamp), now = new Date();
  if (then.toDateString() === now.toDateString()) return `${String(then.getHours()).padStart(2,"0")}:${String(then.getMinutes()).padStart(2,"0")}`;
  return then.toLocaleDateString(lang === "sv" ? "sv-SE" : "en-GB", {day:"numeric",month:"short", ...(then.getFullYear() !== now.getFullYear() ? {year:"numeric"} : {})});
};
const tagLabel = (t) =>
  `<span class="tag-label" style="--accent:${t.color}"><span class="tag-square" aria-hidden="true"></span>${esc(t.kind ? ui(t.name) : t.label || t.name)}</span>`;

// Update controls in place: fullscreen/window changes must not rebuild draft fields.
let fullscreenExitAt = 0;
function fullscreenControl() {
  return `<button type="button" data-action="fullscreen" aria-pressed="false">${icon("fullscreen")}<span>${ui("Fullscreen")}</span></button><p class="fullscreen-unavailable" hidden>${ui("This browser does not support fullscreen. Use its fullscreen command if available.")}</p>`;
}
function updateFullscreen() {
  document.querySelectorAll('[data-action="fullscreen"]').forEach((button) => {
    const active = !!document.fullscreenElement;
    button.querySelector("span").textContent = ui(active ? "Exit fullscreen" : "Fullscreen");
    button.setAttribute("aria-pressed", String(active));
    button.disabled = !active && !document.fullscreenEnabled;
    button.parentElement.querySelector(".fullscreen-unavailable").hidden = !button.disabled;
  });
}
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.fullscreenEnabled) await document.documentElement.requestFullscreen();
    else notify("Fullscreen is unavailable in this browser. Your notes remain usable here.");
  } catch (error) {
    console.warn("Fullscreen request failed:", error);
    notify("Could not change fullscreen. Try again from the options menu, or use your browser's fullscreen command.");
  }
  updateFullscreen();
}
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) fullscreenExitAt = Date.now();
  updateFullscreen();
  document.querySelectorAll("textarea").forEach(resize);
});

function notify(message, undo = false) {
  clearTimeout(toastTimer);
  $("#toast").innerHTML =
    `<span>${esc(ui(message))}</span>${undo ? `<button type="button" data-action="undo">${ui("Undo")}</button>` : ""}`;
  $("#toast").classList.add("visible");
  toastTimer = setTimeout(() => $("#toast").classList.remove("visible"), 5000);
}
function status() {
  for (const el of document.querySelectorAll(".save-state"))
    el.textContent = saveFailed
      ? "Not saved"
      : saveRevision > writtenRevision
        ? "Saving…"
        : "Saved";
  if (saveFailed) {
    for (const surface of document.querySelectorAll(".sidebar,.editor")) {
      if ($(".save-error", surface)) continue;
      const banner = document.createElement("div");
      banner.className = "save-error";
      banner.setAttribute("role", "alert");
      banner.innerHTML =
        `<span>${ui("Could not save on this device. Export a backup to keep your edits.")}</span><button data-action="export">${ui("Export")}</button><button data-action="retry-save">${ui("Retry")}</button>`;
      surface.prepend(banner);
    }
  } else document.querySelectorAll(".save-error").forEach((b) => b.remove());
}
function persist() {
  ++saveRevision;
  clearTimeout(saveTimer);
  status();
  saveTimer = setTimeout(flush, 150);
}
function flush() {
  clearTimeout(saveTimer);
  const version = saveRevision,
    snapshot = structuredClone({...book, history:journal.checkpoint(book)});
  saving = saving
    .catch(() => {})
    .then(() => write(snapshot))
    .then(() => {
      writtenRevision = Math.max(writtenRevision, version);
      saveFailed = false;
      status();
    })
    .catch(() => {
      saveFailed = true;
      status();
    });
  return saving;
}
function remember(group = "") {
  redoStack = [];
  const now = Date.now();
  if (!group || undoGroup !== group || now - undoTime > 1200) {
    undoStack.push({ book: structuredClone(book), openId });
    if (undoStack.length > 20) undoStack.shift();
  }
  undoGroup = group;
  undoTime = now;
}
function change(fn, { group = "", render = true, message = "" } = {}) {
  remember(group);
  fn();
  persist();
  if (render) renderAll();
  else refreshUndo();
  if (message) notify(message, true);
}
function editNote(fn, options = {}) {
  const n = current();
  if (!n) return;
  change(() => {
    fn(n);
    n.updated = Date.now();
  }, options);
}
function undo() {
  const previous = undoStack.pop();
  if (!previous) return;
  redoStack.push({ book: structuredClone(book), openId });
  book = structuredClone(previous.book);
  openId = previous.openId;
  undoGroup = "";
  persist();
  setHash();
  renderAll();
  notify("Undone");
}
function redo() {
  const next = redoStack.pop();
  if (!next) return;
  undoStack.push({ book: structuredClone(book), openId });
  book = structuredClone(next.book);
  openId = next.openId;
  undoGroup = "";
  persist(); setHash(); renderAll();
  notify("Redone");
}
function historyTools() {
  return tool("undoall", "Undo", "undo", undoStack.length ? "" : "disabled") + (redoStack.length ? tool("redo", "Redo", "redo") : "");
}
function hasContent(n) {
  return !!(n.title.trim() || n.body.trim() || n.items.some(r => r.section || r.text.trim()) || n.photos.length || n.files?.length);
}
function refreshUndo() {
  document.querySelectorAll('[data-action="undo"]').forEach(b => b.disabled = !undoStack.length);
  const controls = $(".bottom-undo");
  if (controls) controls.innerHTML = historyTools();
  const blankSwitch = $(".blank-switch");
  if (blankSwitch) blankSwitch.hidden = hasContent(current());
}
const navigationKey = "sirKnoteNavigation";
let closingDialogHistory = false, pendingPage = null, activeDialogToken = null;
const dialogSnapshots = new Map(), selectionSnapshots = new Map();
let activeSelectionToken = null;
const navigation = () => history.state?.[navigationKey];
const pageURL = id => location.pathname + location.search + (id ? "#" + encodeURIComponent(id) : "");
const pageState = (id, overlay = null, selection = null, menu = null) => ({ [navigationKey]: { note: id, overlay, selection, menu } });
function closeMenuElements() {
  document.querySelectorAll("details.menu[open]").forEach(menu => menu.open = false);
}
function dismissMenus() {
  closeMenuElements();
  if (navigation()?.menu && !closingDialogHistory) {
    closingDialogHistory = true;
    history.back();
  }
}
function openMenu(menu) {
  const state = navigation(), label = menu.querySelector("summary").getAttribute("aria-label");
  closeMenuElements();
  menu.open = true;
  if (menu.classList.contains("filter-menu")) {
    const panel = $(".menu-panel",menu);
    panel.style.top = menu.getBoundingClientRect().bottom + "px";
  }
  const next = pageState(openId, null, state?.selection, { token: crypto.randomUUID(), label });
  if (state?.menu) history.replaceState(next, "", pageURL(openId));
  else history.pushState(next, "", pageURL(openId));
}
// Details stay real keyboard/touch controls; their transient history never rebuilds an editor.
document.addEventListener("click", e => {
  const summary = e.target.closest("details.menu > summary");
  if (!summary) return;
  e.preventDefault();
  if (summary.parentElement.open) dismissMenus();
  else openMenu(summary.parentElement);
}, true);
function hashNote() {
  let id;
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { return null; }
  return book.notes.some(n => n.id === id) ? id : null;
}
function snapshotDialog() {
  const token = activeDialogToken;
  if (token) dialogSnapshots.set(token, { element: dialog.cloneNode(true), context: dialogContext, scroll: dialog.scrollTop, focus: document.activeElement?.dataset.action, id:document.activeElement?.dataset.id });
}
function dismissDialog() {
  if (dialog.open) {
    snapshotDialog();
    if (navigation()?.overlay && (dialogContext?.parent || ["comparison","tag","shortcuts"].includes(dialogContext?.type))) {
      history.back();
      return;
    }
    dialog.close();
    if (dialogContext?.type === "settings") $('[data-action="settings"]')?.focus({preventScroll:true});
  }
  if (navigation()?.overlay && !closingDialogHistory) {
    closingDialogHistory = true;
    history.back();
  }
}
function beginSelection() {
  selecting = true; selectionNotice = false; selectedNotes.clear();
  activeSelectionToken = crypto.randomUUID();
  const state = pageState(openId, null, activeSelectionToken);
  if (navigation()?.menu) history.replaceState(state, "", pageURL(openId));
  else history.pushState(state, "", pageURL(openId));
  renderAll();
}
function dismissSelection(render = true) {
  if (activeSelectionToken) selectionSnapshots.set(activeSelectionToken, [...selectedNotes]);
  selecting = false; selectedNotes.clear();
  if (navigation()?.selection && !closingDialogHistory) {
    closingDialogHistory = true;
    history.back();
  }
  if (render) renderAll();
}
function setHash() {
  if (navigation()?.overlay || navigation()?.selection || navigation()?.menu || closingDialogHistory) {
    pendingPage = { id: openId };
    if (navigation()?.overlay) dismissDialog();
    else if (navigation()?.menu) dismissMenus();
    else if (navigation()?.selection) dismissSelection(false);
    return;
  }
  const before = navigation()?.note;
  if (before && !openId) history.back();
  else if (!before && openId) history.pushState(pageState(openId), "", pageURL(openId));
  else history.replaceState(pageState(openId), "", pageURL(openId));
}
function restoreNavigation() {
  if (!book) return;
  const queued = pendingPage;
  if (closingDialogHistory) { closingDialogHistory = false; pendingPage = null; }
  if (queued) {
    openId = queued.id;
    setHash();
    return;
  }
  const state = navigation();
  if (state?.overlay) {
    if (dialog.open) snapshotDialog();
    const saved = dialogSnapshots.get(state.overlay);
    if (saved) {
      activeDialogToken = state.overlay;
      dialogContext = saved.context;
      dialog.className = saved.element.className;
      dialog.replaceChildren(...saved.element.cloneNode(true).childNodes);
      if (!dialog.open) dialog.showModal();
      if (saved.context?.type === "library") {
        tagQuery = $("#tag-search").value;
        $("#tag-grid").innerHTML = tagGrid();
        $("#tag-undo")?.remove();
        if (removedTag && removedTag.step === undoStack.at(-1)) {
          $("#tag-grid").insertAdjacentHTML("beforebegin",`<div id="tag-undo"><span>${ui("Tag deleted")} · ${esc(removedTag.name)}</span><button data-action="undo-tag">${ui("Undo")}</button></div>`);
        }
        renderAll();
      }
      if (saved.context?.type === "settings") settings(!!$("#languages:not([hidden])"));
      if (saved.context?.type === "tag" && !book.tags.some(t => t.id === saved.context.id)) {dismissDialog();return;}
      const focus = [...dialog.querySelectorAll("button")].find(b => b.dataset.action === saved.focus && b.dataset.id === saved.id);
      (focus || $("button", dialog))?.focus({preventScroll:true});
      dialog.scrollTop = saved.scroll;
      return;
    }
    // Dialogs are transient on reload; return to their underlying page entry.
    closingDialogHistory = true;
    history.back();
    return;
  }
  if (dialog.open) {
    snapshotDialog();
    dialog.close();
    if (dialogContext?.type === "settings") $('[data-action="settings"]')?.focus({preventScroll:true});
  }
  const selectionChanged = selecting !== !!state?.selection;
  if (selectionChanged) {
    if (selecting && activeSelectionToken) selectionSnapshots.set(activeSelectionToken, [...selectedNotes]);
    selecting = !!state?.selection;
    activeSelectionToken = state?.selection || null;
    selectedNotes = new Set(selecting ? selectionSnapshots.get(activeSelectionToken) || [] : []);
  }
  const id = hashNote();
  if (!state) history.replaceState(pageState(id), "", pageURL(id));
  if (id !== openId) go(id, false, true);
  else if (selectionChanged) renderAll();
  closeMenuElements();
  if (state?.menu) {
    const menu = [...document.querySelectorAll("details.menu")].find(menu => menu.querySelector("summary").getAttribute("aria-label") === state.menu.label);
    if (menu) menu.open = true;
  }
}
function go(id, focus = false, fromHistory = false) {
  if (openId && openId !== id) {
    journal.checkpoint(book,true);
    // Reopening starts another typing group while keeping only this note's edits.
    const saveSteps = stack => stack.filter(step => step.openId === openId)
      .map(step => step.book.notes.find(n => n.id === openId)).filter(Boolean);
    visits.delete(openId);
    visits.set(openId,{undo:saveSteps(undoStack),redo:saveSteps(redoStack),last:current()});
    if (visits.size>12) visits.delete(visits.keys().next().value);
    undoStack = [];
    redoStack = [];
    $("#toast").classList.remove("visible");
    if (newlyCreated.delete(openId) && pendingPhotoNote !== openId && current() && !hasContent(current()) && !current().pinned && !current().color &&
        !current().tags.length && current().kind === "plain" && !current().items.some(r => r.checked || r.stampDate || r.stampTime) &&
        journal.entries(openId).length <= 1) {
      book.notes = book.notes.filter(n => n.id !== openId);
      persist();
    }
  }
  if (!openId) overviewScroll = $(".notes-scroll")?.scrollTop ?? overviewScroll;
  // Android NotesController.open keeps history only for the note being opened.
  if (id && id !== openId) {
    const visit = visits.get(id), target = book.notes.find(n=>n.id===id);
    const restore = stack => (stack || []).filter(snapshot => snapshot.tags.every(tag => book.tags.some(t=>t.id===tag)))
      .map(snapshot => ({openId:id,book:{...book,notes:book.notes.map(n=>n.id===id ? {...snapshot,overviewOrder:target.overviewOrder} : n)}}));
    const valid = visit && visit.last?.updated === target?.updated && visit.last?.pinned === target?.pinned &&
      JSON.stringify(visit.last?.tags) === JSON.stringify(target?.tags);
    undoStack = valid ? restore(visit.undo) : [];
    redoStack = valid ? restore(visit.redo) : [];
    visits.delete(id);
    undoGroup = "";
  }
  openId = id;
  listQuery = "";
  themeFilter = null;
  if (!fromHistory) setHash();
  renderAll();
  if (id && !focus && query.trim()) revealMatch();
  if (id && focus) {
    const field = current().list ? $(".row-text") : $(".note-body");
    field?.focus();
  }
}
const newlyCreated = new Set();
function create(list) {
  const n = newNote(list);
  newlyCreated.add(n.id);
  n.tags = filters.filter(id => book.tags.some(t => t.id === id));
  const types = listTypes.filter(t => filters.includes(t.id));
  if (list && types.length === 1) {
    chooseKind(n,types[0].kind);
    if (n.kind === "timestamped") stampRows(n);
    if (n.kind === "storage") n.items[0].text = storagePrefix(n);
  }
  change(() => book.notes.push(n));
  go(n.id, true);
}
function displayHeading(n) {
  return n.title.trim() || n.body.trim() || n.items.some(r => r.text.trim()) ? heading(n) : ui(heading(n));
}
const containsQuery = text => !!query.trim() && text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
function marked(text) {
  const needle=query.trim();
  if (!needle) return esc(text);
  const index=text.toLocaleLowerCase().indexOf(needle.toLocaleLowerCase());
  if (index<0) return esc(text);
  return esc(text.slice(0,index))+"<mark>"+esc(text.slice(index,index+needle.length))+"</mark>"+esc(text.slice(index+needle.length));
}

function revealMatch() {
  const n=current();
  if (!n) return;
  const row=n.items.find(r=>containsQuery(r.text));
  if (row && !containsQuery(n.title)) {
    const parent=sections(n.items).parents.get(row.id);
    if (folds.delete(parent) || folds.delete(row.id)) renderAll();
  }
  const field=containsQuery(n.title) ? $(".note-title") :
    row ? [...document.querySelectorAll(`[data-row="${row.id}"] textarea`)].find(el=>containsQuery(el.value)) :
    containsQuery(n.body) ? $(".note-body") : null;
  if (!field) return;
  const start=field.value.toLocaleLowerCase().indexOf(query.trim().toLocaleLowerCase());
  const end=start+query.trim().length;
  field.setSelectionRange(start,end);
  // A read-only mirror shows the highlight without focusing a text field or opening the keyboard.
  const mirror=document.createElement("div"), style=getComputedStyle(field);
  for (const prop of ["font","lineHeight","letterSpacing","padding","whiteSpace","overflowWrap","wordBreak","textTransform"])
    mirror.style[prop]=style[prop];
  mirror.className="search-mirror";
  mirror.innerHTML=marked(field.value);
  const place=()=>{
    if (!field.isConnected) return;
    mirror.style.width=field.clientWidth+"px";
    mirror.style.top=field.offsetTop+"px"; mirror.style.left=field.offsetLeft+"px";
  };
  if (!field.offsetParent) return;
  field.offsetParent.append(mirror); place();
  field.classList.add("mirrored");
  const observer=matchObserver=new ResizeObserver(place); observer.observe(field);
  field.addEventListener("focus",()=>{field.classList.remove("mirrored"); mirror.remove(); observer.disconnect();},{once:true});
  $("mark",mirror)?.scrollIntoView({block:"center"});
}

function tile(n) {
  const rows=n.items.filter(r=>populated(n,r)), hit=n.items.find(r=>containsQuery(r.text));
  const open=rows.filter(r=>!r.checked);
  const previewRows = hit ? [hit] : (open.length ? open : rows).slice(0,n.title.trim()?4:5);
  const fallback=n.files?.find(f=>containsQuery(f.name))?.name || n.files?.[0]?.name || "";
  const text=n.list ? fallback : n.body.trim() || fallback;
  const labels=catalog(book.tags).filter(t=>hasTag(n,t));
  const title=n.title.trim() || (!text && !previewRows.length && !n.photos.length ? displayHeading(n) : "");
  const state=hit && !hit.section ? ui(hit.checked?"Checked item":"Unchecked item")+", "+hit.text : "";
  return `<button type="button" class="tile${selecting && selectedNotes.has(n.id) ? " selecting-selected" : ""}${n.color ? " colored" : ""}" ${n.color ? `style="--accent:${n.color}"` : ""} data-action="open" data-id="${n.id}" aria-label="${ui(selecting ? "Select" : "Open")} ${esc(displayHeading(n))}${state ? ", "+esc(state) : ""}" ${selecting ? `role="checkbox" aria-checked="${selectedNotes.has(n.id)}"` : ""}>
    <span class="tile-head">${title ? `<span class="tile-title" data-title="${esc(title)}">${marked(excerpt(title,query,22))}</span>` : ""}${selecting ? `<span class="selection-tick" aria-hidden="true"><span class="ledger-tick${selectedNotes.has(n.id) ? " checked" : ""}">${selectedNotes.has(n.id) ? icon("check") : ""}</span></span>` : ""}</span>
    ${previewRows.length ? `<span class="ledger-preview${hit?" matched":""}${open.length===1?" single":""}">${previewRows.map(r=>
      `<span class="ledger-line">${r.section?"":`<span class="ledger-tick${r.checked ? " checked":""}">${r.checked?icon("check"):""}</span>`}<span>${marked(excerpt(r.text || n.files?.find(f=>f.rowId===r.id)?.name || "",query,24))}</span></span>`).join("")}</span>`
      : text ? `<span class="preview">${marked(excerpt(text,query,56))}</span>` : ""}
    ${n.photos.length ? `<span class="tile-photos">${n.photos.slice(0,2).map(p=>`<img src="${p.data}" alt="${esc(p.name)}" loading="lazy">`).join("")}</span>` : ""}
    <span class="tile-meta">${labels.map(tagLabel).join("")}
      <span class="mono">${n.pinned?icon("pin"):""}${esc(date(n.updated).toUpperCase())}${n.list && rows.length ? `<span>${rows.filter(r=>r.checked).length}/${rows.length}</span>` : ""}</span>
    </span>
  </button>`;
}

// Refit only headings that actually collide in this view. The complete title
// remains the button label and the editable value never changes.
function fitTitles() {
  const elements=[...document.querySelectorAll("#workspace .tile-title")];
  const canvas=document.createElement("canvas").getContext("2d");
  const groups=new Map();
  for (const el of elements) {
    const title=el.dataset.title;
    const style=getComputedStyle(el);
    canvas.font=style.font;
    const width=el.clientWidth-2;
    const words=title.split(/\s+/);
    const fit=text=>{
      let line="", lines=1;
      for (const word of text.split(/\s+/)) {
        if (canvas.measureText(word).width>width) return false;
        const next=line?line+" "+word:word;
        if (canvas.measureText(next).width>width) { lines++; line=word; } else line=next;
      }
      return lines<=2;
    };
    if (fit(title)) {el.innerHTML=marked(title); continue;}
    let prefix="";
    for (const word of words) {
      const next=prefix ? prefix+" "+word : word;
      if (!fit(next+"…")) break;
      prefix=next;
    }
    const group=groups.get(prefix)||[];
    group.push({el,title,words,fit});
    groups.set(prefix,group);
  }
  for (const group of groups.values()) {
    const titles=new Set(group.map(x=>x.title));
    for (const {el,title,words,fit} of group) {
      const hit=words.findIndex(containsQuery);
      if (titles.size<2 && hit<0) {el.innerHTML=marked(title); continue;}
      const unique=words.findIndex(word=>[...titles].filter(t=>t.split(/\s+/).includes(word)).length===1);
      const end=hit>=0?hit:words.length-1;
      let start=end;
      while (start>0 && fit("…"+words.slice(start-1,end+1).join(" "))) start--;
      let label=(start?"…":"")+words.slice(start,end+1).join(" ");
      if (unique>=0 && (unique<start || unique>end)) {
        const first=words[Math.min(unique,end)], last=words[Math.max(unique,end)];
        if (fit(first+" … "+last)) label=first+" … "+last;
      }
      if (!containsQuery(title) || containsQuery(label)) el.innerHTML=marked(label);
    }
  }
  for (const el of document.querySelectorAll(".ledger-preview.single:not(.matched)")) {
    const row=$(".ledger-line",el);
    row.style.maxHeight=""; row.classList.remove("wrap");
    const footer=el.nextElementSibling;
    const room=footer.offsetTop-row.offsetTop-8;
    if (room>=row.offsetHeight*2) { row.style.maxHeight=room+"px"; row.classList.add("wrap"); }
  }
}
function clearSelection() {
  if(selectedNotes.size) selectionNotice=true;
  selectedNotes.clear();
}
function selectionControls() {
  if(!selecting) return "";
  const selected=book.notes.filter(n=>selectedNotes.has(n.id));
  return `<span>${selected.length} ${ui("selected")}</span><details class="menu"><summary class="text-tool ${selected.length ? "active" : ""}" aria-label="${ui("Tags for selected notes")}">${ui("Tags")}</summary><div class="menu-panel">${book.tags.map(t=>{const count=selected.filter(n=>n.tags.includes(t.id)).length;return `<div class="selection-tag"><span style="color:${t.color}">${esc(t.name)}</span>${selected.length && count<selected.length ? `<button data-action="selection-tag-add" data-id="${t.id}" aria-label="${ui("Add")} ${esc(t.name)} ${ui("to selected notes")}">${ui("Add")}</button>` : ""}${count ? `<button data-action="selection-tag-remove" data-id="${t.id}" aria-label="${ui("Remove")} ${esc(t.name)} ${ui("from selected notes")}">${ui("Remove")}</button>` : ""}</div>`;}).join("")}</div></details><button class="text-tool active" data-action="selection-done">${ui("Done")}</button>${selectionNotice?`<small>${ui("Selection updated for the changed view")}</small>`:''}`;
}
function renderGrid() {
  if (openId) return;
  const tags = catalog(book.tags).filter(t => filters.includes(t.id));
  const ordered=sortNotes(book.notes,book.sort);
  if (!query.trim()) searchOrder=null;
  else if (!searchOrder) searchOrder=new Map(ordered.map((n,i)=>[n.id,i]));
  const visible=ordered.filter(n=>tags.every(t=>hasTag(n,t)) && (matches(n,query,[]) ||
    catalog(book.tags).some(t=>hasTag(n,t) && containsQuery(t.kind?ui(t.name):t.name))));
  if (searchOrder) visible.sort((a,b)=>(searchOrder.get(a.id)??-1)-(searchOrder.get(b.id)??-1));
  const visibleIds=new Set(visible.map(n=>n.id));
  for(const id of selectedNotes) if(!visibleIds.has(id)) {selectedNotes.delete(id);selectionNotice=true;}
  const selection=$(".selection-controls");
  if(selection) {selection.innerHTML=selectionControls();selection.hidden=!selecting;}
  const grid = $("#workspace");
  if (!grid) return;
  grid.innerHTML = visible.length
    ? `<div class="note-grid">${visible.map(tile).join("")}</div>`
    : `<div class="empty"><span class="bowtie">${icon("bowtie")}</span><span>${ui(book.notes.length ? "Nothing matches" : "Nothing written yet")}</span></div>`;
  $(".overview-search").classList.toggle("filtered", !!(query.trim() || filters.length));
  fitTitles();
}
function filterItems() {
  const groups = new Map([["List types",[]],["Configured tags",[]],["Loose tags",[]]]);
  for (const t of catalog(book.tags)) {
    const name = t.kind ? ui(t.name) : t.name;
    if (!(name + " " + (t.label || "")).toLowerCase().includes(filterQuery.trim().toLowerCase())) continue;
    groups.get(t.kind ? "List types" : t.loose ? "Loose tags" : "Configured tags").push(
      `<button type="button" class="filter-choice" data-action="filter" data-id="${t.id}" role="menuitemcheckbox" aria-checked="${filters.includes(t.id)}">
        <span style="color:${t.color}">${esc(name)}</span><span class="filter-count">${book.notes.filter(n=>hasTag(n,t)).length}</span>
        <input type="checkbox" tabindex="-1" aria-hidden="true" ${filters.includes(t.id)?"checked":""}></button>`);
  }
  return (filters.length ? menuAction("Clear filters", "filter-all") : "") +
    ([...groups].filter(([,items]) => items.length).map(([label,items]) =>
      `<div class="filter-heading mono">${ui(label)}</div>${items.join("")}`).join("") || `<p class="subtle">${ui("No matching tags")}</p>`);
}
function searchControls() {
  return `<div class="search overview-search"><input type="search" id="search" placeholder="${ui("Search")}" aria-label="${ui("Search notes")}" value="${esc(query)}" autocomplete="off">${tool("close", "Clear search", "clear-search", query ? "" : "hidden")}
    <details class="menu filter-menu"><summary class="text-tool ${filters.length ? "active" : ""}" aria-label="${ui("Filter notes")}">${filters.length ? `Filter · ${filters.length}` : ui("Filter")}</summary><div class="menu-panel"><input id="filter-search" type="search" placeholder="${ui("Find tag")}" aria-label="${ui("Find tag")}" value="${esc(filterQuery)}"><div id="filter-items">${filterItems()}</div></div></details>
    <details class="menu"><summary class="text-tool" aria-label="${ui("Sort notes")}">${icon("sort")}</summary><div class="menu-panel">${sortChoices.map(([value,label])=>`<button type="button" data-action="sort-overview" data-sort="${value}" role="menuitemradio" aria-checked="${(book.sort||"manual")===value}">${esc(ui(label))}${(book.sort||"manual")===value ? icon("check") : ""}</button>`).join("")}</div></details></div>`;
}
function storageFilters(n) {
  const themes = [...new Set(n.items.filter(r=>!r.section).map(r=>storageTheme(r.text)))];
  return `<nav class="tags storage-themes" aria-label="${ui("Box themes")}"><button class="tag-tab ${!themeFilter?"active":""}" data-action="storage-theme" aria-pressed="${!themeFilter}">${ui("All")}</button>${themes.map(t=>`<button class="tag-tab ${themeFilter===t?"active":""}" data-action="storage-theme" data-theme="${esc(t)}" aria-pressed="${themeFilter===t}">${esc(themeLabel(t))}</button>`).join("")}</nav>`;
}
function renderAll() {
  matchObserver?.disconnect();
  const validFilters = catalog(book.tags);
  filters = filters.filter(id => validFilters.some(t => t.id === id));
  if (renderedNoteId && $(".editor-scroll")) editorScrolls.set(renderedNoteId, $(".editor-scroll").scrollTop);
  else if ($(".notes-scroll")) overviewScroll = $(".notes-scroll").scrollTop;
  if (openId && !current()) openId = null;
  app.className = openId ? "is-open" : "is-closed";
  app.setAttribute("aria-busy", "false");
  app.innerHTML = `<section class="sidebar" aria-label="${ui("Notes overview")}">
    <header class="topbar"><h1>${ui("Notes")}</h1><div class="topbar-actions">${undoStack.length ? tool("undoall", "Undo", "undo") : ""}${redoStack.length ? tool("redo", "Redo", "redo") : ""}
      <details class="menu"><summary class="tool" aria-label="${ui("Notes options")}" title="${ui("Notes options")}">${icon("more")}</summary><div class="menu-panel">${!selecting && book.notes.length ? menuAction("Select notes", "select-notes") : ""}${menuAction("Manage tags", "manage-tags", "tag")}${menuAction("Import backup", "import", "folder")}${menuAction("Export backup", "export", "copy")}<hr>${fullscreenControl()}</div></details>${tool("settings", "Settings", "settings")}</div></header>
    ${searchControls()}
    <div class="selection-controls" ${selecting?"":"hidden"}>${selectionControls()}</div>
    <div class="notes-scroll" id="workspace" tabindex="-1"></div>
    <div class="creation" aria-label="${ui("Create")}" ${selecting ? "hidden" : ""}>${tool("note", "New note", "new-note")}${tool("list", "New list", "new-list")}</div>
  </section>
  <section class="editor" aria-label="${ui(current() ? "Note editor" : "Open a note")}">${current() ? editor(current()) : `<div class="editor-placeholder">${icon("bowtie")}<p>A place for your next thought.</p><div class="hints"><span><span class="kbd">Alt N</span> ${ui("New note")}</span><span><span class="kbd">Alt L</span> ${ui("New list")}</span></div></div>`}</section>`;
  renderGrid();
  updateFullscreen();
  status();
  $(".notes-scroll").scrollTop = overviewScroll;
  document.querySelectorAll("textarea").forEach(resize);
  if (openId) $(".editor-scroll").scrollTop = editorScrolls.get(openId) || 0;
  renderedNoteId = openId;
  floating.render();
}
function routes() {
  const personal=book.notes.filter(n=>n.list && n.kind==="store_order");
  return [...personal.map(n=>({id:n.id,name:displayHeading(n),items:n.items.filter(r=>r.text.trim()).map(r=>r.text)})),
    {id:"",name:"ICA Maxi · "+ui("Built-in"),items:standardRoute}];
}
function shoppingChoice(n) {
  const options=routes();
  if (options.length<2) return "";
  return `<label class="route">${ui("Store order")}<select id="route" aria-label="${ui("Select store order")}">${options.map(r=>`<option value="${r.id}" ${r.id===(n.storeOrderId??(options.length===2?options[0].id:""))?"selected":""}>${esc(r.name)}</option>`).join("")}</select></label>`;
}
function transfer(copy) {
  if(copy) journal.checkpoint(book,true);
  const versions=journal.entries(openId).filter(v=>v.list);
  showDialog(copy?"Deep Copy":"Deep Paste",`
    ${copy?`<p>${ui("Includes row metadata. Files stay here.")}</p>${versions.length>1?`<label class="radio-row"><input type="checkbox" id="include-history">${ui("Include saved versions (@1), even removed text",versions.length)}</label>`:""}`:""}
    <textarea id="transfer" rows="5" spellcheck="false" aria-label="${copy?"Deep Copy":ui("Paste a list")}" ${copy?"readonly":""}>${copy?esc(deepCopy(current())):""}</textarea>
    <p id="transfer-error" class="danger" role="alert"></p>
    <div class="dialog-actions">${copy?
      `<button class="button" data-action="save-transfer">${ui("Save JSON file")}</button><button class="button primary" data-action="copy-transfer">${ui("Copy")}</button>` :
      `<input type="file" id="list-file" accept=".json,application/json" hidden><button class="button" data-action="open-transfer">${ui("Open JSON file")}</button><button class="button primary" data-action="preview-transfer">${ui("Review changes")}</button>`}
    </div><div id="review"></div>`,{type:"transfer",id:openId});
  $("#transfer").focus();
}
function reviewTransfer() {
  const dest=$("#review");
  dest.innerHTML=""; $("#transfer-error").textContent="";
  try {
    const n=current(), plan=previewPaste(n,$("#transfer").value);
    const before=new Map(n.items.map(r=>[r.id,r]));
    const lines=plan.after.items.filter(r=>JSON.stringify(before.get(r.id))!==JSON.stringify(r));
    dialogContext.plan=plan; dialogContext.before=structuredClone(n);
    dest.innerHTML=`<h3>${esc(displayHeading(plan.after))}</h3><p>${ui("@1 added · @2 updated",plan.added,plan.changed)}</p>
      <div class="transfer-diff">${lines.map(r=>`<p>${before.has(r.id)?`<del>${esc(before.get(r.id).text)}</del> `:""}${r.section?"— ":r.checked?"☑ ":"☐ "}${esc(r.text)}</p>`).join("")}</div>
      <button class="button primary" data-action="apply-transfer">${ui("Apply changes")}</button>`;
    dest.scrollIntoView({block:"nearest"});
  } catch (error) { $("#transfer-error").textContent=ui(error.message); }
}


function editor(n) {
  return `<header class="editor-toolbar">${tool("back", "Save and return to notes", "back")}${n.kind === "shopping" ? tool("sort","Sort by store order","shop-sort") : n.kind === "storage" ? tool("sort", "Sort by box number", "sort-number") : n.kind === "timestamped" ? tool("sort", "Sort oldest first", "sort-timestamps") : ""}<span class="space"></span>${tool("copy", n.list ? "Copy list" : "Copy note", "copy")}${tool("attach", "Attach files", "photos")}
    <details class="menu"><summary class="tool" aria-label="${ui("Note options")}" title="${ui("Note options")}">${icon("more")}</summary><div class="menu-panel">
    ${n.kind==="storage"?menuAction(n.boxSections?"Show boxes as cards":"Show boxes as sections","box-mode"):""}
    ${menuAction(n.list?"Floating checklist":"Floating note","floating")}
    ${transferable(n)?menuAction("Deep Copy","deep-copy")+menuAction("Deep Paste","deep-paste"):""}
    ${menuAction(n.list ? "Convert to note" : "Convert to list", "convert", n.list ? "note" : "list")}
    ${n.items.some(r => r.section) ? menuAction("Sections","sections","divider") : ""}
    ${n.list ? (hasChecks(n) ? menuAction("Uncheck all", "uncheck-all", "uncheck") : "") + `<button type="button" data-action="delete-checked" class="danger" ${hasChecks(n) ? "" : `disabled title="${ui("Check an item to delete checked items")}"`}>${ui("Delete all checked")}</button>` + (n.items.some(r=>!r.section && !r.checked) ? menuAction("Check all", "check-all", "check") : "") + "<hr>" : ""}
    ${menuAction(n.pinned ? "Unpin" : "Pin", "pin", "pin")}${menuAction("History","history","history")}<hr>${menuAction("Delete", "delete-note", "trash", true)}<hr>${fullscreenControl()}</div></details></header>
    <div class="editor-scroll${n.kind === "storage" ? " storage" : ""}">
      <div class="editor-heading"><div class="title-line"><textarea class="note-title" rows="1" placeholder="${ui("Title")}" aria-label="${ui("Title")}" data-field="title" spellcheck="true">${esc(n.title)}</textarea>${tool("edit", n.list ? "Edit list" : "Edit note", "note-tags")}</div>
        <button type="button" class="meta-edit" data-action="note-tags" aria-label="${ui(n.list ? "Edit tags, color and list type" : "Edit tags and color")}">${n.color ? `<span class="color-chip" style="--accent:${n.color}"></span>` : ""}${catalog(book.tags).filter(t => hasTag(n,t))
          .map(tagLabel)
          .join("")}${n.pinned ? icon("pin") : ""}</button></div>
      ${n.list ? `${n.kind==="shopping"?shoppingChoice(n):""}${n.kind === "storage" ? `<div class="search list-search">${icon("search")}<input type="search" id="list-search" aria-label="${ui("Search boxes")}" placeholder="${ui("Search boxes")}" value="${esc(listQuery)}"><span class="box-summary mono" ${listQuery ? "hidden" : ""}>${n.items.filter(r=>!r.section && storageBox(r.text)).length} ${ui("boxes")} · ${n.items.filter(r=>!r.section && storageBox(r.text)?.contents.toUpperCase().includes("MER PLATS")).length} ${ui("with room")}</span></div>${storageFilters(n)}` : ""}<div class="list-rows">${renderRows(n)}</div>` : `<textarea class="note-body" aria-label="${ui("Write")}" placeholder="${ui("Write…")}" data-field="body" spellcheck="true">${esc(n.body)}</textarea>`}
      ${attachmentRows(n,null)}<div class="photos">${n.photos.map((p) => `<button class="photo" type="button" data-action="photo" data-id="${p.id}" aria-label="${ui("View")} ${esc(p.name)}"><img src="${p.data}" alt="${esc(p.name)}" loading="lazy"></button>`).join("")}</div>
    </div><div class="blank-switch" ${hasContent(n) ? "hidden" : ""}>${tool(n.list ? "note" : "list", n.list ? "Switch to note" : "Switch to list", "switch-blank")}</div><div class="bottom-undo" aria-label="${ui("Edit history")}">${historyTools()}</div>`;
}
function hasChecks(n) {
  return n.items.some(r => !r.section && (r.checked || n.kind==="storage" && n.boxSections && contents(r).some(p=>p.checked)));
}
function refreshChecked() {
  const note=current();
  if (!note) return;
  const {duplicates}=sections(note.items);
  const rows=new Map(note.items.map(r=>[r.id,r]));
  const checked=[];
  for(const el of document.querySelectorAll(".list-rows > .checked[data-row]")) {
    const id=el.dataset.row;
    if (!rows.has(id)) continue;
    checked.push(rows.get(id));
    const label=$(".duplicate-section",el);
    if (label) label.textContent=(duplicates.get(id)||"") + (note.kind==="shopping" && rows.get(id).checkedAt?" · "+date(rows.get(id).checkedAt):"");
  }
  const heading=$(".completed-label");
  if (heading) heading.textContent=checkedLabel(note,checked);
}
function foldButton(row,count) {
  const closed=folds.has(row.id);
  const label=closed?"Expand section":"Collapse section";
  return `<button type="button" class="tool fold" data-action="fold" data-id="${row.id}" aria-expanded="${!closed}" aria-label="${ui(label)} ${esc(row.text)}">${closed ? `<span class="mono">${count}</span>`:""}${icon("chevron")}</button>`;
}
function partList(row) {
  return contents(row).map((part,i)=>{
    const attrs=`data-id="${row.id}" data-part="${i}"`;
    return `<div class="list-row box-part${part.checked?" checked":""}">
      <label class="check-wrap"><input type="checkbox" data-field="part-check" ${attrs} ${part.checked?"checked":""} aria-label="${ui(part.checked?"Uncheck":"Check")} ${esc(part.text)}"></label>
      <textarea class="row-text" rows="1" data-field="part" ${attrs} aria-label="${ui("List item")}" placeholder="${ui("Item")}">${esc(part.text)}</textarea>
      ${tool("close","Delete item","remove-part",attrs).replace('class="tool"', 'class="tool row-remove"')}
    </div>`;
  }).join("") + tool("plus","Add to box","add-part",`data-id="${row.id}"`);
}
function editPart(id,i,action,start,end) {
  let index=i, cursor=0;
  editNote(n=>{
    const row=n.items.find(r=>r.id===id);
    folds.delete(id);
    editContents(row, items=>{
      const part=items[i];
      if (action==="add") {index=items.length; items.push({text:"",checked:false});}
      else if (action==="remove") items.splice(i,1);
      else if (action==="split") {
        items.splice(++index,0,{text:part.text.slice(end),checked:part.checked});
        part.text=part.text.slice(0,start);
      } else if (action==="join") {
        cursor=items[--index].text.length;
        items[index].text+=part.text; items.splice(i,1);
      } else {
        const to=i+(action==="up"?-1:1);
        if (items[to]) { index=to; items.splice(to,0,items.splice(i,1)[0]); }
      }
    });
  });
  const field=$(`[data-field="part"][data-id="${id}"][data-part="${index}"]`);
  field?.focus(); field?.setSelectionRange(cursor,cursor);
}
function renderRows(n) {
  const {parents,counts,duplicates}=sections(n.items);
  const colors = new Map(); let inherited = null;
  for (const r of n.items) {
    if(r.section) inherited = r.colorBelow ? r.sectionColor : null;
    colors.set(r.id, r.section || (n.kind==="storage" && r.sectionColor) ? r.sectionColor : inherited);
  }
  const expanded=r=>n.kind==="storage" && n.boxSections && !r.section && storageBox(r.text);
  const rows=n.items.filter(r=>r.section || (r.checked || !folds.has(parents.get(r.id)) || listQuery) &&
    r.text.toLocaleLowerCase().includes(listQuery.toLocaleLowerCase()) && (!themeFilter || storageTheme(r.text)===themeFilter));
  const rowHTML = r => {
    const color=colors.get(r.id), box=n.kind==="storage" && !r.section ? storageBox(r.text):null;
    const isBox=!!expanded(r), section=r.section || isBox;
    const attrs=`data-id="${r.id}"`;
    const grip=`<button type="button" class="grip" draggable="true" data-action="row-order" ${attrs} title="${ui("Reorder item. Alt + Up or Down also moves it.")}" aria-label="${ui("Reorder")} ${esc(r.text || (r.section ? "section" : "item"))}">${icon("grip")}</button>`;
    const check=section ? "" : `<label class="check-wrap"><input type="checkbox" data-field="checked" ${attrs} aria-label="${ui(r.checked ? "Uncheck" : "Check")} ${esc(r.text || "item")}" ${r.checked ? "checked" : ""}></label>`;
    const number=box?`<textarea rows="1" class="box-number${box.label.length>3?" long":""}" data-field="box-label" ${attrs} aria-label="${ui("Box number")}">${esc(box.label)}</textarea>`:"";
    const field=box ? number+(isBox?"":`<div class="box-content"><textarea rows="1" class="row-text" data-field="box-contents" ${attrs} aria-label="${ui("Contents")}" placeholder="${ui("Contents")}" spellcheck="true">${esc(box.contents)}</textarea><span class="box-theme mono">${esc(themeLabel(storageTheme(r.text)))}</span></div>`)
      : `<div class="item-text"><textarea rows="1" class="row-text" data-field="row" ${attrs} aria-label="${ui(r.section ? "Section name" : "List item")}" placeholder="${ui(r.section ? "Section name" : "Item")}" spellcheck="true">${esc(r.text)}</textarea>${r.checked ? `<span class="duplicate-section">${esc(duplicates.get(r.id))}${n.kind==="shopping" && r.checkedAt ? ` · ${esc(date(r.checkedAt))}` : ""}</span>`:""}</div>`;
    const style=color ? `style="--accent:${color};--row-bg:color-mix(in srgb,${color} 10%,transparent)"`:"";
    const tools=section ? tool("settings","Section settings","section-settings",attrs).replace('class="tool"', 'class="tool row-settings"') + (isBox ? "" : tool("plus","Add item here","add-here",attrs).replace('class="tool"', 'class="tool add-here"')) : "";
    const remove=tool("close", r.section ? "Delete section" : "Delete item","remove-row",attrs).replace('class="tool"', 'class="tool row-remove"');
    const fold=section?foldButton(r,isBox ? contents(r).length : counts.get(r.id)):"";
    return `<div class="list-row${section ? " section" : ""}${r.checked && !isBox ? " checked" : ""}${box && !isBox ? " box-row" : ""}" data-row="${r.id}" ${style}>${grip}${check}${n.kind === "timestamped" && !r.section ? stampFields(r) : ""}${field}${tools}${remove}${fold}</div>${isBox && (!folds.has(r.id) || listQuery)? `<div class="box-children" ${r.sectionColor && r.colorBelow ? `style="--row-bg:color-mix(in srgb,${r.sectionColor} 10%,transparent)"`:""}>${partList(r)}</div>`:""}${attachmentRows(n,r.id)}`;
  };
  const unchecked=rows.filter(r=>r.section || !r.checked || expanded(r)), checked=rows.filter(r=>!r.section && r.checked && !expanded(r));
  return unchecked.map(rowHTML).join("") + `${!rows.some(r=>!r.section) && (listQuery || themeFilter) ? `<p class="subtle no-boxes">${ui("No matching boxes")}</p>` : ''}<div class="add-row">${tool("plus", "Add checklist item", "add-item")}${tool("divider", "Add section", "add-section")}</div>` + (checked.length ? `<div class="completed-label">${checkedLabel(n,checked)}</div>${checked.map(rowHTML).join("")}` : "");
}


function resize(el) {
  const scrollTop = $(".editor-scroll")?.scrollTop;
  el.style.height = "0px";
  el.style.height = `${el.scrollHeight}px`;
  if (scrollTop != null) $(".editor-scroll").scrollTop = scrollTop;
}
function focusRow(id, cursor = null) {
  const field = $(`[data-field="row"][data-id="${id}"], [data-field="box-contents"][data-id="${id}"], [data-field="box-label"][data-id="${id}"]`);
  field?.focus();
  if (field && cursor != null) field.setSelectionRange(cursor, cursor);
  field?.scrollIntoView({ block: "nearest" });
}
function stampFields(r) {
  const valid=validTimestamp(r.stampDate,r.stampTime);
  return `<div class="stamp-fields"><div class="stamp-part"><input type="text" inputmode="numeric" data-field="stampDate" data-id="${r.id}" aria-label="${ui("Entry date")}" aria-invalid="${!valid}" placeholder="yyyy-MM-dd" value="${esc(r.stampDate || "")}"><button type="button" class="stamp-pick" data-action="pick-stamp" data-id="${r.id}" data-component="stampDate" aria-label="${ui("Pick entry date")}">${ui("Pick…")}</button><input class="stamp-native" type="date" tabindex="-1" data-picker="stampDate" data-id="${r.id}" aria-label="${ui("Choose date")}" value="${valid ? r.stampDate : ""}"></div><div class="stamp-part"><input type="text" inputmode="numeric" data-field="stampTime" data-id="${r.id}" aria-label="${ui("Entry time")}" aria-invalid="${!valid}" placeholder="HH:mm" value="${esc(r.stampTime || "")}"><button type="button" class="stamp-pick" data-action="pick-stamp" data-id="${r.id}" data-component="stampTime" aria-label="${ui("Pick entry time")}">${ui("Pick…")}</button><input class="stamp-native" type="time" step="60" tabindex="-1" data-picker="stampTime" data-id="${r.id}" aria-label="${ui("Choose time")}" value="${valid ? r.stampTime : ""}"></div><small class="stamp-error" ${valid ? "hidden" : ""}>yyyy-MM-dd · HH:mm</small></div>`;
}
function addRow(section = false, after = null) {
  const row = newItem(section);
  const note=current();
  const pivot=after?note.items.findIndex(r=>r.id===after):note.items.length-1;
  if (!section) folds.delete(note.items.slice(0,pivot+1).findLast(r=>r.section)?.id);
  if (section) tintSection(note,row,note.items.filter(r=>r.section).length);
  listQuery=""; themeFilter=null;
  editNote((n) => {
    const index = after
      ? n.items.findIndex((r) => r.id === after) + 1
      : n.items.length;
    if(!section) {
      if(n.kind === "timestamped") Object.assign(row,timestamp());
      row.checked = !!(after && n.items[index-1]?.checked);
      if(n.kind === "storage") row.text = storagePrefix(n);
    }
    n.items.splice(index, 0, row);
  });
  focusRow(row.id);
}
function storagePrefix(n) {
  return `${Math.max(0, ...n.items.filter(r=>!r.section).map(r=>Number(storageBox(r.text)?.label.match(/^\d+/)?.[0]) || 0)) + 1} - `;
}
function splitRow(field) {
  const n=current(), source=n.items.find(r=>r.id===field.dataset.id);
  if(source.section) { addRow(false,source.id); return; }
  const offset=field.dataset.field === "box-contents" ? source.text.length-field.value.length : 0;
  const start=offset+field.selectionStart, end=offset+field.selectionEnd;
  const prefix=n.kind === "storage" ? storagePrefix(n) : "";
  folds.delete(sections(n.items).parents.get(source.id));
  const row={...newItem(),...(n.kind === "timestamped" ? timestamp() : {}),text:prefix+source.text.slice(end),checked:source.checked};
  editNote(n=>{
    const index=n.items.findIndex(r=>r.id===source.id);
    n.items[index].text=source.text.slice(0,start);
    n.items.splice(index+1,0,row);
  });
  focusRow(row.id,0);
}
function mergeRow(field) {
  const n=current(), source=n.items.find(r=>r.id===field.dataset.id);
  if(source.section) return false;
  const rows=n.items.filter(r=>source.checked ? !r.section && r.checked : r.section || !r.checked);
  const previous=rows[rows.findIndex(r=>r.id===source.id)-1];
  if(!previous || previous.section) return false;
  const cursor=previous.text.length;
  editNote(n=>{
    n.items.find(r=>r.id===previous.id).text+=source.text;
    for (const file of n.files || []) if(file.rowId === source.id) file.rowId=previous.id;
    n.items=n.items.filter(r=>r.id!==source.id);
  });
  const next=$(`[data-field="row"][data-id="${previous.id}"], [data-field="box-contents"][data-id="${previous.id}"]`);
  const offset=next?.dataset.field === "box-contents" ? current().items.find(r=>r.id===previous.id).text.length-next.value.length : 0;
  focusRow(previous.id,Math.max(0,cursor-offset));
  return true;
}
function showDialog(title, html, context = null) {
  const nested = dialog.open && context?.type && context.type !== dialogContext?.type;
  if (!nested && dialog.open && context && dialogContext?.parent) context.parent = dialogContext.parent;
  if (nested && dialogContext?.type === "settings") context.parent = "settings";
  if (nested) snapshotDialog();
  if (!dialog.open || nested) {
    const token = crypto.randomUUID();
    activeDialogToken = token;
    const state = pageState(openId, token, navigation()?.selection);
    if (navigation()?.menu) history.replaceState(state, "", pageURL(openId));
    else history.pushState(state, "", pageURL(openId));
    if (dialogSnapshots.size > 20) dialogSnapshots.delete(dialogSnapshots.keys().next().value);
  }
  dialogContext = context;
  const page = ["library","tag","shortcuts","versions","comparison","sections","import"].includes(context?.type);
  dialog.classList.toggle("page", page);
  dialog.classList.toggle("bottom-sheet", context?.type === "section" || context?.type === "settings" || context?.type === "tags");
  dialog.classList.toggle("settings-sheet", context?.type === "settings");
  dialog.classList.toggle("section-sheet", context?.type === "section");
  dialog.classList.toggle("metadata-sheet", context?.type === "tags");
  dialog.innerHTML = `${dialog.classList.contains("bottom-sheet") ? `<button type="button" class="sheet-handle" data-action="close-dialog" aria-label="${ui("Close dialog")}"></button>` : ""}<div class="dialog-head">${page ? tool("back", "Back", "close-dialog") : ""}<h2 id="dialog-title">${esc(ui(title))}</h2>${context?.type === "library" ? tool("plus","New tag","new-tag") : page || dialog.classList.contains("bottom-sheet") ? "" : tool("close", "Close dialog", "close-dialog")}</div><div class="dialog-body">${html}</div>`;
  if (!dialog.open) dialog.showModal();
  if (nested) { dialog.scrollTop = 0; $(".dialog-head button",dialog)?.focus(); }
  snapshotDialog();
}
const swatches = (color, action = "color") =>
  `<div class="swatches" aria-label="${ui("Color")}"><button class="swatch none" type="button" aria-label="${ui("No color")}" aria-pressed="${!color}" data-action="${action}" data-color=""><span class="swatch-frame">${icon("close")}</span></button>${palette.map((c, i) => `<button class="swatch" type="button" style="--swatch:${c}" aria-label="${ui(["Mint", "Amber", "Lavender", "Blue", "Teal", "Pink", "Peach", "Olive","Coral","Rose","Orchid","Periwinkle","Sky","Turquoise","Sage","Lime","Butter","Sand","Silver","Slate"][i])}" aria-pressed="${color === c}" data-action="${action}" data-color="${c}"><span class="swatch-frame"><span class="swatch-fill"></span></span></button>`).join("")}</div>`;
function tagsDialog() {
  const n = current();
  showDialog("Color", `${swatches(n.color)}
    ${n.list ? `<span class="field-label">${ui("List type")}</span><div class="kind-picker">${listTypes.map(({kind,name}) =>
      `<button type="button" data-action="kind" data-kind="${kind}" aria-pressed="${(n.kind || "plain") === kind}">${ui(name)}</button>`).join("")}</div>` : ""}
    <span class="field-label">${ui("Tags")}</span><div class="loose-tag-entry">
    <input type="search" id="note-tag-search" maxlength="150" aria-label="${ui("Find or add tag")}" placeholder="${ui("Find or add tag")}" value="${esc(noteTagQuery)}">
    ${tool("plus", "Add loose tag", "add-loose-tag", noteTagQuery.trim() ? "" : "disabled")}</div>
    <div class="note-tag-tokens">${noteTagTokens(n)}</div>`, {type:"tags"});
}
function noteTagTokens(n) {
  return book.tags.filter(t => `${t.name} ${t.label}`.toLocaleLowerCase().includes(noteTagQuery.trim().toLocaleLowerCase())).map(t=>`<button type="button" class="note-tag-token" style="--accent:${t.color}" data-action="toggle-note-tag" data-id="${t.id}" aria-label="${esc(t.name)}" aria-pressed="${n.tags.includes(t.id)}">${tagLabel(t)}</button>`).join("");
}
let tagQuery = "", removedTag = null;
function tagGrid() {
  const match = tagQuery.trim().toLowerCase();
  return book.tags.filter(t => [t.name,t.label,t.meaning,t.titleDraft].some(v => v?.toLowerCase().includes(match)))
    .map(t => `<button class="tile" data-action="edit-tag" data-id="${t.id}">
      <span class="tile-title">${esc(t.titleDraft?.trim() || t.name)}</span>
      ${t.loose ? `<span class="preview">${ui("Loose tag")}</span>` : ""}
      ${t.meaning ? `<span class="preview">${esc(t.meaning)}</span>` : ""}
      <span class="tile-meta">${tagLabel(t)}</span></button>`).join("") ||
    `<p class="subtle">${ui("Nothing matches")}</p>`;
}
function library() {
  showDialog("Tags", `<div class="search"><input id="tag-search" type="search" aria-label="${ui("Search tags")}"
    placeholder="${ui("Search")}" value="${esc(tagQuery)}"></div>
    <div class="note-grid" id="tag-grid">${tagGrid()}</div>`, {type:"library"});
}
function editTag(id) {
  const t = book.tags.find(t => t.id === id);
  if (!t) return;
  const title = t.titleDraft ?? t.name;
  showDialog("Tags", `<section class="tag-editor">
    <input class="note-title" id="tag-name" aria-label="${ui("Title")}" placeholder="${ui("Title")}" value="${esc(title)}" maxlength="150" aria-describedby="tag-error">
    <div class="danger" id="tag-error"></div>
    <div class="radio-row">${["Configured","Loose"].map((key,i) => `<label><input type="radio" name="category" value="${i}" ${!!t.loose === !!i ? "checked" : ""}>${ui(key)}</label>`).join("")}</div>
    <label class="tag-short">${ui("Short")}<input id="tag-label" placeholder="${ui("Shorthand")}" value="${esc(t.label)}" maxlength="40"></label>
    ${swatches(t.color,"tag-color")}
    <textarea id="tag-meaning" class="note-body" aria-label="${ui("Description")}" placeholder="${ui("Description")}">${esc(t.meaning)}</textarea>
    <button class="danger" data-action="delete-tag">${ui("Delete tag")}</button>
  </section>`, {type:"tag",id});
  validateTag(t,title);
  resize($("#tag-meaning"));
}
function validateTag(tag, value) {
  const name = value.trim();
  const invalid = book.tags.some(t => t.id !== tag.id && t.name.toLowerCase() === name.toLowerCase()) ?
    "That tag name is already in use" : !name ? "A tag needs a name" : "";
  $("#tag-name").setAttribute("aria-invalid",!!invalid);
  $("#tag-error").textContent = ui(invalid);
  return !invalid;
}
function updateTag(update) {
  const t = book.tags.find(t => t.id === dialogContext.id);
  if (!t) return;
  change(() => update(t), {group:"tag:" + t.id,render:false});
}
function settings(expanded = false) {
  const row = (name,label,action,navigate=false) =>
    `<button class="settings-row" data-action="${action}">${icon(name)}<span>${ui(label)}</span>${navigate ? `<i class="forward">${icon("back")}</i>` : ""}</button>`;
  showDialog("Settings", `
    ${row("tag","Tags","manage-tags",true)}
    ${row("list","Keyboard shortcuts","shortcuts",true)}
    <div class="settings-heading mono">${ui("Backup")}</div>
    ${row("folder","Import backup","import")}
    ${row("copy","Export backup","export")}
    <p class="subtle">${ui("Notes, attachments and history stay in this browser. Backups include current notes and attachments only.")}</p>
    <button class="settings-row" data-action="language" aria-expanded="${expanded}" aria-controls="languages">
      <span>${ui("App language")}</span><small ${expanded ? "hidden" : ""}>${lang === "sv" ? "Svenska" : "English"}</small>
      <i class="expand">${icon("back")}</i>
    </button>
    <div class="radio-row" id="languages" ${expanded ? "" : "hidden"}>${[["en","English"],["sv","Svenska"]].map(([code,name]) =>
      `<label lang="${code}"><input type="radio" name="language" value="${code}" ${lang === code ? "checked" : ""}>${name}</label>`).join("")}</div>
    <p class="subtle licenses"><a href="./assets/instrument-sans-OFL-1.1.txt" target="_blank" rel="noopener">${ui("Instrument Sans license")}</a> · <a href="./assets/ibm-plex-mono-OFL-1.1.txt" target="_blank" rel="noopener">${ui("IBM Plex Mono license")}</a></p>`, {type:"settings"});
}

function historyView(selected = 0, compare = selected + 1, full = false, choosing = false) {
  const entries = journal.entries(openId);
  const stamp = i => new Date(entries[i].time).toLocaleString(lang === "sv" ? "sv-SE" : "en-GB",
    {day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"});
  function content(i) {
    if (choosing) return `<div class="comparison">${ui("Choose an earlier version")}<button data-action="compare-cancel">${ui("Cancel")}</button></div>`;
    const earlier = entries[compare];
    const lines = earlier && !full ? diffLines(earlier.lines,entries[i].lines) : entries[i].lines.map(line => [0,line]);
    const baseline = earlier && !full ? ui("Compared with @1",stamp(compare)) : "";
    return `<div class="changes">
      ${baseline && entries[i+2] ? `<button data-action="compare">${baseline}</button>` : baseline}
      ${earlier ? `<button data-action="version-full">${ui(full ? "Show changes" : "Show full version")}</button>` : ""}
      <div>${lines.map(([change,[key,value]]) => {
        const color = ["Color","Section","Section and rows below"].includes(key) && palette.includes(value);
        return `<div class="version-line ${change > 0 ? "added" : change < 0 ? "removed" : ""}">${change ? change > 0 ? "+ " : "− " : ""}${key ? ui(key) + (value ? ": " : "") : ""}${color ? `<span class="color-chip" style="--accent:${value}"></span> ` : ""}${esc(value)}</div>`;
      }).join("") || ui("No visible changes in this comparison.")}</div>
    </div>`;
  }
  showDialog("History", `<div class="version-title">${esc(displayHeading(current()))}</div>${entries.map((entry,i) => {
    const eligible = choosing && i > selected;
    return `<button class="version-row" data-index="${i}" data-action="${eligible ? "baseline" : "version"}"
       ${eligible ? `role="radio" aria-checked="${compare === i}"` : `aria-expanded="${i === selected}"`}>
       <span>${stamp(i)}${i === entries.length-1 ? `<small>${ui("First saved version")}</small>` : ""}</span>
       ${eligible ? compare === i ? "◉" : "○" : selected === i ? "−" : "+"}</button>
       ${selected === i ? content(i) : ""}`;
  }).join("") || ui("History starts with the next saved change.")}`,
    {type:choosing ? "comparison" : "versions",selected,compare,full});
}


function exportBook() {
  const blob = new Blob([JSON.stringify(book, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `sir-knote-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify("Backup exported");
}
async function handleAction(event) {
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;
  const action = button.dataset.action,
    id = button.dataset.id;
  if (action === "row-order" && Date.now() < ignoreGripClickUntil) return;
  if (action === "open" && event.detail && Date.now() < ignoreTileClickUntil) return;
  if (["filter", "filter-all"].includes(action)) event.stopPropagation();
  const keepMenu = ["filter", "filter-all"].includes(action), menuToken = navigation()?.menu?.token;
  if (!keepMenu) closeMenuElements();
  try { switch (action) {
    case "context-pin":
    case "context-delete":
    case "context-copy":
    case "context-earlier":
    case "context-later": {
      const n=book.notes.find(n=>n.id===contextNoteId);
      if(!n) {dismissDialog();break;}
      if(action === "context-earlier" || action === "context-later") {
        const ordered=sortNotes(book.notes,book.sort);
        const group=ordered.filter(note=>note.pinned===n.pinned), index=group.findIndex(note=>note.id===n.id);
        const target=group[index + (action === "context-earlier" ? -1 : 1)];
        if(target) change(()=>{
          const rest=ordered.filter(note=>note.id!==n.id), at=rest.findIndex(note=>note.id===target.id);
          rest.splice(at + (action === "context-later" ? 1 : 0),0,n);
          rest.forEach((note,i)=>note.overviewOrder=i);
          book.sort="manual";
        }, {message:"Notes reordered"});
      } else if(action === "context-copy") {
        try { await navigator.clipboard.writeText(plainText(n)); notify("Copied"); }
        catch { notify("Clipboard unavailable. Open the note and select its text to copy."); }
      } else change(()=>{
        if(action === "context-pin") n.pinned=!n.pinned;
        else book.notes=book.notes.filter(note=>note.id!==n.id);
      },{message:action === "context-pin" ? n.pinned ? "Note unpinned" : "Note pinned" : `${ui("Deleted")} ${displayHeading(n)}`});
      dismissDialog(); break;
    }
    case "fullscreen":
      await toggleFullscreen();
      break;
    case "new-note":
      dismissDialog();
      create(false);
      break;
    case "new-list":
      dismissDialog();
      create(true);
      break;
    case "select-notes":
      beginSelection();
      break;
    case "selection-done":
      dismissSelection();
      break;
    case "selection-tag-add":
    case "selection-tag-remove":
      change(()=>book.notes.filter(n=>selectedNotes.has(n.id)).forEach(n=>{
        n.tags=action === "selection-tag-add" ? [...new Set([...n.tags,id])] : n.tags.filter(t=>t!==id);
      }));
      selectionNotice=false; renderGrid();
      break;
    case "open":
      if (dialog.open) break;
      if(selecting) {if(selectedNotes.has(id))selectedNotes.delete(id);else selectedNotes.add(id);renderGrid();break;}
      go(id);
      break;
    case "back":
      go(null);
      break;
    case "undo":
      undo();
      break;
    case "redo":
      redo();
      break;
    case "convert":
      listQuery = "";
      themeFilter = null;
      editNote(convertNote, {message:current().list ? "Converted to note" : "Converted to list"});
      (current().list ? $(".row-text") : $(".note-body"))?.focus();
      break;
    case "box-mode": {
      const area=$(".editor-scroll"), top=area.getBoundingClientRect().top;
      const row=[...area.querySelectorAll("[data-row]")].find(el=>el.getBoundingClientRect().bottom>=top);
      current().boxSections=!current().boxSections; persist(); renderAll();
      if (row && $(".editor-scroll").scrollTop>0) $(`[data-row="${row.dataset.row}"]`)?.scrollIntoView({block:"start"});
      break;
    }
    case "add-part":
    case "remove-part":
      editPart(id,Number(button.dataset.part)||0,action==="add-part"?"add":"remove"); break;
    case "shop-sort": {
      const choices=routes();
      const route=choices.find(r=>r.id===($("#route")?.value||""));
      editNote(n=>sortShopping(n,route.items),{message:"Sorted by store order"});
      break;
    }
    case "floating":
      await floating.open(); break;
    case "fold":
      if (folds.has(id)) folds.delete(id); else folds.add(id);
      renderAll();
      $(`[data-action="fold"][data-id="${id}"]`)?.focus({preventScroll:true});
      break;
    case "add-here": {
      const rows=current().items;
      let i=rows.findIndex(r=>r.id===id);
      while (i+1<rows.length && !rows[i+1].section) i++;
      const after=rows.slice(0,i+1).findLast(r=>r.section || !r.checked);
      addRow(false,after.id); break;
    }
    case "deep-copy":
    case "deep-paste":
      transfer(action==="deep-copy"); break;
    case "copy-transfer":
      try { await navigator.clipboard.writeText($("#transfer").value); dismissDialog(); notify("Copied"); }
      catch { $("#transfer").select(); $("#transfer-error").textContent=ui("Clipboard unavailable. Select the text to copy it."); }
      break;
    case "save-transfer": {
      const a=document.createElement("a");
      a.href=URL.createObjectURL(new Blob([$("#transfer").value],{type:"application/json"}));
      a.download="Sir-Knote-list.json"; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),60000); break;
    }
    case "open-transfer": $("#list-file").click(); break;
    case "preview-transfer": reviewTransfer(); break;
    case "apply-transfer": {
      const {plan,before}=dialogContext;
      if (!plan || JSON.stringify(current())!==JSON.stringify(before)) {
        $("#transfer-error").textContent=ui("This list changed. Review it again."); break;
      }
      dismissDialog(); editNote(n=>Object.assign(n,plan.after),{message:"List updated"}); break;
    }

    case "sections":
      showDialog("Sections",[...sections(current().items).labels].map(([id,name]) =>
        `<button class="settings-row" data-action="jump-section" data-id="${id}">${esc(name)}</button>`).join(""),{type:"sections"});
      break;
    case "jump-section":
      dismissDialog();
      $(`[data-row="${id}"]`)?.scrollIntoView({block:"start"});
      break;
    case "history":
      journal.checkpoint(book,true);
      undoGroup = "";
      historyView();
      break;
    case "version":
      if (dialogContext.type === "comparison") { dismissDialog(); break; }
      // Fall through: ordinary row expansion and comparison use the same view.
    case "compare":
    case "version-full": {
      const {selected,compare,full} = dialogContext;
      const index = Number(button.dataset.index);
      if (action === "version") historyView(selected === index ? -1 : index);
      else historyView(selected,compare,action === "version-full" && !full,action === "compare");
      $('.version-row[aria-expanded="true"]',dialog)?.focus();
      break;
    }
    case "baseline": {
      const index = Number(button.dataset.index), selected = dialogContext.selected;
      window.addEventListener("popstate", () => {
        historyView(selected,index);
        $('.version-row[aria-expanded="true"]',dialog)?.focus();
      },{once:true});
      dismissDialog();
      break;
    }
    case "compare-cancel":
      dismissDialog();
      break;
    case "switch-blank":
      if (hasContent(current())) break;
      editNote(n => { n.list = !n.list; n.kind = "plain"; n.items = n.list ? [newItem()] : []; });
      (current().list ? $(".row-text") : $(".note-body"))?.focus();
      break;
    case "toggle-note-tag":
      editNote(n => n.tags = n.tags.includes(id) ? n.tags.filter(t=>t!==id) : [...n.tags,id]);
      $(".note-tag-tokens").innerHTML=noteTagTokens(current());
      break;
    case "add-loose-tag": {
      const name=noteTagQuery.trim();
      if (!name) break;
      change(()=>{
        let t=book.tags.find(t=>t.name.toLocaleLowerCase()===name.toLocaleLowerCase());
        if(!t) {t={id:crypto.randomUUID(),name,label:"",loose:true,color:palette[book.tags.length%palette.length]};book.tags.push(t);}
        if(!current().tags.includes(t.id))current().tags.push(t.id);
      });
      noteTagQuery=""; tagsDialog(); $("#note-tag-search").focus();
      break;
    }
    case "clear-search":
      query = "";
      $("#search").value = "";
      renderGrid();
      button.hidden = true;
      $("#search").focus();
      break;
    case "filter-all":
    case "filter":
      clearSelection();
      filters = action === "filter-all" ? [] : filters.includes(id) ? filters.filter(x=>x!==id) : [...filters,id];
      $("#filter-items").innerHTML = filterItems();
      $(".filter-menu summary").textContent = filters.length ? `Filter · ${filters.length}` : ui("Filter");
      $(".filter-menu summary").classList.toggle("active", !!filters.length);
      renderGrid();
      break;
    case "sort-overview":
      searchOrder=null; book.sort = button.dataset.sort;
      persist(); renderAll();
      break;
    case "storage-theme":
      themeFilter = themeFilter === button.dataset.theme ? null : button.dataset.theme || null;
      $(".storage-themes").outerHTML = storageFilters(current());
      $(".list-rows").innerHTML = renderRows(current());
      document.querySelectorAll("textarea").forEach(resize);
      break;
    case "pin":
      editNote((n) => (n.pinned = !n.pinned));
      break;
    case "delete-note": {
      const title = displayHeading(current());
      change(
        () => {
          book.notes = book.notes.filter((n) => n.id !== openId);
          openId = null;
          setHash();
        },
        { message: `${ui("Deleted")} ${title}` },
      );
      break;
    }
    case "copy":
      try {
        await navigator.clipboard.writeText(plainText(current()));
        notify("Copied");
      } catch {
        notify("Clipboard unavailable. Select the text to copy it.");
      }
      break;
    case "add-item":
      addRow();
      break;
    case "add-section":
      addRow(true);
      break;
    case "remove-row":
      editNote((n) => { n.items = n.items.filter(r=>r.id!==id); n.files=(n.files||[]).filter(f=>f.rowId!==id); }, {
        message: "Row deleted",
      });
      break;
    case "check-all":
      editNote(
        (n) =>
          n.items.forEach((r) => {
            checkItem(r,true,n.kind);
          }),
        { message: "All items checked" },
      );
      break;
    case "uncheck-all":
      editNote((n) => n.items.forEach(r => checkItem(r,false,n.kind)), {
        message: "All items unchecked",
      });
      break;
    case "delete-checked":
      editNote(
        (n) => { n.items = n.items.filter(r=>{
          if (n.kind==="storage" && n.boxSections && !r.section && storageBox(r.text)) {
            if (contents(r).some(p=>p.checked)) editContents(r,items=>{ for(let i=items.length-1;i>=0;i--) if(items[i].checked) items.splice(i,1); });
            return true;
          }
          return r.section || !r.checked;
        }); n.files=(n.files||[]).filter(f=>!f.rowId || n.items.some(r=>r.id===f.rowId)); },
        { message: "Checked items deleted" },
      );
      break;
    case "row-order":
      showDialog(
        "Move row",
        `<button class="settings-row" data-action="row-up">${ui("Move up")}</button><button class="settings-row" data-action="row-down">${ui("Move down")}</button>`,
        { type: "order", id },
      );
      break;
    case "row-up":
    case "row-down": {
      const rowId = dialogContext.id;
      dismissDialog();
      reorder(rowId, action === "row-up" ? -1 : 1);
      break;
    }
    case "sort-timestamps":
      editNote(sortTimestamps, {message:"Sorted oldest first"});
      break;
    case "pick-stamp": {
      const picker=$(`[data-row="${id}"] [data-picker="${button.dataset.component}"]`);
      try { picker.showPicker(); } catch { picker.hidden=false; picker.focus(); }
      break;
    }
    case "sort-number":
      editNote(
        (n) => {
          let start=0;
          for(let index=0; index<=n.items.length; index++) {
            if(index===n.items.length || n.items[index].section) {
              const chunk=n.items.slice(start,index).sort((a,b)=>(Number(a.text.match(/^\s*(\d+)/)?.[1]) || 0)-(Number(b.text.match(/^\s*(\d+)/)?.[1]) || 0));
              n.items.splice(start,chunk.length,...chunk); start=index+1;
            }
          }
        },
        { message: "Sorted by box number" },
      );
      break;
    case "settings":
      settings();
      break;
    case "language": {
      const language = $("#languages");
      language.hidden = !language.hidden;
      button.setAttribute("aria-expanded", !language.hidden);
      $("small",button).hidden = !language.hidden;
      if (!language.hidden) language.scrollIntoView({block:"nearest"});
      break;
    }
    case "shortcuts":
      showDialog(
        "Keyboard shortcuts",
        `<p><span class="kbd">Alt N</span> ${ui("New note")}<br><span class="kbd">Alt L</span> ${ui("New list")}<br><span class="kbd">Ctrl / ⌘ K</span> ${ui("Search notes")}<br><span class="kbd">Ctrl / ⌘ Z</span> ${ui("Undo outside text fields")}<br><span class="kbd">Enter</span> ${ui("Add the next list row")}<br><span class="kbd">Alt ↑ / ↓</span> ${ui("Move the focused row")}<br><span class="kbd">Esc</span> ${ui("Close a dialog or return to notes")}</p>`,
        {type:"shortcuts"},
      );
      break;
    case "manage-tags":
      tagQuery = "";
      removedTag = null;
      library();
      break;
    case "note-tags":
      noteTagQuery = "";
      tagsDialog(false);
      break;
    case "new-tag": {
      const base = ui("Untitled tag");
      let name = base, i = 2;
      while (book.tags.some(t => t.name.toLowerCase() === name.toLowerCase())) name = base + " " + i++;
      const tag = {id:crypto.randomUUID(), name, label:"", color:palette[book.tags.length % palette.length]};
      change(() => book.tags.push(tag));
      editTag(tag.id);
      $("#tag-name").select();
      break;
    }
    case "edit-tag":
      editTag(id);
      break;
    case "tag-color":
      updateTag(t => t.color = button.dataset.color);
      dialog.querySelectorAll(".swatch").forEach(s => s.setAttribute("aria-pressed",s === button));
      break;
    case "color": {
      editNote((n) => (n.color = button.dataset.color || null));
      tagsDialog();
      break;
    }
    case "kind":
      listQuery=""; themeFilter=null;
      editNote(n=>chooseKind(n,button.dataset.kind));
      tagsDialog();
      break;
    case "undo-tag": {
      if (!removedTag || removedTag.step !== undoStack.at(-1)) break;
      book = undoStack.pop().book;
      filters = removedTag.filters;
      removedTag = null;
      undoGroup = "";
      persist();
      renderAll();
      $("#tag-undo").remove();
      $("#tag-grid").innerHTML = tagGrid();
      $("#tag-search").focus();
      break;
    }
    case "delete-tag": {
      const ctx = dialogContext;
      const name = book.tags.find(t => t.id === ctx.id)?.name;
      const originalFilters = filters;
      change(
        () => {
          book.tags = book.tags.filter((t) => t.id !== ctx.id);
          book.notes.forEach(
            (n) => (n.tags = n.tags.filter((t) => t !== ctx.id)),
          );
          filters = filters.filter((t) => t !== ctx.id);
        },
      );
      removedTag = {name, filters:originalFilters, step:undoStack.at(-1)};
      dismissDialog();
      break;
    }
    case "section-settings":
      sectionDialog(id);
      break;
    case "section-color": {
      const rowId = dialogContext.id;
      editNote(
        (n) =>
          (n.items.find((r) => r.id === rowId).sectionColor =
            button.dataset.color || null),
      );
      sectionDialog(rowId);
      break;
    }
    case "photos":
      pendingFileRow = current().list ? focusedFileRow : null;
      pendingPhotoNote = openId;
      $("#photo-file").click();
      break;
    case "download-file": {
      const file=current().files.find(f=>f.id===id);
      const blob=await fetch(file.data).then(r=>r.blob()), url=URL.createObjectURL(blob);
      const a=document.createElement("a"); a.href=url; a.download=file.name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),60000); break;
    }
    case "remove-file":
      editNote(n=>n.files=n.files.filter(f=>f.id!==id),{message:"File removed"});
      break;
    case "photo": {
      const p = current().photos.find((p) => p.id === id);
      showDialog(
        "Photo",
        `<img class="photo-large" src="${p.data}" alt="${esc(p.name)}"><p class="photo-caption">${esc(p.name)}</p><div class="dialog-actions"><button class="button danger" data-action="remove-photo">${ui("Remove photo")}</button></div>`,
        { type: "photo", id },
      );
      break;
    }
    case "remove-photo": {
      const photoId = dialogContext.id;
      dismissDialog();
      editNote((n) => (n.photos = n.photos.filter((p) => p.id !== photoId)), {
        message: "Photo removed",
      });
      break;
    }
    case "close-dialog":
      dismissDialog();
      break;
    case "export":
      exportBook();
      break;
    case "import":
      $("#import-file").click();
      break;
    case "confirm-import": {
      const incoming = dialogContext.backup;
      dismissDialog();
      let count;
      change(() => (count = importBackup(book, incoming)), {
        message: "Backup imported",
      });
      notify(`${ui("Imported")} ${count} ${ui(count === 1 ? "note" : "notes")}`, true);
      break;
    }
    case "retry-save":
      await flush();
      break;
    case "install-update":
      await flush();
      location.reload();
      break;
  } } finally {
    if (!keepMenu && menuToken && navigation()?.menu?.token === menuToken) dismissMenus();
  }
}
function sectionDialog(id) {
  const row = current().items.find((r) => r.id === id);
  showDialog(
    "Section",
    `${swatches(row.sectionColor, "section-color")}<label class="section-color-toggle"><span>${ui("Color rows below")}</span><input type="checkbox" role="switch" aria-label="${ui("Color rows below")}" data-field="color-below" ${row.colorBelow ? "checked" : ""}></label>`,
    { type: "section", id },
  );
}
function reorder(id, direction) {
  const items = current().items,
    index = items.findIndex((r) => r.id === id),
    target = items[index + direction];
  if (!target) return;
  editNote((n) => moveItem(n, id, target.id, direction > 0));
  focusRow(id);
}
app.addEventListener("click", handleAction);
dialog.addEventListener("click", handleAction);
$("#toast").addEventListener("click", handleAction);
function noteContext(id) {
  const n=book.notes.find(n=>n.id===id);
  if(!n || selecting) return;
  contextNoteId=id;
  const group=sortNotes(book.notes,book.sort).filter(note=>note.pinned===n.pinned);
  const index=group.findIndex(note=>note.id===n.id);
  showDialog("Note options", `<button class="settings-row" data-action="context-pin">${ui(n.pinned?"Unpin":"Pin")}</button><button class="settings-row" data-action="context-copy">${ui("Copy")}</button><button class="settings-row danger" data-action="context-delete">${ui("Delete")}</button>${index>0?`<button class="settings-row" data-action="context-earlier">${ui("Move earlier")}</button>`:""}${index<group.length-1?`<button class="settings-row" data-action="context-later">${ui("Move later")}</button>`:""}`);
}
app.addEventListener("contextmenu", (e) => {
  const tile = e.target.closest(".tile");
  if (!tile) return;
  e.preventDefault(); if (!tileHold?.timer) noteContext(tile.dataset.id);
});
let tileHold, ignoreTileClickUntil=0;
function endTileDrag(commit) {
  if (!tileHold) return;
  const {tile,over,after,active,timer}=tileHold;
  clearTimeout(timer);
  tileHold=null;
  tile.classList.remove("moving");
  over?.classList.remove("before-note","after-note");
  if (!active) return;
  ignoreTileClickUntil=Date.now()+450;
  if (!commit || !over || over===tile) return;
  const ordered=sortNotes(book.notes,book.sort);
  const note=ordered.find(n=>n.id===tile.dataset.id), target=ordered.find(n=>n.id===over.dataset.id);
  if (!note || !target) return;
  const rest=ordered.filter(n=>n!==note);
  rest.splice(rest.indexOf(target)+Number(after),0,note);
  change(()=>{
    note.pinned=target.pinned;
    rest.forEach((n,i)=>n.overviewOrder=i);
    book.sort="manual"; searchOrder=null;
  },{message:"Notes reordered"});
}
app.addEventListener("pointerdown",e=>{
  const tile=e.target.closest("#workspace .tile");
  if(!tile || selecting || e.button!==0) return;
  endTileDrag(false);
  const state=tileHold={tile,x:e.clientX,y:e.clientY,pointer:e.pointerId};
  if(e.pointerType!=="mouse") state.timer=setTimeout(()=>{
    state.ready=true; tile.classList.add("moving");
    navigator.vibrate?.(10);
  },450);
  else state.ready=true;
});
app.addEventListener("pointermove",e=>{
  const state=tileHold;
  if(!state || state.pointer!==e.pointerId || Math.hypot(e.clientX-state.x,e.clientY-state.y)<8) return;
  if(!state.ready) {endTileDrag(false); return;}
  state.active=true; state.tile.classList.add("moving");
  state.tile.setPointerCapture(e.pointerId);
  const over=document.elementFromPoint(e.clientX,e.clientY)?.closest("#workspace .tile");
  state.over?.classList.remove("before-note","after-note");
  state.over=over;
  if(!over || over===state.tile) return;
  const rect=over.getBoundingClientRect();
  state.after=e.clientX>rect.left+rect.width/2;
  over.classList.add(state.after?"after-note":"before-note");
  const area=$("#workspace"), bounds=area.getBoundingClientRect();
  if (e.clientY>bounds.bottom-45) area.scrollBy(0,20);
  if (e.clientY<bounds.top+45) area.scrollBy(0,-20);
});
app.addEventListener("touchmove",e=>{
  if(tileHold?.ready && e.cancelable) e.preventDefault();
},{passive:false});
document.addEventListener("pointerup",e=>{
  if(!tileHold || tileHold.pointer!==e.pointerId)return;
  const held=tileHold.ready && !tileHold.active && e.pointerType!=="mouse";
  const id=tileHold.tile.dataset.id;
  endTileDrag(true);
  if(held) {ignoreTileClickUntil=Date.now()+450;noteContext(id);}
});
document.addEventListener("pointercancel",()=>endTileDrag(false));
window.addEventListener("blur",()=>endTileDrag(false));
document.addEventListener("click", e => {
  const open = [...document.querySelectorAll("details.menu[open]")];
  if (navigation()?.menu && !open.some(menu => menu.contains(e.target))) dismissMenus();
});
app.addEventListener("input", (e) => {
  const field = e.target.dataset.field;
  if (e.target.id === "search") {
    query = e.target.value;
    clearSelection();
    $('.search [data-action="clear-search"]').hidden = !query;
    renderGrid();
    return;
  }
  if (e.target.id === "filter-search") {
    filterQuery = e.target.value;
    $("#filter-items").innerHTML = filterItems();
    return;
  }
  if (e.target.id === "list-search") {
    listQuery = e.target.value;
    const summary=$(".box-summary"); if(summary) summary.hidden=!!listQuery;
    $(".list-rows").innerHTML = renderRows(current());
    document.querySelectorAll(".row-text").forEach(resize);
    return;
  }
  if (field==="part") {
    const {id,part}=e.target.dataset;
    editNote(n=>editContents(n.items.find(r=>r.id===id),items=>items[part].text=e.target.value),{group:"part:"+id+":"+part,render:false});
    resize(e.target); floating.sync(e.target); return;
  }
  if (!["title", "body", "row", "box-label", "box-contents", "stampDate", "stampTime"].includes(field)) return;
  const value = e.target.value,
    id = e.target.dataset.id;
  editNote(
    (n) => {
      if (field === "box-label" || field === "box-contents") {
        const row=n.items.find(r=>r.id===id);
        const label=$(`[data-field="box-label"][data-id="${id}"]`).value;
        const contents=$(`[data-field="box-contents"][data-id="${id}"]`)?.value ?? storageBox(row.text)?.contents ?? "";
        row.text = `${label} - ${contents}`;
        if (row.parts && field==="box-contents" && row.partsText!==contents) {
          const previous=row.parts;
          const values=contents.split(/,\s*|\n/);
          if (values.length===previous.length) {
            row.parts=previous.map((part,index)=>({...part,text:values[index]}));
            row.partsText=contents;
          }
        }
        const theme=$(`[data-row="${id}"] .box-theme`);
        if (theme) theme.textContent=themeLabel(storageTheme(row.text));
      } else if (field === "stampDate" || field === "stampTime") {
        const row=n.items.find(r=>r.id===id); row[field]=value;
        const holder=$(`[data-row="${id}"] .stamp-fields`);
        const valid=validTimestamp(row.stampDate,row.stampTime);
        holder.querySelectorAll("input[data-field]").forEach(input=>input.setAttribute("aria-invalid",!valid));
        holder.querySelector(".stamp-error").hidden=valid;
      } else if (field === "row") n.items.find((r) => r.id === id).text = value;
      else n[field] = value;
    },
    { group: `${openId}:${field}:${id || ""}`, render: false },
  );
  resize(e.target);
  if (field==="row") refreshChecked();
  floating.sync(e.target);
});
app.addEventListener("change", (e) => {
  if (e.target.dataset.field === "part-check") {
    const {id,part}=e.target.dataset;
    editNote(n=>editContents(n.items.find(r=>r.id===id),items=>items[part].checked=e.target.checked,false));
    $(`[data-field="part-check"][data-id="${id}"][data-part="${part}"]`)?.focus({preventScroll:true});
    return;
  }
  if (e.target.id==="route") {
    editNote(n=>n.storeOrderId=e.target.value); return;
  }
  if(e.target.dataset.picker) {
    const field=e.target.dataset.picker, id=e.target.dataset.id, value=e.target.value;
    if(value) editNote(n => n.items.find(r=>r.id===id)[field]=value);
    $(`[data-field="${field}"][data-id="${id}"]`)?.focus();
    return;
  }
  if (e.target.dataset.field === "checked") {
    const id = e.target.dataset.id;
    editNote(
      n => {const row=n.items.find(r=>r.id===id);checkItem(row,e.target.checked,n.kind);if (!row.checked) folds.delete(sections(n.items).parents.get(row.id));},
    );
    $(`[data-field="checked"][data-id="${id}"]`)?.focus();
  }
});
dialog.addEventListener("change", (e) => {
  if (e.target.name === "language") {
    chooseLanguage(e.target.value);
    renderAll();
    settings(true);
    $('[name="language"]:checked').focus();
  }
  if (e.target.name === "category") updateTag(t => t.loose = e.target.value === "1");
  if (e.target.dataset.field === "tag") {
    const id = e.target.dataset.id;
    editNote(
      (n) =>
        (n.tags = e.target.checked
          ? [...n.tags, id]
          : n.tags.filter((t) => t !== id)),
    );
  }
  if (e.target.dataset.field === "color-below") {
    const id = dialogContext.id;
    editNote(
      (n) => (n.items.find((r) => r.id === id).colorBelow = e.target.checked),
    );
  }
});

dialog.addEventListener("input", (e) => {
  const field = e.target, value = field.value;
  if (field.id === "tag-search") {
    tagQuery = value;
    $("#tag-grid").innerHTML = tagGrid();
  }
  if (field.id === "tag-name") updateTag(t => {
    t.titleDraft = value;
    if (validateTag(t,value)) t.name = value.trim();
  });
  if (field.id === "tag-label") updateTag(t => t.label = value);
  if (field.id === "tag-meaning") {
    updateTag(t => t.meaning = value);
    resize(field);
  }
  if(e.target.id === "note-tag-search") {
    noteTagQuery=e.target.value;
    $(".note-tag-tokens").innerHTML=noteTagTokens(current());
    $('[data-action="add-loose-tag"]').disabled=!noteTagQuery.trim();
  }
});
dialog.addEventListener("keydown", e => {
  if(e.target.id === "tag-name" && e.key === "Enter" && !e.isComposing) {
    e.preventDefault(); $("#tag-meaning").focus();
  }
  if(e.target.id === "note-tag-search" && e.key === "Enter" && !e.isComposing) {
    e.preventDefault(); $('[data-action="add-loose-tag"]').click();
  }
});
dialog.addEventListener("cancel", e => { e.preventDefault(); dismissDialog(); });
dialog.addEventListener("close", () => {
  if (navigation()?.overlay && !closingDialogHistory) {
    closingDialogHistory = true;
    history.back();
  }
});
dialog.addEventListener("click", (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      dismissDialog();
  }
});
document.addEventListener("keydown", (e) => {
  const typing = e.target.matches("input,textarea,[contenteditable=true]");
  if (dialog.open) return;
  if(e.key==="Escape" && tileHold) {endTileDrag(false); return;}
  if(e.target.matches('.tile') && ((e.shiftKey && e.key==='F10') || e.key==='ContextMenu')) {
    e.preventDefault(); noteContext(e.target.dataset.id); return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (openId) go(null);
    $("#search").focus();
    return;
  }
  if (
    e.altKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    ["n", "l"].includes(e.key.toLowerCase())
  ) {
    e.preventDefault();
    create(e.key.toLowerCase() === "l");
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) {
    e.preventDefault();
    if(e.shiftKey) redo(); else undo();
    return;
  }
  if (e.key === "Escape") {
    if (document.fullscreenElement || Date.now() - fullscreenExitAt < 500) return;
    if ($("details.menu[open]")) { e.preventDefault(); dismissMenus(); }
    else if(selecting) dismissSelection();
    else if (openId) go(null);
  }
  if (e.target.dataset.field==="part" && !e.shiftKey && !e.isComposing) {
    const {id,part}=e.target.dataset;
    const i=+part;
    if (e.key==="Enter") {
      e.preventDefault();
      editPart(id,i,"split",e.target.selectionStart,e.target.selectionEnd);
    } else if (e.key==="Backspace" && !e.target.selectionStart && !e.target.selectionEnd && i>0) {
      e.preventDefault(); editPart(id,i,"join");
    } else if (e.altKey && ["ArrowUp","ArrowDown"].includes(e.key)) {
      e.preventDefault(); editPart(id,i,e.key==="ArrowUp"?"up":"down");
    }
    return;
  }
  if(["stampDate","stampTime"].includes(e.target.dataset.field) && e.key === "Enter" && !e.isComposing) {
    e.preventDefault();
    const next=e.target.dataset.field === "stampDate" ? "stampTime" : "row";
    $(`[data-field="${next}"][data-id="${e.target.dataset.id}"]`)?.focus(); return;
  }
  if(e.target.dataset.field === "box-label" && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    const id=e.target.dataset.id;
    const target=$(`[data-field="box-contents"][data-id="${id}"],[data-field="part"][data-id="${id}"]`);
    if (target) target.focus(); else editPart(id,0,"add");
    return;
  }
  if(e.target.dataset.field === "box-label" && e.key === "Backspace" && e.target.selectionStart === 0 && e.target.selectionEnd === 0 && !e.isComposing) {
    if(mergeRow(e.target)) e.preventDefault();
  }
  if (["row", "box-contents"].includes(e.target.dataset.field)) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      splitRow(e.target);
    }
    if (e.altKey && ["ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      reorder(e.target.dataset.id, e.key === "ArrowUp" ? -1 : 1);
    }
    if (e.target.dataset.field === "row" && e.key === "Backspace" && e.target.selectionStart === 0 && e.target.selectionEnd === 0 && !e.isComposing) {
      if(mergeRow(e.target)) e.preventDefault();
    }
  }
  if (
    e.target.dataset.field === "title" &&
    e.key === "Enter" &&
    !e.shiftKey &&
    !e.isComposing
  ) {
    e.preventDefault();
    if (current().list) {
      if (current().items.length) focusRow(current().items[0].id);
      else addRow();
    } else $(".note-body").focus();
  }
});

// Dedicated drag handles keep selection and scrolling independent from reordering.
app.addEventListener("dragstart", (e) => {
  const grip = e.target.closest(".grip");
  if (!grip) return;
  drag = { id: grip.dataset.id };
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", drag.id);
  grip.closest(".list-row").classList.add("dragging");
});
app.addEventListener("dragover", (e) => {
  if (!drag) return;
  const row = e.target.closest("[data-row]");
  if (!row) return;
  e.preventDefault();
  document
    .querySelectorAll(".drop-before,.drop-after")
    .forEach((r) => r.classList.remove("drop-before", "drop-after"));
  const rect = row.getBoundingClientRect();
  drag.target = row.dataset.row;
  drag.after = e.clientY > rect.top + rect.height / 2;
  row.classList.add(drag.after ? "drop-after" : "drop-before");
});
function finishDrag() {
  const d = drag;
  drag = null;
  if (d?.target && d.id !== d.target)
    editNote((n) => moveItem(n, d.id, d.target, d.after));
  document
    .querySelectorAll(".dragging,.drop-before,.drop-after")
    .forEach((r) =>
      r.classList.remove("dragging", "drop-before", "drop-after"),
    );
}
app.addEventListener("drop", (e) => {
  if (drag) {
    e.preventDefault();
    finishDrag();
  }
});
app.addEventListener("dragend", () => {
  drag = null;
  document
    .querySelectorAll(".dragging,.drop-before,.drop-after")
    .forEach((r) =>
      r.classList.remove("dragging", "drop-before", "drop-after"),
    );
});
let touchDrag;
app.addEventListener("pointerdown", (e) => {
  const grip = e.target.closest(".grip");
  if (!grip || e.pointerType !== "touch") return;
  touchDrag = { id: grip.dataset.id, y: e.clientY, active: false, grip };
  grip.setPointerCapture(e.pointerId);
});
app.addEventListener(
  "pointermove",
  (e) => {
    if (!touchDrag) return;
    if (!touchDrag.active && Math.abs(e.clientY - touchDrag.y) < 8) return;
    touchDrag.active = true;
    e.preventDefault();
    drag = { id: touchDrag.id };
    const row = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest("[data-row]");
    document
      .querySelectorAll(".drop-before,.drop-after")
      .forEach((r) => r.classList.remove("drop-before", "drop-after"));
    if (row) {
      const rect = row.getBoundingClientRect();
      drag.target = row.dataset.row;
      drag.after = e.clientY > rect.top + rect.height / 2;
      row.classList.add(drag.after ? "drop-after" : "drop-before");
    }
  },
  { passive: false },
);
app.addEventListener("pointerup", (e) => {
  if (!touchDrag) return;
  if (touchDrag.active) {
    e.preventDefault();
    ignoreGripClickUntil = Date.now() + 500;
    finishDrag();
  }
  touchDrag = null;
});
app.addEventListener("pointercancel", () => {
  touchDrag = null;
  drag = null;
  document
    .querySelectorAll(".drop-before,.drop-after")
    .forEach((r) => r.classList.remove("drop-before", "drop-after"));
});

$("#import-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    if (file.size > 100 * 1024 * 1024)
      throw new Error("Choose a backup smaller than 100 MB.");
    const backup = validateBackup(JSON.parse(await file.text()));
    showDialog(
      "Import backup",
      `<p>${esc(ui("Import @1 from @2? They will be added as copies. Your existing notes stay in place.", backup.notes.length+" "+ui(backup.notes.length === 1 ? "note" : "notes"), file.name))}</p><div class="dialog-actions"><button class="button" data-action="close-dialog">${ui("Cancel")}</button><button class="button primary" data-action="confirm-import">${ui("Import")}</button></div>`,
      { type: "import", backup },
    );
  } catch (error) {
    notify(
      error instanceof SyntaxError
        ? "This file is not valid JSON."
        : error.message,
    );
  }
});
async function imageData(file) {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image.");
  if (file.size > 30 * 1024 * 1024)
    throw new Error("Choose an image smaller than 30 MB.");
  const image = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  const scale = Math.min(1, 2000 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.toDataURL("image/webp", 0.88);
}
let focusedFileRow=null, pendingFileRow=null;
app.addEventListener("focusin",e=>{ if(e.target.dataset.field === "row" || e.target.dataset.field === "box-contents") focusedFileRow=e.target.dataset.id; });
function attachmentRows(n,rowId) {
  return (n.files||[]).filter(f=>(f.rowId||null)===rowId).map(f=>`<div class="attached-file" ${rowId ? `data-attached-row="${rowId}"` : ""}><div class="attached-content"><span>${esc(f.name)}</span>${f.type.startsWith("audio/") ? `<audio controls preload="none" src="${esc(f.data)}" aria-label="${ui("Play")} ${esc(f.name)}"></audio>` : ""}</div><details class="menu"><summary class="tool" aria-label="${ui("Options for")} ${esc(f.name)}">${icon("more")}</summary><div class="menu-panel"><button type="button" data-action="download-file" data-id="${f.id}">${ui("Download")}</button><button type="button" data-action="remove-file" data-id="${f.id}">${ui("Remove")}</button></div></details></div>`).join("");
}
function fileData(file) {
  return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error(ui("Could not read")+" "+file.name));reader.readAsDataURL(file);});
}
$("#photo-file").addEventListener("change", async e => {
  const files=[...e.target.files], noteId=pendingPhotoNote, rowId=pendingFileRow;
  e.target.value=""; if(!files.length) return;
  try {
    if(files.length>8) throw Error("Choose up to eight files at once.");
    const photos=[], attached=[];
    for(const file of files) {
      if(file.size>20*1024*1024) throw Error(file.name+" "+ui("is larger than 20 MB. Choose a smaller file."));
      if(file.type.startsWith("image/")) photos.push({id:crypto.randomUUID(),name:file.name,data:await imageData(file)});
      else attached.push({id:crypto.randomUUID(),name:file.name,type:file.type||"application/octet-stream",data:await fileData(file)});
    }
    if(!book.notes.some(n=>n.id===noteId)) return;
    if(new Blob([JSON.stringify(book),JSON.stringify(photos),JSON.stringify(attached)]).size > 90*1024*1024)
      throw Error("These files would make the notebook larger than 90 MB. Remove an attachment or choose smaller files.");
    change(()=>{
      const n=book.notes.find(n=>n.id===noteId); n.photos.push(...photos); n.files??=[];
      let target=n.list && n.items.some(r=>r.id===rowId) ? rowId : null;
      if(n.list && !target && attached.length) { const row={...newItem(),text:attached.map(f=>f.name).join(", "),...(n.kind === "timestamped" ? timestamp() : {})}; n.items.push(row); target=row.id; }
      n.files.push(...attached.map(f=>({...f,rowId:target}))); n.updated=Date.now();
    },{message:"Files added"});
  } catch(error) { notify(error.message || "Could not attach the selected files."); }
});
window.addEventListener("beforeunload", (e) => {
  if (saveRevision > writtenRevision) {
    flush();
    e.preventDefault();
    e.returnValue = "";
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && saveRevision > writtenRevision) flush();
});
window.addEventListener("popstate", restoreNavigation);
window.addEventListener("hashchange", restoreNavigation);

app.addEventListener("paste",e=>{
  if (!isFood(current()?.kind) || e.target.dataset.field!=="row") return;
  const row=current().items.find(r=>r.id===e.target.dataset.id);
  if (!row || row.section || row.checked || row.text.trim() || row.recipe || row.meta) return;
  const lines=e.clipboardData.getData("text/plain").split(/\r\n?|\n/).map(x=>x.trim()).filter(Boolean);
  if (lines.length<2) return;
  e.preventDefault();
  const added=lines.slice(1).map(text=>({...newItem(),text}));
  editNote(n=>{ row.text=lines[0]; n.items.splice(n.items.indexOf(row)+1,0,...added); });
  focusRow(added.at(-1).id,added.at(-1).text.length);
});
dialog.addEventListener("input",e=>{
  if (e.target.id==="transfer") {$("#review").innerHTML=""; dialogContext.plan=null;}
});
dialog.addEventListener("change",async e=>{
  if (e.target.id==="include-history") {
    $("#transfer").value=deepCopy(current(),e.target.checked?journal.entries(openId):[]);
    return;
  }
  if (e.target.id!=="list-file") return;
  const target=$("#transfer"), file=e.target.files[0];
  if (!file) return;
  try {
    if (file.size>16000000) throw Error(ui("Invalid list. Paste a complete Deep Copy."));
    const data=await file.text();
    if (target.isConnected) {target.value=data; reviewTransfer();}
  } catch(error) {if(target.isConnected) $("#transfer-error").textContent=error.message;}
});
document.fonts.ready.then(fitTitles);
window.addEventListener("resize",()=>{
  if (!openId) fitTitles();
  else document.querySelectorAll(".editor textarea").forEach(resize);
});


async function start() {
  try {
    book = (await read()) || emptyBook();
    validateBackup(book);
    journal = createJournal(book, book.history);
    delete book.history;
    openId = hashNote();
    if (!navigation()) {
      // A direct note link still needs an overview beneath it for Back.
      history.replaceState(pageState(null), "", pageURL(null));
      if (openId) history.pushState(pageState(openId), "", pageURL(openId));
    } else if (navigation().overlay || navigation().selection || navigation().menu) {
      closingDialogHistory = true;
      history.back();
    } else history.replaceState(pageState(openId), "", pageURL(openId));
    renderAll();
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("./sw.js").catch(() => {});
  } catch {
    app.innerHTML =
      `<div class="fatal"><h1>${ui("Could not open your notebook")}</h1><p>${ui("Sir Knote needs browser storage to save your notes. Allow site data for this website, then reload. Existing stored data has not been replaced.")}</p><button class="button primary" onclick="location.reload()">${ui("Reload")}</button></div>`;
  }
}
// One writer per browser profile prevents two open tabs from replacing one another's edits.
if (navigator.locks) {
  navigator.locks.request(
    "sir-knote-writer",
    { ifAvailable: true },
    async (lock) => {
      if (!lock) {
        app.innerHTML =
          `<div class="fatal"><h1>${ui("Sir Knote is already open")}</h1><p>${ui("Continue in the other tab, or close it and reload this one.")}</p><button class="button primary" onclick="location.reload()">${ui("Reload")}</button></div>`;
        return;
      }
      await start();
      await new Promise(() => {});
    },
  );
} else start();

