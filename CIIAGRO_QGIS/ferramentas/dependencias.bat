@echo off
rem Instala FastAPI/Uvicorn na pasta agente\_libs usando o Python do QGIS (sem administrador).
if exist "%RAIZ%agente\_libs\fastapi\__init__.py" if exist "%RAIZ%agente\_libs\uvicorn\__init__.py" if exist "%RAIZ%agente\_libs\ee\__init__.py" exit /b 0
echo Instalando dependencias do agente (primeira execucao)...
call "%PYQGIS%" -m pip install --disable-pip-version-check --no-warn-script-location --upgrade --target "%RAIZ%agente\_libs" -r "%RAIZ%agente\requirements.txt" --log "%RAIZ%processing\logs\pip.log"
if errorlevel 1 (
  echo ERRO ao instalar dependencias. Verifique a conexao com a internet ou o proxy.
  exit /b 1
)
exit /b 0
