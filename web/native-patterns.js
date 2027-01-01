// Android equivalents: NoteTools.kt and OverviewOrder.kt. Saved rows remain plain text.
const storageThemes = [["Jul", ["jul", "christmas"]], ["Påsk", ["påsk", "easter"]], ["Vinter & säsong", ["säsong", "vinter", "skid", "halsduk", "möss", "mössa", "vantar", "season", "winter"]], ["Skor", ["skolåda", "skor", "stöv", "crocs", "shoe"]], ["Barnkläder", ["bebisklä", "barnklä", "kläder bebis", "overall", "pyjamas", "stl", "tjejkläder"]], ["Kläder", ["kläder", "jacka", "tröja", "byxor", "clothes"]], ["Leksaker & böcker", ["leksak", "böck", "barnbö", "babblarna", "brio", "pokemon", "toy", "book"]], ["Bebis & textil", ["bebis", "bärsele", "bröstpump", "spjälsäng", "filt", "gardin", "matta", "handduk"]], ["Kök & hem", ["kök", "kaffe", "pärm", "manual", "sängben", "lägenhet", "matlåda", "kopp"]], ["Verktyg & teknik", ["färg", "målar", "skrivar", "filament", "dator", "robot", "tools", "paint"]], ["Minnen", ["nostalgi", "foto", "gamla saker", "minnen"]]];
export const storageBox = text => { if (text.startsWith(" - ")) return {label:"",contents:text.slice(3)}; const m = text.match(/^\s*(\d+(?:\s*\([^)]*\))?)\s*[-–—]\s*([\s\S]*)$/); return m ? {label:m[1], contents:m[2]} : null; };
export function storageTheme(text) {
  const lower=text.toLowerCase();
  if(lower.includes('säsongslåda')) return 'Vinter & säsong';
  let best='Övrigt', count=0;
  for(const [label,words] of storageThemes) {
    const hits=words.reduce((sum,word)=>sum+lower.split(word).length-1,0);
    if(hits>count) {best=label; count=hits;}
  }
  return best;
}
export const sortChoices = [['manual','Manual order'],['newest','Newest first'],['oldest','Oldest first'],['title','Title A–Z']];
export function sortNotes(notes, mode='manual') {
  return [...notes].sort((a,b)=>Number(b.pinned)-Number(a.pinned) || (mode==='title' ? (a.title||a.body||a.items.find(r=>r.text)?.text||'').localeCompare(b.title||b.body||b.items.find(r=>r.text)?.text||'',undefined,{sensitivity:'base'}) : mode==='oldest' ? a.updated-b.updated : mode==='newest' ? b.updated-a.updated : (a.overviewOrder ?? -a.updated)-(b.overviewOrder ?? -b.updated)));
}
