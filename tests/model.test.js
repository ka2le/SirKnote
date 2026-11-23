import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyBook,
  newNote,
  newItem,
  moveItem,
  matches,
  visibleRows,
  importBackup,
  validateBackup,
  sorted,
  plainText,
} from "../web/model.js";

test("moving duplicate list text preserves stable row identities and all other order", () => {
  const n = newNote(true);
  n.items = Array.from({ length: 4 }, () => ({ ...newItem(), text: "Milk" }));
  const ids = n.items.map((r) => r.id);
  moveItem(n, ids[3], ids[1]);
  assert.deepEqual(
    n.items.map((r) => r.id),
    [ids[0], ids[3], ids[1], ids[2]],
  );
  moveItem(n, ids[3], ids[2], true);
  assert.deepEqual(
    n.items.map((r) => r.id),
    ids,
  );
});
test("plain checklists group checked rows; sectioned lists keep their positions", () => {
  const n = newNote(true),
    a = { ...newItem(), checked: true },
    b = newItem();
  n.items = [a, b];
  assert.deepEqual(visibleRows(n), [b, a]);
  const section = newItem(true);
  n.items = [section, a, b];
  assert.deepEqual(visibleRows(n), [section, a, b]);
});
test("tag filters intersect and searches find list text and photo names", () => {
  const n = newNote(true);
  n.tags = ["food", "home"];
  n.items[0].text = "Oat milk";
  n.photos = [{ name: "Pantry.jpg" }];
  assert.equal(matches(n, "MILK", ["food", "home"]), true);
  assert.equal(matches(n, "pantry", ["home"]), true);
  assert.equal(matches(n, "milk", ["missing"]), false);
});
test("import preserves local edits and remaps tag, note, row, and photo identities", () => {
  const local = emptyBook();
  const n = newNote(true);
  n.tags = [local.tags[0].id];
  n.items[0].text = "Same";
  local.notes.push(n);
  const incoming = structuredClone(local);
  incoming.notes[0].title = "Backup version";
  assert.equal(importBackup(local, incoming), 1);
  assert.equal(local.notes[0].title, "");
  assert.equal(local.notes[1].title, "Backup version");
  assert.notEqual(local.notes[0].id, local.notes[1].id);
  assert.notEqual(local.notes[0].items[0].id, local.notes[1].items[0].id);
  assert.deepEqual(local.notes[0].tags, local.notes[1].tags);
  assert.equal(local.tags.length, incoming.tags.length);
});
test("invalid backup is rejected before any local changes", () => {
  const local = emptyBook();
  const before = structuredClone(local);
  const bad = emptyBook();
  const n = newNote();
  n.tags = ["unknown"];
  bad.notes.push(n);
  assert.throws(() => importBackup(local, bad), /invalid note/);
  assert.deepEqual(local, before);
});
test("backup rejects dangerous image payloads, invalid colors, and duplicate identities", () => {
  const b = emptyBook(),
    n = newNote();
  b.notes.push(n);
  n.photos.push({
    id: "p",
    name: "x",
    data: 'data:image/svg+xml,<svg onload="alert(1)"/>',
  });
  assert.throws(() => validateBackup(b), /invalid image/);
  n.photos = [];
  n.color = "red;position:fixed";
  assert.throws(() => validateBackup(b), /invalid note/);
  n.color = null;
  b.notes.push(structuredClone(n));
  assert.throws(() => validateBackup(b), /invalid note/);
});
test("pins outrank recency and copied sections keep the Android convention", () => {
  const old = { ...newNote(), pinned: true, updated: 1 },
    recent = { ...newNote(), updated: 2 };
  assert.deepEqual(sorted([recent, old]), [old, recent]);
  const n = newNote(true);
  n.title = "Groceries";
  n.items = [
    { ...newItem(true), text: "Dairy" },
    { ...newItem(), text: "Milk", checked: true },
  ];
  assert.equal(plainText(n), "Groceries\n\n---Dairy---\n[x] Milk");
});
