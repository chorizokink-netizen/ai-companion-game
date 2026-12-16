@echo off
setlocal
chcp 65001 >nul
powershell.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0tools\start-call-server.ps1" %*
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" if not defined QUIET_CALL_QA pause
exit /b %RESULT%
