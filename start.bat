@echo off
setlocal
cd /d "%~dp0"
node scripts/manage.mjs start
exit /b %ERRORLEVEL%
