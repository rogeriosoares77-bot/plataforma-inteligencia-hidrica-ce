"""Agente local CIIAGRO_QGIS — serviço FastAPI que integra a plataforma PIHDE-CE ao QGIS.

Uso (Windows): iniciar_agente.bat   ·   diagnóstico: diagnostico_qgis.bat
Uso direto:    python agente/main.py [--porta 8765] [--diagnostico] [--tunel] [--sem-navegador]

Segurança:
- escuta somente em 127.0.0.1; verificação do cabeçalho Host (anti DNS-rebinding);
- token Bearer obrigatório em todas as rotas, exceto /health e a interface /app;
- CORS restrito às origens configuradas;
- processos sem shell, caminhos validados contra as pastas autorizadas.
"""
from __future__ import annotations

import argparse
import json
import os
import secrets
import sys
import tempfile
import threading
import time
import webbrowser
import zipfile
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI / "_libs"))   # dependências instaladas pelo iniciar_agente.bat
sys.path.insert(0, str(AQUI.parent))

from fastapi import Depends, FastAPI, HTTPException, Request  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse  # noqa: E402
from pydantic import BaseModel, Field  # noqa: E402

from agente import __version__, config, qgis_detect, validacao  # noqa: E402
from agente import gee, pipeline, tunel  # noqa: E402
from fastapi.responses import Response  # noqa: E402
from agente.jobs import Gerenciador  # noqa: E402

CFG = config.carregar()
HOSTS = set(CFG["hosts_permitidos"])
ORIGENS = list(CFG["origens_permitidas"]) + list(CFG["tunel"].get("origens_remotas") or [])
ESTADO = {"tunel": None}

app = FastAPI(title="Agente CIIAGRO_QGIS", version=__version__,
              description="Integração da plataforma PIHDE-CE com o QGIS (qgis_process) — NDWI/Otsu")
app.add_middleware(CORSMiddleware, allow_origins=ORIGENS, allow_credentials=False,
                   allow_methods=["GET", "POST", "DELETE"], allow_headers=["Authorization", "Content-Type"], expose_headers=["X-GEE-Meta", "Content-Disposition"], max_age=600)


@app.middleware("http")
async def verificar_host(request: Request, call_next):
    host = (request.headers.get("host") or "").split(":")[0].lower()
    if host not in HOSTS:
        return JSONResponse({"detail": "Host não autorizado"}, status_code=403)
    return await call_next(request)


def autenticar(request: Request):
    h = request.headers.get("authorization", "")
    tok = h[7:] if h.lower().startswith("bearer ") else ""
    if not tok or not secrets.compare_digest(tok, CFG["token"]):
        raise HTTPException(401, "Token ausente ou inválido", headers={"WWW-Authenticate": "Bearer"})


AUT = [Depends(autenticar)]
GER: Gerenciador | None = None


def ger() -> Gerenciador:
    global GER
    if GER is None:
        GER = Gerenciador()
    return GER


def erro_validacao(fn):
    try:
        return fn()
    except validacao.ErroValidacao as e:
        raise HTTPException(422, str(e))
    except FileNotFoundError as e:
        raise HTTPException(404, f"Não encontrado: {e}")
    except KeyError as e:
        raise HTTPException(422, f"Parâmetro obrigatório ausente: {e}")


# ------------------------------------------------------------------ modelos
class ReqNDWI(BaseModel):
    sensor: str = Field("landsat8_9_oli", description="landsat8_9_oli | landsat7_etm | landsat4_5_tm | landsat2_mss | "
                                                       "sentinel2_msi | personalizado")
    verde: str
    nir: str | None = None
    nir_b6: str | None = None
    nir_b7: str | None = None
    variante_mss: str = Field("ambas", pattern="^(B6|B7|ambas)$")
    variante_principal: str = Field("B4B7", pattern="^(B4B6|B4B7)$")
    mtl: str | None = None
    escala: float | None = Field(None, gt=0, lt=1e3)
    offset: float | None = Field(None, gt=-1e3, lt=1e3)
    nodata_entrada: float | None = None
    classes_histograma: int = Field(256, ge=32, le=4096)
    faixa_limiar: list[float] | None = Field(None, min_length=2, max_length=2)
    limiar_manual: float | None = Field(None, ge=-1, le=1)
    area_minima_ha: float = Field(0.5, ge=0, le=1e5)
    oito_vizinhos: bool = True


class ReqOtsu(BaseModel):
    resultado_ndwi: str | None = None
    ndwi: str | None = None
    classes_histograma: int = Field(256, ge=32, le=4096)
    faixa_limiar: list[float] | None = Field(None, min_length=2, max_length=2)
    limiar_manual: float | None = Field(None, ge=-1, le=1)


class ReqMascara(ReqOtsu):
    limiar: float | str | None = "otsu"
    area_minima_ha: float = Field(0.5, ge=0, le=1e5)
    oito_vizinhos: bool = True


class ReqVetor(BaseModel):
    resultado_mascara: str | None = None
    mascara: str | None = None
    oito_vizinhos: bool = True


class ReqTerritorial(ReqVetor):
    resultado_vetores: str | None = None
    vetores: str | None = None


class ReqConfigQgis(BaseModel):
    caminho: str = Field(..., max_length=1024)


def _limpo(m: BaseModel) -> dict:
    d = m.model_dump(exclude_none=True)
    if isinstance(d.get("limiar"), str) and d["limiar"] != "otsu":
        try:
            d["limiar"] = float(d["limiar"])
        except ValueError:
            raise HTTPException(422, "limiar deve ser número ou 'otsu'")
    return d


def _submeter(tipo, params, fn, pre=None):
    if pre:
        erro_validacao(pre)  # valida antes de enfileirar (erros voltam na própria requisição)
    t = ger().submeter(tipo, params, fn)
    return JSONResponse({"job_id": t.id, "estado": t.estado, "acompanhar": f"/processing/jobs/{t.id}"}, status_code=202)


# ------------------------------------------------------------------ rotas
@app.get("/")
def raiz():
    return RedirectResponse("/app")


@app.get("/app", response_class=HTMLResponse)
def interface(request: Request):
    """Plataforma PIHDE-CE servida pelo agente (modo de desenvolvimento local)."""
    f = config.RAIZ_AGENTE / "web" / "plataforma.html"
    if not f.exists():
        return HTMLResponse("<h1>web/plataforma.html não encontrado</h1>", status_code=404)
    html = f.read_text(encoding="utf-8")
    host = (request.headers.get("host") or "").split(":")[0].lower()
    boot = ""
    if ESTADO["tunel"] is None and host in ("127.0.0.1", "localhost"):
        # injeta o token apenas para a página local (mesma origem); nunca no modo túnel
        d = json.dumps({"base": "", "token": CFG["token"], "modo": "local", "versao": __version__})
        boot = f"<script>window.__AGENTE_QGIS={d};</script>"
        ovr = gee.ovr_todos()
        if ovr:  # produtos recalculados no Earth Engine substituem os dados embutidos da plataforma
            boot += "<script>window.__GEE_OVR=" + json.dumps(ovr, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/") + ";</script>"
    if not html.lstrip().lower().startswith("<!doctype"):
        # o arquivo da plataforma é o corpo publicado no Artifact: envolve num documento completo
        html = ('<!doctype html><html lang="pt-BR"><meta charset="utf-8">'
                '<meta name="viewport" content="width=device-width, initial-scale=1">' + boot + html + "</html>")
    elif boot:
        i = html.lower().find("<head>")
        html = html[:i + 6] + boot + html[i + 6:] if i >= 0 else boot + html
    return HTMLResponse(html, headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
                                       "X-Content-Type-Options": "nosniff"})


def _extrair_blobs():
    """Na primeira execução, extrai web/_blob.zip (imagens embutidas da plataforma) para web/_blob."""
    z = config.RAIZ_AGENTE / "web" / "_blob.zip"
    d = config.RAIZ_AGENTE / "web" / "_blob"
    if z.is_file() and not d.is_dir():
        with zipfile.ZipFile(z) as zf:
            for n in zf.namelist():
                b = Path(n).name
                if len(b) > 33 and all(c in "0123456789abcdef" for c in b[:32]) and b[32] == "." and b[33:] in ("webp", "png", "jpg"):
                    d.mkdir(parents=True, exist_ok=True)
                    (d / b).write_bytes(zf.read(n))


_extrair_blobs()


@app.get("/_blob/{bid}")
def blob(bid: str):
    """Imagens embutidas da plataforma publicada (asset store do Artifact), servidas localmente de web/_blob."""
    if not (len(bid) == 32 and all(c in "0123456789abcdef" for c in bid)):
        raise HTTPException(404)
    for d in (config.RAIZ_AGENTE / "web" / "_blob", config.RAIZ_AGENTE.parent / "_blob"):
        for ext, mt in ((".webp", "image/webp"), (".png", "image/png"), (".jpg", "image/jpeg")):
            f = d / (bid + ext)
            if f.is_file():
                return FileResponse(f, media_type=mt, headers={"Cache-Control": "max-age=86400"})
    raise HTTPException(404)


@app.get("/health")
def health():
    return {"status": "ok", "servico": "agente-ciiagro-qgis", "versao": __version__,
            "qgis_configurado": bool(CFG.get("qgis_process")), "qgis_versao": CFG.get("qgis_versao")}


@app.get("/qgis/version", dependencies=AUT)
def qgis_version():
    try:
        exe = qgis_detect.exe_atual()
        v = qgis_detect.versao(exe)
        return {"executavel": Path(exe).name, "versao": v,
                "recomendada": v.get("qgis", "").startswith(CFG["qgis_versao_recomendada"])}
    except Exception as e:
        raise HTTPException(503, str(e))


@app.get("/qgis/algorithms", dependencies=AUT)
def qgis_algorithms(filtro: str | None = None, provedor: str | None = None):
    try:
        a = qgis_detect.algoritmos(qgis_detect.exe_atual())
    except Exception as e:
        raise HTTPException(503, str(e))
    algs = a["algoritmos"]
    if provedor:
        algs = [x for x in algs if x["provedor"] == provedor]
    if filtro:
        f = filtro.lower()
        algs = [x for x in algs if f in x["id"].lower() or f in (x["nome"] or "").lower()]
    return {"total": a["total"], "provedores": a["provedores"], "faltando": a["faltando"],
            "necessarios": qgis_detect.ALGORITMOS_NECESSARIOS, "algoritmos": algs}


@app.get("/qgis/diagnostico", dependencies=AUT)
def qgis_diagnostico():
    d = qgis_detect.diagnostico_completo()
    d["sistema"]["executavel_python"] = Path(d["sistema"]["executavel_python"]).name
    if d.get("deteccao", {}).get("caminho"):
        d["deteccao"]["caminho"] = Path(d["deteccao"]["caminho"]).name
    d["deteccao"].pop("tentativas", None)
    d["raiz_trabalho"] = "CIIAGRO_QGIS"
    return d


@app.post("/qgis/configurar", dependencies=AUT)
def qgis_configurar(req: ReqConfigQgis):
    p = Path(req.caminho)
    if p.name.lower() not in ("qgis_process.exe", "qgis_process") or not p.is_file():
        raise HTTPException(422, "Informe o caminho completo de um qgis_process(.exe) existente")
    try:
        v = qgis_detect.versao(p)
    except Exception as e:
        raise HTTPException(422, f"O executável não respondeu a --version: {e}")
    config.atualizar(qgis_process=str(p), qgis_versao=v.get("qgis"))
    CFG.update(config.carregar())
    return {"ok": True, "versao": v}


@app.get("/sensores", dependencies=AUT)
def sensores():
    return pipeline.nucleo.SENSORES


@app.get("/files", dependencies=AUT)
def files(pasta: str = "data"):
    return erro_validacao(lambda: {"pasta": pasta, "arquivos": pipeline.listar_arquivos(pasta)})


@app.post("/processing/teste-raster", dependencies=AUT, status_code=202)
def processing_teste():
    return _submeter("teste_raster", {}, pipeline.fluxo_teste_raster)


@app.post("/processing/ndwi", dependencies=AUT, status_code=202)
def processing_ndwi(req: ReqNDWI):
    p = _limpo(req)
    return _submeter("ndwi", p, lambda t: pipeline.fluxo_ndwi(t, completo=False), lambda: pipeline.preparar_bandas(p))


@app.post("/processing/pipeline", dependencies=AUT, status_code=202)
def processing_pipeline(req: ReqNDWI):
    """Fluxo operacional completo em 12 etapas (NDWI → Otsu → máscara → vetores → estatísticas)."""
    p = _limpo(req)
    return _submeter("fluxo_completo", p, lambda t: pipeline.fluxo_ndwi(t, completo=True),
                     lambda: pipeline.preparar_bandas(p))


@app.post("/processing/otsu", dependencies=AUT, status_code=202)
def processing_otsu(req: ReqOtsu):
    p = _limpo(req)
    return _submeter("otsu", p, pipeline.fluxo_otsu, lambda: pipeline._ndwi_de(p))


@app.post("/processing/water-mask", dependencies=AUT, status_code=202)
def processing_mask(req: ReqMascara):
    p = _limpo(req)
    return _submeter("mascara", p, pipeline.fluxo_mascara, lambda: pipeline._ndwi_de(p))


@app.post("/processing/vectorize", dependencies=AUT, status_code=202)
def processing_vector(req: ReqVetor):
    p = _limpo(req)
    return _submeter("vetorizacao", p, pipeline.fluxo_vetorizar, lambda: pipeline._mascara_de(p))


@app.post("/processing/territorial-statistics", dependencies=AUT, status_code=202)
def processing_territorial(req: ReqTerritorial):
    p = _limpo(req)
    return _submeter("estatisticas_territoriais", p, pipeline.fluxo_territorial, lambda: pipeline._mascara_de(p))


@app.get("/processing/jobs", dependencies=AUT)
def jobs_lista():
    ts = sorted(ger().tarefas.values(), key=lambda t: t.criada or "", reverse=True)[:100]
    return [t.para_dict(logs=False) for t in ts]


@app.get("/processing/jobs/{job_id}", dependencies=AUT)
def job(job_id: str):
    erro_validacao(lambda: validacao.id_valido(job_id))
    t = ger().obter(job_id)
    if not t:
        raise HTTPException(404, "Tarefa não encontrada")
    return t.para_dict()


@app.post("/processing/jobs/{job_id}/cancel", dependencies=AUT)
def job_cancel(job_id: str):
    erro_validacao(lambda: validacao.id_valido(job_id))
    t = ger().cancelar(job_id)
    if not t:
        raise HTTPException(404, "Tarefa não encontrada")
    return {"job_id": t.id, "estado": t.estado}


@app.get("/results", dependencies=AUT)
def resultados():
    return pipeline.listar_resultados()


@app.get("/results/{result_id}", dependencies=AUT)
def resultado(result_id: str):
    m = erro_validacao(lambda: pipeline.carregar_resultado(result_id))
    return m


@app.get("/results/{result_id}/web", dependencies=AUT)
def resultado_web(result_id: str):
    p = erro_validacao(lambda: pipeline.arquivo_resultado(result_id, "pacote_web"))
    return FileResponse(p, media_type="application/json")


@app.get("/results/{result_id}/download", dependencies=AUT)
def resultado_download(result_id: str, arquivo: str = "pacote_web"):
    if arquivo == "zip":
        m = erro_validacao(lambda: pipeline.carregar_resultado(result_id))
        tmp = Path(tempfile.gettempdir()) / f"ciiagro_{result_id}.zip"
        with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
            for chave in m["arquivos"]:
                try:
                    f = pipeline.arquivo_resultado(result_id, chave)
                    z.write(f, f.name)
                except FileNotFoundError:
                    pass
            z.write(pipeline.caminho_manifesto(result_id), f"{result_id}_manifesto.json")
        return FileResponse(tmp, filename=f"resultado_{result_id}.zip", media_type="application/zip")
    if not validacao.RE_ARQUIVO.match(arquivo or ""):
        raise HTTPException(422, "arquivo inválido")
    p = erro_validacao(lambda: pipeline.arquivo_resultado(result_id, arquivo))
    return FileResponse(p, filename=p.name)


# ------------------------------------------------------------------ Google Earth Engine
class ReqGEE(BaseModel):
    camada: str = Field(..., pattern="^(rgb|ndvi|ndwi|ndmi|hip|som|dec|asp|alt)$")
    ini: str = Field("2026-09-01", pattern=r"^\d{4}-\d{2}-\d{2}$")
    fim: str = Field("2026-11-30", pattern=r"^\d{4}-\d{2}-\d{2}$")
    nuvem: float = Field(20, ge=0, le=100)
    bbox: list[float] | None = Field(None, min_length=4, max_length=4)
    largura: int = Field(960, ge=16, le=4096)
    altura: int = Field(720, ge=16, le=4096)
    area: dict | None = None
    escala_m: float | None = Field(None, ge=5, le=5000)


class ReqSerie(BaseModel):
    camada: str = Field("ndvi", pattern="^(ndvi|ndwi|ndmi)$")
    area: dict
    ano_ini: int = Field(2019, ge=2017, le=2100)
    ano_fim: int = Field(2026, ge=2017, le=2100)
    nuvem: float = Field(40, ge=0, le=100)


def _gee(fn):
    try:
        return fn()
    except gee.ErroGEE as e:
        raise HTTPException(422, str(e))
    except HTTPException:
        raise
    except Exception as e:  # erro devolvido pelo Earth Engine (cota, memória, tempo)
        raise HTTPException(502, f"Earth Engine: {str(e)[:500]}")


@app.get("/gee/status", dependencies=AUT)
def gee_status():
    return gee.status()


@app.post("/gee/conectar", dependencies=AUT)
def gee_conectar():
    return gee.inicializar(forcar=True)


@app.post("/gee/imagem", dependencies=AUT)
def gee_imagem(req: ReqGEE):
    if not req.bbox:
        raise HTTPException(422, "bbox obrigatório")
    png, meta = _gee(lambda: gee.imagem(req.model_dump()))
    return Response(png, media_type="image/png", headers={"X-GEE-Meta": json.dumps(meta, ensure_ascii=True)[:7000], "Cache-Control": "no-store"})


@app.post("/gee/tiles", dependencies=AUT)
def gee_tiles(req: ReqGEE):
    return _gee(lambda: gee.tiles(req.model_dump()))


@app.post("/gee/estatisticas", dependencies=AUT)
def gee_estatisticas(req: ReqGEE):
    if not req.area:
        raise HTTPException(422, "area obrigatória ({geojson} ou {bbox})")
    return _gee(lambda: gee.estatisticas(req.model_dump()))


@app.post("/gee/serie", dependencies=AUT)
def gee_serie(req: ReqSerie):
    return _gee(lambda: gee.serie(req.model_dump()))


@app.post("/gee/geotiff", dependencies=AUT)
def gee_geotiff(req: ReqGEE):
    if not req.bbox:
        raise HTTPException(422, "bbox obrigatório")
    d = req.model_dump()
    if d.get("escala_m") is None:
        d.pop("escala_m")
    dados, meta = _gee(lambda: gee.geotiff(d))
    nome = f"gee_{req.camada}_{req.ini}_{req.fim}_{int(time.time())}.tif"
    gee.salvar_resultado(nome, dados)
    return Response(dados, media_type="image/tiff", headers={"Content-Disposition": f'attachment; filename="{nome}"',
                                                            "X-GEE-Meta": json.dumps(meta)})


@app.post("/gee/pacote", dependencies=AUT)
def gee_pacote(req: ReqGEE):
    if not req.bbox:
        raise HTTPException(422, "bbox obrigatório")
    p = _gee(lambda: gee.pacote(req.model_dump()))
    nome = f"gee_pacote_{req.camada}_{int(time.time())}.json"
    gee.salvar_resultado(nome, json.dumps(p).encode())
    return JSONResponse(p, headers={"Content-Disposition": f'attachment; filename="{nome}"'})


class ReqGeosat(BaseModel):
    features: list[dict] = Field(..., min_length=1, max_length=400)
    ano_ini: int = Field(2019, ge=2017, le=2100)
    ano_fim: int = Field(2026, ge=2017, le=2100)
    nuvem_chuva: float = Field(30, ge=0, le=100)
    nuvem_seca: float = Field(10, ge=0, le=100)
    escala_m: float = Field(100, ge=20, le=1000)


class ReqAcudes(BaseModel):
    itens: list[dict] = Field(..., min_length=1, max_length=40)
    nuvem: float = Field(20, ge=0, le=100)
    res_m: float = Field(20, ge=10, le=100)


class ReqDren(BaseModel):
    produto: str = Field(..., pattern="^(dren_rmf|dren_ce)$")
    bbox: list[float] = Field(..., min_length=4, max_length=4)
    W: int = Field(..., ge=16, le=4096)
    H: int = Field(..., ge=16, le=4096)
    ini: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    fim: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    nuvem: float = Field(20, ge=0, le=100)
    zq: float = Field(0.5, gt=0, le=10)
    z0: float = Field(-10, ge=-500, le=500)


@app.post("/gee/integracao/geosat", dependencies=AUT)
def gee_int_geosat(req: ReqGeosat):
    return _gee(lambda: gee.geosat_iniciar(req.model_dump()))


@app.post("/gee/integracao/acudes", dependencies=AUT)
def gee_int_acudes(req: ReqAcudes):
    for it in req.itens:
        if not (isinstance(it.get("chave"), str) and isinstance(it.get("bbox"), list) and it.get("ini") and it.get("fim")):
            raise HTTPException(422, "cada item precisa de chave, bbox, ini e fim")
    return _gee(lambda: gee.acudes_iniciar(req.model_dump()))


@app.post("/gee/integracao/drenagem", dependencies=AUT)
def gee_int_dren(req: ReqDren):
    return _gee(lambda: gee.drenagem_iniciar(req.model_dump()))


@app.get("/gee/tarefa/{tid}", dependencies=AUT)
def gee_tarefa(tid: str):
    return _gee(lambda: gee.tarefa(tid))


@app.get("/gee/integracao", dependencies=AUT)
def gee_integracao():
    return {"produtos": gee.ovr_resumo()}


@app.get("/gee/integracao/pacote", dependencies=AUT)
def gee_integracao_pacote():
    p = gee.pacote_integracao()
    return JSONResponse(p, headers={"Content-Disposition": 'attachment; filename="ciiagro_gee_integracao.json"'})


@app.delete("/gee/integracao/{produto}", dependencies=AUT)
def gee_integracao_remover(produto: str):
    _gee(lambda: gee.ovr_remover(produto))
    return {"ok": True, "produtos": gee.ovr_resumo()}


# ------------------------------------------------------------------ inicialização
def banner(porta: int):
    print("=" * 72)
    print(f" Agente CIIAGRO_QGIS {__version__} · http://127.0.0.1:{porta}")
    print(f" Pasta de trabalho : {config.raiz()}")
    print(f" qgis_process      : {CFG.get('qgis_process') or '(não detectado)'}  {CFG.get('qgis_versao') or ''}")
    print(f" Token de acesso   : {CFG['token']}")
    print(f" Interface local   : http://127.0.0.1:{porta}/app")
    print(" Documentação API  : http://127.0.0.1:%d/docs (use o token em Authorize)" % porta)
    g = gee.status()
    print(f" Earth Engine      : {'conectado · projeto ' + str(g.get('projeto')) + ' · ' + str(g.get('modo')) if g.get('ok') else 'não conectado — ' + str(g.get('erro'))[:120]}")
    print("=" * 72)


def principal():
    ap = argparse.ArgumentParser(description="Agente local CIIAGRO_QGIS")
    ap.add_argument("--porta", type=int, default=CFG["porta"])
    ap.add_argument("--diagnostico", action="store_true", help="roda qgis_process --version/list/--help e sai")
    ap.add_argument("--tunel", action="store_true", help="abre túnel autenticado (cloudflared)")
    ap.add_argument("--sem-navegador", action="store_true")
    a = ap.parse_args()
    if a.diagnostico:
        d = qgis_detect.diagnostico_completo()
        print(json.dumps(d, ensure_ascii=False, indent=2))
        rel = config.pasta("processing/logs") / "diagnostico_qgis.json"
        rel.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
        print("\nResultado gravado em", rel)
        print("DIAGNÓSTICO:", "OK" if d.get("ok") else "PENDÊNCIAS — veja acima")
        sys.exit(0 if d.get("ok") else 1)
    det = qgis_detect.detectar()
    CFG.update(config.carregar())
    if not det["caminho"]:
        print("AVISO:", det["mensagem"])
    if a.tunel or CFG["tunel"].get("habilitado"):
        def ok(url):
            HOSTS.add(url.split("//")[1])
            ESTADO["tunel"] = url
            print(f"\n Túnel ativo: {url}  (exige o token; origens CORS: {ORIGENS})\n")
        threading.Thread(target=lambda: tunel.iniciar(CFG["tunel"].get("cloudflared"), a.porta, ok), daemon=True).start()
    banner(a.porta)
    if not a.sem_navegador:
        threading.Timer(1.5, lambda: webbrowser.open(f"http://127.0.0.1:{a.porta}/app#clima/qgis")).start()
    import uvicorn
    try:
        uvicorn.run(app, host="127.0.0.1", port=a.porta, log_level="info")
    finally:
        tunel.parar()


if __name__ == "__main__":
    principal()
