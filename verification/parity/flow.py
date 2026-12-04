import sys,time
from native import adb,shot
args=iter(sys.argv[1:])
for cmd in args:
 if cmd=='tap':adb('shell','input','tap',next(args),next(args));time.sleep(1.6)
 elif cmd=='key':adb('shell','input','keyevent',next(args));time.sleep(.6)
 elif cmd=='back':adb('shell','input','keyevent','4');time.sleep(1.2)
 elif cmd=='text':adb('shell','input','text',next(args));time.sleep(.6)
 elif cmd=='shot':shot(next(args))
 elif cmd=='hold':
  x,y=next(args),next(args);adb('shell','input','swipe',x,y,x,y,'700');time.sleep(1.5)

