@echo off
setlocal EnableExtensions
chcp 65001 >nul
title Diagnostico QGIS - CIIAGRO
call "%~dp0ferramentas\localizar_qgis.bat" || (pause & exit /b 1)
call "%~dp0ferramentas\dependencias.bat" || (pause & exit /b 1)
call "%PYQGIS%" "%~dp0agente\main.py" --diagnostico
echo.
echo Relatorio salvo em processing\logs\diagnostico_qgis.json
pause
