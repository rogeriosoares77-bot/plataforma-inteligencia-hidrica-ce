"""Conexão do agente CIIAGRO_QGIS com o Google Earth Engine (biblioteca cliente Python `earthengine-api`).

A biblioteca `ee` traduz cada operação em requisições à API REST do Earth Engine
(earthengine.googleapis.com/v1): getThumbURL / getMapId (renderização), computePixels (GeoTIFF com valores)
e computeValue (reduceRegion, séries). Todo o processamento raster acontece nos servidores do Earth Engine;
o agente só recebe PNG, GeoTIFF ou JSON.

Autenticação (feita UMA vez pelo usuário, fora da plataforma; o agente nunca recebe senha):
  - conta de usuário: autenticar_gee.bat  ->  ee.Authenticate()  (credencial em %USERPROFILE%/.config/earthengine)
  - conta de serviço: em config/agente.json -> "gee": {"conta_servico": "e-mail", "chave_json": "C:/caminho/chave.json"}
  Em ambos os casos é obrigatório um projeto Google Cloud registrado no Earth Engine: "gee": {"projeto": "meu-projeto"}.
"""
from __future__ import annotations

import base64
import json
import threading
import time
import urllib.request
from datetime import date
from pathlib import Path

from agente import config

_lock = threading.RLock()
_estado = {"ok": False, "erro": None, "projeto": None, "modo": None, "desde": None}

S2 = "COPERNICUS/S2_SR_HARMONIZED"
DEM = "COPERNICUS/DEM/GLO30"
PAL = {
    "ndvi": ["a50026", "d73027", "f46d43", "fdae61", "fee08b", "ffffbf", "d9ef8b", "a6d96a", "66bd63", "1a9850", "006837"],
    "ndwi": ["67001f", "b2182b", "d6604d", "f4a582", "fddbc7", "f7f7f7", "d1e5f0", "92c5de", "4393c3", "2166ac", "053061"],
    "ndmi": ["543005", "8c510a", "bf812d", "dfc27d", "f6e8c3", "f5f5f5", "c7eae5", "80cdc1", "35978f", "01665e", "003c30"],
    "hip": ["0b6e4f", "5fa35a", "c9d27e", "e8c46b", "c98a4b", "8b5a3c", "f2f2f2"],
    "dec": ["1a9850", "a6d96a", "fee08b", "f46d43", "a50026"],
    "asp": ["e41a1c", "ff7f00", "ffff33", "4daf4a", "00bfc4", "377eb8", "984ea3", "f781bf"],
}
FAIXA = {"ndvi": (-0.1, 0.85), "ndwi": (-0.6, 0.3), "ndmi": (-0.4, 0.5)}
CAMADAS = {"rgb", "ndvi", "ndwi", "ndmi", "hip", "som", "dec", "asp", "alt"}


class ErroGEE(Exception):
    pass


def _cfg() -> dict:
    c = config.carregar()
    g = c.get("gee") or {}
    return {"projeto": g.get("projeto"), "conta_servico": g.get("conta_servico"), "chave_json": g.get("chave_json"),
            "max_pixels_png": int(g.get("max_pixels_png") or 4096), "max_mb_geotiff": int(g.get("max_mb_geotiff") or 32)}


def inicializar(forcar: bool = False) -> dict:
    """Inicializa a sessão do Earth Engine (idempotente)."""
    with _lock:
        if _estado["ok"] and not forcar:
            return dict(_estado)
        try:
            import ee  # noqa: F401
        except ImportError:
            _estado.update(ok=False, erro="Biblioteca earthengine-api não instalada. Rode iniciar_agente.bat (instala em agente/_libs).")
            return dict(_estado)
        import ee
        c = _cfg()
        if not c["projeto"]:
            _estado.update(ok=False, erro='Defina o projeto Google Cloud registrado no Earth Engine em config/agente.json: "gee": {"projeto": "..."}')
            return dict(_estado)
        try:
            if c["conta_servico"] and c["chave_json"]:
                chave = Path(c["chave_json"]).expanduser()
                if not chave.is_file():
                    raise ErroGEE(f"Arquivo de chave não encontrado: {chave}")
                cred = ee.ServiceAccountCredentials(c["conta_servico"], str(chave))
                ee.Initialize(cred, project=c["projeto"])
                modo = "conta de serviço"
            else:
                ee.Initialize(project=c["projeto"])
                modo = "conta de usuário"
            ee.Number(1).getInfo()  # teste de ida e volta
            _estado.update(ok=True, erro=None, projeto=c["projeto"], modo=modo, desde=time.strftime("%Y-%m-%d %H:%M:%S"))
        except Exception as e:  # credencial ausente/expirada, projeto não registrado etc.
            msg = str(e)
            if "authenticate" in msg.lower() or "credentials" in msg.lower():
                msg += " — rode autenticar_gee.bat (uma vez) e reinicie o agente."
            _estado.update(ok=False, erro=msg[:600])
        return dict(_estado)


def status() -> dict:
    s = dict(_estado)
    try:
        import ee
        s["biblioteca"] = getattr(ee, "__version__", "?")
    except ImportError:
        s["biblioteca"] = None
    if not s["ok"]:
        s = {**s, **inicializar()}
    return s


def _ee():
    s = inicializar()
    if not s["ok"]:
        raise ErroGEE(s["erro"] or "Earth Engine não inicializado")
    import ee
    return ee


# ------------------------------------------------------------------ geometria e dados
def geometria(area: dict):
    """area = {"geojson": {...}} (Polygon/MultiPolygon/Feature, WGS84) ou {"bbox": [w, s, e, n]}."""
    ee = _ee()
    if area.get("geojson"):
        g = area["geojson"]
        g = g.get("geometry", g) if g.get("type") == "Feature" else g
        if g.get("type") not in ("Polygon", "MultiPolygon"):
            raise ErroGEE("geojson deve ser Polygon ou MultiPolygon em WGS84")
        return ee.Geometry(g, "EPSG:4326", False)
    b = area.get("bbox")
    if not b or len(b) != 4 or not (-75 < b[0] < b[2] < -30 and -35 < b[1] < b[3] < 6):
        raise ErroGEE("bbox inválido (esperado [oeste, sul, leste, norte] em graus, no Brasil)")
    return ee.Geometry.Rectangle(b, "EPSG:4326", False)


def _datas(ini: str, fim: str):
    d0, d1 = date.fromisoformat(ini), date.fromisoformat(fim)
    if d1 <= d0 or d0 < date(2017, 3, 28):
        raise ErroGEE("período inválido (Sentinel-2 L2A harmonizado a partir de 28/03/2017; fim depois do início)")
    return ini, fim


def s2_mosaico(geom, ini: str, fim: str, nuvem: float):
    """Mediana Sentinel-2 SR harmonizada com máscara SCL (nuvem, sombra, cirro, neve), reflectância 0–1."""
    ee = _ee()
    ini, fim = _datas(ini, fim)

    def masc(img):
        scl = img.select("SCL")
        ok = scl.neq(3).And(scl.neq(8)).And(scl.neq(9)).And(scl.neq(10)).And(scl.neq(11))
        return img.updateMask(ok).select(["B2", "B3", "B4", "B8", "B11", "B12"]).divide(10000).copyProperties(img, ["system:time_start"])

    col = (ee.ImageCollection(S2).filterBounds(geom).filterDate(ini, fim)
           .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", float(nuvem))))
    return col, col.map(masc).median()


def indice(img, nome: str):
    if nome == "ndvi":
        return img.normalizedDifference(["B8", "B4"]).rename("NDVI")
    if nome == "ndwi":
        return img.normalizedDifference(["B3", "B8"]).rename("NDWI")
    if nome == "ndmi":
        return img.normalizedDifference(["B8", "B11"]).rename("NDMI")
    raise ErroGEE("índice desconhecido")


def dem():
    ee = _ee()
    col = ee.ImageCollection(DEM).select("DEM")
    return col.mosaic().setDefaultProjection(col.first().projection()).rename("altitude")


def camada_valores(nome: str, geom, ini: str, fim: str, nuvem: float):
    """Imagem com VALORES (para estatística e GeoTIFF)."""
    ee = _ee()
    if nome in ("ndvi", "ndwi", "ndmi"):
        return indice(s2_mosaico(geom, ini, fim, nuvem)[1], nome)
    if nome == "rgb":
        return s2_mosaico(geom, ini, fim, nuvem)[1].select(["B4", "B3", "B2"])
    d = dem()
    if nome in ("hip", "alt"):
        return d
    if nome == "dec":
        return ee.Terrain.slope(d).multiply(3.14159265 / 180).tan().multiply(100).rename("declividade_pct")
    if nome == "asp":
        return ee.Terrain.aspect(d).rename("orientacao_graus")
    if nome == "som":
        return ee.Terrain.hillshade(d, 315, 45).rename("sombreamento")
    raise ErroGEE(f"camada desconhecida: {nome}")


def camada_visual(nome: str, geom, ini: str, fim: str, nuvem: float):
    """Imagem RGB pronta para PNG/tiles, com a mesma simbologia do visualizador da plataforma."""
    ee = _ee()
    if nome == "rgb":
        return s2_mosaico(geom, ini, fim, nuvem)[1].visualize(bands=["B4", "B3", "B2"], min=0.02, max=0.25, gamma=1.1)
    if nome in FAIXA:
        a, b = FAIXA[nome]
        return indice(s2_mosaico(geom, ini, fim, nuvem)[1], nome).visualize(min=a, max=b, palette=PAL[nome])
    d = dem()
    som = ee.Terrain.hillshade(d, 315, 45)
    if nome in ("hip", "alt"):
        mm = d.reduceRegion(ee.Reducer.percentile([2, 98]), geom, 90, maxPixels=1e9, bestEffort=True)
        cor = d.visualize(min=ee.Number(mm.get("altitude_p2")), max=ee.Number(mm.get("altitude_p98")), palette=PAL["hip"])
        return cor.multiply(som.divide(255).multiply(0.45).add(0.55)).uint8()
    if nome == "som":
        return som.visualize(min=0, max=255)
    if nome == "dec":
        pct = ee.Terrain.slope(d).multiply(3.14159265 / 180).tan().multiply(100)
        cls = pct.gt(3).add(pct.gt(8)).add(pct.gt(20)).add(pct.gt(45))
        return cls.visualize(min=0, max=4, palette=PAL["dec"])
    if nome == "asp":
        a = ee.Terrain.aspect(d).add(22.5).mod(360).divide(45).floor()
        plano = ee.Terrain.slope(d).lt(1.15)  # < 2 %
        return a.visualize(min=0, max=7, palette=PAL["asp"]).where(plano, ee.Image.constant([200, 200, 200]).uint8())
    raise ErroGEE(f"camada desconhecida: {nome}")


def _valida(nome, ini, fim, nuvem):
    if nome not in CAMADAS:
        raise ErroGEE(f"camada deve ser uma de {sorted(CAMADAS)}")
    if not (0 <= float(nuvem) <= 100):
        raise ErroGEE("nuvem deve estar entre 0 e 100")
    if nome not in ("hip", "som", "dec", "asp", "alt"):
        _datas(ini, fim)


def _baixar(url: str, limite_mb: int) -> bytes:
    if not url.startswith("https://earthengine.googleapis.com/"):
        raise ErroGEE("URL inesperada do Earth Engine")
    with urllib.request.urlopen(url, timeout=180) as r:
        dados = r.read(limite_mb * 1024 * 1024 + 1)
    if len(dados) > limite_mb * 1024 * 1024:
        raise ErroGEE("resultado acima do limite configurado")
    return dados


# ------------------------------------------------------------------ operações expostas pelo agente
def imagem(req: dict) -> tuple[bytes, dict]:
    """PNG renderizado no Earth Engine para um retângulo em EPSG:4326 (grade equirretangular = mesma da plataforma)."""
    nome, ini, fim, nuvem = req["camada"], req.get("ini", "2026-09-01"), req.get("fim", "2026-11-30"), req.get("nuvem", 20)
    _valida(nome, ini, fim, nuvem)
    w, h = int(req.get("largura", 960)), int(req.get("altura", 720))
    if not (16 <= w <= _cfg()["max_pixels_png"] and 16 <= h <= _cfg()["max_pixels_png"]):
        raise ErroGEE("dimensões fora do limite")
    geom = geometria({"bbox": req["bbox"]})
    vis = camada_visual(nome, geom, ini, fim, nuvem)
    url = vis.getThumbURL({"region": geom, "dimensions": f"{w}x{h}", "crs": "EPSG:4326", "format": "png"})
    meta = {"camada": nome, "periodo": [ini, fim], "nuvem_max": nuvem, "bbox": req["bbox"], "largura": w, "altura": h,
            "fonte": S2 if nome in ("rgb", "ndvi", "ndwi", "ndmi") else DEM, "gerado": time.strftime("%Y-%m-%d %H:%M:%S"),
            "processamento": "Google Earth Engine (getThumbURL, EPSG:4326)"}
    if nome in ("rgb", "ndvi", "ndwi", "ndmi"):
        col = s2_mosaico(geom, ini, fim, nuvem)[0]
        meta["cenas"] = col.size().getInfo()
        ee = _ee()
        meta["datas"] = col.aggregate_array("system:time_start").map(lambda t: ee.Date(t).format("YYYY-MM-dd")).distinct().sort().getInfo()[:60]
    return _baixar(url, 40), meta


def tiles(req: dict) -> dict:
    """Modelo de URL XYZ (getMapId) para QGIS, GeoLibre ou outro cliente de mapa."""
    nome, ini, fim, nuvem = req["camada"], req.get("ini", "2026-09-01"), req.get("fim", "2026-11-30"), req.get("nuvem", 20)
    _valida(nome, ini, fim, nuvem)
    geom = geometria(req.get("area") or {"bbox": [-41.45, -7.86, -37.25, -2.78]})
    m = camada_visual(nome, geom, ini, fim, nuvem).clip(geom).getMapId()
    return {"url": m["tile_fetcher"].url_format, "camada": nome, "periodo": [ini, fim],
            "uso_qgis": "Camada > Adicionar camada > XYZ Tiles > Nova conexão > cole a URL (válida por algumas horas)"}


def estatisticas(req: dict) -> dict:
    """Estatística zonal no polígono (propriedade CAR, município, bacia): mínimo, máximo, média, mediana, desvio, classes."""
    ee = _ee()
    nome, ini, fim, nuvem = req["camada"], req.get("ini", "2026-09-01"), req.get("fim", "2026-11-30"), req.get("nuvem", 20)
    _valida(nome, ini, fim, nuvem)
    if nome in ("rgb", "som"):
        raise ErroGEE("estatística disponível para ndvi, ndwi, ndmi, alt/hip, dec e asp")
    geom = geometria(req["area"])
    img = camada_valores(nome, geom, ini, fim, nuvem)
    escala = 10 if nome in ("ndvi", "ndwi") else 20 if nome == "ndmi" else 30
    red = (ee.Reducer.mean().combine(ee.Reducer.minMax(), "", True).combine(ee.Reducer.median(), "", True)
           .combine(ee.Reducer.stdDev(), "", True).combine(ee.Reducer.count(), "", True))
    st = img.reduceRegion(red, geom, escala, maxPixels=1e10, tileScale=4).getInfo()
    area_ha = geom.area(1).divide(1e4).getInfo()
    cortes = {"ndvi": [0, 0.2, 0.5], "ndwi": [-0.3, 0], "ndmi": [0, 0.3], "dec": [3, 8, 20, 45], "hip": [], "alt": [], "asp": []}[nome]
    classes = []
    if cortes:
        b = img.bandNames().get(0)
        v = img.select([b])
        lim = [-1e9] + cortes + [1e9]
        px = ee.Image.pixelArea().divide(1e4)
        for a, z in zip(lim[:-1], lim[1:]):
            m = v.gte(a).And(v.lt(z))
            ha = px.updateMask(m).reduceRegion(ee.Reducer.sum(), geom, escala, maxPixels=1e10, tileScale=4).values().get(0)
            classes.append({"de": a if a > -1e9 else None, "ate": z if z < 1e9 else None, "area_ha": ee.Number(ha)})
        classes = ee.List([ee.Dictionary(c) for c in classes]).getInfo()
    out = {"camada": nome, "periodo": [ini, fim] if nome in ("ndvi", "ndwi", "ndmi") else "estático (Copernicus DEM GLO-30)",
           "escala_m": escala, "area_poligono_ha": round(area_ha, 2), "estatisticas": st, "classes": classes,
           "processamento": "Google Earth Engine · reduceRegion (computeValue)"}
    if nome in ("ndvi", "ndwi", "ndmi"):
        out["cenas"] = s2_mosaico(geom, ini, fim, nuvem)[0].size().getInfo()
    return out


def serie(req: dict) -> dict:
    """Série mensal do índice no polígono, com média histórica do mesmo mês e anomalia."""
    ee = _ee()
    nome = req.get("camada", "ndvi")
    if nome not in FAIXA:
        raise ErroGEE("série disponível para ndvi, ndwi e ndmi")
    geom = geometria(req["area"])
    a0, a1 = int(req.get("ano_ini", 2019)), int(req.get("ano_fim", date.today().year))
    nuvem = float(req.get("nuvem", 40))
    meses = ee.List.sequence(0, (a1 - a0 + 1) * 12 - 1)

    def mes(i):
        d = ee.Date.fromYMD(a0, 1, 1).advance(i, "month")
        col = (ee.ImageCollection(S2).filterBounds(geom).filterDate(d, d.advance(1, "month"))
               .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", nuvem)))
        def mk(img):
            scl = img.select("SCL"); ok = scl.eq(4).Or(scl.eq(5))
            return indice(img.updateMask(ok).divide(10000), nome)
        v = ee.Algorithms.If(col.size().gt(0),
                             col.map(mk).median().reduceRegion(ee.Reducer.mean(), geom, 20, maxPixels=1e10, tileScale=4).values().get(0), None)
        return ee.Feature(None, {"mes": d.format("YYYY-MM"), "valor": v, "cenas": col.size()})

    fc = ee.FeatureCollection(meses.map(mes)).getInfo()
    rows = [{"mes": f["properties"]["mes"], "valor": f["properties"].get("valor"), "cenas": f["properties"]["cenas"]} for f in fc["features"]]
    hist = {}
    for r in rows:
        if r["valor"] is not None and int(r["mes"][:4]) < a1:
            hist.setdefault(r["mes"][5:], []).append(r["valor"])
    for r in rows:
        h = hist.get(r["mes"][5:])
        r["media_historica"] = sum(h) / len(h) if h else None
        r["anomalia"] = (r["valor"] - r["media_historica"]) if r["valor"] is not None and r["media_historica"] is not None else None
    return {"camada": nome, "anos": [a0, a1], "serie": rows, "processamento": "Google Earth Engine · composição mensal (mediana) com máscara SCL"}


def geotiff(req: dict) -> tuple[bytes, dict]:
    """GeoTIFF com VALORES (não cores) via computePixels da API REST, em EPSG:4326."""
    ee = _ee()
    nome, ini, fim, nuvem = req["camada"], req.get("ini", "2026-09-01"), req.get("fim", "2026-11-30"), req.get("nuvem", 20)
    _valida(nome, ini, fim, nuvem)
    b = req["bbox"]
    geom = geometria({"bbox": b})
    escala = float(req.get("escala_m", 10 if nome in ("rgb", "ndvi", "ndwi") else 20 if nome == "ndmi" else 30))
    lat = (b[1] + b[3]) / 2
    dx = escala / (111320 * max(0.2, abs(__import__("math").cos(__import__("math").radians(lat)))))
    dy = escala / 110574
    w, h = int(round((b[2] - b[0]) / dx)), int(round((b[3] - b[1]) / dy))
    if w * h > 16_000_000:
        raise ErroGEE(f"área grande demais para {escala} m ({w}×{h} pixels); aumente a escala ou reduza a área")
    img = camada_valores(nome, geom, ini, fim, nuvem).toFloat()
    dados = ee.data.computePixels({
        "expression": img, "fileFormat": "GEO_TIFF",
        "grid": {"dimensions": {"width": w, "height": h},
                 "affineTransform": {"scaleX": dx, "shearX": 0, "translateX": b[0], "shearY": 0, "scaleY": -dy, "translateY": b[3]},
                 "crsCode": "EPSG:4326"}})
    if len(dados) > _cfg()["max_mb_geotiff"] * 1024 * 1024:
        raise ErroGEE("GeoTIFF acima do limite configurado")
    return dados, {"camada": nome, "largura": w, "altura": h, "escala_m": escala, "crs": "EPSG:4326"}


def pacote(req: dict) -> dict:
    """Pacote JSON para a plataforma publicada (que não pode chamar o Earth Engine): PNG + enquadramento + metadados."""
    png, meta = imagem(req)
    return {"tipo": "ciiagro-gee-pacote", "versao": 1, "meta": meta, "png_base64": base64.b64encode(png).decode()}


def salvar_resultado(nome: str, dados: bytes) -> Path:
    p = config.pasta("results/gee")
    p.mkdir(parents=True, exist_ok=True)
    f = p / nome
    f.write_bytes(dados)
    return f


# ================================================================== integração completa com a plataforma
# Produtos de satélite que a plataforma exibe e que o agente recalcula no Earth Engine:
#   geosat    NDVI por município e estação (quadra chuvosa mar–mai; estação seca set–nov) + relevo (Copernicus DEM)
#   acudes    espelho d'água dos açudes (NDWI + Otsu, cena Sentinel-2 de menor nuvem no período)
#   dren_rmf  / dren_ce   insumos do motor de drenagem: MDE codificado, uso do solo (Dynamic World) e cor verdadeira
# Os resultados ficam em results/gee/ovr/<produto>.json e são injetados na página servida em /app
# (window.__GEE_OVR); para a plataforma publicada, exporte o pacote e importe-o no painel de integração.
import math
import secrets

PRODUTOS = ("geosat", "acudes", "dren_rmf", "dren_ce")
CE_BBOX = [-41.45, -7.9025, -37.1975, -2.75]
_tarefas: dict = {}


def _pasta_ovr() -> Path:
    p = config.pasta("results/gee/ovr")
    p.mkdir(parents=True, exist_ok=True)
    return p


def ovr_salvar(nome: str, obj) -> None:
    if nome not in PRODUTOS:
        raise ErroGEE("produto desconhecido")
    f = _pasta_ovr() / f"{nome}.json"
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(f)


def ovr_todos() -> dict:
    out = {}
    for n in PRODUTOS:
        f = _pasta_ovr() / f"{n}.json"
        if f.is_file():
            try:
                out[n] = json.loads(f.read_text(encoding="utf-8"))
            except ValueError:
                pass
    return out


def ovr_resumo() -> dict:
    out = {}
    for n in PRODUTOS:
        f = _pasta_ovr() / f"{n}.json"
        if f.is_file():
            out[n] = {"gerado": time.strftime("%Y-%m-%d %H:%M", time.localtime(f.stat().st_mtime)), "kb": round(f.stat().st_size / 1024)}
    return out


def ovr_remover(nome: str) -> None:
    if nome not in PRODUTOS:
        raise ErroGEE("produto desconhecido")
    f = _pasta_ovr() / f"{nome}.json"
    if f.is_file():
        f.unlink()


def pacote_integracao() -> dict:
    return {"tipo": "ciiagro-gee-integracao", "versao": 1, "gerado": time.strftime("%Y-%m-%d %H:%M:%S"),
            "projeto": _estado.get("projeto"), "produtos": ovr_todos()}


# ------------------------------------------------------------------ tarefas em segundo plano
def _iniciar(tipo: str, fn, req: dict) -> dict:
    _ee()  # falha cedo se o Earth Engine não estiver conectado
    if any(t["estado"] == "executando" for t in _tarefas.values()):
        raise ErroGEE("já existe um processamento do Earth Engine em andamento; aguarde")
    tid = secrets.token_hex(6)
    t = {"id": tid, "tipo": tipo, "estado": "executando", "progresso": 0, "etapa": "iniciando", "inicio": time.strftime("%H:%M:%S")}
    _tarefas[tid] = t

    def run():
        try:
            r = fn(t, req)
            t.update(estado="concluida", progresso=100, etapa="concluída", resultado=r)
        except Exception as e:  # noqa: BLE001
            t.update(estado="erro", erro=str(e)[:800])
    threading.Thread(target=run, daemon=True).start()
    return {"id": tid}


def tarefa(tid: str) -> dict:
    t = _tarefas.get(tid)
    if not t:
        raise ErroGEE("tarefa não encontrada (o agente foi reiniciado?)")
    return {k: v for k, v in t.items() if k != "resultado"} | ({"resumo": t["resultado"].get("_resumo")} if t.get("resultado") else {})


def _thumb(img, geom, w: int, h: int, fmt: str = "png") -> str:
    url = img.getThumbURL({"region": geom, "dimensions": f"{int(w)}x{int(h)}", "crs": "EPSG:4326", "format": fmt})
    return f"data:image/{'jpeg' if fmt == 'jpg' else fmt};base64," + base64.b64encode(_baixar(url, 30)).decode()


def _grade(b, res_m):
    lat = (b[1] + b[3]) / 2
    w = (b[2] - b[0]) * 111320 * math.cos(math.radians(lat)) / res_m
    h = (b[3] - b[1]) * 110574 / res_m
    return max(1, int(round(w))), max(1, int(round(h)))


# ------------------------------------------------------------------ 1. NDVI e relevo por município (GEOSAT)
def _getinfo_escala(fn, esc: float, t: dict | None = None):
    """getInfo com nova tentativa em escala mais grossa quando o Earth Engine estoura tempo ou memória."""
    for k in range(3):
        try:
            return fn(esc * (2 ** k)).getInfo()
        except Exception as e:  # noqa: BLE001
            m = str(e).lower()
            if k == 2 or not any(x in m for x in ("timed out", "memory", "too many", "capacity", "deadline")):
                raise
            if t is not None:
                t["etapa"] += f" (nova tentativa a {esc * 2 ** (k + 1):.0f} m)"


def _geosat(t: dict, req: dict) -> dict:
    ee = _ee()
    feats = req["features"]
    if not (1 <= len(feats) <= 400):
        raise ErroGEE("lista de municípios inválida")
    fcs = []
    lote = int(req.get("lote", 46))
    for a in range(0, len(feats), lote):
        fcs.append((a, ee.FeatureCollection([ee.Feature(ee.Geometry.MultiPolygon(f["coords"], "EPSG:4326", False), {"k": a + i})
                                             for i, f in enumerate(feats[a:a + lote])])))
    a0, a1 = int(req.get("ano_ini", 2019)), int(req.get("ano_fim", date.today().year))
    nc, ns, esc = float(req.get("nuvem_chuva", 30)), float(req.get("nuvem_seca", 10)), float(req.get("escala_m", 100))
    hoje = date.today()
    estacoes = [(f"{y}-{e}", f"{y}-{m0}", f"{y}-{m1}", lim) for y in range(a0, a1 + 1)
                for e, m0, m1, lim in (("chuva", "03-01", "06-01", nc), ("seca", "09-01", "12-01", ns))
                if date.fromisoformat(f"{y}-{m0}") <= hoje]
    N, S = len(feats), len(estacoes)
    n = [[None] * S for _ in range(N)]
    v = [[0] * S for _ in range(N)]
    h = [[None] * S for _ in range(N)]
    tl = [[""] * S for _ in range(N)]
    sc = {}
    ce = ee.Geometry.Rectangle(CE_BBOX, "EPSG:4326", False)
    passos = S * len(fcs) + len(fcs)
    feito = 0
    for j, (k, ini, fim, lim) in enumerate(estacoes):
        t["etapa"] = f"NDVI {k}"
        col = (ee.ImageCollection(S2).filterBounds(ce).filterDate(ini, fim).filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", lim)))

        def mk(img):
            scl = img.select("SCL")
            return img.normalizedDifference(["B8", "B4"]).updateMask(scl.eq(4).Or(scl.eq(5))).rename("n")
        nd = col.map(mk).median()
        img = ee.Image.cat([nd, ee.Image(1).updateMask(nd.mask()).unmask(0).rename("v"),
                            nd.lt(0).rename("c0"), nd.gte(0).And(nd.lt(0.2)).rename("c1"),
                            nd.gte(0.2).And(nd.lt(0.5)).rename("c2"), nd.gte(0.5).rename("c3")])
        info = ee.Dictionary({"cenas": col.size(), "nuvem": col.aggregate_mean("CLOUDY_PIXEL_PERCENTAGE"),
                              "d0": ee.Algorithms.If(col.size().gt(0), ee.Date(col.aggregate_min("system:time_start")).format("YYYY-MM-dd"), ""),
                              "d1": ee.Algorithms.If(col.size().gt(0), ee.Date(col.aggregate_max("system:time_start")).format("YYYY-MM-dd"), "")}).getInfo()
        sc[k] = {"GEE": [f"{info['cenas']} cenas Sentinel-2 (Earth Engine, mediana)", info["d1"] or ini, round(info["nuvem"] or 0, 1)]}
        for a, fc in fcs:
            r = _getinfo_escala(lambda e: img.reduceRegions(fc, ee.Reducer.mean(), e, tileScale=8), esc, t)
            for f in r["features"]:
                p = f["properties"]
                i = int(p["k"])
                v[i][j] = round(p.get("v") or 0, 3)
                if p.get("n") is not None and v[i][j] > 0.02:
                    n[i][j] = round(p["n"], 4)
                    h[i][j] = [round(p.get(c) or 0, 3) for c in ("c0", "c1", "c2", "c3")]
                    tl[i][j] = "GEE"
            feito += 1
            t["progresso"] = int(95 * feito / passos)
    t["etapa"] = "relevo (Copernicus DEM GLO-30)"
    d = dem()
    sl = ee.Terrain.slope(d)
    pct = sl.multiply(math.pi / 180).tan().multiply(100)
    rel = ee.Image.cat([d.rename("alt"), sl.rename("sl"), pct.lt(3).rename("d0"), pct.gte(3).And(pct.lt(8)).rename("d1"),
                        pct.gte(8).And(pct.lt(20)).rename("d2"), pct.gte(20).And(pct.lt(45)).rename("d3"), pct.gte(45).rename("d4")])
    red = ee.Reducer.mean().combine(ee.Reducer.minMax(), "", True)
    dd = [None] * N
    for a, fc in fcs:
        r = rel.reduceRegions(fc, red, 90, tileScale=8).getInfo()
        for f in r["features"]:
            p = f["properties"]
            i = int(p["k"])
            if p.get("alt_mean") is not None:
                dd[i] = [round(p["alt_mean"], 1), round(p["alt_min"], 1), round(p["alt_max"], 1), round(p["sl_mean"], 3)] + \
                        [round(p.get(f"d{c}_mean") or 0, 4) for c in range(5)] + [30, 10]
        feito += 1
        t["progresso"] = int(95 * feito / passos)
    seas = [e[0] for e in estacoes]
    sem = [feats[i].get("nome", str(feats[i]["id"])) for i in range(N) if all(x is None for x in n[i])]
    return {"ids": [f["id"] for f in feats], "seas": seas, "sc": sc, "n": n, "v": v, "h": h, "t": tl, "d": dd,
            "meta": {"processado": time.strftime("%d/%m/%Y"), "versao": "gee-1", "nuvem_chuva": nc, "nuvem_seca": ns,
                     "fonte": f"Google Earth Engine · {S2} (máscara SCL 4/5, mediana por estação) e {DEM}",
                     "projeto": _estado.get("projeto"), "escala_m": esc, "dem_itens": [DEM]},
            "_resumo": {"municipios": N, "estacoes": S, "sem_dado": sem[:20]}}


def geosat_iniciar(req: dict) -> dict:
    def fn(t, r):
        out = _geosat(t, r)
        ovr_salvar("geosat", {k: v for k, v in out.items() if k != "_resumo"})
        return out
    return _iniciar("geosat", fn, req)


# ------------------------------------------------------------------ 2. espelho d'água dos açudes (NDWI + Otsu)
def _otsu(hist: list[float]) -> dict:
    nb = len(hist)
    cent = [-1 + 2 * (i + 0.5) / nb for i in range(nb)]
    tot = sum(hist)
    if tot <= 0:
        raise ErroGEE("sem pixels válidos no recorte")
    mu = sum(c * x for c, x in zip(cent, hist)) / tot
    var = sum(x * (c - mu) ** 2 for c, x in zip(cent, hist)) / tot
    best, bi, w0, s0 = -1, 0, 0.0, 0.0
    for i in range(nb - 1):
        w0 += hist[i]
        s0 += hist[i] * cent[i]
        w1 = tot - w0
        if w0 == 0 or w1 == 0:
            continue
        m0, m1 = s0 / w0, (mu * tot - s0) / w1
        sb = (w0 / tot) * (w1 / tot) * (m0 - m1) ** 2
        if sb > best:
            best, bi = sb, i
    lim = -1 + 2 * (bi + 1) / nb
    a = [(c, x) for c, x in zip(cent, hist) if c > lim]
    b = [(c, x) for c, x in zip(cent, hist) if c <= lim]
    def mv(p):
        w = sum(x for _, x in p) or 1
        m = sum(c * x for c, x in p) / w
        return m, sum(x * (c - m) ** 2 for c, x in p) / w, w
    ma, va, wa = mv(a)
    mb, vb, _ = mv(b)
    return {"limiar": lim, "eta": best / var if var else 0, "D": math.sqrt(2) * abs(ma - mb) / math.sqrt(va + vb) if va + vb else 0,
            "fracao_agua": wa / tot, "media_agua": ma, "media_nao_agua": mb}


def acude(req: dict) -> dict:
    ee = _ee()
    b = req["bbox"]
    geom = geometria({"bbox": b})
    ini, fim = _datas(req["ini"], req["fim"])
    res = float(req.get("res_m", 20))
    col = (ee.ImageCollection(S2).filterBounds(geom).filterDate(ini, fim)
           .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", float(req.get("nuvem", 20)))))
    if col.size().getInfo() == 0:
        raise ErroGEE("nenhuma cena Sentinel-2 no período com esse limite de nuvens")
    # dia com menor nuvem média nas cenas que cobrem o recorte
    dia = ee.Date(col.sort("CLOUDY_PIXEL_PERCENTAGE").first().get("system:time_start")).format("YYYY-MM-dd").getInfo()
    dcol = col.filterDate(dia, ee.Date(dia).advance(1, "day"))
    meta = dcol.map(lambda i: ee.Feature(None, {"id": i.get("PRODUCT_ID"), "date": ee.Date(i.get("system:time_start")).format("YYYY-MM-dd'T'HH:mm:ss'Z'"),
                                                "cloud": i.get("CLOUDY_PIXEL_PERCENTAGE")})).getInfo()
    img = dcol.mosaic()
    scl = img.select("SCL")
    nuv = scl.eq(3).Or(scl.eq(8)).Or(scl.eq(9)).Or(scl.eq(10))
    ndwi = img.normalizedDifference(["B3", "B8"]).rename("w")
    val = ndwi.updateMask(nuv.Not())
    hraw = val.reduceRegion(ee.Reducer.fixedHistogram(-1, 1, 256), geom, res, maxPixels=1e10, tileScale=4).get("w").getInfo()
    hist = [int(r[1]) for r in hraw]
    o = _otsu(hist)
    agua = val.gt(o["limiar"])
    px = ee.Image.pixelArea()
    vec = agua.selfMask().reduceToVectors(geometry=geom, scale=res, geometryType="polygon", eightConnected=True,
                                         maxPixels=1e10, tileScale=4, bestEffort=False)
    vec = vec.map(lambda f: f.set("a", f.geometry().area(1)))
    maior = ee.Feature(vec.sort("a", False).first())
    cont = ee.Dictionary({
        "agua": px.updateMask(agua).reduceRegion(ee.Reducer.sum(), geom, res, maxPixels=1e10, tileScale=4).get("area"),
        "esp": maior.get("a"),
        "nuv": nuv.selfMask().reduceRegion(ee.Reducer.count(), geom, res, maxPixels=1e10, tileScale=4).get("SCL"),
    }).getInfo()
    W, H = _grade(b, res)
    tw = min(720, W)
    th = max(1, int(round(tw * H / W)))
    esp = ee.Image(0).byte().paint(ee.FeatureCollection([maior]), 1)
    tc = img.select(["B4", "B3", "B2"]).visualize(min=200, max=2500, gamma=1.1)
    ndi = ndwi.visualize(min=-0.6, max=0.4, palette=["8c510a", "bf812d", "dfc27d", "f6e8c3", "c7eae5", "5ab4ac", "2166ac", "053061"]) \
        .where(nuv, ee.Image.constant([255, 255, 255]).uint8())
    mk = ee.Image.constant([236, 236, 230]).uint8().where(agua.unmask(0), ee.Image.constant([90, 174, 97]).uint8()) \
        .where(esp.And(agua.unmask(0)), ee.Image.constant([0, 104, 55]).uint8()).where(nuv, ee.Image.constant([170, 170, 170]).uint8())
    return {"dia": dia, "res_m": res, "W": W, "H": H, "bbox": b, "lonlat": b,
            "meta": [{"id": f["properties"]["id"], "date": f["properties"]["date"], "cloud": f["properties"]["cloud"]} for f in meta["features"]],
            "hist": hist, "otsu": o, "area_agua_ha": round((cont.get("agua") or 0) / 1e4, 2), "area_espelho_ha": round((cont.get("esp") or 0) / 1e4, 2),
            "px_nuvem": int(cont.get("nuv") or 0), "validos": int(sum(hist)),
            "img": {"tc": _thumb(tc, geom, tw, th), "ndi": _thumb(ndi, geom, tw, th), "mk": _thumb(mk, geom, tw, th)},
            "fonte": "Google Earth Engine", "periodo": [ini, fim]}


def acudes_iniciar(req: dict) -> dict:
    def fn(t, r):
        itens = r["itens"]  # [{"chave": "cast_seca", "bbox": [...], "ini": ..., "fim": ...}]
        atual = ovr_todos().get("acudes", {})
        for i, it in enumerate(itens):
            t["etapa"] = f"açude {it['chave']}"
            atual[it["chave"]] = acude({**it, "nuvem": r.get("nuvem", 20), "res_m": r.get("res_m", 20)})
            t["progresso"] = int(95 * (i + 1) / len(itens))
            ovr_salvar("acudes", atual)
        return {"_resumo": {k: {"dia": v["dia"], "espelho_ha": v["area_espelho_ha"]} for k, v in atual.items()}}
    return _iniciar("acudes", fn, req)


# ------------------------------------------------------------------ 3. insumos do motor de drenagem
DW_CLASSE = [1, 5, 4, 4, 4, 4, 2, 3, 4]  # Dynamic World (água, árvores, grama, veg. alagada, cultivo, arbusto, construído, solo, neve) -> classes do motor


def drenagem(t: dict, req: dict) -> dict:
    ee = _ee()
    b, W, H = req["bbox"], int(req["W"]), int(req["H"])
    if not (16 <= W <= 4096 and 16 <= H <= 4096):
        raise ErroGEE("grade inválida")
    geom = geometria({"bbox": b})
    ini, fim = _datas(req["ini"], req["fim"])
    zq, z0 = float(req.get("zq", 0.5)), float(req.get("z0", -10))
    t["etapa"] = "MDE"
    v = dem().subtract(z0).divide(zq).round().clamp(0, 65535)
    demv = ee.Image.cat([v.divide(256).floor(), v.mod(256), ee.Image(0)]).rename(["r", "g", "b"]).visualize(bands=["r", "g", "b"], min=0, max=255)
    t["progresso"] = 20
    t["etapa"] = "uso do solo (Dynamic World)"
    dw = ee.ImageCollection("GOOGLE/DYNAMICWORLD/V1").filterBounds(geom).filterDate(ini, fim).select("label")
    if dw.size().getInfo() == 0:
        raise ErroGEE("sem cenas Dynamic World no período")
    cls = dw.mode().remap(list(range(9)), DW_CLASSE).rename("c")
    clsv = ee.Image.cat([cls, ee.Image(0), ee.Image(0)]).rename(["r", "g", "b"]).visualize(bands=["r", "g", "b"], min=0, max=255)
    t["progresso"] = 45
    t["etapa"] = "cor verdadeira Sentinel-2"
    col, med = s2_mosaico(geom, ini, fim, float(req.get("nuvem", 20)))
    tcv = med.visualize(bands=["B4", "B3", "B2"], min=0.02, max=0.25, gamma=1.1)
    n = col.size().getInfo()
    out = {"bb": b, "W": W, "H": H, "zq": zq, "z0": z0,
           "dem": _thumb(demv, geom, W, H), "cls": _thumb(clsv, geom, W, H), "tc": _thumb(tcv, geom, W, H, "jpg"),
           "s2": [f"{n} cenas Sentinel-2 SR harmonizado ({ini} a {fim})"],
           "fonte_dem": "Copernicus DEM GLO-30 via Google Earth Engine (COPERNICUS/DEM/GLO30)",
           "fonte_s2": f"Uso do solo: Google Dynamic World V1 (moda {ini} a {fim}); cor verdadeira: mediana de {n} cenas Sentinel-2 L2A (Earth Engine)",
           "nota": f"Dados recalculados no Google Earth Engine (projeto {_estado.get('projeto')}): MDE Copernicus GLO-30 e uso do solo Google Dynamic World V1 (classe mais frequente de {ini} a {fim}), na mesma grade do motor ({W} × {H}).",
           "selo": f"MDE Copernicus GLO-30 · Dynamic World {ini[:4]}–{fim[:4]} · Earth Engine"}
    return out


def drenagem_iniciar(req: dict) -> dict:
    nome = req.get("produto")
    if nome not in ("dren_rmf", "dren_ce"):
        raise ErroGEE("produto deve ser dren_rmf ou dren_ce")

    def fn(t, r):
        out = drenagem(t, r)
        ovr_salvar(nome, out)
        return {"_resumo": {"grade": [out["W"], out["H"]], "fonte": out["fonte_s2"]}}
    return _iniciar(nome, fn, req)
