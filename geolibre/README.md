# ATeG × CAR na GeoLibre

Projeto da [GeoLibre](https://github.com/opengeos/GeoLibre) com o cruzamento espacial entre as propriedades atendidas pela ATeG/SENAR-CE e os imóveis do Cadastro Ambiental Rural (SICAR, consulta pública).

- `ateg_car_publico.geolibre`: projeto estadual **sem nomes** de produtores, técnicos ou supervisores. Abrir no navegador: https://web.geolibre.app/?url=https://raw.githubusercontent.com/rogeriosoares77-bot/plataforma-inteligencia-hidrica-ce/main/geolibre/ateg_car_publico.geolibre
- `build_layers.py` e `build_project.py`: scripts que geram as camadas e o projeto (pacote Python `geolibre`).

## Camadas (tabelas no SQL Workspace)

| Tabela | Conteúdo |
| --- | --- |
| `propriedades_ateg` | 455 coordenadas de propriedades ativas (planilha de 01–02/12/2026), com a situação da correspondência com o CAR |
| `imoveis_car` | 635 perímetros CAR que contêm as coordenadas ou estão a até ~400 m delas, com situação, condição, área e cobertura estimada (ESA WorldCover 2021) |
| `bacias` | 12 bacias hidrográficas da COGERH |
| `drenagem` | rede de drenagem do MDE estadual (Copernicus GLO-30 a ~830 m, área de contribuição ≥ 50 km²) |
| `juncao_ateg_car`, `resumo_por_bacia` | resultados salvos das consultas abaixo (atualizáveis no painel de camadas) |

## Rodar a GeoLibre no computador

```bash
git clone https://github.com/opengeos/GeoLibre.git
cd GeoLibre
npm install
npm run dev        # abre em http://localhost:5173 (Node.js 22 ou mais novo)
```

Projeto → Abrir → escolha o arquivo `.geolibre`. Depois, Processing → SQL Workspace.

## Consultas

Junção espacial (ponto dentro do perímetro):

```sql
SELECT p.id_ateg, p.municipio, p.atividade, c.cod_imovel, c.situacao, c.condicao,
       c.area_ha AS area_car_ha, p.area_total_ateg_ha,
       COUNT(c.cod_imovel) OVER (PARTITION BY p.id_ateg) AS n_car_no_ponto, p.geom
FROM propriedades_ateg p
LEFT JOIN imoveis_car c ON ST_Intersects(c.geom, p.geom);
```

Resultado obtido na GeoLibre (motor PostGIS/PGlite) em 02/12/2026: 262 propriedades em um único perímetro, 88 em dois ou mais (77, 10 e 1 em 2, 3 e 4 perímetros) e 105 em nenhum. A conferência com GeoPandas deu o mesmo resultado.

Imóvel mais próximo das propriedades sem perímetro no ponto (motor PostGIS):

```sql
SELECT p.id_ateg, c.cod_imovel,
       ST_Distance(ST_Transform(p.geom, 31984), ST_Transform(c.geom, 31984)) AS distancia_m
FROM propriedades_ateg p
JOIN LATERAL (SELECT cod_imovel, geom FROM imoveis_car c ORDER BY c.geom <-> p.geom LIMIT 1) c ON TRUE
WHERE NOT EXISTS (SELECT 1 FROM imoveis_car k WHERE ST_Intersects(k.geom, p.geom));
```

## Cuidados

- A coordenada da ATeG é critério inicial de busca, não confirmação. Sobreposição de imóveis, divergência de município ou de área e ausência de perímetro ficam como resultado inconclusivo ou sujeito à validação.
- O CAR é declaratório e não comprova regularidade ambiental.
- A cobertura do solo dentro dos perímetros é estimativa por satélite (10 a 40 m); APP e Reserva Legal declaradas vêm dos temas do SICAR por município.
