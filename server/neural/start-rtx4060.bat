@echo off
setlocal
cd /d "%~dp0"
set "CONFIG=%~1"
if not defined CONFIG set "CONFIG=config.local.json"
if not exist "%CONFIG%" (
  echo Copy config.example.json to config.local.json and configure a reviewed model and trusted TLS first.
  exit /b 2
)
if defined NEURAL_PYTHON (
  "%NEURAL_PYTHON%" "%~dp0neural_server.py" --config "%CONFIG%"
  exit /b
)
where py >nul 2>nul
if errorlevel 1 (
  echo Python 3.10+ and the Windows Python launcher are required. You can set NEURAL_PYTHON to python.exe.
  exit /b 2
)
py -3 "%~dp0neural_server.py" --config "%CONFIG%"
exit /b
