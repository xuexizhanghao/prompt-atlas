@echo off
setlocal
cd /d "%~dp0"
set "DC=docker compose -f compose.yaml -f compose.windows.yaml"
if exist ".env.postgres" set "DC=docker compose --env-file .env --env-file .env.postgres -f compose.yaml -f compose.windows.yaml -f compose.postgres.yaml"
%DC% down
if errorlevel 1 exit /b 1
echo Stopped. Docker data volumes are preserved (run backup-windows.cmd to export it).
pause
