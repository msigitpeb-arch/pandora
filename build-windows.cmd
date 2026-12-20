@echo off
rem Double-click to build the Pandora installer (.exe) on Windows.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-windows.ps1
set status=%errorlevel%
if %status%==0 explorer dist\windows
pause
exit /b %status%
