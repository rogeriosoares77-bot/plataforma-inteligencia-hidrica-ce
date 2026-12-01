@echo off
rem Localiza o Python do QGIS (python-qgis.bat) - Standalone ou OSGeo4W - e define PYQGIS.
rem Ordem: config\qgis_bin.txt -> QGIS 3.44 em Program Files -> outras 3.x -> OSGeo4W -> pergunta ao usuario.
set "RAIZ=%~dp0..\"
set "QGIS_BIN="
set "CFGBIN="
if exist "%RAIZ%config\qgis_bin.txt" set /p CFGBIN=<"%RAIZ%config\qgis_bin.txt"
if defined CFGBIN call :valida "%CFGBIN%"
if not defined QGIS_BIN for /d %%D in ("%ProgramFiles%\QGIS 3.44*") do call :valida "%%~D\bin"
if not defined QGIS_BIN for /d %%D in ("%ProgramFiles%\QGIS 3.*") do call :valida "%%~D\bin"
if not defined QGIS_BIN call :valida "C:\OSGeo4W\bin"
if not defined QGIS_BIN call :valida "C:\OSGeo4W64\bin"
if not defined QGIS_BIN call :valida "%LOCALAPPDATA%\Programs\OSGeo4W\bin"
if not defined QGIS_BIN goto :perguntar
goto :fim
:perguntar
echo.
echo QGIS nao encontrado automaticamente.
set /p "MANUAL=Informe a pasta bin do QGIS (ex.: C:\Program Files\QGIS 3.44.11\bin): "
call :valida "%MANUAL%"
if not defined QGIS_BIN (
  echo ERRO: python-qgis.bat nao encontrado nessa pasta.
  exit /b 1
)
:fim
set "PYQGIS=%QGIS_BIN%\python-qgis.bat"
if not exist "%PYQGIS%" set "PYQGIS=%QGIS_BIN%\python-qgis-ltr.bat"
if not exist "%RAIZ%config" mkdir "%RAIZ%config"
(echo %QGIS_BIN%)>"%RAIZ%config\qgis_bin.txt"
echo QGIS: %QGIS_BIN%
exit /b 0
:valida
rem aceita a primeira pasta valida e ignora as seguintes
if defined QGIS_BIN exit /b 0
if exist "%~1\python-qgis.bat" set "QGIS_BIN=%~1"
if exist "%~1\python-qgis-ltr.bat" set "QGIS_BIN=%~1"
exit /b 0
