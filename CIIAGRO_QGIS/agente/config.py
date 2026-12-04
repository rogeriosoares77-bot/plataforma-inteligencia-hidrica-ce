"""Configuração local do agente: arquivo JSON em <raiz>/config/agente.json.

A raiz padrão é a pasta CIIAGRO_QGIS (pai da pasta 'agente'). Ela pode ser
alterada pela variável de ambiente CIIAGRO_QGIS_RAIZ ou pelo campo
"raiz_trabalho" do arquivo de configuração. A árvore de diretórios exigida é
criada automaticamente (não se presume que exista).
"""
from __future__ import annotations

import json
import os
import secrets
import threading
from pathlib import Path

RAIZ_AGENTE = Path(__file__).resolve().parent.parent
ARQ_CONFIG = Path(os.environ.get("CIIAGRO_QGIS_CONFIG", RAIZ_AGENTE / "config" / "agente.json"))

SUBPASTAS = [
    "config",
    "data/landsat",
    "data/limites_territoriais",
    "data/hidrografia",
    "processing/scripts",
    "processing/temp",
    "processing/logs",
    "results/ndwi",
    "results/otsu",
    "results/water_masks",
    "results/vectors",
    "results/reports",
    "results/ultimo",
    "results/gee",
]

PADRAO = {
    "versao_config": 1,
    "raiz_trabalho": None,            # None = pasta CIIAGRO_QGIS
    "host": "127.0.0.1",              # nunca 0.0.0.0: o serviço é local
    "porta": 8765,
    "qgis_process": None,             # preenchido pela detecção automática ou manualmente
    "qgis_versao": None,
    "qgis_versao_minima": "3.28",
    "qgis_versao_recomendada": "3.44",
    "token": None,                    # gerado no primeiro uso
    "origens_permitidas": ["http://127.0.0.1:8765", "http://localhost:8765"],
    "hosts_permitidos": ["127.0.0.1", "localhost"],
    "max_tarefas_simultaneas": 1,
    "timeout_algoritmo_s": 3600,
    "raizes_dados_extras": [],        # outras pastas de imagens autorizadas (ex.: D:/Landsat)
    "limites": {
        "municipios": "data/limites_territoriais/municipios_ce.gpkg",
        "bacias": "data/limites_territoriais/bacias_ce.gpkg",
    },
    "gee": {
        "projeto": None,              # projeto Google Cloud registrado no Earth Engine (obrigatório)
        "conta_servico": None,        # opcional: e-mail da conta de serviço
        "chave_json": None,           # opcional: caminho da chave JSON (fora do repositório)
        "max_pixels_png": 4096,
        "max_mb_geotiff": 32,
    },
    "tunel": {
        "habilitado": False,
        "cloudflared": None,          # caminho do cloudflared.exe (opcional)
        "origens_remotas": [],        # ex.: ["https://plataforma.minhaorganizacao.org"]
    },
}

_lock = threading.RLock()
_cfg: dict | None = None


def _mesclar(base: dict, novo: dict) -> dict:
    out = dict(base)
    for k, v in (novo or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _mesclar(out[k], v)
        else:
            out[k] = v
    return out


def carregar() -> dict:
    global _cfg
    with _lock:
        if _cfg is not None:
            return _cfg
        dados = {}
        if ARQ_CONFIG.exists():
            dados = json.loads(ARQ_CONFIG.read_text(encoding="utf-8"))
        _cfg = _mesclar(PADRAO, dados)
        proj = os.environ.get("CIIAGRO_GEE_PROJETO", "").strip()
        if proj and all(ch.isalnum() or ch in "-_" for ch in proj) and not _cfg["gee"].get("projeto"):
            _cfg["gee"]["projeto"] = proj   # definido por conectar_gee.bat
        if not _cfg.get("token"):
            _cfg["token"] = secrets.token_urlsafe(32)
        criar_estrutura(_cfg)
        salvar(_cfg)
        return _cfg


def salvar(cfg: dict | None = None) -> None:
    with _lock:
        cfg = cfg or _cfg
        ARQ_CONFIG.parent.mkdir(parents=True, exist_ok=True)
        tmp = ARQ_CONFIG.with_suffix(".tmp")
        tmp.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, ARQ_CONFIG)


def atualizar(**campos) -> dict:
    cfg = carregar()
    with _lock:
        cfg.update(campos)
        salvar(cfg)
    return cfg


def raiz(cfg: dict | None = None) -> Path:
    cfg = cfg or carregar()
    r = os.environ.get("CIIAGRO_QGIS_RAIZ") or cfg.get("raiz_trabalho")
    return Path(r).expanduser().resolve() if r else RAIZ_AGENTE


def pasta(rel: str) -> Path:
    return raiz() / rel


def criar_estrutura(cfg: dict) -> list[str]:
    """Cria (se faltarem) todas as subpastas exigidas; devolve as criadas."""
    r = Path(os.environ.get("CIIAGRO_QGIS_RAIZ") or cfg.get("raiz_trabalho") or RAIZ_AGENTE).expanduser().resolve()
    criadas = []
    for sp in SUBPASTAS:
        p = r / sp
        if not p.exists():
            p.mkdir(parents=True, exist_ok=True)
            criadas.append(str(p))
    return criadas
