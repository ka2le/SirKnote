import { newItem, stampRows } from "./model.js";
import { storageBox } from "./native-patterns.js";
import { ui } from "./language.js";

export function populated(note, row) {
  return !row.section && !!(row.text.trim() || note.files?.some(f => f.rowId === row.id));
}

export function checkedLabel(note, checked) {
  const count = checked.filter(r => populated(note,r)).length;
  const blanks = checked.length - count;
  return ui("Checked") + " · " + count + (blanks ? " + " + blanks + " " + ui(blanks === 1 ? "blank" : "blanks") : "");
}

const key = row => row.text.trim().toLocaleLowerCase();
export function sections(rows) {
  const labels = new Map(), parents = new Map(), counts = new Map(), duplicates = new Map();
  const names = new Map(), headings = rows.filter(r => r.section);
  headings.forEach(r => names.set(key(r), (names.get(key(r)) || 0) + 1));
  headings.forEach((r, i) => labels.set(r.id, !key(r) || names.get(key(r)) > 1 ?
    (r.text.trim() || ui("Untitled section")) + " · " + (i+1) : r.text.trim()));
  const groups = new Map();
  let parent;
  for (const row of rows) {
    if (row.section) { parent = row.id; counts.set(parent,0); continue; }
    parents.set(row.id, parent);
    if (parent && !row.checked) counts.set(parent,counts.get(parent)+1);
    if (!groups.has(key(row))) groups.set(key(row),[]);
    groups.get(key(row)).push(row);
  }
  for (const [name, group] of groups) {
    if (group.length < 2) continue;
    const seen = new Map(), sizes = new Map();
    for (const r of group) {
      const id = parents.get(r.id);
      sizes.set(id, (sizes.get(id)||0)+1);
    }
    if (!((name && sizes.size > 1) || (headings.length && group.filter(r => r.checked).length > 1))) continue;
    for (const r of group) {
      const id = parents.get(r.id);
      seen.set(id,(seen.get(id)||0)+1);
      if (r.checked) duplicates.set(r.id, (labels.get(id)||ui("No section")) + (sizes.get(id)>1 ? " · " + seen.get(id) : ""));
    }
  }
  return {labels, parents, counts, duplicates};
}

const foodColors = ["#f3c653","#a9c78d","#f3a77a","#de96ac","#7ad6d2","#c5a8f5","#8fbff7"];
export const isFood = kind => kind === "meals" || kind === "pantry";
export function tintSection(note, row, index) {
  if (!isFood(note.kind)) return;
  const used = new Set(note.items.filter(r => r.section).map(r => r.sectionColor));
  const color = { usually:foodColors[1], often:foodColors[2], extras:foodColors[0] }[row.role] ||
    (["ideas to try","att testa"].includes(key(row)) ? foodColors[3] : foodColors[index%foodColors.length]);
  row.sectionColor = used.has(color) ? foodColors.find(c => !used.has(c)) || color : color;
}

export function chooseKind(note, kind) {
  if (!note.list || note.kind === kind) return;
  note.kind = kind;
  if (kind === "timestamped") stampRows(note);
  if (!isFood(kind)) return;
  const first = note.items[0];
  if (note.items.length === 1 && !first.section && !first.checked && !first.meta && !populated(note, first)) note.items = [];
  if (!note.title.trim()) note.title = ui(kind === "meals" ? "Meals" : "Pantry");
  const add = (name, role, start = false) => {
    const row = {...newItem(true), text:ui(name), role};
    tintSection(note,row,note.items.filter(r => r.section).length);
    if (start) note.items.unshift(row);
    else note.items.push(row);
  };
  if (kind === "pantry") {
    for (const [role, label] of [["usually","Usually at home"],["often","Often bought"],["extras","Recipe extras"]]) {
      const match = note.items.find(r => r.section && (r.role === role || (!r.role && [label,ui(label)].includes(r.text.trim()))));
      if (match) match.role = role;
      else add(label,role);
    }
  } else {
    if (!note.items.some(r => r.section)) {
      add("Family",undefined,true); add("Person 1"); add("Person 2");
    }
    if (!note.items.some(r => r.section && ["ideas to try","att testa"].includes(key(r)))) add("Ideas to try");
  }
}

// A card and its expanded checklist describe one row, including duplicate box numbers.
// Only edit the shared text when the contents change. Checking a child preserves spaces.
function splitContents(text) {
  const items = [];
  let depth = 0, start = 0;
  for (let i=0; i<=text.length; i++) {
    if (text[i] === "(") depth++;
    if (text[i] === ")" && depth) depth--;
    if (i !== text.length && (depth || ![",","\n"].includes(text[i]))) continue;
    const part = text.slice(start,i).trim();
    if (part && items.length && /^(?:stl\.?|(?:stl\.?\s*)?\d{2,3}(?:\s*(?:och|till|[-/])\s*\d{2,3})*|mm|med mera)$/i.test(part)
        && (!/^\d/.test(part) || /kläder|tröj|byxor|jacka|skor|stövlar/i.test(items.at(-1)))) items[items.length-1] += ", " + part;
    else if (part) items.push(part);
    start = i+1;
  }
  return items;
}
export function contents(row) {
  const text = storageBox(row.text)?.contents;
  if (text == null) return [];
  if (row.parts && row.partsText === text) return row.parts;
  const former = [...(row.parts || [])];
  return splitContents(text).map(part => {
    const i = former.findIndex(item => item.text === part);
    return i < 0 ? {text:part, checked:row.checked} : former.splice(i,1)[0];
  });
}
export function editContents(row, fn, rewrite = true) {
  const box = storageBox(row.text);
  const items = contents(row);
  fn(items);
  if (rewrite) row.text = box.label + " - " + items.map(p => p.text).join(", ");
  row.partsText = storageBox(row.text).contents;
  row.parts = items;
  row.checked = items.length > 0 && items.every(p => p.checked);
}
export function checkItem(row, checked, kind) {
  if (row.section || checked === row.checked && !row.parts) return;
  if (kind === "storage" && row.parts && storageBox(row.text))
    editContents(row, items => items.forEach(item => item.checked = checked), false);
  row.checked = checked;
  row.checkedAt = checked && kind === "shopping" ? row.checkedAt || Date.now() : 0;
}

export function excerpt(text, query, length = 80) {
  const needle = query.trim().toLocaleLowerCase();
  const hit = text.toLocaleLowerCase().indexOf(needle);
  if (hit < 1 || text.length <= length) return text;
  const start = Math.max(0, hit - Math.max(0,Math.floor((length - needle.length) / 3)));
  return (start ? "…" : "") + text.slice(start);
}

export const standardRoute = [
  "Hem, kök & fritid", "Blommor", "Frukt & grönt", "Bröd & bageri",
  "Fisk & skaldjur", "Kött & fågel", "Chark & delikatesser", "Ost",
  "Mejeri & ägg", "Vegetariskt & kyld färdigmat", "Pasta, ris & konserver",
  "Kryddor, såser & olja", "Mjöl, socker & bakning", "Frukost, kaffe & te",
  "Barnmat & blöjor", "Hygien & hälsa", "Tvätt, städ & papper", "Djurmat",
  "Dryck", "Fryst & glass", "Kakor, godis & snacks"
];
const departments = [
  [/frukt|grönt|fruit|veg|produce/, /äpp|banan|päron|frukt|grönsak|tomat|gurka|sallad|potatis|lök|morot|avokado|svamp|lemon|apple|vegetable|fruit|lettuce|potato|onion|carrot/],
  [/bröd|bread|bakery/, /bröd|bread|fralla|bulle|knäcke/],
  [/kött|meat|fågel/, /kött|kyckling|korv|bacon|meat|chicken/],
  [/fisk|fish/, /fisk|lax|fish|salmon/],
  [/mejeri|dairy|milk/, /mejeri|mjölk|grädde|smör|\bost\b|yoghurt|ägg|milk|cream|cheese|egg|butter/],
  [/skafferi|pasta|pantry/, /porridge|havre|gryn|pasta|ris|mjöl|socker|kaffe|te |konserv|olja|krydd|fling|cereal|rice|pasta|oil|sugar/],
  [/fryst|frozen/, /edamame|fryst|frys|glass|frozen/],
  [/hem|hygien|household/, /tvätt|disk|tvål|papper|schampo|tand|soap|detergent/],
];
export function sortShopping(note, route) {
  const names = route.map(x => x.toLocaleLowerCase().trim());
  const rank = item => {
    const name = key(item);
    const exact = names.findIndex(section => section && name.includes(section));
    if (exact !== -1) return exact;
    const group = departments.find(([,items]) => items.test(name));
    const i = group ? names.findIndex(section => group[0].test(section)) : -1;
    return i < 0 ? Infinity : i;
  };
  let start=0;
  for (let i=0;i<=note.items.length;i++) if (i === note.items.length || note.items[i].section) {
    const sorted = note.items.slice(start,i).sort((a,b) => Number(a.checked)-Number(b.checked) || (a.checked ? 0 : rank(a)-rank(b)));
    note.items.splice(start,i-start,...sorted);
    start=i+1;
  }
}
