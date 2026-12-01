"""Fluxos de processamento executados pelo QGIS (qgis_process) + GDAL.

Fluxo operacional completo (12 etapas):
 1 receber caminhos das bandas · 2 validar arquivos · 3 verificar SRC e resolução
 4 alinhar bandas · 5 NDWI · 6 histograma · 7 limiar Otsu · 8 máscara de água
 9 refinamento (sieve) · 10 vetorização · 11 áreas e estatísticas territoriais
 12 arquivos de saída (GeoTIFF, GeoPackage, relatório, pacote web)
"""
from __future__ import annotations

import base64
import json
import math
import shutil
import sys
from datetime import datetime
from pathlib import Path

from osgeo import gdal, ogr

from . import __version__, config, qgis_detect, validacao
from .jobs import Tarefa

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "processing" / "scripts"))
import ciiagro_ndwi_otsu as nucleo  # noqa: E402

ELIPSOIDE = "EPSG:7019"  # GRS 80 (SIRGAS 2000)
RTYPE_BYTE, RTYPE_FLOAT32 = 0, 5


# ------------------------------------------------------------------ registro de resultados
def _p(rel: str) -> Path:
    return config.pasta(rel)


def caminho_manifesto(rid: str) -> Path:
    return _p("results/reports") / f"{rid}_manifesto.json"


def carregar_resultado(rid: str) -> dict:
    validacao.id_valido(rid)
    f = caminho_manifesto(rid)
    if not f.exists():
        raise FileNotFoundError(rid)
    return json.loads(f.read_text(encoding="utf-8"))


def listar_resultados() -> list[dict]:
    out = []
    for f in sorted(_p("results/reports").glob("*_manifesto.json"), key=lambda x: x.stat().st_mtime, reverse=True):
        try:
            m = json.loads(f.read_text(encoding="utf-8"))
            out.append({k: m.get(k) for k in ("id", "tipo", "criado", "sensor", "resumo")})
        except Exception:
            continue
    return out


def arquivo_resultado(rid: str, chave: str) -> Path:
    m = carregar_resultado(rid)
    rel = (m.get("arquivos") or {}).get(chave)
    if not rel:
        raise FileNotFoundError(chave)
    p = (config.raiz() / rel).resolve()
    if not validacao.dentro(p, _p("results").resolve()) or not p.is_file():
        raise FileNotFoundError(chave)
    return p


class Ctx:
    """Acumula arquivos e metadados de um resultado."""

    def __init__(self, t: Tarefa, tipo: str):
        self.t, self.id, self.tipo = t, t.id, tipo
        self.m = {"id": t.id, "tipo": tipo, "criado": datetime.now().isoformat(timespec="seconds"),
                  "agente": __version__, "parametros": t.params, "arquivos": {}, "avisos": []}

    def arq(self, chave: str, pasta: str, nome: str) -> Path:
        p = _p(pasta) / f"{self.id}_{nome}"
        self.m["arquivos"][chave] = validacao.relativo(p)
        return p

    def aviso(self, msg: str):
        self.m["avisos"].append(msg)
        self.t.log("AVISO: " + msg)

    def salvar(self):
        self.m["algoritmos"] = self.t.algoritmos
        try:
            self.m["versoes"] = {"qgis": config.carregar().get("qgis_versao"), "gdal": gdal.__version__}
        except Exception:
            pass
        caminho_manifesto(self.id).write_text(json.dumps(self.m, ensure_ascii=False, indent=1), encoding="utf-8")
        return self.id


# ------------------------------------------------------------------ etapas
def etapa_validar(ctx: Ctx, bandas: dict) -> dict:
    infos = {}
    for papel, p in bandas.items():
        try:
            infos[papel] = nucleo.info_raster(p)
        except Exception as e:
            raise ValueError(f"Banda '{papel}' ilegível pelo GDAL: {e}")
        i = infos[papel]
        if i["bandas"] < 1:
            raise ValueError(f"Banda '{papel}' sem dados")
        ctx.t.log(f"   {papel}: {i['arquivo']} · {i['largura']}×{i['altura']} px · {i['tipo']} · {i['epsg']} · "
                  f"res {i['resolucao'][0]:.4g}")
    return infos


def etapa_crs(ctx: Ctx, infos: dict, sensor: dict):
    ref = infos["verde"]
    if not ref["crs_wkt"]:
        raise ValueError("A banda verde não possui sistema de referência")
    if not ref["projetado"]:
        ctx.aviso("SRC geográfico: áreas serão calculadas no elipsoide GRS80; recomenda-se UTM (ex.: EPSG:32724).")
    if sensor.get("pixel_m") and ref["projetado"] and abs(ref["resolucao"][0] - sensor["pixel_m"]) > 0.5 * sensor["pixel_m"]:
        ctx.aviso(f"Resolução {ref['resolucao'][0]:.1f} m difere da nominal do sensor ({sensor['pixel_m']} m)")
    ctx.m["src"] = {"epsg": ref["epsg"], "projetado": ref["projetado"], "resolucao": ref["resolucao"],
                    "extensao": ref["extensao"], "largura": ref["largura"], "altura": ref["altura"]}


def etapa_alinhar(ctx: Ctx, bandas: dict, infos: dict) -> dict:
    ref = infos["verde"]
    out = dict(bandas)
    for papel, p in bandas.items():
        if papel == "verde" or nucleo.mesma_grade(ref, infos[papel]):
            continue
        ctx.t.log(f"   {papel} fora da grade da banda verde → alinhando (gdal:warpreproject)")
        xmin, ymin, xmax, ymax = ref["extensao"]
        destino = _p("processing/temp") / f"{ctx.id}_{papel}_alinhada.tif"
        crs = ref["epsg"] or ref["crs_wkt"]
        ctx.t.qgis("gdal:warpreproject", {
            "INPUT": str(p), "TARGET_CRS": crs, "RESAMPLING": 1, "NODATA": None,
            "TARGET_RESOLUTION": ref["resolucao"][0], "TARGET_EXTENT": f"{xmin},{xmax},{ymin},{ymax} [{crs}]",
            "TARGET_EXTENT_CRS": crs, "DATA_TYPE": 0, "MULTITHREADING": True, "OUTPUT": str(destino)})
        ni = nucleo.info_raster(destino)
        if not nucleo.mesma_grade(ref, ni):  # garante grade idêntica (arredondamentos)
            gdal.Warp(str(destino), str(p), format="GTiff", dstSRS=ref["crs_wkt"], outputBounds=(xmin, ymin, xmax, ymax),
                      width=ref["largura"], height=ref["altura"], resampleAlg="bilinear")
            ctx.t.log("   ajuste fino da grade com GDAL Warp")
        out[papel] = destino
    if out == bandas:
        ctx.t.log("   bandas já alinhadas (mesmo SRC, resolução e extensão)")
    return out


def etapa_ndwi(ctx: Ctx, verde: Path, nir: Path, rotulo: str, esc: dict) -> Path:
    saida = ctx.arq(f"ndwi_{rotulo}", "results/ndwi", f"ndwi_{rotulo}.tif")
    formula = nucleo.formula_ndwi(esc["sa"], esc["oa"], esc["sb"], esc["ob"], esc["nd"])
    try:
        ctx.t.qgis("gdal:rastercalculator", {
            "INPUT_A": str(verde), "BAND_A": 1, "INPUT_B": str(nir), "BAND_B": 1, "FORMULA": formula,
            "NO_DATA": nucleo.NODATA_NDWI, "RTYPE": RTYPE_FLOAT32, "OPTIONS": "COMPRESS=DEFLATE|TILED=YES",
            "OUTPUT": str(saida)})
        metodo = "QGIS gdal:rastercalculator"
    except Exception as e:
        ctx.aviso(f"gdal:rastercalculator indisponível ({str(e)[:160]}); NDWI calculado pelo script GDAL/NumPy")
        nucleo.ndwi_numpy(verde, nir, saida, esc["sa"], esc["oa"], esc["sb"], esc["ob"], esc["nd"])
        metodo = "script GDAL/NumPy"
    ds = gdal.Open(str(saida))
    b = ds.GetRasterBand(1)
    b.SetNoDataValue(nucleo.NODATA_NDWI)
    st = b.ComputeStatistics(False)
    ds = None
    ctx.m.setdefault("ndwi", {})[rotulo] = {"formula": formula, "metodo": metodo,
                                            "min": round(st[0], 4), "max": round(st[1], 4), "media": round(st[2], 4),
                                            "desvio": round(st[3], 4)}
    ctx.t.log(f"   NDWI {rotulo}: min {st[0]:.3f} · máx {st[1]:.3f} · média {st[2]:.3f}")
    return saida


def etapa_histograma_otsu(ctx: Ctx, ndwi: Path, rotulo: str, p: dict) -> dict:
    h = nucleo.histograma(ndwi, classes=int(p.get("classes_histograma", 256)))
    ctx.t.log(f"   histograma {rotulo}: {h['classes']} classes em [-1,1] · {h['n_validos']} pixels · hash {h['hash']}")
    fl = p.get("faixa_limiar")
    o = nucleo.otsu(h, tuple(fl) if fl else None)
    if p.get("limiar_manual") is not None:
        o["limiar_otsu"] = o["limiar"]
        o["limiar"] = float(p["limiar_manual"])
        o["metodo"] = "limiar manual (Otsu calculado para referência)"
    ctx.t.log(f"   Otsu {rotulo}: limiar {o['limiar']:.4f} · η {o['separabilidade_eta']} · D {o['ashman_D']} · "
              f"qualidade {o['qualidade']}")
    f = ctx.arq(f"otsu_{rotulo}", "results/otsu", f"otsu_{rotulo}.json")
    f.write_text(json.dumps({"histograma": h, "otsu": o, "parametros": {k: p.get(k) for k in (
        "classes_histograma", "faixa_limiar", "limiar_manual")}}, ensure_ascii=False), encoding="utf-8")
    ctx.m.setdefault("otsu", {})[rotulo] = {k: v for k, v in o.items() if k != "curva_sigma2"}
    ctx.m.setdefault("histograma", {})[rotulo] = h
    return o


def etapa_mascara(ctx: Ctx, ndwi: Path, limiar: float, rotulo: str) -> Path:
    bruta = _p("processing/temp") / f"{ctx.id}_mascara_bruta_{rotulo}.tif"
    t = repr(float(limiar))
    ctx.t.qgis("gdal:rastercalculator", {
        "INPUT_A": str(ndwi), "BAND_A": 1, "FORMULA": f"where(A=={nucleo.NODATA_NDWI},255,A>{t})",
        "NO_DATA": 255, "RTYPE": RTYPE_BYTE, "OPTIONS": "COMPRESS=DEFLATE", "OUTPUT": str(bruta)})
    return bruta


def etapa_refinar(ctx: Ctx, bruta: Path, p: dict, rotulo: str) -> Path:
    saida = ctx.arq(f"mascara_{rotulo}", "results/water_masks", f"mascara_agua_{rotulo}.tif")
    inf = nucleo.info_raster(bruta)
    px_m2 = inf["resolucao"][0] * inf["resolucao"][1] if inf["projetado"] else None
    amin = float(p.get("area_minima_ha", 0.5))
    if px_m2:
        limiar_px = max(1, math.ceil(amin * 1e4 / px_m2))
    else:
        limiar_px = int(p.get("sieve_pixels", 4))
    if limiar_px > 1:
        ctx.t.qgis("gdal:sieve", {"INPUT": str(bruta), "THRESHOLD": limiar_px, "EIGHT_CONNECTEDNESS": bool(
            p.get("oito_vizinhos", True)), "NO_MASK": False, "OUTPUT": str(saida)})
        ds = gdal.Open(str(saida), gdal.GA_Update)
        ds.GetRasterBand(1).SetNoDataValue(255)
        ds = None
    else:
        shutil.copyfile(bruta, saida)
    ctx.t.log(f"   refinamento: sieve de {limiar_px} px (área mínima {amin} ha, "
              f"{'8' if p.get('oito_vizinhos', True) else '4'}-vizinhança)")
    st = nucleo.estatisticas_mascara(saida)
    st.update({"sieve_pixels": limiar_px, "area_minima_ha": amin})
    ctx.m.setdefault("mascara", {})[rotulo] = st
    return saida


def etapa_vetorizar(ctx: Ctx, mascara: Path, p: dict) -> Path:
    bruto = _p("processing/temp") / f"{ctx.id}_poligonos.gpkg"
    ctx.t.qgis("gdal:polygonize", {"INPUT": str(mascara), "BAND": 1, "FIELD": "DN",
                                   "EIGHT_CONNECTEDNESS": bool(p.get("oito_vizinhos", True)), "OUTPUT": str(bruto)})
    agua = _p("processing/temp") / f"{ctx.id}_agua.gpkg"
    ctx.t.qgis("native:extractbyexpression", {"INPUT": str(bruto), "EXPRESSION": '"DN" = 1', "OUTPUT": str(agua)})
    return agua


def etapa_areas(ctx: Ctx, agua: Path) -> Path:
    saida = ctx.arq("vetores", "results/vectors", "corpos_hidricos.gpkg")
    ctx.t.qgis("native:refactorfields", {"INPUT": str(agua), "OUTPUT": str(saida), "FIELDS_MAPPING": [
        {"expression": "@row_number + 1", "length": 0, "name": "id", "precision": 0, "type": 4},
        {"expression": "round($area / 10000, 4)", "length": 0, "name": "area_ha", "precision": 0, "type": 6},
        {"expression": "round($perimeter, 1)", "length": 0, "name": "perimetro_m", "precision": 0, "type": 6}]},
        elipsoide=ELIPSOIDE)
    ds = ogr.Open(str(saida))
    lyr = ds.GetLayer(0)
    areas = sorted((f.GetField("area_ha") or 0 for f in lyr), reverse=True)
    ds = None
    tot = sum(areas)
    classes = {"<1 ha": 0, "1–10 ha": 0, "10–100 ha": 0, "100–1000 ha": 0, "≥1000 ha": 0}
    for a in areas:
        k = "<1 ha" if a < 1 else "1–10 ha" if a < 10 else "10–100 ha" if a < 100 else "100–1000 ha" if a < 1000 else "≥1000 ha"
        classes[k] += 1
    ctx.m["vetores"] = {"n_corpos": len(areas), "area_total_ha": round(tot, 2), "maior_ha": round(areas[0], 2) if areas else 0,
                        "mediana_ha": round(areas[len(areas) // 2], 3) if areas else 0, "classes_tamanho": classes,
                        "elipsoide": "GRS 80"}
    ctx.t.log(f"   {len(areas)} corpos hídricos · área total {tot:,.1f} ha (elipsoidal)")
    return saida


def _ler_tabela(gpkg: Path, campos_id: list[str], px_m2: float | None) -> list[dict]:
    ds = ogr.Open(str(gpkg))
    lyr = ds.GetLayer(0)
    linhas = []
    for f in lyr:
        cnt = f.GetField("ag_count") or 0
        if not cnt:
            continue
        soma = f.GetField("ag_sum") or 0
        d = {c: f.GetField(c) for c in campos_id}
        d.update({"pixels_cobertos": int(cnt), "pixels_agua": int(soma),
                  "area_agua_ha": round(soma * px_m2 / 1e4, 2) if px_m2 else None,
                  "fracao_agua_pct": round(100 * soma / cnt, 3) if cnt else 0,
                  "n_corpos": int(f.GetField("n_corpos") or 0)})
        linhas.append(d)
    ds = None
    return sorted(linhas, key=lambda x: -(x["area_agua_ha"] or x["pixels_agua"]))


def etapa_territorial(ctx: Ctx, mascara: Path, vetores: Path | None):
    cfg = config.carregar()
    inf = nucleo.info_raster(mascara)
    px_m2 = inf["resolucao"][0] * inf["resolucao"][1] if inf["projetado"] else None
    cent = None
    if vetores:
        cent = _p("processing/temp") / f"{ctx.id}_centroides.gpkg"
        ctx.t.qgis("native:centroids", {"INPUT": str(vetores), "ALL_PARTS": False, "OUTPUT": str(cent)})
    res = {}
    for nivel, campos in (("municipios", ["cd_mun", "nm_mun", "bacia"]), ("bacias", ["bacia"])):
        lim = cfg["limites"].get(nivel)
        try:
            lim_p = validacao.vetor(lim)
        except Exception:
            ctx.aviso(f"Limites de {nivel} não encontrados ({lim}); estatística ignorada")
            continue
        zs = _p("processing/temp") / f"{ctx.id}_zonal_{nivel}.gpkg"
        ctx.t.qgis("native:zonalstatisticsfb", {"INPUT": str(lim_p), "INPUT_RASTER": str(mascara), "RASTER_BAND": 1,
                                                "COLUMN_PREFIX": "ag_", "STATISTICS": [0, 1], "OUTPUT": str(zs)})
        final = ctx.arq(f"estatisticas_{nivel}", "results/reports", f"estatisticas_{nivel}.gpkg")
        if cent:
            ctx.t.qgis("native:countpointsinpolygon", {"POLYGONS": str(zs), "POINTS": str(cent), "FIELD": "n_corpos",
                                                       "OUTPUT": str(final)})
        else:
            shutil.copyfile(zs, final)
        res[nivel] = _ler_tabela(final, campos, px_m2)
        ctx.t.log(f"   estatísticas por {nivel}: {len(res[nivel])} unidades com cobertura da cena")
        csv = ctx.arq(f"csv_{nivel}", "results/reports", f"estatisticas_{nivel}.csv")
        if res[nivel]:
            cols = list(res[nivel][0].keys())
            with open(csv, "w", encoding="utf-8-sig") as f:
                f.write(";".join(cols) + "\n")
                for r in res[nivel]:
                    f.write(";".join("" if r[c] is None else str(r[c]).replace(".", ",") if isinstance(r[c], float)
                                     else str(r[c]) for c in cols) + "\n")
    ctx.m["territorial"] = res
    ctx.m["territorial_metodo"] = ("Estatística zonal da máscara (QGIS native:zonalstatisticsfb) × área do pixel; "
                                   "corpos contados pelo centroide (native:countpointsinpolygon).")


def etapa_saidas(ctx: Ctx, ndwi_principal: Path | None, mascara: Path | None, vetores: Path | None, rotulo: str | None):
    """Relatório, pacote para o aplicativo web e cópia para results/ultimo (projeto QGIS)."""
    web = {}
    tmp = _p("processing/temp")
    if ndwi_principal:
        png = tmp / f"{ctx.id}_ndwi.png"
        web["ndwi"] = nucleo.png_web(ndwi_principal, png, "ndwi")
        web["ndwi"]["png_base64"] = base64.b64encode(png.read_bytes()).decode()
    if mascara:
        png = tmp / f"{ctx.id}_mascara.png"
        web["mascara"] = nucleo.png_web(mascara, png, "mascara")
        web["mascara"]["png_base64"] = base64.b64encode(png.read_bytes()).decode()
    if vetores:
        gj = ctx.arq("geojson", "results/vectors", "corpos_hidricos_wgs84.geojson")
        res = ctx.m["src"]["resolucao"][0] if ctx.m.get("src", {}).get("projetado") else 0.0003
        tol = (res / 111320) * 0.5 if ctx.m.get("src", {}).get("projetado") else 0.0002
        web["vetores"] = nucleo.geojson_web(vetores, gj, tolerancia_graus=tol)
        web["vetores"]["geojson"] = json.loads(gj.read_text(encoding="utf-8"))
    resumo = {"area_total_ha": ctx.m.get("vetores", {}).get("area_total_ha"),
              "n_corpos": ctx.m.get("vetores", {}).get("n_corpos"),
              "limiar": (ctx.m.get("otsu", {}).get(rotulo) or {}).get("limiar") if rotulo else None,
              "qualidade": (ctx.m.get("otsu", {}).get(rotulo) or {}).get("qualidade") if rotulo else None}
    ctx.m["resumo"] = resumo
    ctx.m["variante_principal"] = rotulo
    # Relatório Markdown
    md = ctx.arq("relatorio", "results/reports", "relatorio.md")
    md.write_text(relatorio_md(ctx.m), encoding="utf-8")
    # Pacote web (manifesto + imagens + polígonos + logs), sem caminhos absolutos
    pac = ctx.arq("pacote_web", "results/reports", "pacote_web.json")
    ctx.m["algoritmos"] = ctx.t.algoritmos
    ctx.m["versoes"] = {"qgis": config.carregar().get("qgis_versao"), "gdal": gdal.__version__}
    m = dict(ctx.m)
    m["web"] = web
    m["logs"] = ctx.t.logs[-400:]
    m["formato"] = "ciiagro-qgis-resultado/1"
    pac.write_text(json.dumps(m, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    # Cópias fixas para o projeto QGIS (camadas "Último processamento")
    ult = _p("results/ultimo")
    for origem, nome in ((ndwi_principal, "ndwi.tif"), (mascara, "mascara_agua.tif"), (vetores, "corpos_hidricos.gpkg")):
        if origem and Path(origem).exists():
            try:
                shutil.copyfile(origem, ult / nome)
            except OSError as e:  # arquivo aberto/travado no QGIS
                ctx.aviso(f"Não foi possível atualizar results/ultimo/{nome} ({e}); feche a camada no QGIS")
    for nivel in ("municipios", "bacias"):
        k = f"estatisticas_{nivel}"
        if k in ctx.m["arquivos"]:
            try:
                shutil.copyfile(config.raiz() / ctx.m["arquivos"][k], ult / f"{k}.gpkg")
            except OSError:
                pass
    (ult / "ultimo.json").write_text(json.dumps({"id": ctx.id, "criado": ctx.m["criado"], "resumo": resumo},
                                                ensure_ascii=False), encoding="utf-8")


def relatorio_md(m: dict) -> str:
    L = [f"# Relatório de processamento — {m['tipo']}", "", f"- Identificador: `{m['id']}`",
         f"- Data: {m['criado']}", f"- Sensor: {m.get('sensor', {}).get('nome', '—')}",
         f"- Versões: QGIS {m.get('versoes', {}).get('qgis', '?')} · GDAL {gdal.__version__} · agente {m['agente']}", ""]
    if m.get("src"):
        s = m["src"]
        L += ["## Sistema de referência", f"{s['epsg']} · resolução {s['resolucao'][0]:.2f} · {s['largura']}×{s['altura']} px", ""]
    for rot, n in (m.get("ndwi") or {}).items():
        L += [f"## NDWI {rot}", f"Método: {n['metodo']}", f"Fórmula: `{n['formula']}`",
              f"Mín {n['min']} · máx {n['max']} · média {n['media']} · desvio {n['desvio']}", ""]
    for rot, o in (m.get("otsu") or {}).items():
        L += [f"## Otsu {rot}", f"- Limiar: **{o['limiar']:.4f}** ({o['metodo']})",
              f"- Separabilidade η: {o['separabilidade_eta']} · Ashman D: {o['ashman_D']} · vale: {o['profundidade_vale']}",
              f"- Qualidade da classificação: **{o['qualidade']}** · fração de água: {100 * o['fracao_agua']:.3f}%",
              f"- Hash do histograma: `{o['histograma_hash']}`", ""]
    if m.get("comparacao_variantes"):
        c = m["comparacao_variantes"]
        L += ["## Comparação MSS B4/B6 × B4/B7", f"Concordância {c['concordancia']} · kappa {c['kappa']} · IoU {c['iou_agua']}", ""]
    if m.get("vetores"):
        v = m["vetores"]
        L += ["## Corpos hídricos", f"- Quantidade: {v['n_corpos']}", f"- Área total: {v['area_total_ha']:,} ha",
              f"- Maior: {v['maior_ha']:,} ha · mediana {v['mediana_ha']} ha", ""]
    for nivel, rows in (m.get("territorial") or {}).items():
        L += [f"## Estatísticas por {nivel}", "", "| Unidade | Área de água (ha) | % água | Corpos |", "|---|---:|---:|---:|"]
        for r in rows[:40]:
            L.append(f"| {r.get('nm_mun') or r.get('bacia')} | {r['area_agua_ha']} | {r['fracao_agua_pct']} | {r['n_corpos']} |")
        L.append("")
    if m.get("avisos"):
        L += ["## Avisos"] + [f"- {a}" for a in m["avisos"]] + [""]
    L += ["## Algoritmos QGIS executados"] + [f"- {a['algoritmo']} ({a['tempo_s']} s)" for a in m.get("algoritmos", [])]
    return "\n".join(L) + "\n"


# ------------------------------------------------------------------ parâmetros de sensor
def preparar_bandas(p: dict) -> tuple[dict, dict, list[tuple[str, str]]]:
    """Valida caminhos e define escalas por banda. Devolve (sensor, bandas, variantes[(rotulo, papel_nir)])."""
    sid = p.get("sensor", "landsat8_9_oli")
    if sid not in nucleo.SENSORES:
        raise validacao.ErroValidacao(f"Sensor desconhecido: {sid}")
    s = dict(nucleo.SENSORES[sid])
    s["id"] = sid
    bandas = {"verde": validacao.raster(p["verde"])}
    variantes = []
    if sid == "landsat2_mss":
        escolha = p.get("variante_mss", "ambas")
        if escolha not in ("B6", "B7", "ambas"):
            raise validacao.ErroValidacao("variante_mss deve ser B6, B7 ou ambas")
        if escolha in ("B6", "ambas"):
            bandas["nir_b6"] = validacao.raster(p["nir_b6"])
            variantes.append(("B4B6", "nir_b6"))
        if escolha in ("B7", "ambas"):
            bandas["nir_b7"] = validacao.raster(p["nir_b7"])
            variantes.append(("B4B7", "nir_b7"))
        principal = p.get("variante_principal", "B4B7")
        variantes.sort(key=lambda x: x[0] != principal)
    else:
        bandas["nir"] = validacao.raster(p["nir"])
        variantes.append((f"{s['verde'] or 'G'}{s['nir'][0] or 'N'}", "nir"))
    esc = float(p.get("escala", s["escala"]))
    off = float(p.get("offset", s["offset"]))
    nd = p.get("nodata_entrada", s["nodata_entrada"])
    s["escalas"] = {papel: {"escala": esc, "offset": off} for papel in bandas}
    if p.get("mtl"):
        mtl = validacao.resolver(p["mtl"], {".txt"})
        co = nucleo.ler_mtl(mtl)["bandas"]
        mapa = {"verde": s["verde"], "nir": (s["nir"] or [None])[0], "nir_b6": "B6", "nir_b7": "B7"}
        for papel in bandas:
            c = co.get(mapa.get(papel) or "")
            if c and "mult" in c:
                s["escalas"][papel] = {"escala": c["mult"], "offset": c.get("add", 0.0)}
        s["calibracao"] = "reflectância TOA (MTL)"
    s["nodata_entrada"] = None if nd in (None, "") else float(nd)
    return s, bandas, variantes


# ------------------------------------------------------------------ fluxos expostos pela API
def fluxo_teste_raster(t: Tarefa) -> str:
    """Algoritmo raster simples (teste de integração): native:createconstantrasterlayer sobre o Ceará."""
    ctx = Ctx(t, "teste_raster")
    t.passo(1, 3, "executar native:createconstantrasterlayer")
    out = ctx.arq("raster", "results/ndwi", "teste_constante.tif")
    t.qgis("native:createconstantrasterlayer", {"EXTENT": "-41.42,-37.25,-7.86,-2.78 [EPSG:4674]",
                                                 "TARGET_CRS": "EPSG:4674", "PIXEL_SIZE": 0.01, "NUMBER": 1,
                                                 "OUTPUT_TYPE": 5, "OUTPUT": str(out)})
    t.passo(2, 3, "ler raster gerado com GDAL")
    inf = nucleo.info_raster(out)
    ctx.m["raster"] = {k: inf[k] for k in ("largura", "altura", "epsg", "resolucao", "extensao", "tipo")}
    t.log(f"   raster {inf['largura']}×{inf['altura']} px · {inf['epsg']}")
    t.passo(3, 3, "gerar pacote web")
    png = _p("processing/temp") / f"{ctx.id}_teste.png"
    w = nucleo.png_web(out, png, "mascara")
    w["png_base64"] = base64.b64encode(png.read_bytes()).decode()
    ctx.m["resumo"] = {"teste": True}
    pac = ctx.arq("pacote_web", "results/reports", "pacote_web.json")
    m = dict(ctx.m)
    m["web"] = {"mascara": w}
    m["logs"] = t.logs
    m["formato"] = "ciiagro-qgis-resultado/1"
    ctx.salvar()
    m["algoritmos"], m["versoes"] = t.algoritmos, ctx.m.get("versoes")
    pac.write_text(json.dumps(m, ensure_ascii=False), encoding="utf-8")
    return ctx.id


def fluxo_ndwi(t: Tarefa, completo: bool = False) -> str:
    p = t.params
    N = 12 if completo else 6
    ctx = Ctx(t, "fluxo_completo" if completo else "ndwi")
    t.passo(1, N, "receber caminhos das bandas")
    sensor, bandas, variantes = preparar_bandas(p)
    ctx.m["sensor"] = {k: sensor.get(k) for k in ("id", "nome", "verde", "nir", "pixel_m", "nota", "escalas",
                                                   "calibracao", "nodata_entrada")}
    for papel, c in bandas.items():
        t.log(f"   {papel}: {validacao.relativo(c)}")
    t.passo(2, N, "validar arquivos")
    infos = etapa_validar(ctx, bandas)
    t.passo(3, N, "verificar sistema de referência e resolução")
    etapa_crs(ctx, infos, sensor)
    t.passo(4, N, "alinhar bandas")
    alinhadas = etapa_alinhar(ctx, bandas, infos)
    t.passo(5, N, "calcular NDWI")
    ndwis = {}
    for rotulo, papel in variantes:
        e = sensor["escalas"]
        esc = {"sa": e["verde"]["escala"], "oa": e["verde"]["offset"], "sb": e[papel]["escala"], "ob": e[papel]["offset"],
               "nd": sensor["nodata_entrada"]}
        ndwis[rotulo] = etapa_ndwi(ctx, alinhadas["verde"], alinhadas[papel], rotulo, esc)
    t.passo(6, N, "gerar histograma")
    hs = {}
    for rotulo, f in ndwis.items():
        hs[rotulo] = nucleo.histograma(f, classes=int(p.get("classes_histograma", 256)))
        ctx.m.setdefault("histograma", {})[rotulo] = hs[rotulo]
        t.log(f"   histograma {rotulo}: {hs[rotulo]['n_validos']} pixels válidos · hash {hs[rotulo]['hash']}")
    principal = variantes[0][0]
    if not completo:
        o = nucleo.otsu(hs[principal])  # limiar de referência para visualização
        ctx.m.setdefault("otsu", {})[principal] = {k: v for k, v in o.items() if k != "curva_sigma2"}
        etapa_saidas(ctx, ndwis[principal], None, None, principal)
        return ctx.salvar()
    t.passo(7, N, "calcular limiar Otsu")
    otsus = {r: etapa_histograma_otsu(ctx, f, r, p) for r, f in ndwis.items()}
    t.passo(8, N, "criar máscara de água")
    brutas = {r: etapa_mascara(ctx, ndwis[r], otsus[r]["limiar"], r) for r in ndwis}
    t.passo(9, N, "aplicar filtros de refinamento")
    masks = {r: etapa_refinar(ctx, brutas[r], p, r) for r in ndwis}
    if len(masks) == 2:
        a, b = list(masks)
        ctx.m["comparacao_variantes"] = {"variantes": [a, b], **nucleo.concordancia(masks[a], masks[b])}
        t.log(f"   comparação {a}×{b}: kappa {ctx.m['comparacao_variantes']['kappa']} · IoU {ctx.m['comparacao_variantes']['iou_agua']}")
    t.passo(10, N, "vetorizar corpos hídricos")
    agua = etapa_vetorizar(ctx, masks[principal], p)
    t.passo(11, N, "calcular áreas e estatísticas territoriais")
    vet = etapa_areas(ctx, agua)
    etapa_territorial(ctx, masks[principal], vet)
    t.passo(12, N, "gerar arquivos de saída")
    etapa_saidas(ctx, ndwis[principal], masks[principal], vet, principal)
    return ctx.salvar()


def _ndwi_de(p: dict) -> tuple[Path, dict | None]:
    if p.get("resultado_ndwi"):
        m = carregar_resultado(validacao.id_valido(p["resultado_ndwi"]))
        chave = next((k for k in m["arquivos"] if k.startswith("ndwi_")), None)
        if not chave:
            raise validacao.ErroValidacao("Resultado informado não contém NDWI")
        return arquivo_resultado(m["id"], chave), m
    if not p.get("ndwi"):
        raise validacao.ErroValidacao("Informe 'resultado_ndwi' ou 'ndwi'")
    return validacao.raster(p["ndwi"]), None


def _mascara_de(p: dict) -> Path:
    if p.get("resultado_mascara"):
        m = carregar_resultado(validacao.id_valido(p["resultado_mascara"]))
        chave = next((k for k in m["arquivos"] if k.startswith("mascara_")), None)
        if not chave:
            raise validacao.ErroValidacao("Resultado informado não contém máscara")
        return arquivo_resultado(m["id"], chave)
    if not p.get("mascara"):
        raise validacao.ErroValidacao("Informe 'resultado_mascara' ou 'mascara'")
    return validacao.raster(p["mascara"])


def fluxo_otsu(t: Tarefa) -> str:
    ctx = Ctx(t, "otsu")
    t.passo(1, 2, "ler NDWI")
    ndwi, _ = _ndwi_de(t.params)
    t.passo(2, 2, "histograma e limiar Otsu")
    etapa_histograma_otsu(ctx, ndwi, "ndwi", t.params)
    ctx.m["resumo"] = {"limiar": ctx.m["otsu"]["ndwi"]["limiar"], "qualidade": ctx.m["otsu"]["ndwi"]["qualidade"]}
    return ctx.salvar()


def fluxo_mascara(t: Tarefa) -> str:
    p = t.params
    ctx = Ctx(t, "mascara")
    t.passo(1, 4, "ler NDWI")
    ndwi, _ = _ndwi_de(p)
    ctx.m["src"] = {k: v for k, v in nucleo.info_raster(ndwi).items() if k in ("epsg", "projetado", "resolucao", "extensao",
                                                                              "largura", "altura")}
    t.passo(2, 4, "definir limiar")
    q = dict(p)
    if p.get("limiar") not in (None, "otsu"):
        q["limiar_manual"] = float(p["limiar"])  # Otsu é calculado e registrado como referência
    lim = etapa_histograma_otsu(ctx, ndwi, "ndwi", q)["limiar"]
    t.passo(3, 4, "criar máscara")
    bruta = etapa_mascara(ctx, ndwi, lim, "ndwi")
    t.passo(4, 4, "refinar máscara")
    mk = etapa_refinar(ctx, bruta, p, "ndwi")
    etapa_saidas(ctx, ndwi, mk, None, "ndwi")
    return ctx.salvar()


def fluxo_vetorizar(t: Tarefa) -> str:
    ctx = Ctx(t, "vetorizacao")
    t.passo(1, 3, "ler máscara")
    mk = _mascara_de(t.params)
    ctx.m["src"] = {k: v for k, v in nucleo.info_raster(mk).items() if k in ("epsg", "projetado", "resolucao", "extensao",
                                                                            "largura", "altura")}
    t.passo(2, 3, "vetorizar")
    agua = etapa_vetorizar(ctx, mk, t.params)
    t.passo(3, 3, "calcular áreas")
    vet = etapa_areas(ctx, agua)
    etapa_saidas(ctx, None, mk, vet, None)
    return ctx.salvar()


def fluxo_territorial(t: Tarefa) -> str:
    ctx = Ctx(t, "estatisticas_territoriais")
    t.passo(1, 2, "ler máscara e vetores")
    mk = _mascara_de(t.params)
    vet = None
    if t.params.get("resultado_vetores"):
        vet = arquivo_resultado(validacao.id_valido(t.params["resultado_vetores"]), "vetores")
    elif t.params.get("vetores"):
        vet = validacao.vetor(t.params["vetores"])
    t.passo(2, 2, "estatística zonal por município e bacia")
    etapa_territorial(ctx, mk, vet)
    ctx.m["resumo"] = {"municipios": len(ctx.m["territorial"].get("municipios", [])),
                       "bacias": len(ctx.m["territorial"].get("bacias", []))}
    return ctx.salvar()


def listar_arquivos(pasta_rel: str = "data") -> list[dict]:
    """Arquivos geoespaciais disponíveis (caminhos relativos; nunca absolutos do Windows)."""
    rel = (pasta_rel or "data").replace("\\", "/").strip("/")
    if "\x00" in rel or not (rel in ("data", "results") or rel.startswith(("data/", "results/"))):
        raise validacao.ErroValidacao("Pasta deve estar em data/ ou results/")
    base = (config.raiz() / rel).resolve()
    if not any(validacao.dentro(base, r) for r in validacao.raizes_autorizadas()) or not base.is_dir():
        raise validacao.ErroValidacao("Pasta inexistente ou não autorizada")
    out = []
    for f in sorted(base.rglob("*")):
        if not f.is_file():
            continue
        ext = f.suffix.lower()
        if ext not in validacao.EXT_RASTER | validacao.EXT_VETOR | {".txt"}:
            continue
        if ext == ".txt" and "_MTL" not in f.name.upper():
            continue
        item = {"caminho": validacao.relativo(f), "nome": f.name, "tamanho_mb": round(f.stat().st_size / 1e6, 2),
                "tipo": "raster" if ext in validacao.EXT_RASTER else "vetor" if ext in validacao.EXT_VETOR else "metadados"}
        if item["tipo"] == "raster" and len(out) < 400:
            try:
                i = nucleo.info_raster(f)
                item.update({"largura": i["largura"], "altura": i["altura"], "epsg": i["epsg"], "resolucao": i["resolucao"][0]})
            except Exception:
                item["erro"] = "ilegível"
        out.append(item)
    return out
