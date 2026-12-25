@echo off
setlocal
cd /d "%~dp0"
node scripts/manage.mjs setup
exit /b %ERRORLEVEL%
