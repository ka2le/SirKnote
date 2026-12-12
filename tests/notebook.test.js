import test from "node:test";
import assert from "node:assert/strict";
import { catalog, convertNote, emptyBook, hasTag, newItem, newNote, validateBackup, importBackup } from "../web/model.js";
import { createJournal, diffLines } from "../web/history.js";

test("type membership follows list conversion, reusing an existing tag name", () => {
  const b = emptyBook(), n = newNote(true);
  n.kind = "storage";
  const storage = catalog(b.tags).find(t => t.kind === "storage");
  assert.ok(hasTag(n,storage));
  b.tags[0].name = "storage";
  assert.ok(hasTag(n,b.tags[0]));
  assert.equal(catalog(b.tags).filter(t => t.name.toLowerCase() === "storage").length,1);
  convertNote(n);
  assert.ok(!hasTag(n,b.tags[0]));
  assert.deepEqual(n.tags,[]);
});

test("conversion preserves repeated text, blank rows and file line ownership through import", () => {
  const b = emptyBook(), n = newNote(true);
  b.notes.push(n);
  n.items = ["Tea\nTea","","Tea"].map(text => ({...newItem(),text}));
  n.files = [{id:"f",name:"cup.txt",type:"text/plain",data:"data:text/plain;base64,YQ==", rowId:n.items[2].id}];
  convertNote(n);
  assert.equal(n.body,"Tea\nTea\n\nTea");
  assert.equal(n.files[0].rowId,null);
  const target = emptyBook();
  importBackup(target,b);
  const imported = target.notes[0];
  convertNote(imported);
  assert.equal(imported.files[0].rowId,imported.items[3].id);
  assert.deepEqual(imported.items.map(i => i.text),["Tea","Tea","","Tea"]);
  assert.doesNotThrow(() => validateBackup(target));
});

test("history coalesces saves per visit, handles reverts and reloads, omits file bytes", () => {
  const b = emptyBook(), n = newNote();
  n.files.push({name:"cup.txt",data:"private bytes",rowId:null});
  b.notes.push(n);
  const log = createJournal(b);
  n.body = "typed";
  log.checkpoint(b);
  n.body = "edit";
  log.checkpoint(b);
  assert.equal(log.entries(n.id).length,2);
  n.body = "";
  log.checkpoint(b);
  assert.equal(log.entries(n.id).length,1);
  n.body = "Another";
  const saved = log.checkpoint(b,true);
  assert.ok(!JSON.stringify(saved).includes("private bytes"));
  const restored = createJournal(b,saved);
  n.body = "New session";
  restored.checkpoint(b);
  assert.equal(restored.entries(n.id).length,3);
  assert.equal(restored.entries(n.id)[1].lines[1][1],"Another");
  b.notes = [];
  assert.deepEqual(restored.checkpoint(b),[]);
});

test("comparison preserves duplicate lines, distinguishes metadata and bounds work", () => {
  const before = [["Title","Tea"],["","Tea"],["","Tea"],["","Tea"]];
  const after = [["Title","Cup"],["","Tea"],["","Tea"]];
  assert.deepEqual(diffLines(before,after).filter(([change]) => change),
    [[-1,["Title","Tea"]],[-1,["","Tea"]],[1,["Title","Cup"]]]);
  const many = Array(1100).fill(["","a"]);
  assert.equal(diffLines(many,[...many,["","b"]]).length,2201);
});
