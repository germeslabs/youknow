@echo off
title Know agents
cd /d "%~dp0"
node agents\app.mjs && exit
pause
