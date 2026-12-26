@echo off
title Telegram Smart Broadcaster
cd /d "%~dp0"

where python >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Python is not installed or not in PATH.
    echo Please install Python 3.8+ from https://www.python.org/downloads/
    pause
    exit /b 1
)

echo Starting Telegram Smart Broadcaster on http://127.0.0.1:8080 ...
start "" http://127.0.0.1:80python server.py80
python server.py
pause
