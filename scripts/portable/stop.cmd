@echo off
setlocal
set "RABBIT_HOME=%APPDATA%\RabbitRobot"
set "PIDFILE=%RABBIT_HOME%\data\rabbit.pid"
if not exist "%PIDFILE%" (
  echo Rabbit Robot is not running.
  ping -n 3 127.0.0.1 >nul
  exit /b 0
)
set /p PID=<"%PIDFILE%"
taskkill /PID %PID% /F >nul 2>&1
del "%PIDFILE%" >nul 2>&1
echo Rabbit Robot stopped.
ping -n 3 127.0.0.1 >nul
