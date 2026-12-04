# CIIAGRO_QGIS — Integração da plataforma PIHDE-CE com o QGIS 3.44 (Windows)

Agente local que liga a **Plataforma de Inteligência Hídrica e Desenvolvimento Econômico do Ceará**
ao QGIS instalado no computador. O processamento roda no `qgis_process.exe` e no GDAL do próprio QGIS.

## 1. Arquitetura

```
┌──────────────────────── Navegador ────────────────────────┐
│  Plataforma PIHDE-CE · Clima & Água → Processamento QGIS  │
│  (a) Artifact na nuvem: importa pacote_web.json           │
│  (b) http://127.0.0.1:8765/app: conexão direta (token)    │
└──────────────┬─────────────────────────────────────────────┘
               │ HTTP local (127.0.0.1), Bearer token, CORS restrito
┌──────────────▼──────────── Windows ───────────────────────┐
│ agente/main.py (FastAPI) → jobs.py (fila assíncrona)      │
│   └ pipeline.py → qgis_process.exe --json run <alg> -     │
│                 → GDAL/NumPy (histograma, Otsu, PNG web)   │
│ Resultados: GeoTIFF · GeoPackage · CSV · relatório · JSON  │
└────────────────────────────────────────────────────────────┘
```

**Por que existem dois modos.** O Artifact do Claude é hospedado na nuvem. A política de segurança do navegador
não deixa essa página acessar `localhost` nem outros endereços, e essa restrição **não** é contornada. Por isso:

- **Modo local (desenvolvimento):** o agente serve a própria plataforma em `http://127.0.0.1:8765/app`. Ela abre
  já conectada, com o token injetado apenas nessa página local. Todos os comandos da aba
  *Processamento QGIS* chamam a API em tempo real.
- **Modo Artifact:** o processamento roda no agente e a página na nuvem recebe o `results/reports/<id>_pacote_web.json`
  pelo botão **Importar pacote**. O pacote contém o manifesto, o NDWI e a máscara em PNG georreferenciado, os polígonos
  em GeoJSON WGS84, o histograma, o Otsu e as estatísticas. Ele não leva caminhos do Windows.
- **Modo web remoto (opcional):** se a plataforma for publicada num domínio próprio (servidor FAEC/SENAR), use
  `iniciar_agente.bat --tunel`. O agente abre um túnel de saída Cloudflare (`cloudflared`), sem abrir portas do
  Windows. O token continua obrigatório e só as origens em `tunel.origens_remotas` passam pelo CORS. No modo túnel
  o token nunca é injetado na página.

## 2. Primeiros passos

1. Instale o **QGIS 3.44**, Standalone ou OSGeo4W. O caminho não precisa ser informado.
2. Dê dois cliques em **`diagnostico_qgis.bat`**. Ele:
   - localiza o `python-qgis.bat` em `Program Files\QGIS 3.44*`, nas outras versões 3.x e em `C:\OSGeo4W`. Se não
     encontrar, pede a pasta `bin`;
   - instala FastAPI e Uvicorn em `agente\_libs`, sem administrador, só na primeira vez;
   - executa `qgis_process --version`, `qgis_process list` e `qgis_process --help`;
   - verifica provedores, GDAL, os 10 algoritmos exigidos e a leitura e gravação em cada pasta;
   - grava o caminho do `qgis_process.exe` em `config\agente.json` e o relatório em `processing\logs\diagnostico_qgis.json`.
3. Dê dois cliques em **`teste_ponta_a_ponta.bat`** para fazer o teste obrigatório. Ele gera cenas *sintéticas*
   em `data\landsat\_teste`, sobe o agente e roda:
   1. health;
   2. a conexão com o QGIS;
   3. a versão;
   4. a lista de algoritmos;
   5. a solicitação;
   6. o algoritmo real `native:createconstantrasterlayer`;
   7. o GeoTIFF de saída;
   8. a recuperação do pacote;
   9. os fluxos completos NDWI/Otsu (Landsat 8 e Landsat 2 MSS).

   O passo 9 é feito na interface: a página abre em `http://127.0.0.1:8765/app#clima/qgis`. Lá, clique em
   *Executar no QGIS* e confira o mapa.
4. No dia a dia: **`iniciar_agente.bat`** abre a plataforma no navegador. Feche a janela preta para encerrar.

Se a detecção automática falhar, edite `config\agente.json`, campo `"qgis_process"`, por exemplo
`C:\\Program Files\\QGIS 3.44.11\\apps\\qgis\\bin\\qgis_process.exe`. Outra opção é definir a variável de ambiente
`QGIS_PROCESS`.

## 3. Pastas (criadas automaticamente)

```
CIIAGRO_QGIS/
  config/                 agente.json (porta, token, qgis_process, origens CORS, limites)
  data/landsat/           coloque aqui as bandas (ex.: LC09_..._SR_B3.TIF, LM02_..._B4.TIF, *_MTL.txt)
  data/limites_territoriais/  municipios_ce.gpkg (184, IBGE) · bacias_ce.gpkg (12 regiões hidrográficas)
  data/hidrografia/
  processing/scripts/     ciiagro_ndwi_otsu.py (núcleo) · qgis_toolbox_ndwi_otsu.py (Caixa de Ferramentas)
  processing/temp/ · processing/logs/   (log e estado de cada tarefa: <id>.log / <id>.json)
  results/ndwi/ · otsu/ · water_masks/ · vectors/ · reports/
  results/ultimo/         cópia do último processamento, que alimenta o projeto .qgz
```

Para usar outra pasta de trabalho, preencha `"raiz_trabalho"` em `config\agente.json` ou defina a variável
`CIIAGRO_QGIS_RAIZ`. Imagens em outros discos entram em `"raizes_dados_extras"`, por exemplo `["D:/Landsat"]`.

## 4. Fluxo NDWI/Otsu (12 etapas)

| # | Etapa | Implementação |
|---|---|---|
| 1 | Receber caminhos das bandas | relativos a `data/` e validados |
| 2 | Validar arquivos | GDAL (abertura, tipo, dimensões) |
| 3 | SRC e resolução | aviso para SRC geográfico ou resolução fora da nominal |
| 4 | Alinhar bandas | `gdal:warpreproject` para a grade da banda verde |
| 5 | NDWI | `gdal:rastercalculator` (Float32, nodata −9999), com reescala por sensor e reserva GDAL/NumPy |
| 6 | Histograma | 256 classes fixas em [−1, 1], com hash SHA-256 (reprodutível) |
| 7 | Limiar de Otsu | máximo de σ²B; registra η = σ²B/σ²T, Ashman D, vale e qualidade |
| 8 | Máscara | `gdal:rastercalculator` (1 água, 0 não água, 255 sem dado) |
| 9 | Refinamento | `gdal:sieve` (área mínima em ha → pixels; 4 ou 8 vizinhos) |
| 10 | Vetorização | `gdal:polygonize` + `native:extractbyexpression` |
| 11 | Áreas e estatísticas | `native:refactorfields` (área elipsoidal GRS 80), `native:zonalstatisticsfb`, `native:centroids`, `native:countpointsinpolygon` |
| 12 | Saídas | GeoTIFF, GeoPackage, CSV, `relatorio.md`, `pacote_web.json`, `results/ultimo` |

**Sensores:**

| Sensor | Verde | NIR | Observações |
|---|---|---|---|
| Landsat 8/9 OLI | B3 | B5 | ρ = 2,75e-5·ND − 0,2 |
| Landsat 7 ETM+ / 4–5 TM | B2 | B4 | mesma reescala |
| Sentinel-2 | B03 | B08 | ρ = ND/10 000 |
| **Landsat 2 MSS** | B4 | B6 **e** B7 | duas variantes, mostradas abaixo |

No **Landsat 2 MSS**:
- O NDWI é calculado nas duas variantes, **B4/B6** e **B4/B7**, cada uma com seu próprio Otsu.
- A máscara principal é escolhida (padrão B4/B7).
- O relatório compara as variantes por concordância, kappa e IoU da água.
- Pixel nominal de 60 m.
- Com o `*_MTL.txt`, os ND viram reflectância TOA.

## 5. API REST (todas exigem `Authorization: Bearer <token>`, exceto `/health`)

| Método | Rota | Função |
|---|---|---|
| GET | `/health` | estado do agente |
| GET | `/qgis/version` · `/qgis/algorithms` · `/qgis/diagnostico` | QGIS |
| POST | `/qgis/configurar` | caminho manual do qgis_process |
| GET | `/files?pasta=data/landsat` | imagens disponíveis (caminhos relativos) |
| POST | `/processing/teste-raster` | algoritmo raster simples (teste) |
| POST | `/processing/ndwi` · `/otsu` · `/water-mask` · `/vectorize` · `/territorial-statistics` | etapas isoladas |
| POST | `/processing/pipeline` | fluxo completo de 12 etapas |
| GET/POST | `/processing/jobs/{id}` · `/processing/jobs/{id}/cancel` | acompanhamento e cancelamento |
| GET | `/results` · `/results/{id}` · `/results/{id}/web` · `/results/{id}/download?arquivo=<chave>|zip` | resultados |

A documentação interativa fica em `http://127.0.0.1:8765/docs`. Use o botão *Authorize* com o token, que é
exibido na janela do agente e também está em `config\agente.json`.

**Exemplo de corpo para `/processing/pipeline` com o Landsat 2:**
```json
{"sensor":"landsat2_mss","verde":"landsat/LM02_xxx/LM02_xxx_B4.TIF","nir_b6":"landsat/LM02_xxx/LM02_xxx_B6.TIF",
 "nir_b7":"landsat/LM02_xxx/LM02_xxx_B7.TIF","variante_mss":"ambas","mtl":"landsat/LM02_xxx/LM02_xxx_MTL.txt",
 "area_minima_ha":1}
```

## 6. Segurança

- O agente escuta só em `127.0.0.1`.
- O cabeçalho `Host` é validado contra DNS rebinding.
- O token tem 256 bits, é gerado no primeiro uso e é comparado em tempo constante.
- O CORS só aceita as origens configuradas.
- O `qgis_process` é chamado com argumentos separados e parâmetros JSON pela entrada padrão. Não há `shell=True`
  nem concatenação de texto do usuário.
- Caminhos são resolvidos e limitados a `data/`, `results/` e às raízes extras autorizadas. Extensões e
  identificadores são validados, e os downloads passam pelo manifesto do resultado.
- O navegador recebe somente caminhos relativos.
- **Não compartilhe o `config\agente.json`**: ele contém o token. Para trocar o token, apague o campo e reinicie.

## 7. QGIS

- **Projeto** `Plataforma_Inteligência Hídrica.qgz`, na pasta acima de CIIAGRO_QGIS:
  - camadas de limites;
  - o grupo *Último processamento* (NDWI, máscara, corpos hídricos e água por município), que aponta para
    `results/ultimo`. Após cada processamento, recarregue o projeto ou use F5;
  - OpenStreetMap como base.

  Antes do primeiro processamento, essas camadas aparecem como indisponíveis. O original foi mantido como
  `Plataforma_Inteligência Hídrica_original.qgz`.
- **Caixa de Ferramentas:** *Processamento → Scripts → Adicionar script à caixa de ferramentas…* →
  `processing\scripts\qgis_toolbox_ndwi_otsu.py`. Isso cria *CIIAGRO · PIHDE-CE → NDWI + Otsu (máscara de água)*,
  que usa o mesmo núcleo do agente.

## 8. Google Earth Engine (API)

O agente usa a biblioteca cliente Python `earthengine-api` (módulo `agente\gee.py`). As chamadas à API REST
(`computePixels`, `getThumbURL`, `getMapId`) partem do agente, não do navegador. A plataforma mostra o painel
*Google Earth Engine · processamento em tempo real* em Inteligência → NDVI e relevo (satélite).

**Configuração (uma vez):**

1. Tenha um projeto do Google Cloud com a Earth Engine API ativada e registrado para uso no Earth Engine.
2. Rode `ferramentas\dependencias.bat` para instalar o `earthengine-api` no Python do QGIS.
3. Rode `autenticar_gee.bat`. O navegador abre a página de login do Google, onde você faz o login. O agente nunca
   recebe sua senha; a credencial fica no seu perfil do Windows.
4. Em `config\agente.json`, preencha `"gee": {"projeto": "id-do-seu-projeto"}`.
   - Para uma conta de serviço, use também `"conta_servico"` e `"chave_json"` (o caminho da chave).
   - Não versione a chave.
5. Rode `iniciar_agente.bat` e abra a plataforma pelo endereço que o agente mostra (`/app`). O painel exibirá
   *conectado*.

**Rotas** (todas com `Authorization: Bearer <token>`):

| Rota | Função |
|---|---|
| `GET /gee/status` | situação da conexão, projeto e tipo de credencial |
| `POST /gee/conectar` | inicializa ou reinicializa a sessão |
| `POST /gee/imagem` | PNG da camada (RGB, NDVI, NDWI, NDMI, DEM) na área e no período, com metadados no cabeçalho `X-GEE-Meta` |
| `POST /gee/tiles` | URL de tiles XYZ para o QGIS (camada XYZ) |
| `POST /gee/estatisticas` | média, mín., máx., mediana, desvio-padrão, contagem e área por classe no polígono |
| `POST /gee/serie` | série mensal do índice, média histórica do mês e anomalia |
| `POST /gee/geotiff` | GeoTIFF com valores reais (`computePixels`, EPSG:4326), limitado por `max_mb_geotiff` |
| `POST /gee/pacote` | pacote `.json` para importar na versão publicada da plataforma |

**Atalho:** `conectar_gee.bat` faz os passos 2 a 5 de uma vez (projeto padrão `ee-rogeriosoares77`; outro projeto: `conectar_gee.bat meu-projeto`).

**Visualizador com motor Earth Engine.** Com o agente conectado, o visualizador (Inteligência → NDVI e relevo) usa por padrão o
motor *Google Earth Engine*. Cada mudança de área, zoom, camada (RGB, NDVI, DEM, NWI) ou período é renderizada no Earth Engine
para o enquadramento exato. Isso inclui períodos personalizados e a comparação entre datas.

**Integração dos produtos de satélite da plataforma** (painel *Integração da plataforma com o Google Earth Engine*):

| Produto | Rota | O que recalcula |
|---|---|---|
| `geosat` | `POST /gee/integracao/geosat` | NDVI por município e estação, 2019–2026 (mediana Sentinel-2, SCL 4/5), classes de NDVI e relevo (altitude, declividade e classes) dos 184 municípios |
| `acudes` | `POST /gee/integracao/acudes` | espelho d'água do Castanhão, Orós e Banabuiú (cena de menor nuvem, NDWI, Otsu e maior polígono de água) |
| `dren_rmf`, `dren_ce` | `POST /gee/integracao/drenagem` | MDE codificado, uso do solo Dynamic World e cor verdadeira, na grade do motor de drenagem |

- **Execução:** cada rota inicia uma tarefa em segundo plano. Acompanhe por `GET /gee/tarefa/{id}`.
- **Resultados:** ficam em `results\gee\ovr\*.json`. A página `/app` passa a usar esses valores em todas as telas: NDVI, IVHE,
  cruzamentos, contexto da IA, açudes e drenagem.
- **Remover um produto:** `DELETE /gee/integracao/{produto}` volta aos dados publicados.
- **Versão publicada:** `GET /gee/integracao/pacote` gera um arquivo para a plataforma publicada (claude.ai ou Vercel). Importe-o no
  mesmo painel; ele fica guardado no navegador.

**Detalhes do processamento e da versão publicada:**

- **Áreas:**
  - imóvel: polígono do CAR;
  - município ou bacia: malha da plataforma;
  - Ceará: retângulo envolvente.
- **Imagens:** Sentinel-2 `COPERNICUS/S2_SR_HARMONIZED`, com máscara SCL (nuvem e sombra), em mosaico mediano do
  período.
- **Relevo:** `COPERNICUS/DEM/GLO30`.
- **Resultados:** gravados em `results\gee`.
- **Versão publicada (claude.ai):** a política de segurança da página bloqueia chamadas externas. Gere o pacote no
  agente (*Pacote para a plataforma publicada*) e importe-o pelo botão *Importar pacote do Earth Engine*.

- O teste de integração foi executado com processamento real no QGIS 3.34 (Linux) durante o desenvolvimento. No seu
  Windows, com o 3.44, rode `diagnostico_qgis.bat` e `teste_ponta_a_ponta.bat` para confirmar.
- **Cenas de teste:** as imagens em `data\landsat\_teste` são sintéticas. Use-as apenas para testar a integração.
- **Bacias:** as bacias usam o agrupamento municipal das 12 regiões hidrográficas, não divisores topográficos.
  Substitua `bacias_ce.gpkg` por um limite oficial de bacias (campo `bacia`), se disponível.
- **Lotes e séries históricas:** o processamento em lote e de séries históricas (etapa 12 da ordem de
  implementação) é o próximo incremento. Por ora, a API aceita várias tarefas em fila
  (`max_tarefas_simultaneas`).
- **Earth Engine:** as rotas foram testadas com um agente simulado. A conexão real depende da sua conta e do seu projeto Google.
