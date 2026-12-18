@echo off
setlocal
cd /d "%~dp0"
title Tuntun V4 - three windows - keep this window open
where py.exe >nul 2>nul
if errorlevel 1 goto python
py -3 -B -X utf8 server.py --windows
goto done
:python
python -B -X utf8 server.py --windows
:done
if errorlevel 1 pause
endlocal
