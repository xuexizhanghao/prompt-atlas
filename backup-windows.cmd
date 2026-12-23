@echo off
setlocal
cd /d "%~dp0"
rem Exports the database volume to backup\atlas-YYYYMMDD-HHMMSS.sqlite using SQLite's online backup (safe while running).
for /f %%T in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmmss"') do set "STAMP=%%T"
if not exist "backup" mkdir "backup" || goto failed
if exist ".env.postgres" goto backup_pg
docker compose -f compose.yaml -f compose.windows.yaml run --rm --no-deps -v "%~dp0backup:/backup" app node --input-type=module -e "import {DatabaseSync} from 'node:sqlite';const db=new DatabaseSync('/app/data/atlas.sqlite',{readOnly:true});db.exec(\"VACUUM INTO '/backup/atlas-%STAMP%.sqlite'\");db.close();"
if errorlevel 1 goto failed
echo Backup written to backup\atlas-%STAMP%.sqlite
if not "%~1"=="--no-pause" pause
exit /b 0
:backup_pg
docker compose --env-file .env --env-file .env.postgres -f compose.yaml -f compose.windows.yaml -f compose.postgres.yaml exec -T postgres pg_dump -U atlas -d atlas -Fc > "backup\atlas-%STAMP%.dump.partial"
if errorlevel 1 goto failed
move /Y "backup\atlas-%STAMP%.dump.partial" "backup\atlas-%STAMP%.dump" >nul || goto failed
echo PostgreSQL backup written to backup\atlas-%STAMP%.dump
if not "%~1"=="--no-pause" pause
exit /b 0
:failed
echo Backup failed. Check the Docker output above.
if not "%~1"=="--no-pause" pause
exit /b 1
