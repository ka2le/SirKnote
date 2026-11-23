export const palette = [
  "#91dbad",
  "#ffca79",
  "#c5a8f5",
  "#8fbff7",
  "#7ad6d2",
  "#f6a5ae",
  "#ecaa7e",
  "#afc981",
];
export const starterTags = [
  ["CrittersRobotsDragons", "CRD"],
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
              : `${r.checked ? "[x]" : "[ ]"} ${r.text}`,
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
        !validColor(r.sectionColor)
      )
        throw new Error("The backup contains an invalid list row.");
      rowIds.add(r.id);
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
  for (const n of backup.notes)
    current.notes.push({
      ...n,
      id: crypto.randomUUID(),
      tags: n.tags.map((t) => tagMap.get(t)),
      items: n.items.map((r) => ({ ...r, id: crypto.randomUUID() })),
      photos: n.photos.map((p) => ({ ...p, id: crypto.randomUUID() })),
    });
  return backup.notes.length;
}
