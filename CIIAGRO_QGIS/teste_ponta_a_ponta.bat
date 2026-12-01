@echo off
setlocal EnableExtensions
chcp 65001 >nul
title Teste de integracao - CIIAGRO_QGIS
call "%~dp0ferramentas\localizar_qgis.bat" || (pause & exit /b 1)
call "%~dp0ferramentas\dependencias.bat" || (pause & exit /b 1)
echo Gerando cenas sinteticas de teste em data\landsat\_teste ...
call "%PYQGIS%" "%~dp0ferramentas\gerar_dados_teste.py"
echo Abrindo o agente em outra janela...
start "Agente CIIAGRO_QGIS" "%~dp0iniciar_agente.bat" --sem-navegador
call "%PYQGIS%" "%~dp0ferramentas\teste_ponta_a_ponta.py" --aguardar 90
echo.
echo Abra http://127.0.0.1:8765/app#clima/qgis para o passo 9 (exibir no mapa).
pause
