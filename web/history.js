// Local editing sessions travel with the IndexedDB transaction. Keep old text
// out of portable backups and never copy attachment bytes into earlier versions.
import { listTypes } from "./model.js";
import { snapshot } from "./deep.js";

function linesOf(n, tags) {
  const lines = [["Title", n.title]];
  const text = value => value.split(/\r\n?|\n/).forEach(line => lines.push(["", line]));
  if (n.body) text(n.body);
  const files = id => {
    for (const f of n.files || []) if ((f.rowId ?? null) === id) lines.push(["File", f.name]);
  };
  for (const row of n.items) {
    if (n.kind === "timestamped" && !row.section)
      text(`${row.stampDate || ""} ${row.stampTime || ""}`);
    text(row.section ? `— ${row.text} —` : `${row.checked ? "☑" : "☐"} ${row.text}`);
    if (n.kind==="storage" && row.partsText!=null && row.parts)
      for (const part of row.parts) text(`  ${part.checked?"☑":"☐"} ${part.text}`);
    if (row.section && row.sectionColor)
      lines.push([row.colorBelow ? "Section and rows below" : "Section", row.sectionColor]);
    files(row.id);
  }
  files(null);
  for (const p of n.photos) lines.push(["Photo", p.name]);
  lines.push(["Tags", tags.filter(t => n.tags.includes(t.id)).map(t => t.name).join(", ")]);
  lines.push([n.list ? listTypes.find(t => t.kind === n.kind)?.name || "General" : "Note", ""]);
  if (n.color) lines.push(["Color", n.color]);
  if (n.pinned) lines.push(["Pinned", ""]);
  return lines;
}
const same = (a,b) => a[0] === b[0] && a[1] === b[1];
const equal = (a,b) => a?.length === b.length && b.every((line,i) => same(a[i],line));

export function createJournal(book, saved = []) {
  const versions = new Map(saved);
  // An existing pre-history notebook supplies its initial baseline.
  for (const n of book.notes) {
    if (!versions.get(n.id)?.length)
      versions.set(n.id, [{time:n.updated, lines:linesOf(n,book.tags),list:snapshot(n)}]);
  }
  const editing = new Set();
  return {
    entries: id => versions.get(id) || [],
    checkpoint(book, endSession = false) {
      for (const n of book.notes) {
        const entries = versions.get(n.id) || [];
        const lines = linesOf(n, book.tags);
        if (equal(entries[0]?.lines, lines)) continue;
        if (editing.has(n.id)) entries.shift();
        if (equal(entries[0]?.lines, lines)) editing.delete(n.id);
        else {
          entries.unshift({time:Date.now(), lines,list:snapshot(n)});
          editing.add(n.id);
        }
        // Per-note browser quota guard. Keep the latest version even for huge notes.
        if (entries.length > 50) entries.length = 50;
        versions.set(n.id, entries);
      }
      if (endSession) editing.clear();
      return book.notes.map(n => [n.id, versions.get(n.id)]);
    },
  };
}

// Longest common subsequence with a bounded table, matching the native history.
export function diffLines(a, b) {
  const result = [];
  if (equal(a,b)) return result;
  const stride = b.length + 1;
  if ((a.length + 1) * stride > 1_000_000)
    return [...a.map(line => [-1,line]), ...b.map(line => [1,line])];
  const lengths = new Uint32Array((a.length + 1) * stride);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) {
      const k = i * stride + j;
      lengths[k] = same(a[i],b[j]) ? lengths[k + stride + 1] + 1 :
        Math.max(lengths[k + stride],lengths[k + 1]);
    }
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    const k = i * stride + j;
    if (i < a.length && j < b.length && same(a[i],b[j])) {
      result.push([0,a[i++]]); j++;
    } else if (i < a.length && (j === b.length || lengths[k + stride] >= lengths[k + 1]))
      result.push([-1,a[i++]]);
    else result.push([1,b[j++]]);
  }
  return result.filter(([change,[key]],i) => change ||
    (!key && (result[i-1]?.[0] || result[i+1]?.[0])));
}
