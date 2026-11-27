@echo off
chcp 65001 >nul
title Bito.uz Telegram Bot

:: Python PATH ni qo'shish
for /f "tokens=*" %%i in ('python -c "import sys; print(sys.executable)" 2^>nul') do set PYTHON=%%i

if "%PYTHON%"=="" (
    :: PATH ni yangilash
    set "PATH=%PATH%;%LOCALAPPDATA%\Programs\Python\Python312;%LOCALAPPDATA%\Programs\Python\Python312\Scripts"
)

echo ============================================
echo   BITO.UZ TAMINOT BOTI ISHGA TUSHMOQDA
echo ============================================
echo.
echo Bot ishlayapti... To'xtatish: Ctrl+C
echo.

cd /d "%~dp0"
python bot.py

pause
