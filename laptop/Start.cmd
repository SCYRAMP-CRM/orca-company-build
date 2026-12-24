@echo off
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0Start.ps1" %*
exit /b %ERRORLEVEL%
