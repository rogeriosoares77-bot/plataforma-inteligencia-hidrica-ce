"""Núcleo científico NDWI/Otsu (CIIAGRO · PIHDE-CE).

Script personalizado usado pelo agente local e pelo algoritmo de Processamento
do QGIS (qgis_toolbox_ndwi_otsu.py). Depende apenas de GDAL e NumPy, que
acompanham qualquer instalação do QGIS 3.x.

NDWI (McFeeters, 1996) = (Verde − NIR) / (Verde + NIR)

Presets por sensor (Coleção 2 USGS):
- Landsat 8/9 OLI: Verde B3, NIR B5 · L2SP: ρ = 2,75e-5·DN − 0,2
- Landsat 7 ETM+ e 4/5 TM: Verde B2, NIR B4 · L2SP: ρ = 2,75e-5·DN − 0,2
- Landsat 1–5 MSS (Landsat 2): Verde B4 (0,5–0,6 µm), NIR B6 (0,7–0,8 µm) e
  B7 (0,8–1,1 µm). Produto L1 em ND (sem L2). O NDWI é calculado em duas
  variantes (B4/B6 e B4/B7); com o arquivo MTL, os ND são convertidos em
  reflectância TOA (REFLECTANCE_MULT/ADD por banda; o seno da elevação solar se
  cancela na razão). Pixel nominal de 60 m; valor 0 = preenchimento.
- Sentinel-2 MSI L2A: Verde B03, NIR B08 · ρ = DN/10000 (offset configurável).

Otsu (1979): limiar que maximiza a variância entre classes do histograma do
NDWI, calculado com 256 classes fixas em [−1, 1] (reprodutível: mesmo dado →
mesmo histograma → mesmo limiar). Qualidade: separabilidade η = σ²B/σ²T,
coeficiente bimodal de Ashman (D) e profundidade do vale.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
from pathlib import Path

import numpy as np
from osgeo import gdal, ogr, osr

gdal.UseExceptions()
ogr.UseExceptions()
osr.UseExceptions()

NODATA_NDWI = -9999.0

SENSORES = {
    "landsat8_9_oli": {"nome": "Landsat 8/9 OLI (C2 L2SP)", "verde": "B3", "nir": ["B5"], "escala": 2.75e-05,
                       "offset": -0.2, "nodata_entrada": 0, "pixel_m": 30},
    "landsat7_etm": {"nome": "Landsat 7 ETM+ (C2 L2SP)", "verde": "B2", "nir": ["B4"], "escala": 2.75e-05,
                     "offset": -0.2, "nodata_entrada": 0, "pixel_m": 30},
    "landsat4_5_tm": {"nome": "Landsat 4/5 TM (C2 L2SP)", "verde": "B2", "nir": ["B4"], "escala": 2.75e-05,
                      "offset": -0.2, "nodata_entrada": 0, "pixel_m": 30},
    "landsat2_mss": {"nome": "Landsat 2 MSS (C2 L1)", "verde": "B4", "nir": ["B6", "B7"], "escala": 1.0,
                     "offset": 0.0, "nodata_entrada": 0, "pixel_m": 60,
                     "nota": "MSS: bandas 4 (verde), 5 (vermelho), 6 e 7 (infravermelho próximo). NDWI em duas "
                             "variantes B4/B6 e B4/B7; a máscara principal usa a variante escolhida e o relatório "
                             "compara as duas (concordância e IoU)."},
    "sentinel2_msi": {"nome": "Sentinel-2 MSI (L2A)", "verde": "B03", "nir": ["B08"], "escala": 1e-4,
                      "offset": 0.0, "nodata_entrada": 0, "pixel_m": 10},
    "personalizado": {"nome": "Personalizado", "verde": None, "nir": [None], "escala": 1.0, "offset": 0.0,
                      "nodata_entrada": None, "pixel_m": None},
}


# ----------------------------------------------------------------- metadados
def info_raster(caminho: str | Path) -> dict:
    ds = gdal.Open(str(caminho))
    gt = ds.GetGeoTransform()
    srs = osr.SpatialReference()
    wkt = ds.GetProjection()
    epsg = None
    projetado = None
    if wkt:
        srs.ImportFromWkt(wkt)
        srs.AutoIdentifyEPSG()
        epsg = srs.GetAuthorityCode(None)
        projetado = bool(srs.IsProjected())
    b = ds.GetRasterBand(1)
    x0, y0 = gt[0], gt[3]
    x1, y1 = x0 + gt[1] * ds.RasterXSize + gt[2] * ds.RasterYSize, y0 + gt[4] * ds.RasterXSize + gt[5] * ds.RasterYSize
    out = {"arquivo": Path(caminho).name, "largura": ds.RasterXSize, "altura": ds.RasterYSize, "bandas": ds.RasterCount,
           "tipo": gdal.GetDataTypeName(b.DataType), "nodata": b.GetNoDataValue(), "geotransform": list(gt),
           "resolucao": [abs(gt[1]), abs(gt[5])], "extensao": [min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)],
           "epsg": f"EPSG:{epsg}" if epsg else None, "crs_wkt": wkt, "projetado": projetado,
           "unidade": srs.GetLinearUnitsName() if wkt and projetado else ("grau" if wkt else None)}
    ds = None
    return out


def mesma_grade(a: dict, b: dict, tol: float = 1e-6) -> bool:
    if a["largura"] != b["largura"] or a["altura"] != b["altura"]:
        return False
    if (a["epsg"] or a["crs_wkt"]) != (b["epsg"] or b["crs_wkt"]):
        return False
    return all(abs(x - y) <= tol * max(1, abs(x)) for x, y in zip(a["geotransform"], b["geotransform"]))


def ler_mtl(caminho: str | Path) -> dict:
    """Coeficientes de reflectância TOA por banda do arquivo *_MTL.txt."""
    txt = Path(caminho).read_text(encoding="utf-8", errors="ignore")
    co = {}
    for tipo, chave in (("mult", "REFLECTANCE_MULT_BAND_"), ("add", "REFLECTANCE_ADD_BAND_")):
        for m in re.finditer(chave + r"(\d+)\s*=\s*([-\d.Ee+]+)", txt):
            co.setdefault(f"B{m.group(1)}", {})[tipo] = float(m.group(2))
    se = re.search(r"SUN_ELEVATION\s*=\s*([-\d.]+)", txt)
    return {"bandas": co, "elevacao_solar": float(se.group(1)) if se else None}


def formula_ndwi(sa: float, oa: float, sb: float, ob: float, nd_in) -> str:
    """Expressão gdal_calc do NDWI com reescala (A = verde, B = NIR). Somente números validados."""
    f = lambda v: repr(float(v))  # noqa: E731
    g = f"(A*{f(sa)}+{f(oa)})"
    n = f"(B*{f(sb)}+{f(ob)})"
    cond = f"(({g}+{n})<=0)"
    if nd_in is not None:
        cond = f"(A=={f(nd_in)})|(B=={f(nd_in)})|" + cond
    return f"where({cond},{NODATA_NDWI},clip(({g}-{n})/maximum({g}+{n},1e-9),-1,1))"


def ndwi_numpy(verde: str, nir: str, saida: str, sa=1.0, oa=0.0, sb=1.0, ob=0.0, nd_in=None, bloco=1024) -> str:
    """Alternativa em GDAL/NumPy por blocos (mesma fórmula), usada se o gdal_calc não estiver disponível."""
    dg, dn = gdal.Open(str(verde)), gdal.Open(str(nir))
    bg, bn = dg.GetRasterBand(1), dn.GetRasterBand(1)
    drv = gdal.GetDriverByName("GTiff")
    out = drv.Create(str(saida), dg.RasterXSize, dg.RasterYSize, 1, gdal.GDT_Float32,
                     ["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=IF_SAFER"])
    out.SetGeoTransform(dg.GetGeoTransform())
    out.SetProjection(dg.GetProjection())
    bo = out.GetRasterBand(1)
    bo.SetNoDataValue(NODATA_NDWI)
    for y in range(0, dg.RasterYSize, bloco):
        h = min(bloco, dg.RasterYSize - y)
        A = bg.ReadAsArray(0, y, dg.RasterXSize, h).astype("float64")
        B = bn.ReadAsArray(0, y, dg.RasterXSize, h).astype("float64")
        G, N = A * sa + oa, B * sb + ob
        s = G + N
        inval = s <= 0
        if nd_in is not None:
            inval |= (A == nd_in) | (B == nd_in)
        with np.errstate(divide="ignore", invalid="ignore"):
            r = np.clip((G - N) / np.maximum(s, 1e-9), -1, 1)
        r[inval] = NODATA_NDWI
        bo.WriteArray(r.astype("float32"), 0, y)
    bo.FlushCache()
    out = None
    return str(saida)


# ----------------------------------------------------------------- histograma e Otsu
def histograma(caminho: str | Path, classes: int = 256, faixa=(-1.0, 1.0)) -> dict:
    ds = gdal.Open(str(caminho))
    b = ds.GetRasterBand(1)
    cont = b.GetHistogram(min=faixa[0], max=faixa[1], buckets=classes, include_out_of_range=0, approx_ok=0)
    ds = None
    bordas = np.linspace(faixa[0], faixa[1], classes + 1)
    cont = [int(c) for c in cont]
    h = hashlib.sha256(json.dumps(cont).encode()).hexdigest()[:16]
    return {"classes": classes, "faixa": list(faixa), "bordas": [round(float(x), 6) for x in bordas],
            "contagens": cont, "n_validos": int(sum(cont)), "hash": h}


def otsu(hist: dict, faixa_limiar=None) -> dict:
    """Otsu clássico sobre o histograma fixo. Retorna limiar e indicadores de qualidade."""
    c = np.asarray(hist["contagens"], dtype="float64")
    bordas = np.asarray(hist["bordas"])
    centros = (bordas[:-1] + bordas[1:]) / 2
    n = c.sum()
    if n == 0:
        raise ValueError("Histograma vazio: nenhum pixel válido de NDWI")
    p = c / n
    w0 = np.cumsum(p)
    mu = np.cumsum(p * centros)
    mu_t = mu[-1]
    w1 = 1 - w0
    with np.errstate(divide="ignore", invalid="ignore"):
        sb2 = (mu_t * w0 - mu) ** 2 / (w0 * w1)
    sb2 = np.nan_to_num(sb2, nan=0.0, posinf=0.0)
    valido = np.ones_like(sb2, dtype=bool)
    valido[-1] = False
    if faixa_limiar:
        lo, hi = faixa_limiar
        valido &= (bordas[1:] >= lo) & (bordas[1:] <= hi)
    if not valido.any():
        raise ValueError("Faixa de limiar sem classes válidas")
    k = int(np.argmax(np.where(valido, sb2, -1)))
    t = float(bordas[k + 1])  # água: NDWI > t
    st2 = float(np.sum(p * (centros - mu_t) ** 2))
    W0, W1 = float(w0[k]), float(w1[k])
    m0 = float(mu[k] / W0) if W0 > 0 else float("nan")
    m1 = float((mu_t - mu[k]) / W1) if W1 > 0 else float("nan")
    v0 = float(np.sum(p[:k + 1] * (centros[:k + 1] - m0) ** 2) / W0) if W0 > 0 else 0.0
    v1 = float(np.sum(p[k + 1:] * (centros[k + 1:] - m1) ** 2) / W1) if W1 > 0 else 0.0
    eta = float(sb2[k] / st2) if st2 > 0 else 0.0
    D = float(math.sqrt(2) * abs(m1 - m0) / math.sqrt(v0 + v1)) if (v0 + v1) > 0 else float("inf")
    # profundidade do vale: 1 − h(limiar)/min(picos de cada classe) em histograma suavizado
    hs = np.convolve(c, np.ones(5) / 5, mode="same")
    pico0, pico1 = hs[:k + 1].max(initial=0), hs[k + 1:].max(initial=0)
    vale = float(1 - hs[k] / min(pico0, pico1)) if min(pico0, pico1) > 0 else 0.0
    if eta >= 0.75 and D >= 2:
        q = "boa"
    elif eta >= 0.5 and D >= 1.5:
        q = "moderada"
    else:
        q = "baixa"
    return {"metodo": "Otsu (1979), histograma fixo", "limiar": round(t, 6), "indice_classe": k,
            "sigma2_entre_classes": round(float(sb2[k]), 8), "sigma2_total": round(st2, 8),
            "separabilidade_eta": round(eta, 4), "ashman_D": round(D, 3) if math.isfinite(D) else None,
            "profundidade_vale": round(vale, 4), "fracao_agua": round(W1, 6), "fracao_nao_agua": round(W0, 6),
            "media_agua": round(m1, 4), "media_nao_agua": round(m0, 4), "qualidade": q,
            "faixa_limiar": list(faixa_limiar) if faixa_limiar else None,
            "curva_sigma2": [round(float(x), 8) for x in sb2], "histograma_hash": hist["hash"]}


def concordancia(mask_a: str, mask_b: str) -> dict:
    """Concordância entre duas máscaras binárias (ex.: MSS B4/B6 × B4/B7)."""
    a = gdal.Open(str(mask_a)).ReadAsArray()
    b = gdal.Open(str(mask_b)).ReadAsArray()
    v = (a != 255) & (b != 255)
    A, B = (a == 1) & v, (b == 1) & v
    inter, uni = int((A & B).sum()), int((A | B).sum())
    n = int(v.sum())
    po = float(((A == B) & v).sum() / n) if n else 0
    pa, pb = A.sum() / n if n else 0, B.sum() / n if n else 0
    pe = pa * pb + (1 - pa) * (1 - pb)
    kappa = (po - pe) / (1 - pe) if pe < 1 else 1.0
    return {"concordancia": round(po, 4), "kappa": round(float(kappa), 4), "iou_agua": round(inter / uni, 4) if uni else None,
            "pixels_agua_a": int(A.sum()), "pixels_agua_b": int(B.sum())}


def estatisticas_mascara(caminho: str) -> dict:
    ds = gdal.Open(str(caminho))
    gt = ds.GetGeoTransform()
    a = ds.GetRasterBand(1).ReadAsArray()
    agua = int((a == 1).sum())
    validos = int((a != 255).sum())
    px = abs(gt[1] * gt[5])
    inf = info_raster(caminho)
    area = agua * px / 1e4 if inf["projetado"] else None
    return {"pixels_agua": agua, "pixels_validos": validos, "area_pixel_m2": px if inf["projetado"] else None,
            "area_agua_ha_raster": round(area, 2) if area is not None else None}


# ----------------------------------------------------------------- produtos para o navegador
def _paleta_ndwi(v: np.ndarray) -> np.ndarray:
    """Rampa marrom → bege → azul para NDWI em [−1, 1] (RGBA)."""
    stops = np.array([-1.0, -0.4, -0.1, 0.0, 0.15, 0.4, 1.0])
    cols = np.array([[120, 72, 32], [181, 134, 79], [228, 214, 172], [240, 240, 232], [140, 196, 230],
                     [33, 113, 181], [8, 48, 107]], dtype="float64")
    out = np.zeros(v.shape + (4,), dtype="uint8")
    for i in range(3):
        out[..., i] = np.interp(v, stops, cols[:, i]).astype("uint8")
    out[..., 3] = 230
    return out


def png_web(caminho: str, saida_png: str, tipo: str, largura_max: int = 1400) -> dict:
    """Reprojeta para EPSG:4326 (memória) e grava PNG RGBA + limites geográficos."""
    inf = info_raster(caminho)
    w = min(largura_max, inf["largura"])
    ds = gdal.Warp("", str(caminho), format="MEM", dstSRS="EPSG:4326", width=w, height=0,
                   resampleAlg="near" if tipo == "mascara" else "bilinear",
                   srcNodata=NODATA_NDWI if tipo == "ndwi" else 255, dstNodata=NODATA_NDWI if tipo == "ndwi" else 255)
    gt = ds.GetGeoTransform()
    a = ds.GetRasterBand(1).ReadAsArray()
    if tipo == "ndwi":
        rgba = _paleta_ndwi(np.clip(a, -1, 1))
        rgba[a == NODATA_NDWI, 3] = 0
    else:
        rgba = np.zeros(a.shape + (4,), dtype="uint8")
        rgba[a == 1] = [0, 98, 204, 235]
        rgba[a == 0] = [0, 0, 0, 0]
    mem = gdal.GetDriverByName("MEM").Create("", a.shape[1], a.shape[0], 4, gdal.GDT_Byte)
    for i in range(4):
        mem.GetRasterBand(i + 1).WriteArray(rgba[..., i])
    gdal.GetDriverByName("PNG").CreateCopy(str(saida_png), mem)
    Path(str(saida_png) + ".aux.xml").unlink(missing_ok=True)
    x0, y1 = gt[0], gt[3]
    x1, y0 = x0 + gt[1] * a.shape[1], y1 + gt[5] * a.shape[0]
    return {"limites": [round(x0, 7), round(y0, 7), round(x1, 7), round(y1, 7)], "largura": a.shape[1], "altura": a.shape[0]}


def geojson_web(gpkg: str, saida: str, tolerancia_graus: float = 0.0002, max_feicoes: int = 6000) -> dict:
    """Polígonos em WGS84 simplificados (para visualização), ordenados por área."""
    src = ogr.Open(str(gpkg))
    lyr = src.GetLayer(0)
    dst_srs = osr.SpatialReference()
    dst_srs.ImportFromEPSG(4326)
    dst_srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    src_srs = lyr.GetSpatialRef()
    if src_srs:
        src_srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    tr = osr.CoordinateTransformation(src_srs, dst_srs) if src_srs else None
    feats = []
    for f in lyr:
        g = f.GetGeometryRef()
        if g is None:
            continue
        g = g.Clone()
        if tr:
            g.Transform(tr)
        g = g.SimplifyPreserveTopology(tolerancia_graus)
        props = {k: f.GetField(k) for k in ("id", "area_ha", "perimetro_m") if f.GetFieldIndex(k) >= 0}
        feats.append((props.get("area_ha") or 0, {"type": "Feature", "properties": props,
                                                  "geometry": json.loads(g.ExportToJson(["COORDINATE_PRECISION=6"]))}))
    feats.sort(key=lambda x: -x[0])
    total = len(feats)
    fc = {"type": "FeatureCollection", "features": [f for _, f in feats[:max_feicoes]]}
    Path(saida).write_text(json.dumps(fc, separators=(",", ":")), encoding="utf-8")
    return {"feicoes": total, "exportadas": min(total, max_feicoes)}
