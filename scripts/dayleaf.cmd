@echo off
setlocal
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0..\Dayleaf.exe" "%~dp0dayleaf.cjs" %*
exit /b %errorlevel%
