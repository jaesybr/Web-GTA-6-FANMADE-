@echo off
setlocal
title Breakwater - Sunport
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20.19 or newer is not installed.
  echo Get it from https://nodejs.org/ then run this file again.
  pause
  exit /b 1
)

if not exist "node_modules\vite\bin\vite.js" (
  echo First run: installing dependencies, this takes a minute...
  call npm ci
  if errorlevel 1 (
    echo Install failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

echo Starting the game at http://127.0.0.1:3000/
echo Leave this window open while you play. Close it, or press Ctrl+C, to stop.
call npm run dev
pause
