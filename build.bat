@echo off
setlocal EnableDelayedExpansion
echo === Building BEVERAGE (BEyond VERA Gaming Experience) ===

set "MOS_CC=..\llvm-mos-sdk\install\bin\mos-apple2e-clang.bat"
if not exist "%MOS_CC%" (
    echo [ERROR] Missing compiler: %MOS_CC%
    echo         Please install llvm-mos-sdk at ..\llvm-mos-sdk\
    exit /b 1
)

set "CADIUS_BIN=%CADIUS%"
if not defined CADIUS_BIN set "CADIUS_BIN=..\cadius.exe"
if not exist "%CADIUS_BIN%" (
    echo [ERROR] Missing disk tool: %CADIUS_BIN%
    echo         Place cadius.exe at ..\cadius.exe or set the CADIUS env var.
    exit /b 1
)

set "MISSING_REPOS="
call :check_repo Time-Pilot        https://github.com/anomixer/Time-Pilot.git
call :check_repo x16-hero-vera     https://github.com/anomixer/x16-hero-vera.git
call :check_repo alter-ego         https://github.com/anomixer/alter-ego.git
call :check_repo freegemas         https://github.com/anomixer/freegemas.git
call :check_repo cx16-othello-vera https://github.com/anomixer/cx16-othello-vera.git
call :check_repo veramusic         https://github.com/anomixer/veramusic.git
call :check_repo veratest          https://github.com/anomixer/veratest.git
call :check_repo a2d-vera          https://github.com/anomixer/a2d-vera.git
call :check_repo verasdtool        https://github.com/anomixer/verasdtool.git

if defined MISSING_REPOS (
    echo.
    echo [WARN] Missing sibling repos under ..\:
    for %%R in (%MISSING_REPOS%) do echo        - ..\%%R
    choice /C YN /N /M "Clone missing repos now? [Y/N] "
    if errorlevel 2 (
        echo Skipping git clone. Missing sources will be skipped by build_hdv.mjs.
    ) else (
        for %%R in (%MISSING_REPOS%) do call :clone_repo %%R
    )
    echo.
)

node tools\build_assets.mjs || exit /b 1
node tools\build_music.mjs || exit /b 1
python tools\build_park.py || exit /b 1
python tools\build_about.py || exit /b 1
call "%MOS_CC%" -Os -Wall -T src\link2000.ld src\main.c src\mli.s src\rle.s src\mouse.S -o build\BEVERAGE.SYSTEM || exit /b 1
node tools\build_hdv.mjs || exit /b 1
echo === Build Complete: BEVERAGE.hdv ===
exit /b 0

:check_repo
if not exist "..\%~1" (
    set "MISSING_REPOS=!MISSING_REPOS! %~1"
    set "URL_%~1=%~2"
)
exit /b 0

:clone_repo
set "REPO=%~1"
set "URL=!URL_%REPO%!"
echo Cloning %URL% into ..\%REPO% ...
git clone "%URL%" "..\%REPO%"
if errorlevel 1 echo [WARN] Failed to clone %REPO%
exit /b 0
