@echo off
setlocal EnableExtensions
rem Launch DeepSeek Harness without inheriting Clash / system proxy variables.
rem The in-app "Network Proxy" setting can enable a proxy later at runtime.

set "HTTP_PROXY="
set "HTTPS_PROXY="
set "ALL_PROXY="
set "NO_PROXY="
set "http_proxy="
set "https_proxy="
set "all_proxy="
set "no_proxy="
set "NODE_USE_ENV_PROXY="
set "ELECTRON_RUN_AS_NODE="

set "DSH_EXE=%LOCALAPPDATA%\Programs\DeepSeek Harness\DeepSeek Harness.exe"
if not exist "%DSH_EXE%" (
  echo DeepSeek Harness not found at:
  echo   %DSH_EXE%
  echo Set DSH_EXE to its full path and try again.
  pause
  exit /b 1
)

start "" "%DSH_EXE%"
endlocal
