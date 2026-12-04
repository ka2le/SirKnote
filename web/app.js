import { icons } from "./icons.js";
import { read, write } from "./storage.js";
import {
  emptyBook,
  newNote,
  newItem,
  heading,
  matches,
  sorted,
  moveItem,
  visibleRows,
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
  `<button type="button" class="tool" aria-label="${esc(label)}" title="${esc(label)}" data-action="${action}" ${extra}>${icon(name)}</button>`;
const menuAction = (label, action, name, danger = false) =>
  `<button type="button" data-action="${action}" class="${danger ? "danger" : ""}">${name ? icon(name) : ""}${esc(label)}</button>`;
let book,
  openId = null,
  query = "",
  filters = [],
  listQuery = "",
  undoStack = [],
  undoGroup = "",
  undoTime = 0;
let saveTimer,
  saveRevision = 0,
  writtenRevision = 0,
  saving = Promise.resolve(),
  saveFailed = false,
  toastTimer;
let overviewScroll = 0,
  drag = null,
  dialogContext = null,
  pendingPhotoNote = null;
let ignoreGripClickUntil = 0;
const current = () => book.notes.find((n) => n.id === openId);
const date = (stamp) =>
  new Date(stamp).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
const fullDate = (stamp) =>
  new Date(stamp).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
const tagLabel = (t) =>
  `<span class="tag-label" style="--accent:${t.color}">${esc(t.label || t.name)}</span>`;

// Update controls in place: fullscreen/window changes must not rebuild draft fields.
let fullscreenExitAt = 0;
function fullscreenControl() {
  return `<details class="menu fullscreen-menu"><summary class="tool" aria-label="Fullscreen options" title="Fullscreen options">${icon("fullscreen")}</summary><div class="menu-panel"><button type="button" data-action="fullscreen" aria-pressed="false">Enter fullscreen</button><p class="fullscreen-help">Tap or click to fill the screen. To leave, use Exit fullscreen here or press Esc. Keyboard: focus this menu, press Enter, then Tab to the button.</p><p class="fullscreen-unavailable" hidden>This browser does not support fullscreen. Use its own fullscreen command if available.</p></div></details>`;
}
function updateFullscreen() {
  document.querySelectorAll('[data-action="fullscreen"]').forEach((button) => {
    const active = !!document.fullscreenElement;
    button.textContent = active ? "Exit fullscreen" : "Enter fullscreen";
    button.setAttribute("aria-pressed", String(active));
    button.disabled = !active && !document.fullscreenEnabled;
    button.closest(".menu-panel").querySelector(".fullscreen-unavailable").hidden = !button.disabled;
  });
}
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.fullscreenEnabled) await document.documentElement.requestFullscreen();
    else notify("Fullscreen is unavailable in this browser. Your notes remain usable here.");
  } catch (error) {
    console.warn("Fullscreen request failed:", error);
    notify("Could not change fullscreen. Try again using Fullscreen options, or use your browser's fullscreen command.");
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
    `<span>${esc(message)}</span>${undo ? '<button type="button" data-action="undo">Undo</button>' : ""}`;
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
        '<span>Could not save on this device. Export a backup to keep your edits.</span><button data-action="export">Export</button><button data-action="retry-save">Retry</button>';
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
    snapshot = structuredClone(book);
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
  book = previous.book;
  openId = previous.openId;
  undoGroup = "";
  persist();
  setHash();
  renderAll();
  notify("Undone");
}
function refreshUndo() {
  document
    .querySelectorAll('[data-action="undo"]')
    .forEach((b) => (b.disabled = !undoStack.length));
}
function setHash() {
  history.replaceState(
    null,
    "",
    location.pathname +
      location.search +
      (openId ? "#" + encodeURIComponent(openId) : ""),
  );
}
function go(id, focus = false) {
  overviewScroll = $(".notes-scroll")?.scrollTop || overviewScroll;
  openId = id;
  listQuery = "";
  setHash();
  renderAll();
  if (id && focus) {
    const field = current().list ? $(".row-text") : $(".note-body");
    field?.focus();
  }
}
function create(list) {
  const n = newNote(list);
  n.tags = [...filters];
  change(() => book.notes.push(n));
  go(n.id, true);
}
function tile(n) {
  const rows = n.items.filter((r) => !r.section && r.text.trim());
  const preview = n.list
    ? rows
        .filter((r) => !r.checked)
        .map((r) => r.text.trim())
        .join("  ·  ")
    : n.body.trim();
  return `<button type="button" class="tile${n.color ? " colored" : ""}${openId === n.id ? " selected" : ""}" ${n.color ? `style="--accent:${n.color}"` : ""} data-action="open" data-id="${n.id}" aria-label="Open ${esc(heading(n))}" ${openId === n.id ? 'aria-current="true"' : ""}>
    <span class="tile-head"><span class="tile-title">${esc(heading(n))}</span>${n.pinned ? icon("pin") : ""}</span>
    ${preview ? `<span class="preview${n.list ? " list-preview" : ""}">${esc(preview)}</span>` : ""}
    ${
      n.photos.length
        ? `<span class="tile-photos">${n.photos
            .slice(0, 2)
            .map(
              (p) =>
                `<img src="${p.data}" alt="${esc(p.name)}" loading="lazy">`,
            )
            .join("")}</span>`
        : ""
    }
    <span class="tile-meta"><span class="mono">${esc(date(n.updated).toUpperCase())}${n.list && rows.length ? ` · ${rows.filter((r) => r.checked).length}/${rows.length}` : ""}</span>${book.tags
      .filter((t) => n.tags.includes(t.id))
      .map(tagLabel)
      .join("")}</span>
  </button>`;
}
function renderGrid() {
  const visible = sorted(book.notes).filter((n) => matches(n, query, filters));
  const grid = $("#workspace");
  if (!grid) return;
  grid.innerHTML = visible.length
    ? `<div class="note-grid">${visible.map(tile).join("")}</div>`
    : `<div class="empty"><span class="bowtie">${icon("bowtie")}</span><span>${book.notes.length ? "Nothing matches" : "Nothing written yet"}</span></div>`;
  $(".overview-count").textContent = book.notes.length || "";
}
function tabs() {
  return `<button type="button" class="tag-tab${!filters.length ? " active" : ""}" aria-pressed="${!filters.length}" data-action="filter-all">All</button>${book.tags.map((t) => `<button type="button" class="tag-tab${filters.includes(t.id) ? " active" : ""}" data-action="filter" data-id="${t.id}" aria-pressed="${filters.includes(t.id)}"><span class="tag-dot" style="--accent:${t.color}"></span>${esc(t.label || t.name)}</button>`).join("")}`;
}
function renderAll() {
  if (openId && !current()) openId = null;
  app.className = openId ? "is-open" : "is-closed";
  app.setAttribute("aria-busy", "false");
  app.innerHTML = `<section class="sidebar" aria-label="Notes overview">
    <div class="brand">${icon("bowtie")}<span>SIR KNOTE</span></div>
    <header class="topbar"><h1>Notes<span class="overview-count"></span></h1>${tool("undoall", "Undo", "undo", undoStack.length ? "" : "disabled")}
      <details class="menu"><summary class="tool" aria-label="Notes options" title="Notes options">${icon("more")}</summary><div class="menu-panel">${menuAction("Manage tags", "manage-tags", "tag")}${menuAction("Import backup", "import", "folder")}${menuAction("Export backup", "export", "copy")}</div></details>${fullscreenControl()}${tool("settings", "Settings", "settings")}</header>
    <div class="search">${icon("search")}<input type="search" id="search" placeholder="Search notes" aria-label="Search notes" value="${esc(query)}" autocomplete="off">${tool("close", "Clear search", "clear-search", query ? "" : "hidden")}</div>
    <nav class="tags" aria-label="Filter notes by tags">${tabs()}</nav>
    <div class="notes-scroll" id="workspace" tabindex="-1"></div>
    <div class="creation" aria-label="Create">${tool("note", "New note", "new-note")}${tool("list", "New list", "new-list")}</div>
  </section>
  <section class="editor" aria-label="${current() ? "Note editor" : "Open a note"}">${current() ? editor(current()) : `<div class="editor-placeholder">${icon("bowtie")}<p>A place for your next thought.</p><div class="hints"><span><span class="kbd">Alt N</span> New note</span><span><span class="kbd">Alt L</span> New list</span></div></div>`}</section>`;
  renderGrid();
  updateFullscreen();
  status();
  $(".notes-scroll").scrollTop = overviewScroll;
  document.querySelectorAll("textarea").forEach(resize);
}
function editor(n) {
  return `<header class="editor-toolbar">${tool("back", "Save and return to notes", "back")}${!n.list ? tool("image", "Attach images", "photos") : n.kind === "storage" ? tool("sort", "Sort by box number", "sort-number") : ""}<span class="space"></span><span class="mono save-state" aria-live="polite">Saved</span>${fullscreenControl()}${!n.list ? tool("copy", "Copy note", "copy") : ""}
    <details class="menu"><summary class="tool" aria-label="Note options" title="Note options">${icon("more")}</summary><div class="menu-panel">
    ${n.list ? menuAction("Uncheck all", "uncheck-all", "uncheck") + menuAction("Check all", "check-all", "check") + menuAction("Delete all checked", "delete-checked", "trash", true) + menuAction("Copy list", "copy", "copy") + "<hr>" : ""}
    ${menuAction(n.pinned ? "Unpin" : "Pin", "pin", "pin")}${menuAction("Tags & color", "note-tags", "tag")}<hr>${menuAction("Delete", "delete-note", "trash", true)}</div></details></header>
    <div class="editor-scroll${n.kind === "storage" ? " storage" : ""}">
      <div class="editor-heading"><textarea class="note-title" rows="1" placeholder="Title" aria-label="Title" data-field="title" spellcheck="true">${esc(n.title)}</textarea>
        <button type="button" class="meta-edit" data-action="note-tags" aria-label="${n.list ? "Edit tags, color and list type" : "Edit tags and color"}">${icon("tag")}${n.color ? `<span class="color-chip" style="--accent:${n.color}"></span>` : ""}${book.tags
          .filter((t) => n.tags.includes(t.id))
          .map(tagLabel)
          .join("")}${n.pinned ? icon("pin") : ""}</button></div>
      ${n.list ? `${n.kind === "storage" ? `<div class="search list-search">${icon("search")}<input type="search" id="list-search" aria-label="Search boxes" placeholder="Search boxes" value="${esc(listQuery)}"></div>` : ""}<div class="list-rows">${renderRows(n)}</div>` : `<textarea class="note-body" aria-label="Write" placeholder="Write…" data-field="body" spellcheck="true">${esc(n.body)}</textarea>`}
      <div class="photos">${n.photos.map((p) => `<button class="photo" type="button" data-action="photo" data-id="${p.id}" aria-label="View ${esc(p.name)}"><img src="${p.data}" alt="${esc(p.name)}" loading="lazy"></button>`).join("")}</div>
      <div class="footer-meta mono"><span title="${esc(fullDate(n.created))}">Created ${esc(date(n.created))}</span><span>${n.list ? `${n.items.filter((r) => !r.section && r.checked).length}/${n.items.filter((r) => !r.section).length}` : `${n.body.trim() ? n.body.trim().split(/\s+/u).length : 0} words`}</span></div>
    </div>`;
}
function renderRows(n) {
  let inherited = null,
    seenChecked = false;
  return (
    visibleRows(n)
      .filter(
        (r) =>
          r.section ||
          r.text.toLocaleLowerCase().includes(listQuery.toLocaleLowerCase()),
      )
      .map((r) => {
        if (r.section) inherited = r.colorBelow ? r.sectionColor : null;
        const color = r.section ? r.sectionColor : inherited;
        let divider = "";
        if (r.checked && !seenChecked && !n.items.some((x) => x.section)) {
          seenChecked = true;
          divider = '<div class="completed-label">Checked</div>';
        }
        return `${divider}<div class="list-row${r.section ? " section" : ""}${r.checked ? " checked" : ""}" data-row="${r.id}" ${color ? `style="--accent:${color};${!r.section ? `--row-bg:color-mix(in srgb,${color} 8%,transparent)` : ""}"` : ""}>
      <button type="button" class="grip" draggable="true" data-action="row-order" data-id="${r.id}" title="Reorder item. Alt + Up or Down also moves it." aria-label="Reorder ${esc(r.text || (r.section ? "section" : "item"))}">${icon("grip")}</button>
      ${r.section ? "" : `<label class="check-wrap"><input type="checkbox" data-field="checked" data-id="${r.id}" aria-label="${r.checked ? "Uncheck" : "Check"} ${esc(r.text || "item")}" ${r.checked ? "checked" : ""}></label>`}
      <textarea rows="1" class="row-text" data-field="row" data-id="${r.id}" aria-label="${r.section ? "Section name" : "List item"}" placeholder="${r.section ? "Section name" : "Item"}" spellcheck="true">${esc(r.text)}</textarea>
      ${r.section ? tool("settings", "Section settings", "section-settings", `data-id="${r.id}"`).replace('class="tool"', 'class="tool row-settings"') : ""}${tool("close", r.section ? "Delete section" : "Delete item", "remove-row", `data-id="${r.id}"`).replace('class="tool"', 'class="tool row-remove"')}
    </div>`;
      })
      .join("") +
    `<div class="add-row">${tool("plus", "Add checklist item", "add-item")}${tool("divider", "Add section", "add-section")}</div>`
  );
}
function resize(el) {
  const scrollTop = $(".editor-scroll")?.scrollTop;
  el.style.height = "0px";
  el.style.height = `${el.scrollHeight}px`;
  if (scrollTop != null) $(".editor-scroll").scrollTop = scrollTop;
}
function focusRow(id) {
  const field = $(`[data-field="row"][data-id="${id}"]`);
  field?.focus();
  field?.scrollIntoView({ block: "nearest" });
}
function addRow(section = false, after = null) {
  const row = newItem(section);
  editNote((n) => {
    const index = after
      ? n.items.findIndex((r) => r.id === after) + 1
      : n.items.length;
    n.items.splice(index, 0, row);
  });
  focusRow(row.id);
}
function showDialog(title, html, context = null) {
  dialogContext = context;
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2>${tool("close", "Close dialog", "close-dialog")}</div><div class="dialog-body">${html}</div>`;
  if (!dialog.open) dialog.showModal();
}
const swatches = (color, action = "color") =>
  `<div class="swatches" aria-label="Color"><button class="swatch none" type="button" aria-label="No color" aria-pressed="${!color}" data-action="${action}" data-color=""></button>${palette.map((c, i) => `<button class="swatch" type="button" style="--swatch:${c}" aria-label="${["Mint", "Amber", "Lilac", "Blue", "Teal", "Rose", "Peach", "Olive"][i]}" aria-pressed="${color === c}" data-action="${action}" data-color="${c}"></button>`).join("")}</div>`;
function tagsDialog(manage = false) {
  const n = manage ? null : current();
  showDialog(
    manage ? "Tags" : "Tags & color",
    `${
      n
        ? `<span class="field-label">Color</span>${swatches(n.color)}${
            n.list
              ? `<span class="field-label">List type</span><div class="kind-picker">${[
                  ["plain", "General"],
                  ["shopping", "Shopping"],
                  ["storage", "Storage"],
                ]
                  .map(
                    ([k, label]) =>
                      `<button type="button" data-action="kind" data-kind="${k}" aria-pressed="${(n.kind || "plain") === k}">${label}</button>`,
                  )
                  .join("")}</div>`
              : ""
          }`
        : ""
    }
    <div>${book.tags.map((t) => `<div class="tag-choice">${n ? `<label><input type="checkbox" data-field="tag" data-id="${t.id}" ${n.tags.includes(t.id) ? "checked" : ""}><span style="color:${t.color}">${esc(t.name)}</span></label>` : `<span style="color:${t.color};flex:1">${esc(t.name)}</span>`}${tool("edit", `Edit ${t.name}`, "edit-tag", `data-id="${t.id}"`)}</div>`).join("")}</div><button type="button" class="button" data-action="new-tag">${icon("plus")} New tag</button>`,
    { type: "tags", manage },
  );
}
function editTag(id = null) {
  const backToManage = dialogContext?.manage ?? true;
  const t = book.tags.find((t) => t.id === id) || {
    name: "",
    label: "",
    color: palette[0],
  };
  showDialog(
    id ? "Edit tag" : "New tag",
    `<form id="tag-form"><label class="field-label" for="tag-name">Name</label><input class="field" id="tag-name" name="name" value="${esc(t.name)}" maxlength="150" required><label class="field-label" for="tag-label">Short label</label><input class="field" id="tag-label" name="label" value="${esc(t.label)}" maxlength="40"><span class="field-label">Color</span>${swatches(t.color, "tag-color")}<div class="dialog-actions">${id ? '<button type="button" class="button danger" data-action="delete-tag">Delete tag</button>' : ""}<button type="submit" class="button primary">Save tag</button></div></form>`,
    { type: "tag", id, color: t.color, manage: backToManage },
  );
  $("#tag-name").focus();
}
function settings() {
  showDialog(
    "Settings",
    `<div class="settings-row">${icon("note")}<span>Sir Knote</span><small>Notes for the web</small></div><button class="settings-row" data-action="manage-tags">${icon("tag")}<span>Tags</span></button><button class="settings-row" data-action="import">${icon("folder")}<span>Import backup</span></button><button class="settings-row" data-action="export">${icon("copy")}<span>Export backup</span></button><div class="settings-row">${icon("keep_sync")}<span>Google Keep</span><small>Deferred</small></div><button class="settings-row" data-action="shortcuts">${icon("list")}<span>Keyboard shortcuts</span></button><p class="subtle">Notes and photos are saved in this browser on this device. Export a backup before clearing browser data or moving to another device.</p><p class="subtle">No AI integration. No account required.</p><p class="subtle"><a href="./assets/instrument-sans-OFL-1.1.txt" target="_blank" rel="noopener">Instrument Sans license</a> · <a href="./assets/ibm-plex-mono-OFL-1.1.txt" target="_blank" rel="noopener">IBM Plex Mono license</a></p>`,
  );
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
  document
    .querySelectorAll("details.menu[open]")
    .forEach((d) => (d.open = false));
  switch (action) {
    case "fullscreen":
      await toggleFullscreen();
      break;
    case "new-note":
      dialog.close();
      create(false);
      break;
    case "new-list":
      dialog.close();
      create(true);
      break;
    case "open":
      go(id);
      break;
    case "back":
      go(null);
      break;
    case "undo":
      undo();
      break;
    case "clear-search":
      query = "";
      $("#search").value = "";
      renderGrid();
      button.hidden = true;
      $("#search").focus();
      break;
    case "filter-all":
      filters = [];
      $(".tags").innerHTML = tabs();
      renderGrid();
      break;
    case "filter":
      filters = filters.includes(id)
        ? filters.filter((x) => x !== id)
        : [...filters, id];
      $(".tags").innerHTML = tabs();
      renderGrid();
      break;
    case "pin":
      editNote((n) => (n.pinned = !n.pinned));
      break;
    case "delete-note": {
      const title = heading(current());
      change(
        () => {
          book.notes = book.notes.filter((n) => n.id !== openId);
          openId = null;
          setHash();
        },
        { message: `Deleted ${title}` },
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
      editNote((n) => (n.items = n.items.filter((r) => r.id !== id)), {
        message: "Row deleted",
      });
      break;
    case "check-all":
      editNote(
        (n) =>
          n.items.forEach((r) => {
            if (!r.section) r.checked = true;
          }),
        { message: "All items checked" },
      );
      break;
    case "uncheck-all":
      editNote((n) => n.items.forEach((r) => (r.checked = false)), {
        message: "All items unchecked",
      });
      break;
    case "delete-checked":
      editNote(
        (n) => (n.items = n.items.filter((r) => r.section || !r.checked)),
        { message: "Checked items deleted" },
      );
      break;
    case "row-order":
      showDialog(
        "Move row",
        `<button class="settings-row" data-action="row-up">Move up</button><button class="settings-row" data-action="row-down">Move down</button>`,
        { type: "order", id },
      );
      break;
    case "row-up":
    case "row-down": {
      const rowId = dialogContext.id;
      dialog.close();
      reorder(rowId, action === "row-up" ? -1 : 1);
      break;
    }
    case "sort-number":
      editNote(
        (n) => {
          n.items.sort(
            (a, b) =>
              (Number(a.text.match(/\d+/)?.[0]) || 0) -
              (Number(b.text.match(/\d+/)?.[0]) || 0),
          );
        },
        { message: "Sorted by box number" },
      );
      break;
    case "settings":
      settings();
      break;
    case "shortcuts":
      showDialog(
        "Keyboard shortcuts",
        '<p><span class="kbd">Alt N</span> New note<br><span class="kbd">Alt L</span> New list<br><span class="kbd">Ctrl / ⌘ K</span> Search notes<br><span class="kbd">Ctrl / ⌘ Z</span> Undo outside text fields<br><span class="kbd">Enter</span> Add the next list row<br><span class="kbd">Alt ↑ / ↓</span> Move the focused row<br><span class="kbd">Esc</span> Close a dialog or return to notes</p>',
      );
      break;
    case "manage-tags":
      tagsDialog(true);
      break;
    case "note-tags":
      tagsDialog(false);
      break;
    case "new-tag":
      editTag();
      break;
    case "edit-tag":
      editTag(id);
      break;
    case "tag-color":
      dialogContext.color = button.dataset.color || palette[0];
      $(".swatches", dialog).innerHTML = swatches(
        dialogContext.color,
        "tag-color",
      ).replace(/^<div[^>]*>|<\/div>$/g, "");
      break;
    case "color": {
      const manage = dialogContext.manage;
      editNote((n) => (n.color = button.dataset.color || null));
      tagsDialog(manage);
      break;
    }
    case "kind":
      editNote((n) => (n.kind = button.dataset.kind));
      tagsDialog();
      break;
    case "delete-tag": {
      const ctx = dialogContext;
      change(
        () => {
          book.tags = book.tags.filter((t) => t.id !== ctx.id);
          book.notes.forEach(
            (n) => (n.tags = n.tags.filter((t) => t !== ctx.id)),
          );
          filters = filters.filter((t) => t !== ctx.id);
        },
        { message: "Tag deleted" },
      );
      tagsDialog(ctx.manage);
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
      pendingPhotoNote = openId;
      $("#photo-file").click();
      break;
    case "photo": {
      const p = current().photos.find((p) => p.id === id);
      showDialog(
        "Photo",
        `<img class="photo-large" src="${p.data}" alt="${esc(p.name)}"><p class="photo-caption">${esc(p.name)}</p><div class="dialog-actions"><button class="button danger" data-action="remove-photo">Remove photo</button></div>`,
        { type: "photo", id },
      );
      break;
    }
    case "remove-photo": {
      const photoId = dialogContext.id;
      dialog.close();
      editNote((n) => (n.photos = n.photos.filter((p) => p.id !== photoId)), {
        message: "Photo removed",
      });
      break;
    }
    case "close-dialog":
      dialog.close();
      break;
    case "export":
      exportBook();
      break;
    case "import":
      $("#import-file").click();
      break;
    case "confirm-import": {
      const incoming = dialogContext.backup;
      dialog.close();
      let count;
      change(() => (count = importBackup(book, incoming)), {
        message: "Backup imported",
      });
      notify(`Imported ${count} ${count === 1 ? "note" : "notes"}`, true);
      break;
    }
    case "retry-save":
      await flush();
      break;
    case "install-update":
      await flush();
      location.reload();
      break;
  }
}
function sectionDialog(id) {
  const row = current().items.find((r) => r.id === id);
  showDialog(
    "Section",
    `<span class="field-label">Color</span>${swatches(row.sectionColor, "section-color")}<label class="tag-choice"><input type="checkbox" data-field="color-below" ${row.colorBelow ? "checked" : ""}>Color rows below</label>`,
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
app.addEventListener("contextmenu", (e) => {
  const tile = e.target.closest(".tile");
  if (!tile) return;
  e.preventDefault();
  const n = book.notes.find((n) => n.id === tile.dataset.id);
  change(() => (n.pinned = !n.pinned), {
    message: n.pinned ? "Note unpinned" : "Note pinned",
  });
});
document.addEventListener("click", (e) => {
  document.querySelectorAll("details.menu[open]").forEach((d) => {
    if (!d.contains(e.target)) d.open = false;
  });
});
app.addEventListener("input", (e) => {
  const field = e.target.dataset.field;
  if (e.target.id === "search") {
    query = e.target.value;
    $('.search [data-action="clear-search"]').hidden = !query;
    renderGrid();
    return;
  }
  if (e.target.id === "list-search") {
    listQuery = e.target.value;
    $(".list-rows").innerHTML = renderRows(current());
    document.querySelectorAll(".row-text").forEach(resize);
    return;
  }
  if (!["title", "body", "row"].includes(field)) return;
  const value = e.target.value,
    id = e.target.dataset.id;
  editNote(
    (n) => {
      if (field === "row") n.items.find((r) => r.id === id).text = value;
      else n[field] = value;
    },
    { group: `${openId}:${field}:${id || ""}`, render: false },
  );
  resize(e.target);
  renderGrid();
  const n = current();
  $(".footer-meta").lastElementChild.textContent = n.list
    ? `${n.items.filter((r) => !r.section && r.checked).length}/${n.items.filter((r) => !r.section).length}`
    : `${n.body.trim() ? n.body.trim().split(/\s+/u).length : 0} words`;
});
app.addEventListener("change", (e) => {
  if (e.target.dataset.field === "checked") {
    const id = e.target.dataset.id;
    editNote(
      (n) => (n.items.find((r) => r.id === id).checked = e.target.checked),
    );
    $(`[data-field="checked"][data-id="${id}"]`)?.focus();
  }
});
dialog.addEventListener("change", (e) => {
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
dialog.addEventListener("submit", (e) => {
  if (e.target.id !== "tag-form") return;
  e.preventDefault();
  const name = $("#tag-name").value.trim(),
    label = $("#tag-label").value.trim() || name,
    ctx = dialogContext;
  if (!name) {
    $("#tag-name").setCustomValidity("Enter a tag name.");
    $("#tag-name").reportValidity();
    return;
  }
  if (
    book.tags.some(
      (t) =>
        t.id !== ctx.id &&
        t.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
    )
  ) {
    $("#tag-name").setCustomValidity("This tag already exists.");
    $("#tag-name").reportValidity();
    return;
  }
  change(() => {
    const existing = book.tags.find((t) => t.id === ctx.id);
    if (existing) Object.assign(existing, { name, label, color: ctx.color });
    else
      book.tags.push({
        id: crypto.randomUUID(),
        name,
        label,
        color: ctx.color,
      });
  });
  tagsDialog(ctx.manage);
});
dialog.addEventListener("input", (e) => e.target.setCustomValidity?.(""));
dialog.addEventListener("click", (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      dialog.close();
  }
});
document.addEventListener("keydown", (e) => {
  const typing = e.target.matches("input,textarea,[contenteditable=true]");
  if (dialog.open) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (openId && matchMedia("(max-width:959px)").matches) go(null);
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
    undo();
    return;
  }
  if (e.key === "Escape") {
    if (document.fullscreenElement || Date.now() - fullscreenExitAt < 500) return;
    if ($("details[open]")) $("details[open]").open = false;
    else if (openId) go(null);
  }
  if (e.target.dataset.field === "row") {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      addRow(false, e.target.dataset.id);
    }
    if (e.altKey && ["ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      reorder(e.target.dataset.id, e.key === "ArrowUp" ? -1 : 1);
    }
    if (e.key === "Backspace" && !e.target.value) {
      e.preventDefault();
      const items = current().items,
        index = items.findIndex((r) => r.id === e.target.dataset.id),
        previous = items[index - 1];
      editNote(
        (n) => (n.items = n.items.filter((r) => r.id !== e.target.dataset.id)),
      );
      if (previous) focusRow(previous.id);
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
      `<p>Import ${backup.notes.length} ${backup.notes.length === 1 ? "note" : "notes"} from ${esc(file.name)}? They will be added as copies. Your existing notes stay in place.</p><div class="dialog-actions"><button class="button" data-action="close-dialog">Cancel</button><button class="button primary" data-action="confirm-import">Import</button></div>`,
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
$("#photo-file").addEventListener("change", async (e) => {
  const files = [...e.target.files],
    noteId = pendingPhotoNote;
  e.target.value = "";
  if (!files.length) return;
  try {
    const photos = [];
    for (const file of files)
      photos.push({
        id: crypto.randomUUID(),
        name: file.name,
        data: await imageData(file),
      });
    if (!book.notes.some((n) => n.id === noteId)) return;
    change(
      () => {
        const n = book.notes.find((n) => n.id === noteId);
        n.photos.push(...photos);
        n.updated = Date.now();
      },
      { message: `${photos.length === 1 ? "Photo" : "Photos"} added` },
    );
  } catch {
    notify("Could not attach image. Choose a supported image under 30 MB.");
  }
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
window.addEventListener("hashchange", () => {
  const id = decodeURIComponent(location.hash.slice(1));
  openId = book.notes.some((n) => n.id === id) ? id : null;
  renderAll();
});

async function start() {
  try {
    book = (await read()) || emptyBook();
    validateBackup(book);
    openId =
      book.notes.find(
        (n) => n.id === decodeURIComponent(location.hash.slice(1)),
      )?.id || null;
    renderAll();
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("./sw.js").catch(() => {});
  } catch {
    app.innerHTML =
      '<div class="fatal"><h1>Could not open your notebook</h1><p>Sir Knote needs browser storage to save your notes. Allow site data for this website, then reload. Existing stored data has not been replaced.</p><button class="button primary" onclick="location.reload()">Reload</button></div>';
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
          '<div class="fatal"><h1>Sir Knote is already open</h1><p>Continue in the other tab, or close it and reload this one.</p><button class="button primary" onclick="location.reload()">Reload</button></div>';
        return;
      }
      await start();
      await new Promise(() => {});
    },
  );
} else start();
