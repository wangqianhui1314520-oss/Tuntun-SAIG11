"""Optional local presentation layout. Only run when --open or --windows is requested."""
import os
from pathlib import Path
import subprocess
import sys
import webbrowser

ROLES = ("customer", "rider", "admin")


def installed_browser():
    if sys.platform == "win32":
        for relative in ("Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe"):
            for key in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
                folder = os.environ.get(key)
                if folder and (Path(folder) / relative).is_file():
                    return Path(folder) / relative
    return None


def work_area():
    # SPI_GETWORKAREA: primary display minus the taskbar, in logical pixels.
    import ctypes
    from ctypes import wintypes
    area = wintypes.RECT()
    if not ctypes.windll.user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(area), 0):
        raise OSError("No desktop work area")
    return area.left, area.top, area.right, area.bottom


def rectangles(area):
    left, top, right, bottom = area
    cuts = [left + (right-left)*i // len(ROLES) for i in range(len(ROLES)+1)]
    return [(x, top, end-x, bottom-top) for x, end in zip(cuts, cuts[1:])]


def open_app(exe, role, url, rect):
    # Distinct demo-only profiles let Chromium honor a different position per window.
    # Never touch the user's existing Chrome/Edge profiles or close their windows.
    profile = Path(os.environ["LOCALAPPDATA"]) / "TuntunA2ADemo" / exe.stem / role
    profile.mkdir(parents=True, exist_ok=True)
    x, y, width, height = rect
    subprocess.Popen([
        str(exe), "--user-data-dir=" + str(profile), "--no-first-run",
        "--no-default-browser-check", "--disable-background-mode",
        f"--window-position={x},{y}", f"--window-size={width},{height}", "--app=" + url,
    ], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def display(base, windows=False):
    if not windows:
        webbrowser.open(base)
        return
    browser = installed_browser()
    if browser:
        try:
            rects = rectangles(work_area())
        except (OSError, AttributeError):
            browser = None
    for i, role in enumerate(ROLES):
        url = base + role
        print(role + ": " + url, flush=True)
        if browser:
            try:
                open_app(browser, role, url, rects[i])
                continue
            except (OSError, KeyError):
                pass
        webbrowser.open_new_tab(url)
