@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set "DC=docker compose -f compose.yaml -f compose.windows.yaml"
if exist ".env.postgres" set "DC=docker compose --env-file .env --env-file .env.postgres -f compose.yaml -f compose.windows.yaml -f compose.postgres.yaml"
rem Lets the configured AI service classify fragments the rules could not. Shows the amount first and asks before sending anything.
%DC% run --rm app node scripts/organize.mjs --ai
if errorlevel 1 goto failed
echo.
echo Fragment text will be sent to the AI service configured in .env and will use your quota.
set "ANSWER="
set /p "ANSWER=Type Y to continue: "
if /i not "%ANSWER%"=="Y" goto cancelled
call "%~dp0backup-windows.cmd" --no-pause
if errorlevel 1 goto failed
%DC% run --rm app node scripts/organize.mjs --ai --apply --backed-up
if errorlevel 1 goto failed
echo Done. Refresh the browser page.
pause
exit /b 0
:cancelled
echo Cancelled. Nothing was sent or changed.
pause
exit /b 0
:failed
echo Not finished. See the message above. Running this script again continues with what is left.
pause
exit /b 1
