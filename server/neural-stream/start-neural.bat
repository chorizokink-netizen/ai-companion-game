@echo off
setlocal
cd /d "%~dp0"
set "NEURAL_ADAPTER=ampixa_adapter:create"
set "AMPIXA_TH_WEIGHTS=%~dp0models\ampixa"
set "PYTHONUTF8=1"
set "NEURAL_PIPER_MODEL=%~dp0models\piper\uk_UA-ukrainian_tts-medium-q8.onnx"
set "NEURAL_PIPER_CONFIG=%~dp0models\piper\uk_UA-ukrainian_tts-medium.onnx.json"
set "NEURAL_TEST_TONE="
if not exist ".local\python\python.exe" (
  echo Run install-neural.bat first.
  exit /b 1
)
if /i "%~1"=="--benchmark" (
  ".local\python\python.exe" -u benchmark_ampixa.py %2 %3 %4 %5 %6 %7 %8 %9
  exit /b
)
".local\python\python.exe" -u launch.py %*
exit /b
