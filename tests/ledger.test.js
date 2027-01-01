import test from "node:test";
import assert from "node:assert/strict";
import { newNote, newItem, validateBackup, emptyBook, importBackup } from "../web/model.js";
import { checkedLabel, sections, checkItem, contents, editContents, chooseKind, sortShopping } from "../web/ledger.js";
import { deepCopy, previewPaste } from "../web/deep.js";
const row=(text,checked=false)=>({...newItem(),text,checked});
const heading=text=>({...newItem(true),text});
const list=(...items)=>({...newNote(true),items});

test("fold counts exclude checks, duplicate items keep section and occurrence",()=>{
  const n=list(heading("Stage"),row("Tape",true),row("Felt"),heading("Stage"),row("Tape",true),row("Tape",true),row("Clamps",true));
  const {counts,duplicates}=sections(n.items);
  assert.deepEqual([...counts.values()],[1,0]);
  assert.deepEqual([...duplicates.values()],["Stage · 1","Stage · 2 · 1","Stage · 2 · 2"]);
});
test("progress distinguishes file-only rows and empty checked drafts",()=>{
  const n=list(row("",true),row("  ",true),row("Rice",true));
  assert.equal(checkedLabel(n,n.items),"Checked · 1 + 2 blanks");
  n.files.push({rowId:n.items[0].id});
  assert.equal(checkedLabel(n,n.items),"Checked · 2 + 1 blank");
});
test("duplicate storage card contents, blank labels and child checks round-trip across backup",()=>{
  const n=list(row(" - Tape, Tape, Lamp (blue, white)"));
  n.kind="storage";
  const card=n.items[0];
  editContents(card,items=>items[1].checked=true,false);
  assert.equal(card.text," - Tape, Tape, Lamp (blue, white)");
  assert.deepEqual(contents(card).map(p=>p.checked),[false,true,false]);
  editContents(card,items=>items[0].text="Cloth, red");
  const b=emptyBook(); b.notes.push(n);
  const target=emptyBook();
  importBackup(target,b);
  const restored=target.notes[0].items[0];
  assert.deepEqual(contents(restored),contents(card));
  checkItem(restored,true,"storage");
  assert.ok(contents(restored).every(r=>r.checked));
  restored.parts[0].checked="yes";
  assert.throws(()=>validateBackup(target));
});
test("food list templates once, retain rows and renamed section roles",()=>{
  const n=list(row("Rice"));
  chooseKind(n,"pantry");
  assert.equal(n.items[0].text,"Rice");
  assert.equal(n.items.length,4);
  n.items[1].text="Home";
  chooseKind(n,"plain"); chooseKind(n,"pantry");
  assert.equal(n.items[1].text,"Home");assert.equal(n.items.length,4);
  const m=newNote(true); chooseKind(m,"meals");
  assert.equal(m.items.length,4);
  assert.equal(new Set(m.items.map(r=>r.sectionColor)).size,4);
});
test("store order is stable inside sections and checked rows stay last",()=>{
  const n=list(row("Carrots"),row("Milk"),row("Bread",true),heading("Friday"),row("Carrots"),row("Bread"));
  sortShopping(n,["Bread","Dairy","Produce"]);
  assert.deepEqual(n.items.map(r=>r.text),["Milk","Carrots","Bread","Friday","Bread","Carrots"]);
});
test("Deep Copy merge preserves hidden metadata, untouched rows and files",()=>{
  const n=list(heading("Kitchen"),row("Bread"),row("Oil"),heading("Desk"),row("Lamp"));
  n.items[0].sectionColor="#8fbff7";
  n.items[1].meta={source:{ids:[1,2],name:"Bread"},price:5};
  n.files=[{rowId:n.items[1].id,name:"receipt.txt"}];
  const wire=JSON.parse(deepCopy(n));
  assert.equal(wire.sections[0].sectionColor,0xff8fbff7);
  assert.ok(!JSON.stringify(wire).includes("receipt.txt"));
  wire.sections.pop();
  wire.sections[0].items.pop();
  Object.assign(wire.sections[0].items[0],{text:"Bagels",meta:{source:{ids:[3],extra:null}}});
  wire.sections[0].items.push({id:'unsafe" [id]',text:"Tea",checked:true});
  const {after,changed,added}=previewPaste(n,JSON.stringify(wire));
  assert.equal(added,1);assert.equal(changed,1);
  assert.deepEqual(after.items.map(r=>r.text),["Kitchen","Bagels","Tea","Oil","Desk","Lamp"]);
  assert.deepEqual(after.items[1].meta,{source:{ids:[3],name:"Bread",extra:null},price:5});
  assert.equal(after.items[1].id,after.files[0].rowId);
  assert.doesNotMatch(after.items[2].id,/"/);
  assert.equal(n.items[1].text,"Bread");
  assert.equal(previewPaste(after,JSON.stringify(wire)).added,0);
});
test("invalid Deep Paste never alters the current list",()=>{
  const n=list(row("Rice"));
  const text=deepCopy(n);
  const data=JSON.parse(text);
  data.sections[0].items.push(data.sections[0].items[0]);
  assert.throws(()=>previewPaste(n,JSON.stringify(data)));
  assert.throws(()=>previewPaste(n,text.replace('"plain"','"shopping"')));
  assert.equal(deepCopy(n),text);
});

test("Deep Copy carries partial box checks and optional saved versions without file bytes",async()=>{
  const {createJournal}=await import("../web/history.js");
  const n=list(row("7 - Chairs, Chairs, Tape"));n.kind="storage";
  n.files=[{id:"f",name:"list.pdf",rowId:n.items[0].id,data:"PRIVATE BYTES"}];
  const book={notes:[n],tags:[]};
  const journal=createJournal(book);
  editContents(n.items[0],parts=>{parts[1].checked=true;},false);
  journal.checkpoint(book,true);
  const versions=journal.entries(n.id);
  assert.equal(versions.length,2);
  assert.equal(JSON.parse(deepCopy(n)).versions,undefined);
  const raw=deepCopy(n,versions);
  assert.ok(!raw.includes("PRIVATE BYTES"));
  assert.equal(JSON.parse(raw).versions.length,2);
  const imported=previewPaste(newNote(true),raw).after;
  assert.deepEqual(contents(imported.items[0]).map(r=>r.checked),[false,true,false]);
});
