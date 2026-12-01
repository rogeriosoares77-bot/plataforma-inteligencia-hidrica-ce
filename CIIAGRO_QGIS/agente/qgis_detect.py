"""Identificação automática do qgis_process (Standalone, OSGeo4W, Linux, macOS)
e diagnóstico do ambiente QGIS/GDAL.

Nada é presumido: cada candidato é testado executando `qgis_process --version`.
O caminho validado é gravado em config/agente.json ("qgis_process"). Se a
detecção falhar, o usuário informa o caminho manualmente (campo no arquivo de
configuração, variável QGIS_PROCESS ou endpoint POST /qgis/configurar).
"""
from __future__ import annotations

import glob
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from . import config

WIN = os.name == "nt"
EXE = "qgis_process.exe" if WIN else "qgis_process"

# Algoritmos exigidos pelo fluxo NDWI/Otsu
ALGORITMOS_NECESSARIOS = [
    "native:createconstantrasterlayer",  # teste raster simples
    "gdal:rastercalculator",             # NDWI e máscara
    "gdal:warpreproject",                # alinhamento de bandas
    "gdal:sieve",                        # refinamento da máscara
    "gdal:polygonize",                   # vetorização
    "native:extractbyexpression",
    "native:fieldcalculator",            # áreas
    "native:zonalstatisticsfb",          # estatísticas territoriais
    "native:centroids",
    "native:countpointsinpolygon",
]


def ambiente_qgis() -> dict:
    """Variáveis de ambiente para chamar o qgis_process sem interface gráfica."""
    env = dict(os.environ)
    env.setdefault("QT_QPA_PLATFORM", "offscreen")
    env.setdefault("PYTHONIOENCODING", "utf-8")
    env.setdefault("PYTHONUTF8", "1")
    return env


def _versao_tuple(txt: str) -> tuple:
    m = re.search(r"(\d+)\.(\d+)(?:\.(\d+))?", txt or "")
    return tuple(int(x or 0) for x in m.groups()) if m else (0, 0, 0)


def candidatos() -> list[Path]:
    """Lista ordenada de caminhos possíveis do executável."""
    cands: list[Path] = []

    def add(p):
        if p:
            p = Path(p)
            if p not in cands:
                cands.append(p)

    cfg = config.carregar()
    add(cfg.get("qgis_process"))
    add(os.environ.get("QGIS_PROCESS"))
    # Ambiente iniciado por python-qgis.bat / OSGeo4W shell
    for var in ("QGIS_PREFIX_PATH", "OSGEO4W_ROOT"):
        base = os.environ.get(var)
        if base:
            b = Path(base)
            for rel in ("bin", "apps/qgis/bin", "apps/qgis-ltr/bin", "apps/qgis-dev/bin"):
                add(b / rel / EXE)
    w = shutil.which("qgis_process")
    add(w)
    # A partir do interpretador Python em uso (apps/Python3xx/python.exe)
    exe = Path(sys.executable).resolve()
    for up in list(exe.parents)[:4]:
        for rel in ("bin", "apps/qgis/bin", "apps/qgis-ltr/bin"):
            add(up / rel / EXE)
    if WIN:
        bases = []
        for pf in filter(None, {os.environ.get("ProgramFiles"), os.environ.get("ProgramW6432"),
                                os.environ.get("ProgramFiles(x86)"), r"C:\Program Files"}):
            bases += glob.glob(os.path.join(pf, "QGIS 3*"))
        # Standalone: priorizar 3.44 e depois versões mais novas
        bases.sort(key=lambda s: (("3.44" in s), _versao_tuple(s)), reverse=True)
        for b in bases:
            for rel in ("bin", "apps/qgis/bin", "apps/qgis-ltr/bin"):
                add(Path(b) / rel / EXE)
        for b in (r"C:\OSGeo4W", r"C:\OSGeo4W64", os.path.expandvars(r"%LOCALAPPDATA%\Programs\OSGeo4W")):
            for rel in ("bin", "apps/qgis/bin", "apps/qgis-ltr/bin"):
                add(Path(b) / rel / EXE)
    elif sys.platform == "darwin":
        for b in sorted(glob.glob("/Applications/QGIS*.app"), reverse=True):
            add(Path(b) / "Contents/MacOS/bin/qgis_process")
    else:
        for b in ("/usr/bin", "/usr/local/bin", "/opt/qgis/bin"):
            add(Path(b) / "qgis_process")
    return cands


def executar(exe: str | Path, args: list[str], timeout: int = 120, entrada: str | None = None):
    """Executa o qgis_process com argumentos separados (sem shell)."""
    exe = str(exe)
    if WIN and exe.lower().endswith((".bat", ".cmd")):
        raise RuntimeError("Arquivos .bat não são executados (exigiriam shell). Inicie o agente pelo "
                           "iniciar_agente.bat e use o qgis_process.exe.")
    t0 = time.time()
    p = subprocess.run([exe, *args], input=entrada, capture_output=True, text=True, encoding="utf-8",
                       errors="replace", timeout=timeout, env=ambiente_qgis(), shell=False)
    return p.returncode, p.stdout, p.stderr, round(time.time() - t0, 2)


def _json_de(txt: str):
    i = txt.find("{")
    return json.loads(txt[i:]) if i >= 0 else None


def versao(exe) -> dict:
    rc, out, err, dt = executar(exe, ["--version"], timeout=90)
    if rc != 0:
        raise RuntimeError(f"qgis_process --version retornou {rc}: {err.strip()[-400:]}")
    info = {"bruto": out.strip(), "tempo_s": dt}
    for linha in out.splitlines():
        if ":" in linha:
            continue
        m = re.match(r"\s*QGIS\s+(\S+)", linha)
        if m and "qgis" not in info:
            info["qgis"] = m.group(1)
    for chave, padrao in {"qgis": r"QGIS\s+(\d+\.\d+\.\d+[^\s']*)", "gdal": r"GDAL/OGR version\s+(\S+)",
                          "proj": r"PROJ version\s+(\S+)", "geos": r"GEOS version\s+(\S+)",
                          "qt": r"Qt version\s+(\S+)", "python": r"Python version\s+(\S+)"}.items():
        m = re.search(padrao, out)
        if m:
            info[chave] = m.group(1)
    return info


def algoritmos(exe) -> dict:
    rc, out, err, dt = executar(exe, ["--json", "list"], timeout=180)
    d = _json_de(out)
    if rc != 0 or not d:
        raise RuntimeError(f"qgis_process list falhou ({rc}): {err.strip()[-400:]}")
    provs = {}
    algs = []
    for pid, p in d.get("providers", {}).items():
        lst = p.get("algorithms", {})
        provs[pid] = {"nome": p.get("name"), "ativo": p.get("is_active", True), "n_algoritmos": len(lst)}
        for aid, a in lst.items():
            algs.append({"id": aid, "nome": a.get("name"), "grupo": a.get("group"), "provedor": pid})
    faltando = [a for a in ALGORITMOS_NECESSARIOS if a not in {x["id"] for x in algs}]
    return {"provedores": provs, "algoritmos": algs, "total": len(algs), "faltando": faltando, "tempo_s": dt}


def ajuda(exe) -> str:
    rc, out, err, _ = executar(exe, ["--help"], timeout=60)
    return (out or err).strip()


def permissoes() -> dict:
    res = {}
    for sp in config.SUBPASTAS:
        p = config.pasta(sp)
        ok_l = os.access(p, os.R_OK)
        try:
            with tempfile.NamedTemporaryFile(dir=p, prefix=".teste_", delete=True) as f:
                f.write(b"ok")
            ok_g = True
        except OSError:
            ok_g = False
        res[sp] = {"leitura": ok_l, "gravacao": ok_g}
    return res


def gdal_python() -> dict:
    try:
        from osgeo import gdal  # noqa
        return {"disponivel": True, "versao": gdal.__version__, "drivers_gtiff_gpkg":
                bool(gdal.GetDriverByName("GTiff")) and bool(gdal.GetDriverByName("GPKG"))}
    except Exception as e:  # pragma: no cover
        return {"disponivel": False, "erro": str(e)}


def detectar(forcar: bool = False) -> dict:
    """Testa os candidatos e grava o primeiro válido na configuração."""
    cfg = config.carregar()
    tentativas = []
    for c in candidatos():
        if not c.exists():
            continue
        try:
            v = versao(c)
            tentativas.append({"caminho": str(c), "ok": True, "versao": v.get("qgis")})
            config.atualizar(qgis_process=str(c), qgis_versao=v.get("qgis"))
            return {"caminho": str(c), "versao": v, "tentativas": tentativas}
        except Exception as e:
            tentativas.append({"caminho": str(c), "ok": False, "erro": str(e)[:300]})
    return {"caminho": None, "tentativas": tentativas,
            "mensagem": "qgis_process não encontrado. Informe o caminho em config/agente.json (campo "
                        "'qgis_process') ou pela variável QGIS_PROCESS, por exemplo "
                        r"C:\Program Files\QGIS 3.44.x\apps\qgis\bin\qgis_process.exe"}


def exe_atual() -> str:
    cfg = config.carregar()
    exe = cfg.get("qgis_process")
    if not exe or not Path(exe).exists():
        r = detectar()
        exe = r["caminho"]
        if not exe:
            raise RuntimeError(r["mensagem"])
    return exe


def diagnostico_completo() -> dict:
    """Roda os três comandos iniciais exigidos (--version, list, --help) e as verificações."""
    d = {"sistema": {"so": platform.platform(), "python": sys.version.split()[0], "executavel_python": sys.executable},
         "raiz_trabalho": str(config.raiz())}
    det = detectar()
    d["deteccao"] = det
    if not det["caminho"]:
        d["ok"] = False
        return d
    exe = det["caminho"]
    v = det["versao"]
    d["qgis_version"] = v
    vt = _versao_tuple(v.get("qgis", ""))
    cfg = config.carregar()
    d["versao_ok"] = vt >= _versao_tuple(cfg["qgis_versao_minima"])
    d["versao_recomendada"] = vt[:2] == _versao_tuple(cfg["qgis_versao_recomendada"])[:2]
    try:
        a = algoritmos(exe)
        d["qgis_list"] = {"provedores": a["provedores"], "total": a["total"], "faltando": a["faltando"]}
    except Exception as e:
        d["qgis_list"] = {"erro": str(e)}
    try:
        d["qgis_help"] = ajuda(exe).splitlines()[:12]
    except Exception as e:
        d["qgis_help"] = [f"erro: {e}"]
    d["gdal_python"] = gdal_python()
    d["gdal_provedor"] = "gdal" in d.get("qgis_list", {}).get("provedores", {})
    d["permissoes"] = permissoes()
    d["ok"] = bool(d["versao_ok"] and not d.get("qgis_list", {}).get("faltando", [1]) and d["gdal_python"]["disponivel"]
                   and all(x["gravacao"] for x in d["permissoes"].values()))
    return d
