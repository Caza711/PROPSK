@echo off
chcp 65001 >nul
title Iniciar POS Odoo 20 (Arranque Completo)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\launch-all.ps1"
echo.
pause
