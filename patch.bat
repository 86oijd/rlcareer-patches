@echo off
setlocal
rem Usage: patch.bat ["install folder"] [--restore]
rem With no folder given it checks the default install location, then asks.

set "HUB=%~1"
set "MODE=%~2"
if /i "%HUB%"=="--restore" ( set "MODE=--restore" & set "HUB=" )
if not defined HUB if exist "%LOCALAPPDATA%\Programs\RL Career Hub\RL Career Hub.exe" set "HUB=%LOCALAPPDATA%\Programs\RL Career Hub"
if not defined HUB set /p "HUB=Paste the RL Career Hub install folder (the one with RL Career Hub.exe): "
set "HUB=%HUB:"=%"

if not exist "%HUB%\resources\python\python.exe" (
  echo Could not find RL Career Hub in "%HUB%".
  pause
  exit /b 1
)

"%HUB%\resources\python\python.exe" -I "%~dp0patcher.py" "%HUB%" %MODE%
pause
