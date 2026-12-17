@echo off
setlocal
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 or later and try again.
  exit /b 1
)
pushd "%~dp0server" || exit /b 1
if not exist ".env" (
  echo Copy server\.env.example to server\.env and configure your provider first.
  popd
  exit /b 1
)
node --env-file=.env index.mjs
set "server_exit=%errorlevel%"
popd
exit /b %server_exit%
