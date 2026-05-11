@echo off
chcp 65001 >nul
title 划词翻译
cd /d "%~dp0"
echo.
echo   ╔══════════════════════════════════╗
echo   ║       划 词 翻 译  EN → 中       ║
echo   ╚══════════════════════════════════╝
echo.
echo   用法: 按住 Alt → 鼠标选中英文 → 松开 Alt
echo   翻译结果会跟随鼠标弹出，5 秒自动消失
echo.
echo   按 Ctrl+C 停止
echo.
start "翻译服务" /min node translator.js
