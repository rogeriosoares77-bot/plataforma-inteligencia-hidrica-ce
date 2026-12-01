@echo off
setlocal EnableExtensions
chcp 65001 >nul
title Agente CIIAGRO_QGIS
call "%~dp0ferramentas\localizar_qgis.bat" || (pause & exit /b 1)
call "%~dp0ferramentas\dependencias.bat" || (pause & exit /b 1)
echo Iniciando o agente local (feche esta janela para encerrar)...
call "%PYQGIS%" "%~dp0agente\main.py" %*
pause
