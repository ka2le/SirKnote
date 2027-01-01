import { newItem } from "./model.js";
import { isFood, contents } from "./ledger.js";
import { storageBox } from "./native-patterns.js";

const boxKey="dev.kalle.aichat.storage";
// Android's String.hashCode identifies which card text these UTF-16 ranges describe.
function cardHash(text) {
  let n=0;
  for (let i=0;i<text.length;i++) n=(Math.imul(n,31)+text.charCodeAt(i))|0;
  return n;
}
function boxMeta(row) {
  const box=storageBox(row.text);
  if (!box || !row.parts) return row.meta;
  let cursor=0;
  const parts=[];
  for (const [i,item] of contents(row).entries()) {
    const start=box.contents.indexOf(item.text,cursor);
    if (start<0) return row.meta;
    const end=start+item.text.length;
    parts.push({id:item.sourceId || (row.sourceId||row.id)+"/"+i,start,end,checked:item.checked});
    cursor=end+1;
  }
  return {...row.meta,[boxKey]:{...row.meta?.[boxKey],parts,hash:cardHash(box.contents)}};
}
function loadBox(row) {
  const box=storageBox(row.text), meta=row.meta?.[boxKey];
  if (!box || !Array.isArray(meta?.parts) || meta.hash!==cardHash(box.contents)) return;
  const ids=new Set(), parts=[];
  let previous=-1;
  for(const entry of meta.parts) {
    if (!object(entry)) return;
    const {id,start,end,checked}=entry;
    if (typeof id!=="string" || !id || ids.has(id) || !Number.isInteger(start) || !Number.isInteger(end) ||
        start<=previous || end<start || end>box.contents.length) return;
    parts.push({sourceId:id,text:box.contents.slice(start,end),checked:row.checked || checked===true});
    ids.add(id); previous=end;
  }
  row.partsText=box.contents;
  row.parts=parts;
}

export const transferable = n => n.list && ["plain","shopping","storage","store_order","meals","pantry"].includes(n.kind);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
function merge(a,b) {
  if (!object(a) || !object(b)) return b;
  return {...a, ...Object.fromEntries(Object.entries(b).map(([k,v]) => [k, merge(a[k],v)]))};
}
function wire(r,kind) {
  const data = {id:r.sourceId || r.id, text:r.text};
  if (r.section) data.section=true;
  else data.checked=r.checked;
  if (r.sectionColor) data.sectionColor=Number.parseInt("ff"+r.sectionColor.slice(1),16);
  if (r.colorBelow !== r.section) data.colorBelow=r.colorBelow;
  if (r.checkedAt && r.checked) data.checkedAt=r.checkedAt;
  if (kind === "pantry" && r.role) data.role=r.role;
  const meta=kind==="storage" ? boxMeta(r) : r.meta;
  if (meta) data.meta=meta;
  if (r.recipe) data.recipe=r.recipe;
  return data;
}
export function snapshot(n) {
  return transferable(n) ? {kind:n.kind,title:n.title,rows:n.items.map(r=>wire(r,n.kind))} : undefined;
}
export function deepCopy(n, history=[]) {
  const groups=[];
  if (!n.items[0]?.section) groups.push({id:"",text:"Unfiled",items:[]});
  for (const r of n.items) {
    if (r.section) groups.push({...wire(r,n.kind),items:[]});
    else groups.at(-1).items.push(wire(r,n.kind));
  }
  const versionRows=[], versions=[], known=new Map();
  for (const {time,list} of history) {
    if (!list) continue;
    const order=list.rows.map(row=>{
      const key=JSON.stringify(row);
      if (!known.has(key)) {known.set(key,versionRows.length);versionRows.push(row);}
      return known.get(key);
    });
    versions.push({id:versions.length+1,savedAt:time,kind:list.kind,title:list.title,order});
  }
  return JSON.stringify({knote:1,...(versions.length?{versions,versionRows}:{}),id:n.sourceId || n.id,kind:n.kind,title:n.title,updated:n.updated,
    ...(isFood(n.kind) ? {food:1} : {}),sections:groups});
}

// Incoming IDs never reach DOM selectors. Keep local IDs, files and unmatched rows intact.
export function previewPaste(note, raw) {
  function valid(condition) { if (!condition) throw Error("Invalid list. Paste a complete Deep Copy."); }
  valid(transferable(note) && raw.length <= 4_000_000);
  let data;
  try { data=JSON.parse(raw.trim()); } catch { valid(false); }
  valid(object(data));
  if (data.food===1 && !data.kind) {
    const keys=["meals","pantry"].filter(k => object(data[k]));
    const kind=keys.length===1 ? keys[0] : note.kind;
    valid(keys.includes(kind));
    data={...data[kind],kind,food:1};
  }
  const {kind} = data;
  valid((data.knote===1 || (data.food===1 && isFood(kind))) && transferable({list:true,kind}));
  valid(Array.isArray(data.sections) && data.sections.length > 0);
  valid(data.title == null || typeof data.title === "string");
  const blank=!note.files?.length && (note.items.length===0 || (note.items.length===1 && !note.items[0].section &&
    !note.items[0].checked && !note.items[0].text.trim() && !note.items[0].meta));
  if (kind !== note.kind && !(blank && note.kind === "plain" && !note.title.trim()))
    throw Error("Open a matching list or a new blank checklist.");
  const old = new Map(note.items.map(r=>[r.sourceId||r.id,r]));
  const incoming=new Set(), retained=new Map(), seen=new Set(), groups=new Map();
  const original=note.items.filter(r=>r.section);
  const added=[];
  let changed=0;
  function row(r,section) {
    valid(object(r) && typeof r.id === "string" && r.id.trim() && r.id.length < 1000 && !incoming.has(r.id));
    valid(typeof r.text === "string" && (r.section === undefined || r.section === section));
    incoming.add(r.id);
    let existing=old.get(r.id);
    if (!existing && section) {
      const match = original.filter(s => !seen.has(s.id) && !headerIds.has(s.sourceId || s.id) &&
        (r.role ? r.role===s.role : s.text.trim().toLowerCase()===r.text.trim().toLowerCase()));
      if (match.length===1) existing=match[0];
    }
    valid(!existing || existing.section===section);
    const next=existing ? {...existing} : {...newItem(section), sourceId:r.id};
    next.text=r.text;
    for (const key of ["checked","colorBelow"]) if (key in r) {
      valid(typeof r[key]==="boolean"); next[key]=r[key];
    }
    valid(!section || !next.checked);
    if ("sectionColor" in r) {
      valid(r.sectionColor===null || (Number.isInteger(r.sectionColor) && r.sectionColor>=0 && r.sectionColor<=0xffffffff));
      next.sectionColor = r.sectionColor===null ? null : "#"+r.sectionColor.toString(16).padStart(8,"0").slice(-6);
    }
    if ("checkedAt" in r) {
      valid(Number.isSafeInteger(r.checkedAt) && r.checkedAt>=0);
      next.checkedAt=r.checkedAt;
    }
    if ("role" in r) {
      valid(section && kind==="pantry" && ["usually","often","extras"].includes(r.role)); next.role=r.role;
    }
    for (const key of ["meta","recipe"]) if (key in r) {
      valid(object(r[key]));
      next[key]=merge(next[key],r[key]);
    }
    if (kind==="storage" && !section && r.meta?.[boxKey]) loadBox(next);
    if (existing) { if (JSON.stringify(existing)!==JSON.stringify(next)) changed++; }
    else added.push(next);
    seen.add(next.id);
    return next;
  }
  const headerIds=new Set(data.sections.map(s=>s?.id));
  const headings=[];
  for (const [i,g] of data.sections.entries()) {
    valid(object(g) && Array.isArray(g.items));
    valid(g.id !== "" || i===0);
    const header = g.id==="" ? null : row(g,true);
    if (header) headings.push(header);
    groups.set(header?.id||"",g.items.map(r=>row(r,false)));
  }
  let parent="";
  for (const r of blank ? [] : note.items) {
    if (r.section) parent=r.id;
    else if (!seen.has(r.id)) {
      if (!retained.has(parent)) retained.set(parent,[]);
      retained.get(parent).push(r);
    }
  }
  const byId=new Map(headings.map(r=>[r.id,r]));
  const ordered=original.every(r=>seen.has(r.id)) ? headings : [
    ...original.map(r=>byId.get(r.id)||r),...headings.filter(r=>!original.some(s=>s.id===r.id))
  ];
  const rows=id=>[...(groups.get(id)||[]),...(retained.get(id)||[])];
  const items=[...rows(""),...ordered.flatMap(r=>[r,...rows(r.id)])];
  const title=!note.title.trim() || data.id===(note.sourceId || note.id) ? data.title??note.title : note.title;
  const after={...note,kind,items,title};
  if (blank && typeof data.id==="string") after.sourceId=data.id;
  return {after, added:added.length, changed};
}
