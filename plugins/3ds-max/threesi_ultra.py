"""3SI switch for the user's installed Max Ultra MCP. Idle = one passive Windows event."""
import ctypes
from ctypes import wintypes
import importlib
import os
import mmap
import socket
import struct
from pathlib import Path
import sys
import types

from pymxs import runtime as rt
try:
    from shiboken6 import VoidPtr
    from PySide6 import QtCore, QtWidgets
except ImportError:
    from shiboken2 import VoidPtr
    from PySide2 import QtCore, QtWidgets


ROOT = Path(str(rt.getDir(rt.Name("temp")))) / "c6977570-25a6-41b0-b9bb-b3be8101123c"
KEY = "_three_si_ultra_switch"
kernel = ctypes.WinDLL("kernel32", use_last_error=True)
kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
kernel.OpenProcess.restype = wintypes.HANDLE
kernel.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
kernel.CloseHandle.argtypes = [wintypes.HANDLE]


def owns_port(pid, port):
    # Check once on activation. A window message alone cannot redirect Max
    # to a different application or to a non-loopback listener.
    table = ctypes.WinDLL("iphlpapi").GetExtendedTcpTable
    size = wintypes.DWORD()
    if table(None, ctypes.byref(size), False, socket.AF_INET, 3, 0) != 122:
        return False
    buf = ctypes.create_string_buffer(size.value + 4096)
    size.value = len(buf)
    if table(buf, ctypes.byref(size), False, socket.AF_INET, 3, 0):
        return False
    for i in range(struct.unpack_from("<I", buf)[0]):
        _, addr, local, _, _, owner = struct.unpack_from("<I4sIIII", buf, 4 + 24 * i)
        if owner == pid and addr == socket.inet_aton("127.0.0.1") and socket.ntohs(local & 65535) == port:
            return True
    return False


def open_owner(pid, port):
    # Retain a handle to this one child. A recycled PID must never revive a session.
    handle = kernel.OpenProcess(0x00101000, False, pid)
    if not handle:
        return None
    size = wintypes.DWORD(32768)
    buf = ctypes.create_unicode_buffer(size.value)
    if (kernel.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size))
            and Path(buf.value) == ROOT / "runtime/win-x64/node.exe" and owns_port(pid, port)):
        return handle
    kernel.CloseHandle(handle)
    return None


def create_client(port):
    # Import only the copy in this Max profile. Leave the vendor's global startup
    # preferences, other Max instances and separately launched servers alone.
    package = ROOT / "python"
    sys.path.insert(0, str(package))
    try:
        mod = importlib.import_module("max_ultra.client")
        if Path(mod.__file__).resolve().parent != (package / "max_ultra").resolve():
            raise RuntimeError("Another Max Ultra installation is loaded")
    finally:
        sys.path.remove(str(package))

    class ManagedClient(mod.Client):
        def start_transport(self, restart=False, allow_launch=True):
            self.port = port
            # A lost desktop session must never spawn a replacement daemon.
            super().start_transport(restart=False, allow_launch=False)

        def close(self, reload=False):
            # Let the parent that actually owns the server terminate it.
            super().close(reload=True)

    anchor = sys.modules.setdefault("_max_ultra_session", types.ModuleType("_max_ultra_session"))
    anchor.launch_count = getattr(anchor, "launch_count", 0) + 1
    client = ManagedClient(ROOT, anchor.launch_count, restart=False)
    client.automatic_update_suppressed = True
    anchor.client = client
    return client


class Switch(QtCore.QObject):
    def __init__(self):
        super().__init__()
        self.owner = self.client = self.watch = None
        self.pid = self.port = 0
        name = "Local\\3SI.Ultra.1." + str(os.getpid())
        self.data = mmap.mmap(-1, 16, tagname=name + ".data")
        kernel.CreateEventW.argtypes = [ctypes.c_void_p, wintypes.BOOL, wintypes.BOOL, wintypes.LPCWSTR]
        kernel.CreateEventW.restype = wintypes.HANDLE
        self.event = kernel.CreateEventW(None, False, False, name)
        if not self.event:
            raise ctypes.WinError()
        try:
            self.notifier = QtCore.QWinEventNotifier(VoidPtr(self.event), self)
        except (TypeError, ValueError):
            self.notifier = QtCore.QWinEventNotifier(self.event, self)
        self.notifier.activated.connect(self.activate)
        QtWidgets.QApplication.instance().aboutToQuit.connect(self.dispose)

    def dispose(self):
        self.notifier.setEnabled(False)
        kernel.CloseHandle(self.event)
        self.data.close()
        self.stop()

    @QtCore.Slot()
    def activate(self):
        pid, port, seq = struct.unpack_from("<III", self.data)
        try:
            answer = self.command(pid, port)
        except Exception as error:
            print("3SI Max Ultra switch:", error)
            self.stop()
            answer = 5
        if seq == struct.unpack_from("<I", self.data, 8)[0]:
            struct.pack_into("<I", self.data, 12, answer)

    def command(self, pid, port):
        if port == 0:
            if self.pid and self.pid != pid:
                return 3
            if self.client and self.client.in_tick:
                return 6
            self.stop()
            return 1
        if self.owner:
            return 1 if self.pid == pid and self.port == port else 3
        if not (1024 <= port <= 65535 and pid > 0):
            return 5
        anchor = sys.modules.get("_max_ultra_session")
        old = getattr(anchor, "client", None)
        if getattr(anchor, "loading", False) or (old and not old.disposed):
            return 3
        if not (ROOT / ".installation-complete.json").is_file():
            return 2
        self.owner = open_owner(pid, port)
        if not self.owner:
            return 4
        self.pid, self.port = pid, port
        self.client = create_client(port)
        self.watch = QtCore.QTimer(self)
        self.watch.timeout.connect(self.check)
        self.watch.start(400)
        return 1

    def check(self):
        if self.client and not self.client.in_tick:
            if (self.client.disposed or kernel.WaitForSingleObject(self.owner, 0) != 258
                    or not self.client.transport.thread.is_alive() and not self.client.reconnect_pending):
                self.stop()

    def stop(self):
        if self.watch:
            self.watch.stop()
            self.watch.deleteLater()
            self.watch = None
        try:
            if self.client and not self.client.disposed:
                self.client.close()
        finally:
            self.client = None
            if self.owner:
                kernel.CloseHandle(self.owner)
                self.owner = None
            self.pid = self.port = 0


if KEY not in sys.modules:
    state = types.ModuleType(KEY)
    state.switch = Switch()
    sys.modules[KEY] = state
