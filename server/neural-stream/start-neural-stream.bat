@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
if exist ".venv\Scripts\python.exe" goto ready
where py >nul 2>nul
if errorlevel 1 goto python_missing
py -3.12 -c "import sys" >nul 2>nul
if errorlevel 1 goto python_missing
py -3.12 -m venv .venv || goto failed

:ready
.venv\Scripts\python.exe -m pip install --disable-pip-version-check -r requirements.txt || goto failed
.venv\Scripts\python.exe launch.py %*
if errorlevel 1 goto failed
exit /b 0

:python_missing
echo Install official Python 3.12 64-bit including the py launcher, then open this file again.
:failed
echo Neural stream did not start; see the error above.
pause
exit /b 1
