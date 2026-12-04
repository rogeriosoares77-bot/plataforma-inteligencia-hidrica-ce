#!/usr/bin/env python3
"""
CIIAGRO · Plataforma de Inteligência Hídrica e Desenvolvimento Econômico do Ceará
ETL geoespacial: NDVI Sentinel-2 L2A e relevo (Copernicus DEM GLO-30) por município ou por imóvel (CAR).

Mesma cadeia usada para gerar os dados publicados na plataforma:
  geometria (malha IBGE ou polígono CAR) -> consulta STAC (Microsoft Planetary Computer)
  -> seleção da cena de menor cobertura de nuvens por bloco MGRS e por estação
  -> B04 + B08 + SCL -> máscara de nuvem/sombra/água (SCL 4 e 5 = vegetação e solo) -> NDVI
  -> correção do deslocamento radiométrico (baseline >= 04.00, a partir de 25/01/2022: DN - 1000)
  -> recorte pelo polígono -> estatística zonal -> série temporal e anomalia.
  Paralelamente: Copernicus DEM -> reprojeção para SIRGAS 2000 / UTM 24S (EPSG:31984)
  -> declividade (Horn) -> classes Embrapa -> altitude; opcional: direção e acumulação de fluxo,
  drenagem e microbacias (pysheds).

Os rasters são lidos como COG diretamente do Planetary Computer (sem baixar a cena inteira).
Os mesmos itens STAC podem ser abertos no GeoLibre (Planetary Computer / STAC / COG) para
conferência visual e para as ferramentas de terreno (slope, aspect, hillshade, hidrologia).

Uso:
  pip install pystac-client planetary-computer rioxarray rasterio geopandas shapely numpy pysheds
  python geoespacial_etl.py --municipios            # 184 municípios (malha IBGE)
  python geoespacial_etl.py --car imovel.geojson     # um ou mais imóveis (polígonos CAR)
  opções: --nuvem 10|20|30  --anos 2019-2026  --hidrologia  --saida resultados/
Nunca preenche lacunas com valores fictícios: sem pixel válido o resultado é "Dado não disponível".
"""
import argparse, json, math, sys, datetime as dt
from pathlib import Path

import numpy as np
import geopandas as gpd
import planetary_computer as pc
import pystac_client
import rioxarray  # noqa: F401  (registra o acessor .rio)
from shapely.geometry import mapping

STAC = "https://planetarycomputer.microsoft.com/api/stac/v1"
IBGE_MALHA = ("https://servicodados.ibge.gov.br/api/v3/malhas/estados/23"
              "?formato=application/vnd.geo+json&qualidade=intermediaria&intrarregiao=municipio")
UTM = "EPSG:31984"  # SIRGAS 2000 / UTM 24S
CLASSES_DECL = [(0, 3, "plano"), (3, 8, "suave ondulado"), (8, 20, "ondulado"),
                (20, 45, "forte ondulado"), (45, 1e9, "montanhoso")]  # Embrapa (configurável)
CLASSES_NDVI = [(-1, 0.2, "baixo"), (0.2, 0.5, "intermediário"), (0.5, 1.01, "elevado")]


def estacoes(a0, a1):
    for y in range(a0, a1 + 1):
        yield f"{y}-chuva", f"{y}-03-01/{y}-05-31"
        yield f"{y}-seca", f"{y}-09-01/{y}-11-30"


def cenas(cat, geom, datas, nuvem):
    """Cena de menor cobertura de nuvens por bloco MGRS que intersecta a geometria."""
    it = cat.search(collections=["sentinel-2-l2a"], intersects=geom, datetime=datas,
                    query={"eo:cloud_cover": {"lt": nuvem}}, sortby=[{"field": "eo:cloud_cover", "direction": "asc"}])
    best = {}
    for item in it.items():
        t = item.properties.get("s2:mgrs_tile")
        if t not in best:
            best[t] = item
    return list(best.values())


def ndvi_zonal(item, gdf_utm):
    """NDVI com máscara SCL e correção de baseline, recortado pelo polígono (10 m)."""
    item = pc.sign(item)
    rd = lambda b: rioxarray.open_rasterio(item.assets[b].href, masked=True).squeeze()
    clip = lambda da: da.rio.clip(gdf_utm.to_crs(da.rio.crs).geometry, drop=True, all_touched=False)
    b4, b8 = clip(rd("B04")).astype("float32"), clip(rd("B08")).astype("float32")
    scl = clip(rd("SCL")).rio.reproject_match(b4, resampling=0)
    off = 1000.0 if item.datetime.date() >= dt.date(2022, 1, 25) else 0.0
    r, n = b4 - off, b8 - off
    v = ((n - r) / (n + r)).where((scl >= 4) & (scl <= 5) & (n + r > 200))  # evita denominador próximo de zero
    return v


def resumo_ndvi(v, px_area_ha=0.01):
    a = v.values[np.isfinite(v.values)]
    if a.size == 0:
        return {"status": "Dado não disponível"}
    if a.size < 50:
        return {"status": "Dado insuficiente para cálculo", "pixels_validos": int(a.size)}
    out = {"status": "calculado", "min": float(a.min()), "max": float(a.max()), "media": float(a.mean()),
           "mediana": float(np.median(a)), "desvio_padrao": float(a.std()), "pixels_validos": int(a.size),
           "area_valida_ha": round(a.size * px_area_ha, 2)}
    for lo, hi, nome in CLASSES_NDVI:
        f = float(((a >= lo) & (a < hi)).mean())
        out[f"pct_{nome}"] = round(f * 100, 1)
        out[f"area_{nome}_ha"] = round(f * a.size * px_area_ha, 2)
    out["area_vegetada_ha"] = round(float((a >= 0.2).sum()) * px_area_ha, 2)
    return out


def relevo(cat, gdf, hidro=False):
    geom = mapping(gdf.to_crs(4326).union_all())
    items = list(cat.search(collections=["cop-dem-glo-30"], intersects=geom).items())
    if not items:
        return {"status": "Dado não disponível"}
    from rioxarray.merge import merge_arrays
    dem = merge_arrays([rioxarray.open_rasterio(pc.sign(i).assets["data"].href, masked=True).squeeze() for i in items])
    dem = dem.rio.reproject(UTM, resolution=30).rio.clip(gdf.to_crs(UTM).geometry, drop=True)
    z = dem.values.astype("float64")
    # Horn (1981): gradiente em janela 3x3
    zp = np.pad(z, 1, mode="edge")
    dzdx = ((zp[:-2, 2:] + 2 * zp[1:-1, 2:] + zp[2:, 2:]) - (zp[:-2, :-2] + 2 * zp[1:-1, :-2] + zp[2:, :-2])) / (8 * 30)
    dzdy = ((zp[2:, :-2] + 2 * zp[2:, 1:-1] + zp[2:, 2:]) - (zp[:-2, :-2] + 2 * zp[:-2, 1:-1] + zp[:-2, 2:])) / (8 * 30)
    s = np.hypot(dzdx, dzdy) * 100
    ok = np.isfinite(z)
    s, zz = s[ok], z[ok]
    out = {"status": "calculado", "fonte": "Copernicus DEM GLO-30 (ESA/Airbus), Planetary Computer",
           "itens": [i.id for i in items], "resolucao_m": 30, "crs": UTM, "algoritmo": "Horn (1981), declividade em %",
           "altitude_min": float(zz.min()), "altitude_max": float(zz.max()), "altitude_media": float(zz.mean()),
           "decl_min": float(s.min()), "decl_max": float(s.max()), "decl_media": float(s.mean()),
           "decl_mediana": float(np.median(s)), "decl_desvio": float(s.std())}
    for lo, hi, nome in CLASSES_DECL:
        f = float(((s >= lo) & (s < hi)).mean())
        out[f"pct_{nome}"] = round(f * 100, 1)
        out[f"area_{nome}_ha"] = round(f * s.size * 0.09, 1)
    if hidro:
        try:
            from pysheds.grid import Grid
            from pysheds.view import Raster, ViewFinder
            vf = ViewFinder(affine=dem.rio.transform(), shape=z.shape, crs=UTM, nodata=np.nan)
            g = Grid(viewfinder=vf)
            r = Raster(np.where(np.isfinite(z), z, np.nanmin(z)), viewfinder=vf)
            fd = g.flowdir(g.resolve_flats(g.fill_depressions(g.fill_pits(r))))
            acc = g.accumulation(fd)
            out["celulas_drenagem_ha"] = round(float((acc > 1000).sum()) * 0.09, 1)  # limiar 90 ha
            out["acumulacao_max_km2"] = round(float(acc.max()) * 0.0009, 2)
        except Exception as e:  # hidrologia é opcional
            out["hidrologia"] = f"não calculada: {e}"
    return out


def processar(gdf, nome_col, args, cat):
    res = []
    a0, a1 = map(int, args.anos.split("-"))
    for _, row in gdf.iterrows():
        g1 = gpd.GeoDataFrame([row], crs=gdf.crs)
        geom = mapping(g1.to_crs(4326).geometry.iloc[0])
        reg = {"id": row[nome_col], "processado_em": dt.datetime.now().isoformat(timespec="seconds"), "ndvi": {}}
        for k, datas in estacoes(a0, a1):
            vals, meta = [], []
            for item in cenas(cat, geom, datas, args.nuvem):
                v = ndvi_zonal(item, g1)
                vals.append(v.values[np.isfinite(v.values)])
                meta.append({"item": item.id, "data": item.datetime.date().isoformat(),
                             "nuvem_cena_pct": item.properties.get("eo:cloud_cover"),
                             "baseline": item.properties.get("s2:processing_baseline")})
            a = np.concatenate(vals) if vals else np.array([])
            import xarray as xr
            st = resumo_ndvi(xr.DataArray(a))
            st["cenas"] = meta
            reg["ndvi"][k] = st
        reg["relevo"] = relevo(cat, g1, args.hidrologia)
        # série, anomalia e tendência (estação seca)
        sec = [(int(k[:4]), v.get("media")) for k, v in reg["ndvi"].items() if k.endswith("seca") and v.get("media") is not None]
        if len(sec) >= 3:
            atual = sec[-1][1]; hist = np.mean([x for _, x in sec[:-1]])
            reg["anomalia_ndvi"] = round(atual - hist, 3)
            reg["anomalia_ndvi_pct"] = round((atual - hist) / hist * 100, 1)
            reg["tendencia_ndvi_por_ano"] = round(float(np.polyfit([y for y, _ in sec], [x for _, x in sec], 1)[0]), 4)
        res.append(reg)
        print(row[nome_col], "ok", file=sys.stderr)
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--municipios", action="store_true")
    ap.add_argument("--car", help="GeoJSON com polígonos de imóveis (campo 'cod_imovel' ou 'id')")
    ap.add_argument("--nuvem", type=float, default=20)
    ap.add_argument("--anos", default="2019-2026")
    ap.add_argument("--hidrologia", action="store_true")
    ap.add_argument("--saida", default="resultados")
    args = ap.parse_args()
    cat = pystac_client.Client.open(STAC, modifier=pc.sign_inplace)
    Path(args.saida).mkdir(parents=True, exist_ok=True)
    if args.municipios:
        gdf = gpd.read_file(IBGE_MALHA); col = "codarea"
    elif args.car:
        gdf = gpd.read_file(args.car); col = "cod_imovel" if "cod_imovel" in gdf.columns else "id"
    else:
        ap.error("use --municipios ou --car")
    out = processar(gdf, col, args, cat)
    meta = {"fonte_ndvi": "Sentinel-2 L2A (ESA Copernicus), Microsoft Planetary Computer, STAC",
            "bandas": "B04 (vermelho), B08 (NIR), SCL (máscara)", "formula": "NDVI = (B08 - B04) / (B08 + B04)",
            "resolucao_ndvi_m": 10, "limite_nuvem_pct": args.nuvem, "versao": "1.0"}
    Path(args.saida, "geoespacial.json").write_text(json.dumps({"meta": meta, "dados": out}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
