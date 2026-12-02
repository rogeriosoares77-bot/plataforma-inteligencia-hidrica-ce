import json, sys, geopandas as gpd
from geolibre import Map
publico = sys.argv[1] == 'publico'
pts = gpd.read_file('propriedades_ateg.geojson'); car = gpd.read_file('imoveis_car.geojson')
bac = gpd.read_file('bacias.geojson'); dr = gpd.read_file('drenagem.geojson')
import shapely
for g in (pts, car, bac, dr):
    g['geometry'] = shapely.set_precision(g.geometry.values, 1e-6)
for g in (pts, car):
    for c in g.columns:
        if str(g[c].dtype).startswith('datetime'): g[c] = g[c].dt.strftime('%Y-%m-%d')
priv = [c for c in pts.columns if c.startswith('_')]
if publico: pts = pts.drop(columns=priv)
else: pts = pts.rename(columns={c: c[1:] for c in priv})
COR = {'Correspondência compatível': '#1A9850', 'Sujeita à validação': '#F2A51A', 'Inconclusiva - sobreposição': '#E8590C', 'Inconclusiva - sem perímetro no ponto': '#C0392B'}
m = Map(center=(-39.3, -5.2), zoom=7, basemap='positron')
m.add_gdf(bac, name='bacias', fillColor='#5DA5DA', fillOpacity=0.06, strokeColor='#2B6CB0', strokeWidth=1.5)
m.add_gdf(dr, name='drenagem', strokeColor='#3182BD', strokeWidth=1.2)
m.add_gdf(car, name='imoveis_car', fillColor='#1A9850', fillOpacity=0.18, strokeColor='#146C3A', strokeWidth=1,
          popup={'fields': ['cod_imovel', 'situacao', 'condicao', 'tipo', 'area_ha', 'modulos_fiscais', 'municipio_car', 'veg_lenhosa_pct', 'rl_minima_20pct_ha', 'app30m_agua_est_ha']} )
m.add_gdf(pts, name='propriedades_ateg', fillColor='#F2A51A', circleRadius=5, strokeColor='#ffffff', strokeWidth=1)
# Análises espaciais que a GeoLibre refaz no DuckDB Spatial (Refresh no painel de camadas)
SQL_JOIN = """SELECT p.id_ateg, p.municipio, p.atividade, p.projeto, p.area_total_ateg_ha,
       c.cod_imovel, c.situacao, c.condicao, c.tipo, c.area_ha AS area_car_ha, c.municipio_car,
       c.area_ha / NULLIF(p.area_total_ateg_ha, 0) AS razao_area,
       COUNT(*) OVER (PARTITION BY p.id_ateg) AS n_car_no_ponto,
       p.geom
FROM propriedades_ateg p
LEFT JOIN imoveis_car c ON ST_Intersects(c.geom, p.geom)"""
j = gpd.sjoin(pts[['id_ateg', 'municipio', 'atividade', 'projeto', 'area_total_ateg_ha', 'geometry']], car[['cod_imovel', 'situacao', 'condicao', 'tipo', 'area_ha', 'municipio_car', 'geometry']], predicate='within', how='left').drop(columns='index_right')
j = j.rename(columns={'area_ha': 'area_car_ha'}); j['razao_area'] = j.area_car_ha / j.area_total_ateg_ha.replace(0, None)
j['n_car_no_ponto'] = j.groupby('id_ateg').cod_imovel.transform('count')
m.add_sql_query_layer(json.loads(j.to_json()), SQL_JOIN, name='juncao_ateg_car', fillColor='#6A3D9A', circleRadius=4)
SQL_BAC = """SELECT b.bacia,
       COUNT(p.id_ateg) AS propriedades_ateg,
       SUM(CASE WHEN p.correspondencia = 'Correspondência compatível' THEN 1 ELSE 0 END) AS compativeis,
       SUM(CASE WHEN p.correspondencia LIKE 'Inconclusiva%' THEN 1 ELSE 0 END) AS inconclusivas,
       b.geom
FROM bacias b
LEFT JOIN propriedades_ateg p ON ST_Within(p.geom, b.geom)
GROUP BY b.bacia, b.geom"""
s = gpd.sjoin(bac, pts[['id_ateg', 'correspondencia', 'geometry']], predicate='contains', how='left')
agg = s.groupby('bacia').agg(propriedades_ateg=('id_ateg', 'count'), compativeis=('correspondencia', lambda x: (x == 'Correspondência compatível').sum()), inconclusivas=('correspondencia', lambda x: x.fillna('').str.startswith('Inconclusiva').sum())).reset_index()
rb = bac[['bacia', 'geometry']].merge(agg, on='bacia')
m.add_sql_query_layer(json.loads(rb.to_json()), SQL_BAC, name='resumo_por_bacia', fillColor='#F2A51A', fillOpacity=0.35, strokeColor='#7A4A00')
m.set_layer_filter if False else None
# simbologia da correspondência
try:
    m.style_layer('propriedades_ateg', circleColor=None)
except Exception:
    pass
out = 'ateg_car_publico.geolibre' if publico else 'ateg_car_completo.geolibre'
m.save_project(out)
print(out)
