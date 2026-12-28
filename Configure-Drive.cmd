@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Run Start-SignalFlow.cmd first.
) else (
  .venv\Scripts\python.exe -X utf8 scripts\drive_config.py
)
pause
