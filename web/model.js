export const palette = [
  "#91dbad",
  "#ffca79",
  "#c5a8f5",
  "#8fbff7",
  "#7ad6d2",
  "#f6a5ae",
  "#ecaa7e",
  "#afc981",
  "#f18b82", "#e999bd", "#d59de8", "#a5acf5", "#80d0ef", "#60c4b5",
  "#a7bfaf", "#d0da83", "#f0dea0", "#d5bda1", "#b8bec8", "#8d9ca9",
];
export const listTypes = [
  ["plain", "General", "#afc981"],
  ["shopping", "Shopping", "#ecaa7e"],
  ["store_order", "Store order", "#ffca79"],
  ["meals", "Meals", "#f3c653"],
  ["pantry", "Pantry", "#a9c78d"],
  ["storage", "Storage", "#8fbff7"],
  ["timestamped", "Time stamped", "#7ad6d2"],
].map(([kind, name, color]) => ({id:"list-type:" + kind, kind, name, color}));

// Derive membership instead of adding a stored tag whenever a list changes type.
export function catalog(tags) {
  return [...tags, ...listTypes.filter(type =>
    !tags.some(t => t.name.toLowerCase() === type.name.toLowerCase()))];
}
export function hasTag(n, tag) {
  return n.tags.includes(tag.id) || (n.list && listTypes.some(type =>
    type.kind === (n.kind || "plain") && type.name.toLowerCase() === tag.name.toLowerCase()));
}

export function convertNote(n) {
  if (n.list) {
    const lines = n.body ? [n.body] : [];
    for (const item of n.items) {
      for (const file of n.files || []) if (file.rowId === item.id) {
        file.line = lines.length;
        file.rowId = null;
      }
      lines.push(...item.text.split(/\r\n?|\n/));
    }
    n.body = lines.join("\n");
    n.items = [];
  } else {
    n.items = n.body.split(/\r\n?|\n/).map(text => ({...newItem(), text}));
    for (const file of n.files || []) {
      file.rowId = n.items[Math.min(file.line || 0,n.items.length - 1)]?.id || null;
      delete file.line;
    }
    n.body = "";
  }
  n.list = !n.list;
  n.kind = "plain";
}

export const starterTags = [
  ["Projects", "Projects"],
  ["Idea", "Idea"],
  ["Philosophy / Shower Thought", "Phil"],
  ["Work", "Work"],
  ["App", "App"],
  ["Game", "Game"],
  ["Food", "Food"],
  ["Organisation", "Org"],
].map(([name, label], i) => ({
  id: crypto.randomUUID(),
  name,
  label,
  color: palette[i],
}));
export const emptyBook = () => ({
  format: "sirknote",
  version: 1,
  notes: [],
  tags: structuredClone(starterTags),
});
export const newItem = (section = false) => ({
  id: crypto.randomUUID(),
  text: "",
  checked: false,
  section,
  sectionColor: null,
  colorBelow: section,
});
export const newNote = (list = false) => ({
  id: crypto.randomUUID(),
  list,
  title: "",
  body: "",
  items: list ? [newItem()] : [],
  tags: [],
  photos: [],
  files: [],
  pinned: false,
  color: null,
  kind: "plain",
  updated: Date.now(),
  created: Date.now(),
});
export function heading(n) {
  const text =
    n.title.trim() ||
    (n.list
      ? n.items.find((r) => r.text.trim())?.text
      : n.body.trim().split("\n")[0]);
  return text?.trim() || (n.list ? "Untitled checklist" : "Untitled note");
}
export function matches(n, query, filters) {
  return (
    filters.every((id) => n.tags.includes(id)) &&
    [
      n.title,
      n.body,
      ...n.items.map((r) => r.text),
      ...n.photos.map((p) => p.name),
      ...(n.files || []).map(p => p.name),
    ].some((t) =>
      t.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
    )
  );
}
export const sorted = (notes) =>
  [...notes].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated,
  );
export function moveItem(note, id, target, after = false) {
  const from = note.items.findIndex((r) => r.id === id);
  if (from < 0 || id === target) return;
  const to = note.items.findIndex((r) => r.id === target);
  if (to < 0) return;
  const [item] = note.items.splice(from, 1);
  note.items.splice(
    note.items.findIndex((r) => r.id === target) + Number(after),
    0,
    item,
  );
}
export function visibleRows(note) {
  if (note.items.some((r) => r.section)) return note.items;
  return [
    ...note.items.filter((r) => !r.checked),
    ...note.items.filter((r) => r.checked),
  ];
}
export function plainText(note) {
  return [
    note.title,
    note.list
      ? note.items
          .map((r) =>
            r.section
              ? `---${r.text}---`
              : `${r.checked ? "[x]" : "[ ]"} ${note.kind === "timestamped" ? `${r.stampDate || ""} ${r.stampTime || ""} ` : ""}${r.text}`,
          )
          .join("\n")
      : note.body,
  ]
    .filter(Boolean)
    .join("\n\n");
}
const validColor = (value) => value == null || /^#[0-9a-f]{6}$/i.test(value);
// Validate the entire backup before mutating the current notebook.
export function validateBackup(input) {
  if (
    !input ||
    input.format !== "sirknote" ||
    input.version !== 1 ||
    !Array.isArray(input.notes) ||
    !Array.isArray(input.tags)
  )
    throw new Error("Choose a Sir Knote backup (.json).");
  const ids = new Set();
  const tagIds = new Set();
  const rowIds = new Set();
  const shortString = (v) => typeof v === "string" && v.length < 1000;
  for (const tag of input.tags) {
    if (
      !shortString(tag.id) ||
      !shortString(tag.name) ||
      !tag.name.trim() ||
      !shortString(tag.label) ||
      (tag.titleDraft != null && !shortString(tag.titleDraft)) ||
      (tag.meaning != null && typeof tag.meaning !== "string") ||
      (tag.loose != null && typeof tag.loose !== "boolean") ||
      !validColor(tag.color) ||
      tag.color == null ||
      tagIds.has(tag.id)
    )
      throw new Error("The backup contains an invalid tag.");
    tagIds.add(tag.id);
  }
  const names = input.tags.map((t) => t.name.trim().toLocaleLowerCase());
  if (new Set(names).size !== names.length)
    throw new Error("The backup contains duplicate tags.");
  for (const n of input.notes) {
    if (
      !shortString(n.id) ||
      ids.has(n.id) ||
      typeof n.title !== "string" ||
      typeof n.body !== "string" ||
      typeof n.list !== "boolean" ||
      !Number.isFinite(n.updated) ||
      !Number.isFinite(n.created) ||
      typeof n.pinned !== "boolean" ||
      !validColor(n.color) ||
      !Array.isArray(n.items) ||
      !Array.isArray(n.tags) ||
      !n.tags.every((t) => tagIds.has(t)) ||
      !Array.isArray(n.photos)
    )
      throw new Error("The backup contains an invalid note.");
    ids.add(n.id);
    for (const r of n.items) {
      if (
        !shortString(r.id) ||
        rowIds.has(r.id) ||
        typeof r.text !== "string" ||
        typeof r.checked !== "boolean" ||
        typeof r.section !== "boolean" ||
        !validColor(r.sectionColor) ||
        (r.parts != null && (!Array.isArray(r.parts) || r.parts.some(p => !p || typeof p.text !== "string" || typeof p.checked !== "boolean"))) ||
        (r.sourceId != null && !shortString(r.sourceId)) ||
        (r.checkedAt != null && (!Number.isSafeInteger(r.checkedAt) || r.checkedAt < 0)) ||
        (r.stampDate != null && (typeof r.stampDate !== "string" || r.stampDate.length > 100)) ||
        (r.stampTime != null && (typeof r.stampTime !== "string" || r.stampTime.length > 100))
      )
        throw new Error("The backup contains an invalid list row.");
      rowIds.add(r.id);
    }
    if (n.files != null && !Array.isArray(n.files)) throw new Error("Invalid attached files.");
    const fileIds=new Set();
    for (const f of n.files || []) {
      if (!shortString(f.id) || fileIds.has(f.id) || !shortString(f.name) || typeof f.type !== "string" ||
          (f.line != null && (!Number.isSafeInteger(f.line) || f.line < 0)) ||
          typeof f.data !== "string" || f.data.length > 29 * 1024 * 1024 ||
          !/^data:[a-z0-9!#$&^_.+\/-]+;base64,[a-zA-Z0-9+/=]*$/i.test(f.data) ||
          (f.rowId != null && !n.items.some(r=>r.id===f.rowId))) throw new Error("The backup contains an invalid attached file.");
      fileIds.add(f.id);
    }
    for (const p of n.photos) {
      if (
        !shortString(p.id) ||
        !shortString(p.name) ||
        typeof p.data !== "string" ||
        !/^data:image\/(jpeg|png|webp|gif);base64,[a-zA-Z0-9+/=]+$/.test(p.data)
      )
        throw new Error("The backup contains an invalid image.");
    }
  }
  return structuredClone(input);
}
export function importBackup(current, imported) {
  const backup = validateBackup(imported);
  const tagMap = new Map();
  for (const t of backup.tags) {
    const existing = current.tags.find(
      (x) => x.name.toLocaleLowerCase() === t.name.toLocaleLowerCase(),
    );
    const id = existing?.id || crypto.randomUUID();
    tagMap.set(t.id, id);
    if (!existing) current.tags.push({ ...t, id });
  }
  // Copies intentionally get fresh identities: importing cannot overwrite newer local edits.
  const newIds = new Map(backup.notes.map(n => [n.id,crypto.randomUUID()]));
  for (const n of backup.notes) {
    const rows = new Map(n.items.map(r=>[r.id,crypto.randomUUID()]));
    current.notes.push({ ...n, id:newIds.get(n.id), storeOrderId:n.storeOrderId==="" ? "" : newIds.get(n.storeOrderId), tags:n.tags.map(t=>tagMap.get(t)),
      items:n.items.map(r=>({...r,id:rows.get(r.id)})),
      photos:n.photos.map(p=>({...p,id:crypto.randomUUID()})),
      files:(n.files||[]).map(f=>({...f,id:crypto.randomUUID(),rowId:f.rowId ? rows.get(f.rowId) : null})) });
  }
  return backup.notes.length;
}

export function timestamp(now = new Date()) {
  const pad = x => String(x).padStart(2,"0");
  return { stampDate: `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`, stampTime: `${pad(now.getHours())}:${pad(now.getMinutes())}` };
}
export function validTimestamp(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "") || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time || "")) return false;
  const [y,m,d]=date.split("-").map(Number), value=new Date(0);
  value.setFullYear(y,m-1,d); value.setHours(12,0,0,0);
  return value.getFullYear()===y && value.getMonth()===m-1 && value.getDate()===d;
}
export function stampRows(note, now = new Date()) {
  for (const row of note.items) if (!row.section && row.stampDate == null && row.stampTime == null) Object.assign(row,timestamp(now));
}
export function sortTimestamps(note) {
  let start=0;
  for (let index=0; index<=note.items.length; index++) if(index===note.items.length || note.items[index].section) {
    const chunk=note.items.slice(start,index).sort((a,b) => Number(a.checked)-Number(b.checked) || Number(!validTimestamp(a.stampDate,a.stampTime))-Number(!validTimestamp(b.stampDate,b.stampTime)) || (validTimestamp(a.stampDate,a.stampTime) && validTimestamp(b.stampDate,b.stampTime) ? `${a.stampDate}T${a.stampTime}`.localeCompare(`${b.stampDate}T${b.stampTime}`) : 0));
    note.items.splice(start,chunk.length,...chunk); start=index+1;
  }
}
