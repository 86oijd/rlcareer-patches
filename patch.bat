@echo off
setlocal
rem Usage: patch.bat ["install folder"] [--restore]
rem With no folder given it uses the folder saved from last time, then the default install
rem location, then asks. The folder it finds is saved in install-folder.txt for next time.

set "SAVED=%~dp0install-folder.txt"
set "HUB=%~1"
set "MODE=%~2"
if /i "%HUB%"=="--restore" ( set "MODE=--restore" & set "HUB=" )
if not defined HUB if exist "%SAVED%" (set /p HUB=<"%SAVED%")
if defined HUB if not exist "%HUB%\resources\python\python.exe" set "HUB="
if not defined HUB if exist "%LOCALAPPDATA%\Programs\RL Career Hub\RL Career Hub.exe" set "HUB=%LOCALAPPDATA%\Programs\RL Career Hub"
if not defined HUB set /p "HUB=Paste the RL Career Hub install folder (the one with RL Career Hub.exe): "
set "HUB=%HUB:"=%"

if not exist "%HUB%\resources\python\python.exe" (
  echo Could not find RL Career Hub in "%HUB%".
  pause
  exit /b 1
)
> "%SAVED%" echo %HUB%
echo Using RL Career Hub in "%HUB%"

"%HUB%\resources\python\python.exe" -I "%~dp0patcher.py" "%HUB%" %MODE%
pause
