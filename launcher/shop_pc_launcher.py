"""Shop-PC.exe - tiny launcher. Double-click: starts Scan Bridge (8765) + BG server (5005/5006)
hidden, and the tools open in the browser. Everything lives in the folder next to this exe."""
import os
import subprocess
import sys
import ctypes

base = os.path.dirname(os.path.abspath(sys.executable if getattr(sys, "frozen", False) else __file__))
bat = os.path.join(base, "scan_bridge.bat")

if not os.path.isfile(bat):
    ctypes.windll.user32.MessageBoxW(0, "scan_bridge.bat not found in:\n" + base, "Shop-PC", 0x10)
    sys.exit(1)

CREATE_NO_WINDOW = 0x08000000
subprocess.Popen(["cmd.exe", "/c", bat], cwd=base, creationflags=CREATE_NO_WINDOW, close_fds=True)
