@echo off
REM Starts Server-View.
REM
REM Default: builds the frontend and serves it from the FastAPI backend on
REM http://127.0.0.1:8008 (one process, in this window).
REM   --tray, -t  Same, but run the backend in the system tray.
REM   --dev,  -d  Development mode: backend with --reload on 8008 plus the
REM               Vite dev server (hot reload) on 5178, in two windows.
setlocal
cd /d "%~dp0"

set MODE=serve
if /i "%~1" == "--tray" set MODE=tray
if /i "%~1" == "-t" set MODE=tray
if /i "%~1" == "--dev" set MODE=dev
if /i "%~1" == "-d" set MODE=dev

if "%MODE%" == "dev" goto :dev_mode

REM ---- Build the frontend (serve and tray modes) ----
if not exist "frontend\node_modules" (
    echo Installing frontend dependencies...
    pushd frontend
    call npm install
    if errorlevel 1 ( popd & echo npm install failed. & pause & exit /b 1 )
    popd
)
echo Building frontend...
pushd frontend
call npm run build
if errorlevel 1 ( popd & echo Frontend build failed. & pause & exit /b 1 )
popd

if "%MODE%" == "tray" goto :tray_mode

REM ---- Serve mode: one backend process serves the API and the dashboard ----
echo Starting Server-View on http://127.0.0.1:8008 ...
start "" /b powershell -NoProfile -Command "Start-Sleep -Seconds 3; Start-Process 'http://127.0.0.1:8008'"
cd backend
uv run uvicorn app.main:app --host 127.0.0.1 --port 8008
goto :eof

:tray_mode
echo Starting backend in tray mode on http://127.0.0.1:8008 ...
echo Use the tray icon to open the dashboard. Close the backend window to stop.
start "Server-View Backend (Tray)" cmd /k "cd backend && uv run python -m app --tray"
goto :eof

:dev_mode
echo Starting backend (uvicorn --reload) on http://127.0.0.1:8008 ...
start "Server-View Backend" cmd /k "cd backend && uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8008"

echo Starting frontend (Vite) on http://127.0.0.1:5178 ...
start "Server-View Frontend" cmd /k "cd frontend && npm run dev"

timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:5178"

echo.
echo Server-View (dev) is running in two separate windows.
echo Close those windows (or press Ctrl+C in each) to stop the servers.
