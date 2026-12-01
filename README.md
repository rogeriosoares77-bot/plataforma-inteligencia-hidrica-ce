# Plataforma de Inteligência Hídrica e Desenvolvimento Econômico do Ceará

Plataforma web do CIIAGRO / SENAR AR-CE que liga a água consumida à água que gera valor no Ceará. Ela reúne reserva dos açudes, chuva observada, vulnerabilidade hídrico-econômica (IVHE), capacidade de suporte hídrico territorial (ISCHT), outorgas, matriz insumo-produto hídrica (MIPRH), drenagem urbana com exportação IFC4 e monitoramento de açudes por satélite.

## Como acessar

- **Online (GitHub Pages):** abra a página publicada deste repositório. Tudo roda no navegador, sem instalação.
- **Arquivo local:** baixe `index.html` e abra no navegador.
- **Com o QGIS (Windows):** veja abaixo.

## Estrutura

```
index.html            plataforma completa num único arquivo (dados embutidos)
CIIAGRO_QGIS/         agente local que conecta a plataforma ao QGIS 3.44
  iniciar_agente.bat  inicia o agente e abre http://127.0.0.1:8765/app
  agente/             serviço FastAPI (detecção do qgis_process, tarefas, API REST)
  processing/scripts/ algoritmo NDWI + Otsu para a caixa de ferramentas do QGIS
  data/               limites de municípios e bacias e dados de teste Landsat
  web/plataforma.html cópia da plataforma servida pelo agente
  LEIAME.md           instruções completas do agente
```

## Agente QGIS (opcional)

1. Instale o QGIS 3.44 (mínimo 3.28).
2. Dê dois cliques em `CIIAGRO_QGIS\iniciar_agente.bat`.
3. A plataforma abre em `http://127.0.0.1:8765/app`, já conectada ao QGIS (aba Processamento QGIS).

O agente escuta só em `127.0.0.1` e exige token. O arquivo `CIIAGRO_QGIS/config/agente.json` é criado no primeiro uso com um token novo. Ele fica fora do repositório (`.gitignore`) e não deve ser compartilhado.

## Fontes dos dados

COGERH (açudes e outorgas, sem dados pessoais), FUNCEME (chuva), IBGE (PAM, PPM, censos), IPECE (demanda de água e PIB municipal), CPRM/SOHIDRA (poços), Copernicus Sentinel-2 e DEM GLO-30, ESA WorldCover. As datas de referência de cada base aparecem nas telas da plataforma.
