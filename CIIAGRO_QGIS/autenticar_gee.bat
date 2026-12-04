@echo off
setlocal EnableExtensions
chcp 65001 >nul
title Autenticar Google Earth Engine (uma vez)
call "%~dp0ferramentas\localizar_qgis.bat" || (pause & exit /b 1)
call "%~dp0ferramentas\dependencias.bat" || (pause & exit /b 1)
echo.
echo Abrira o navegador para voce entrar na conta Google com acesso ao Earth Engine.
echo A credencial fica no seu perfil do Windows (%%USERPROFILE%%\.config\earthengine); o agente nunca ve a senha.
echo.
call "%PYQGIS%" -c "import sys; sys.path.insert(0, r'%~dp0agente\_libs'); import ee; ee.Authenticate(auth_mode='localhost'); print('Autenticado.')"
echo.
echo Depois, informe o projeto Google Cloud registrado no Earth Engine em config\agente.json:
echo   "gee": { "projeto": "SEU-PROJETO" }
echo e reinicie o agente (iniciar_agente.bat).
pause
