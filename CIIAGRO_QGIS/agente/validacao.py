"""Validação de caminhos e identificadores recebidos pela API.

Regras:
- Somente arquivos dentro das raízes autorizadas (data/, results/ e as pastas
  listadas em "raizes_dados_extras" na configuração).
- Caminhos relativos são resolvidos a partir de <raiz>/data.
- Extensões permitidas por tipo; sem bytes nulos; links simbólicos são
  resolvidos antes da verificação (impede fuga da raiz com '..' ou links).
"""
from __future__ import annotations

import re
from pathlib import Path

from . import config

EXT_RASTER = {".tif", ".tiff", ".vrt", ".jp2", ".img"}
EXT_VETOR = {".gpkg", ".shp", ".geojson", ".json"}
RE_ID = re.compile(r"^[0-9a-f]{16}$")
RE_ARQUIVO = re.compile(r"^[\w\-. ]{1,120}$", re.UNICODE)


class ErroValidacao(ValueError):
    pass


def raizes_autorizadas() -> list[Path]:
    cfg = config.carregar()
    rs = [config.pasta("data").resolve(), config.pasta("results").resolve()]
    for extra in cfg.get("raizes_dados_extras") or []:
        p = Path(extra).expanduser()
        if p.is_absolute() and p.exists():
            rs.append(p.resolve())
    return rs


def dentro(p: Path, raiz: Path) -> bool:
    try:
        p.relative_to(raiz)
        return True
    except ValueError:
        return False


def resolver(caminho: str, tipos: set[str], deve_existir: bool = True) -> Path:
    if not isinstance(caminho, str) or not caminho.strip():
        raise ErroValidacao("Caminho vazio")
    if "\x00" in caminho or len(caminho) > 1024:
        raise ErroValidacao("Caminho inválido")
    c = caminho.strip().replace("\\", "/")
    p = Path(c)
    if not p.is_absolute():
        if c.startswith("data/") or c.startswith("results/"):
            p = config.raiz() / c
        else:
            p = config.pasta("data") / c
    p = p.resolve()
    if not any(dentro(p, r) for r in raizes_autorizadas()):
        raise ErroValidacao(f"Caminho fora das pastas autorizadas: {caminho}")
    if p.suffix.lower() not in tipos:
        raise ErroValidacao(f"Extensão não permitida ({p.suffix}); aceitas: {', '.join(sorted(tipos))}")
    if deve_existir and not p.is_file():
        raise ErroValidacao(f"Arquivo não encontrado: {caminho}")
    return p


def raster(caminho: str) -> Path:
    return resolver(caminho, EXT_RASTER)


def vetor(caminho: str) -> Path:
    return resolver(caminho, EXT_VETOR)


def id_valido(i: str) -> str:
    if not isinstance(i, str) or not RE_ID.match(i):
        raise ErroValidacao("Identificador inválido")
    return i


def nome_arquivo(n: str) -> str:
    if not isinstance(n, str) or not RE_ARQUIVO.match(n) or n.startswith("."):
        raise ErroValidacao("Nome de arquivo inválido")
    return n


def relativo(p: Path) -> str:
    """Caminho para exibição: relativo à raiz de trabalho (nunca envia caminhos do Windows ao navegador)."""
    p = Path(p).resolve()
    r = config.raiz().resolve()
    if dentro(p, r):
        return p.relative_to(r).as_posix()
    for raiz in raizes_autorizadas():
        if dentro(p, raiz):
            return f"[extra]/{p.relative_to(raiz).as_posix()}"
    return p.name
