import json,sqlite3,time,uuid,subprocess,pathlib
root=pathlib.Path(__file__).parent
ADB='C:/Users/kallek/AppData/Local/Android/Sdk/platform-tools/adb.exe'
def adb(*a):
 if not (root/'lease-status.txt').read_text().startswith('OWNED '): raise RuntimeError('Native input requires this task active exclusive capture lease')
 avd=subprocess.run([ADB,'-s','emulator-5590','emu','avd','name'],capture_output=True,check=True).stdout.decode()
 if avd.splitlines()[0].strip()!='SirKnoteParity': raise RuntimeError('Serial does not belong to SirKnoteParity')
 return subprocess.run([ADB,'-s','emulator-5590',*a],capture_output=True,check=True).stdout
def shot(name):
 (root/(name+'.png')).write_bytes(adb('exec-out','screencap','-p'))
def dump():
 adb('shell','uiautomator','dump','/sdcard/knote-window.xml')
 raw=adb('shell','cat','/sdcard/knote-window.xml').decode();(root/'window.xml').write_text(raw);print(raw)
if __name__=='__main__':
 import sys
 if sys.argv[1]=='shot':shot(sys.argv[2])
 elif sys.argv[1]=='dump':dump()
 elif sys.argv[1]=='seed':
  adb('shell','am','force-stop','dev.kalle.aichat')
  (root/'notes.db').write_bytes(adb('exec-out','run-as','dev.kalle.aichat','cat','databases/notes.db'))
  db=sqlite3.connect(root/'notes.db')
  now=int(time.time()*1000)
  examples=[('garden',False,'Garden plans','Plant basil by the kitchen window.\nWater seedlings on Saturday.','plain',[],['Idea']),('shopping',True,'Weekend shopping','','shopping',[('Produce',True),('Apples',False),('Carrots',False),('Bread',False)],['Food']),('storage',True,'Workshop boxes','','storage',[('12 - Winter scarves and gloves',False),('3 - Books and notebooks',False),('7 - Paint and tools',False)],['Organisation'])]
  out=[]
  for i,(ident,l,title,body,kind,rows,tags) in enumerate(examples):
   items=[dict(id=str(uuid.uuid4()),text=t,section=sec,checked=False,sectionColor=4287757229 if sec else None,colorBelow=sec) for t,sec in rows]
   n=dict(list=l,title=title,body=body,kind=kind,cards=kind=='storage',items=items,photos=[],tags=tags,rev=0,tagRev=0,updated=now-i*60000,pinned=False,context=False,color=None)
   db.execute('INSERT OR REPLACE INTO note(id,data) VALUES(?,?)',(ident,json.dumps(n)))
   out.append(dict(n,id=ident))
  db.commit();db.close();(root/'native-fixture.json').write_text(json.dumps(out,indent=2))
  adb('push',str(root/'notes.db'),'/data/local/tmp/knote-fixture.db')
  adb('shell','run-as','dev.kalle.aichat','cp','/data/local/tmp/knote-fixture.db','databases/notes.db')
  print('Seeded only task-owned emulator notes database')
