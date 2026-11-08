@echo off
setlocal
chcp 65001 >nul
title 管工考试系统 - 开发服务 8117
cd /d "%~dp0"

if not exist "package.json" goto missing_project
where npm.cmd >nul 2>&1
if errorlevel 1 goto missing_npm

if not exist "node_modules\vite\bin\vite.js" (
  echo [INFO] 正在安装依赖 / Installing dependencies...
  call npm.cmd ci
  if errorlevel 1 goto failed
)

echo [INFO] 启动开发服务 / Starting development server...
echo [INFO] 网页端口 / Web port: 8117
echo [INFO] 本机地址 / Local URL: http://localhost:8117/
echo [INFO] 局域网地址 / LAN URL: http://本机IP:8117/
echo.
call npm.cmd run dev
if errorlevel 1 goto failed
exit /b 0

:missing_project
echo [ERROR] 找不到 package.json，请确认脚本位于 pipe-exam 目录。
goto failed

:missing_npm
echo [ERROR] 未找到 npm.cmd，请安装 Node.js 后重试。
goto failed

:failed
echo.
echo [ERROR] 启动失败，请查看上方信息 / Startup failed. Check the messages above.
pause
exit /b 1
