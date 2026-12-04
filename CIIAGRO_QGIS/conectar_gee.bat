@echo off
setlocal EnableExtensions
chcp 65001 >nul
title Conectar ao Google Earth Engine e iniciar o agente
rem Uso: conectar_gee.bat [projeto]   (padrao: ee-rogeriosoares77)
set "CIIAGRO_GEE_PROJETO=%~1"
if "%CIIAGRO_GEE_PROJETO%"=="" set "CIIAGRO_GEE_PROJETO=ee-rogeriosoares77"
if not exist "%~dp0processing\logs" mkdir "%~dp0processing\logs"
echo %date% %time% inicio projeto=%CIIAGRO_GEE_PROJETO%> "%~dp0processing\logs\conectar_gee.log"
call "%~dp0ferramentas\localizar_qgis.bat" || (echo ERRO localizar_qgis>> "%~dp0processing\logs\conectar_gee.log" & pause & exit /b 1)
echo PYQGIS=%PYQGIS%>> "%~dp0processing\logs\conectar_gee.log"
call "%~dp0ferramentas\dependencias.bat" || (echo ERRO dependencias - ver pip.log>> "%~dp0processing\logs\conectar_gee.log" & pause & exit /b 1)
echo dependencias ok>> "%~dp0processing\logs\conectar_gee.log"
if exist "%USERPROFILE%\.config\earthengine\credentials" goto iniciar
echo.
echo [1/2] O navegador padrao vai abrir a pagina do Google.
echo       Escolha a conta com acesso ao projeto %CIIAGRO_GEE_PROJETO% e clique em Permitir.
echo       A credencial fica no seu perfil do Windows; o agente nunca ve a senha.
echo.
call "%PYQGIS%" -c "import sys; sys.path.insert(0, r'%~dp0agente\_libs'); import ee; ee.Authenticate(auth_mode='localhost'); print('Autenticado.')"
if errorlevel 1 (
  echo ERRO na autenticacao. Rode este arquivo de novo.
  echo ERRO autenticacao>> "%~dp0processing\logs\conectar_gee.log"
  pause & exit /b 1
)
:iniciar
echo autenticacao ok; iniciando agente>> "%~dp0processing\logs\conectar_gee.log"
echo.
echo [2/2] Iniciando o agente com o projeto %CIIAGRO_GEE_PROJETO% (deixe esta janela aberta).
call "%PYQGIS%" "%~dp0agente\main.py" 2>> "%~dp0processing\logs\agente_erros.log"
echo agente encerrado (codigo %errorlevel%)>> "%~dp0processing\logs\conectar_gee.log"
echo O agente parou. Ultimas mensagens de erro:
powershell -NoProfile -Command "Get-Content -Tail 25 '%~dp0processing\logs\agente_erros.log'"
pause
