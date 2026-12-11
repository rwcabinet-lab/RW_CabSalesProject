@echo off
chcp 65001 >nul
title 一鍵選檔還原資料庫
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0restore-supabase.ps1" -PickFile
echo.
pause
