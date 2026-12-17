@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 2
if /I "%~1"=="--help" goto usage
if /I "%~1"=="--plan" goto plan
if /I "%~1"=="--setup" goto setup
if /I "%~1"=="--verify-files" goto verify
if /I "%~1"=="--build-web" goto buildweb
if /I "%~1"=="--check" goto check

set "CONFIG=%~1"
if not defined CONFIG set "CONFIG=config.local.json"
call :config_exists
if errorlevel 1 exit /b 2
call :python "%~dp0neural_server.py" --config "%CONFIG%" --check-config
if errorlevel 1 exit /b 2
call :python "%~dp0neural_server.py" --config "%CONFIG%"
exit /b %errorlevel%

:plan
call :python "%~dp0setup_rtx4060.py" --plan
exit /b %errorlevel%

:setup
call :python "%~dp0setup_rtx4060.py" --install
exit /b %errorlevel%

:verify
call :python "%~dp0setup_rtx4060.py" --check
exit /b %errorlevel%

:check
set "CONFIG=%~2"
if not defined CONFIG set "CONFIG=config.local.json"
call :config_exists
if errorlevel 1 exit /b 2
call :python "%~dp0neural_server.py" --config "%CONFIG%" --check-config
exit /b %errorlevel%

:buildweb
pushd "%~dp0..\.." || exit /b 2
where npm >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 and open a new terminal first.
  popd
  exit /b 2
)
call npm ci
if errorlevel 1 (
  popd
  exit /b 2
)
call npm run build
set "RESULT=%errorlevel%"
popd
exit /b %RESULT%

:config_exists
if exist "%CONFIG%" exit /b 0
echo Copy config.example.json to config.local.json and configure a reviewed model and trusted TLS first.
exit /b 2

:python
if defined NEURAL_PYTHON goto custom_python
where py >nul 2>nul
if errorlevel 1 goto python_missing
py -3 %*
exit /b %errorlevel%

:custom_python
"%NEURAL_PYTHON%" %*
exit /b %errorlevel%

:python_missing
echo Install Python 3.10+ and its launcher or set NEURAL_PYTHON to the full python.exe path.
exit /b 2

:usage
echo start-rtx4060.bat --plan           Show exact pinned downloads; no network.
echo start-rtx4060.bat --setup          Explicitly download and verify portable CLI, DLLs and weights.
echo start-rtx4060.bat --verify-files   Check the installed files; no GPU or network.
echo start-rtx4060.bat --build-web      Explicitly install branch npm dependencies and build the preview.
echo start-rtx4060.bat --check [config] Check local config and FFmpeg.
echo start-rtx4060.bat [config]         Check and launch the private host; no installation.
exit /b 0
