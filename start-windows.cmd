@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set "DC=docker compose -f compose.yaml -f compose.windows.yaml"
if exist ".env.postgres" set "DC=docker compose --env-file .env --env-file .env.postgres -f compose.yaml -f compose.windows.yaml -f compose.postgres.yaml"

rem ---- 1. Docker checks (each gives its own message) ----
where docker >nul 2>&1 || goto no_docker
docker info >nul 2>&1 || goto no_daemon
docker compose version >nul 2>&1 || goto no_compose

rem ---- 2. Config ----
if not exist ".env" copy ".env.example" ".env" >nul || goto failed
if not exist "data" mkdir "data" || goto failed
set "ATLAS_PORT="
for /f "tokens=2 delims==" %%P in ('findstr /b /c:"ATLAS_PORT=" ".env"') do set "ATLAS_PORT=%%P"
if not defined ATLAS_PORT set "ATLAS_PORT=8765"

rem ---- 3. Port check (skipped when our own container is already running) ----
set "RUNNING="
for /f %%I in ('%DC% ps --status running -q app 2^>nul') do set "RUNNING=%%I"
if defined RUNNING goto port_ok
netstat -ano | findstr /r /c:":%ATLAS_PORT% .*LISTENING" >nul 2>&1
if not errorlevel 1 goto port_busy
:port_ok

rem ---- 4. Build (mirrors configurable via ATLAS_NODE_IMAGE / ATLAS_APT_MIRROR in .env) ----
echo Building image...
%DC% build
if errorlevel 1 goto build_failed

if exist ".env.postgres" goto start_services
rem ---- 5. One-time seed: copy ./data (restored backup) into the named volume when it has no database yet ----
%DC% run --rm --no-deps -v "%~dp0data:/seed:ro" app sh -c "if [ ! -e /app/data/atlas.sqlite ] && [ -e /seed/atlas.sqlite ]; then cp -R /seed/. /app/data/ && rm -f /app/data/*.sqlite-wal /app/data/*.sqlite-shm && echo Seeded volume from data folder; fi"
if errorlevel 1 goto failed

:start_services
rem ---- 6. One-time tidy-up of existing data. A failure here never blocks startup and leaves the data unchanged ----
if not exist ".env.postgres" goto organize_check
%DC% up -d --wait postgres
if errorlevel 1 goto unhealthy
:organize_check
%DC% run --rm app node scripts/organize.mjs --check
set "ORGANIZE=%errorlevel%"
if "%ORGANIZE%"=="0" goto start_app
if not "%ORGANIZE%"=="10" goto organize_failed
echo Organizing existing data (one time only). A backup is written to the backup folder first...
%DC% stop app
call "%~dp0backup-windows.cmd" --no-pause
if errorlevel 1 goto organize_failed
%DC% run --rm app node scripts/organize.mjs --apply --backed-up
if errorlevel 1 goto organize_failed
echo Optional: run organize-ai-windows.cmd to let AI classify what the rules could not.
goto start_app
:organize_failed
echo [Data was not organized] Your data is unchanged. It will be tried again the next time you run this script.
:start_app
rem ---- 7. Start and wait for the health check ----
%DC% up -d --wait
if errorlevel 1 goto unhealthy
echo Prompt Atlas started: http://localhost:%ATLAS_PORT%/
start "" "http://localhost:%ATLAS_PORT%/"
pause
exit /b 0

:no_docker
echo [Docker not found] Install Docker Desktop for Windows, then run this script again.
goto end_fail
:no_daemon
echo [Docker is not running] Start Docker Desktop, wait until it says "Engine running", and use Linux containers mode (WSL 2).
goto end_fail
:no_compose
echo [Docker Compose v2 missing] Update Docker Desktop to a current version.
goto end_fail
:port_busy
echo [Port %ATLAS_PORT% is already in use] Another program is listening on it.
echo Change ATLAS_PORT in the .env file (for example 8766) and run this script again.
echo Find the program with:  netstat -ano ^| findstr :%ATLAS_PORT%
goto end_fail
:build_failed
echo.
echo [Image build failed] Most often a network problem reaching Docker Hub or deb.debian.org.
echo Set mirrors in the .env file, then run this script again, for example:
echo   ATLAS_NODE_IMAGE=docker.m.daocloud.io/library/node:24-bookworm-slim
echo   ATLAS_APT_MIRROR=mirrors.aliyun.com
echo Or configure a registry mirror / proxy in Docker Desktop settings.
goto end_fail
:unhealthy
echo.
echo [Container did not become healthy] Container status and the last log lines:
%DC% ps -a
%DC% logs --tail 30 app
echo.
echo Common causes: wrong or corrupt data\atlas.sqlite, or a bad value in .env.
goto end_fail
:failed
echo Deployment failed. Check the Docker output above.
:end_fail
pause
exit /b 1
