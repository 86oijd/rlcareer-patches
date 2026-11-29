@echo off
setlocal
rem LAN co-op test menu. Only the HOST runs this.

set "HUB=%~1"
rem same saved folder as patch.bat
if not defined HUB if exist "%~dp0..\install-folder.txt" (set /p HUB=<"%~dp0..\install-folder.txt")
if defined HUB if not exist "%HUB%\resources\python\python.exe" set "HUB="
if not defined HUB if exist "%LOCALAPPDATA%\Programs\RL Career Hub\RL Career Hub.exe" set "HUB=%LOCALAPPDATA%\Programs\RL Career Hub"
if not defined HUB set /p "HUB=Paste the RL Career Hub install folder (the one with RL Career Hub.exe): "
set "HUB=%HUB:"=%"
set "PY=%HUB%\resources\python\python.exe"
if not exist "%PY%" (
  echo Could not find RL Career Hub in "%HUB%".
  pause
  exit /b 1
)

:menu
echo.
echo  1. Launch Rocket League in RLBot mode (then: main menu - Create LAN Match)
echo  2. Spawn career bots - variant A (bots only)
echo  3. Spawn career bots - variant B (humans listed too)
echo  4. Show who RLBot sees in the match
echo  5. Quit
set "C="
set /p "C=Choose: "
if "%C%"=="1" "%PY%" -I "%~dp0lan_spawn_test.py" "%HUB%" launch
if "%C%"=="2" call :spawn
if "%C%"=="3" call :spawn --list-humans
if "%C%"=="4" "%PY%" -I "%~dp0lan_spawn_test.py" "%HUB%" status
if "%C%"=="5" exit /b 0
goto menu

:spawn
set "N="
set /p "N=How many humans are on BLUE in the LAN match (1-3)? "
"%PY%" -I "%~dp0lan_spawn_test.py" "%HUB%" spawn --humans %N% %1
exit /b 0
