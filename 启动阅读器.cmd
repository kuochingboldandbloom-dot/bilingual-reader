@echo off
rem 双击启动双语对照阅读器（开发模式）。关掉应用窗口即退出。
chcp 65001 >nul
cd /d "%~dp0"
call npm run dev
