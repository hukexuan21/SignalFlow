@echo off
setlocal
cd /d "%~dp0"
title SignalFlow - Local Reader
if exist ".venv\Scripts\python.exe" goto deps
py -3.14 -m venv .venv
if errorlevel 1 python -m venv .venv
if errorlevel 1 goto failed
:deps
.venv\Scripts\python.exe -c "import backend.app" >nul 2>nul
if errorlevel 1 .venv\Scripts\python.exe -m pip install -r requirements.lock --index-url https://pypi.org/simple
if errorlevel 1 goto failed
.venv\Scripts\python.exe -B scripts\launch.py --check-assets >nul 2>nul
if not errorlevel 1 goto run
pushd frontend
if exist "node_modules\.bin\vite.cmd" goto build
call npm.cmd install --registry=https://registry.npmjs.org --no-audit --no-fund
if errorlevel 1 goto failed
:build
call npm.cmd run build
if errorlevel 1 goto failed
popd
:run
.venv\Scripts\python.exe -B -X utf8 scripts\launch.py --background
if errorlevel 1 goto failed
exit /b 0
:failed
echo Startup failed. Check the most recent data\server-local-*.log and port 8765.
echo Your local database has not been reset. Do not delete the data folder.
pause
exit /b 1
