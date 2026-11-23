@echo off
setlocal
set "APP_DIR=%~dp0"
set "RABBIT_HOME=%APPDATA%\RabbitRobot"
if not exist "%RABBIT_HOME%" mkdir "%RABBIT_HOME%"
if not exist "%RABBIT_HOME%\plugins" mkdir "%RABBIT_HOME%\plugins"
set "RABBIT_DATA_DIR=%RABBIT_HOME%\data"
set "NEW_BOT_CONFIG=%RABBIT_HOME%\config.local.yaml"
set "RABBIT_OPEN_BROWSER=1"
cd /d "%RABBIT_HOME%"
"%APP_DIR%node.exe" "%APP_DIR%server\dist\index.js"
