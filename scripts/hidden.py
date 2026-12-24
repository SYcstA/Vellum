"""Start a program on its own invisible Windows desktop: no window on the user's screen, no focus stolen.
from hidden import start;  p = start(r"path\\app.exe", ["--arg"], env)  ->  p.pid, p.poll(), p.wait(s), p.kill()
Enumerate its windows with windows(): the normal EnumWindows only sees the user's desktop."""
import ctypes, ctypes.wintypes as w, subprocess
k=ctypes.WinDLL("kernel32",use_last_error=True); u=ctypes.WinDLL("user32",use_last_error=True)
class SI(ctypes.Structure): _fields_=[("cb",w.DWORD),("r",w.LPWSTR),("desk",w.LPWSTR),("title",w.LPWSTR)]+[(f"d{i}",w.DWORD) for i in range(8)]+[("sw",w.WORD),("cb2",w.WORD),("r2",ctypes.c_void_p)]+[(f"h{i}",w.HANDLE) for i in range(3)]
class PI(ctypes.Structure): _fields_=[("p",w.HANDLE),("t",w.HANDLE),("pid",w.DWORD),("tid",w.DWORD)]
u.CreateDesktopW.restype=w.HANDLE; u.CreateDesktopW.argtypes=[w.LPCWSTR,w.LPCWSTR,ctypes.c_void_p,w.DWORD,w.DWORD,ctypes.c_void_p]
k.CreateProcessW.argtypes=[w.LPCWSTR,w.LPWSTR,ctypes.c_void_p,ctypes.c_void_p,w.BOOL,w.DWORD,ctypes.c_void_p,w.LPCWSTR,ctypes.POINTER(SI),ctypes.POINTER(PI)]
NAME="VellumTests"; DESK=u.CreateDesktopW(NAME,None,None,0,0x10000000,None)
if not DESK: raise ctypes.WinError(ctypes.get_last_error())
class P:
    def __init__(s,pi): s.h=pi.p; s.pid=pi.pid
    def poll(s): c=w.DWORD(); k.GetExitCodeProcess(s.h,ctypes.byref(c)); return None if c.value==259 else c.value
    def wait(s,sec=60): return k.WaitForSingleObject(s.h,int(sec*1000))==0
    def kill(s): subprocess.run(["taskkill","/PID",str(s.pid),"/T","/F"],capture_output=True)
def start(exe,args=(),env=None):
    si=SI(); si.cb=ctypes.sizeof(SI); si.desk=NAME; pi=PI(); e=None
    if env: e=ctypes.create_unicode_buffer("\0".join(f"{a}={b}" for a,b in sorted(env.items(),key=lambda x:x[0].upper()))+"\0\0")
    if not k.CreateProcessW(None,ctypes.create_unicode_buffer(subprocess.list2cmdline([exe,*args])),None,None,False,0x400,e,None,ctypes.byref(si),ctypes.byref(pi)): raise ctypes.WinError(ctypes.get_last_error())
    return P(pi)
def windows():
    out=[]
    @ctypes.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
    def f(h,_):
        t=ctypes.create_unicode_buffer(200); u.GetWindowTextW(h,t,200); r=w.RECT(); u.GetWindowRect(h,ctypes.byref(r)); d=w.DWORD(); u.GetWindowThreadProcessId(h,ctypes.byref(d))
        if u.IsWindowVisible(h): out.append(dict(h=h,pid=d.value,title=t.value,rect=(r.left,r.top,r.right,r.bottom),topmost=bool(u.GetWindowLongW(h,-20)&8)))
        return True
    u.EnumDesktopWindows(w.HANDLE(DESK),f,0); return out
