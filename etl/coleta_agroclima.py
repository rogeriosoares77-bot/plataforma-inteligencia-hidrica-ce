#!/usr/bin/env python3
"""
Coleta automatizada · Inteligência Agroclimática e Impacto da Seca (Ceará)
Plataforma de Inteligência Hídrica e Desenvolvimento Econômico do Ceará

Camadas: Fonte -> API/Web -> RAW (resposta bruta versionada) -> ETL -> tabelas tratadas -> catálogo.
Prioridade: API oficial > serviço estruturado > download > scraping de página oficial.

Regras:
- respeita robots.txt e termos de uso; não contorna autenticação, CAPTCHA ou bloqueios;
- verifica certificado TLS (nunca desliga a verificação);
- limita a taxa de requisições e repete com espera crescente (retry com backoff);
- guarda a resposta bruta com data/hora, URL e hash SHA-256 antes de transformar;
- detecta mudança de estrutura (assinatura das chaves do JSON) e evita duplicidade (hash);
- atualização incremental: só pede períodos que ainda não estão no RAW.

Uso:
    python coleta_agroclima.py --saida ./dados_agroclima [--fontes sidra,sicor,sebrae]
Requer apenas a biblioteca padrão do Python 3.9+.
"""
import argparse, hashlib, json, os, sys, time, urllib.parse, urllib.request, urllib.robotparser
from datetime import datetime, timezone
from pathlib import Path

UA = "PlataformaHidricaCE-ETL/1.0 (coleta institucional; contato: CIIAGRO/FAEC-SENAR)"
PAUSA_S = 1.5           # intervalo mínimo entre requisições ao mesmo host
TENTATIVAS = 4
_ULTIMA = {}

# ---------------------------------------------------------------- fontes (catálogo de coleta)
UF = "23"  # Ceará
SIDRA = [  # (chave, tabela, variáveis, classificação, período inicial)
    ("pam_milho", 1612, "109|216|214|215", "81[2711]", 2005),
    ("pam_feijao", 1612, "109|216|214|215", "81[2702]", 2005),
    ("pam_temp", 1612, "215|216", "81[0]", 2005),
    ("pam_perm", 1613, "215|216", "82[0]", 2005),
    ("ppm_bov", 3939, "105", "79[2670]", 2005),
    ("ppm_cap", 3939, "105", "79[2681]", 2005),
    ("ppm_ovi", 3939, "105", "79[2677]", 2005),
    ("ppm_leite", 74, "106|215", "80[2682]", 2005),
    ("ppm_ovos", 74, "106|215", "80[2685]", 2005),
    ("ppm_mel", 74, "106|215", "80[2687]", 2005),
    ("ppm_valor", 74, "215", "80[0]", 2005),
    ("ppm_vacas", 94, "107", "", 2005),
    ("aquicultura", 3940, "4146|215", "654[0,32877,32887]", 2013),
    ("pevs", 289, "145", "193[0]", 2005),
    ("pib_vab", 5938, "37|513", "", 2010),
]
SICOR = "https://olinda.bcb.gov.br/olinda/servico/SICOR/versao/v2/odata/"
SICOR_RECURSOS = ["CusteioMunicipioProduto", "InvestMunicipioProduto", "RegiaoUFGenero"]
SEBRAE = ["https://observatorio.sebrae.com.br/profile/geo/ceara"]


def agora():
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def caminho_seguro(base: Path, *partes: str) -> Path:
    """Monta um caminho dentro de base e recusa qualquer saída da pasta (../, absoluto)."""
    p = (base.joinpath(*partes)).resolve()
    if base.resolve() not in p.parents and p != base.resolve():
        raise ValueError(f"caminho fora da pasta de saída: {p}")
    return p


def pode_ler(url: str) -> bool:
    """Consulta o robots.txt do host antes de qualquer scraping."""
    u = urllib.parse.urlsplit(url)
    rp = urllib.robotparser.RobotFileParser(f"{u.scheme}://{u.netloc}/robots.txt")
    try:
        rp.read()
    except Exception:
        return False   # sem robots legível: não raspar
    return rp.can_fetch(UA, url)


def baixar(url: str, timeout=90) -> tuple[int, bytes, str]:
    host = urllib.parse.urlsplit(url).netloc
    for t in range(TENTATIVAS):
        espera = PAUSA_S - (time.time() - _ULTIMA.get(host, 0))
        if espera > 0:
            time.sleep(espera)
        _ULTIMA[host] = time.time()
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json, text/html;q=0.8"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:   # TLS verificado (padrão)
                return r.status, r.read(), r.headers.get("Content-Type", "")
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 403, 404):
                return e.code, e.read() or b"", ""
            erro = f"HTTP {e.code}"
        except Exception as e:  # inclui erro de certificado: registra, não contorna
            erro = f"{type(e).__name__}: {e}"
        time.sleep(2 ** t * 2)
    return 0, erro.encode(), ""


class Raw:
    """Armazena respostas brutas versionadas e o log de coleta."""
    def __init__(self, base: Path):
        self.base = base
        self.log = caminho_seguro(base, "log_coleta.jsonl")
        self.idx_p = caminho_seguro(base, "raw", "indice.json")
        self.idx_p.parent.mkdir(parents=True, exist_ok=True)
        self.idx = json.loads(self.idx_p.read_text("utf-8")) if self.idx_p.exists() else {}

    def guardar(self, fonte, chave, url, status, corpo: bytes, ctype):
        h = hashlib.sha256(corpo).hexdigest()
        reg = {"fonte": fonte, "chave": chave, "url": url, "status": status, "coleta": agora(), "sha256": h, "bytes": len(corpo)}
        anterior = self.idx.get(f"{fonte}/{chave}")
        if anterior and anterior["sha256"] == h:
            reg["resultado"] = "sem alteração (duplicado ignorado)"
        else:
            ext = ".json" if "json" in ctype else ".html" if "html" in ctype else ".bin"
            arq = caminho_seguro(self.base, "raw", fonte, f"{chave}_{reg['coleta'][:19].replace(':', '')}{ext}")
            arq.parent.mkdir(parents=True, exist_ok=True)
            arq.write_bytes(corpo)
            reg["arquivo"] = str(arq.relative_to(self.base))
            reg["resultado"] = "nova versão" if anterior else "primeira coleta"
            if "json" in ctype and status == 200:
                try:
                    reg["assinatura"] = assinatura(json.loads(corpo))
                    if anterior and anterior.get("assinatura") and anterior["assinatura"] != reg["assinatura"]:
                        reg["alerta"] = "estrutura da resposta mudou: revisar o ETL"
                except ValueError:
                    pass
            self.idx[f"{fonte}/{chave}"] = reg
            self.idx_p.write_text(json.dumps(self.idx, ensure_ascii=False, indent=1), "utf-8")
        with self.log.open("a", encoding="utf-8") as f:
            f.write(json.dumps(reg, ensure_ascii=False) + "\n")
        return reg


def assinatura(o, prof=0):
    if prof > 3:
        return ""
    if isinstance(o, dict):
        return "{" + ",".join(f"{k}:{assinatura(v, prof + 1)}" for k, v in sorted(o.items())[:30]) + "}"
    if isinstance(o, list):
        return "[" + (assinatura(o[0], prof + 1) if o else "") + "]"
    return type(o).__name__


# ---------------------------------------------------------------- coletores
def coletar_sidra(raw: Raw, saida: Path):
    base = "https://servicodados.ibge.gov.br/api/v3/agregados"
    tabelas = {}
    for chave, tab, var, cls, a0 in SIDRA:
        st, corpo, _ = baixar(f"{base}/{tab}/periodos")
        if st != 200:
            raw.guardar("ibge", f"{chave}_periodos", f"{base}/{tab}/periodos", st, corpo, "text/plain"); continue
        periodos = [int(p["id"]) for p in json.loads(corpo) if int(p["id"]) >= a0]
        ja = set(tabelas.get(chave, {}).get("anos", []))
        destino = caminho_seguro(saida, "tratado", f"{chave}.json")
        if destino.exists():
            ja = set(json.loads(destino.read_text("utf-8")).get("anos", []))
        novos = [p for p in periodos if p not in ja]           # incremental
        if not novos:
            continue
        url = (f"{base}/{tab}/periodos/{'|'.join(map(str, novos))}/variaveis/{var}"
               f"?localidades=N6[N3[{UF}]]" + (f"&classificacao={cls}" if cls else ""))
        st, corpo, ct = baixar(url)
        reg = raw.guardar("ibge", chave, url, st, corpo, ct)
        if st != 200:
            continue
        atual = json.loads(destino.read_text("utf-8")) if destino.exists() else {"tabela": tab, "anos": [], "var": {}}
        for v in json.loads(corpo):
            for res in v["resultados"]:
                cat = "|".join(f"{k}" for c in res["classificacoes"] for k in c["categoria"]) or "total"
                for s in res["series"]:
                    for ano, val in s["serie"].items():
                        num = None if val in ("-", "...", "X", "..", None) else float(val)
                        atual["var"].setdefault(f"{v['id']}:{cat}", {}).setdefault(s["localidade"]["id"], {})[ano] = num
        atual["anos"] = sorted(set(atual["anos"]) | set(novos))
        atual.update({"fonte": "IBGE/SIDRA", "url": url, "coleta": reg["coleta"], "unidades": {v["id"]: v["unidade"] for v in json.loads(corpo)}})
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_text(json.dumps(atual, ensure_ascii=False), "utf-8")


def coletar_sicor(raw: Raw, saida: Path, ano: int):
    """Crédito rural (BCB/SICOR, OData). Pagina por $top/$skip; filtros pesados podem devolver HTTP 500."""
    for rec in SICOR_RECURSOS:
        filtro = f"startswith(codIbge,'{UF}') and AnoEmissao eq '{ano}'" if "Municipio" in rec else f"nomeUF eq 'CE' and AnoEmissao eq '{ano}'"
        skip, lote, linhas = 0, 5000, []
        while True:
            url = SICOR + rec + "?" + urllib.parse.urlencode({"$filter": filtro, "$top": lote, "$skip": skip, "$format": "json"})
            st, corpo, ct = baixar(url, timeout=180)
            raw.guardar("bcb_sicor", f"{rec}_{ano}_{skip}", url, st, corpo, ct)
            if st != 200:
                break
            v = json.loads(corpo).get("value", [])
            linhas += v
            if len(v) < lote:
                break
            skip += lote
        if linhas:
            d = caminho_seguro(saida, "tratado", f"sicor_{rec}_{ano}.json")
            d.parent.mkdir(parents=True, exist_ok=True)
            d.write_text(json.dumps(linhas, ensure_ascii=False), "utf-8")


SICOR_MICRO = "https://www.bcb.gov.br/htms/sicor/DadosBrutos/"


def coletar_sicor_microdados(raw: Raw, saida: Path, anos, uf="CE"):
    """Plano B oficial do BCB quando a API OData falha: microdados SICOR_OPERACAO_BASICA_ESTADO_<ano>.gz
    e SICOR_COP_BASICO.gz (comunicações de perda do Proagro). Lê em fluxo, guarda só a UF agregada por mês,
    finalidade, atividade e Pronaf. Os arquivos brutos (40–70 MB/ano) não são gravados, só o hash e o log."""
    import csv, gzip, io
    def tabela(nome):
        st, corpo, _ = baixar("https://www.bcb.gov.br/htms/sicor/" + nome)
        txt = corpo.decode("cp1252", "replace").splitlines()
        return {r[0].strip('"'): [c.strip('"') for c in r] for r in csv.reader(txt[1:], delimiter=";") if r}
    emp, prog = tabela("Empreendimento.csv"), tabela("Programa.csv")
    agg, refs = {}, set()
    for ano in anos:
        url = f"{SICOR_MICRO}SICOR_OPERACAO_BASICA_ESTADO_{ano}.gz"
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        h = hashlib.sha256()
        with urllib.request.urlopen(req, timeout=600) as r:
            class _T(io.RawIOBase):
                def readable(self): return True
                def readinto(self, b):
                    d = r.read(len(b)); h.update(d); b[:len(d)] = d; return len(d)
            with gzip.open(io.BufferedReader(_T()), "rt", encoding="cp1252", errors="replace") as f:
                cab = f.readline().lstrip("#").strip().split(";"); ix = {c: i for i, c in enumerate(cab)}
                for linha in f:
                    c = linha.rstrip("\n").split(";")
                    if c[ix["CD_ESTADO"]] != uf:
                        continue
                    d = c[ix["DT_EMISSAO"]]; ym = d[6:10] + "-" + d[3:5]
                    e = emp.get(c[ix["CD_EMPREENDIMENTO"]], ["", "", "", "?", "?"])
                    pron = 1 if "PRONAF" in prog.get(c[ix["CD_PROGRAMA"]], ["", ""])[1].upper() else 0
                    k = (ym, e[3], e[4], pron); a = agg.setdefault(k, [0, 0.0, 0.0])
                    a[0] += c[ix["NU_ORDEM"]] == "1"; a[1] += float(c[ix["VL_PARC_CREDITO"]] or 0); a[2] += float(c[ix["VL_AREA_FINANC"]] or 0)
                    refs.add(c[ix["REF_BACEN"]])
        raw.guardar("bcb_sicor_microdados", f"operacao_{ano}", url, 200, h.hexdigest().encode(), "text/plain")
    d = caminho_seguro(saida, "tratado", f"sicor_{uf.lower()}_mensal.json")
    d.parent.mkdir(parents=True, exist_ok=True)
    d.write_text(json.dumps([[*k, *v] for k, v in sorted(agg.items())], ensure_ascii=False), "utf-8")
    return refs


def coletar_paginas(raw: Raw, urls):
    """Scraping controlado: só páginas oficiais/institucionais e só se o robots.txt permitir."""
    for url in urls:
        if not pode_ler(url):
            raw.guardar("scraping", urllib.parse.quote(url, safe=""), url, -1, b"bloqueado por robots.txt ou robots ilegivel", "text/plain")
            continue
        st, corpo, ct = baixar(url)
        raw.guardar("scraping", urllib.parse.urlsplit(url).netloc, url, st, corpo, ct)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    ap.add_argument("--saida", default="dados_agroclima")
    ap.add_argument("--fontes", default="sidra,sicor,sebrae")
    ap.add_argument("--ano-credito", type=int, default=datetime.now().year - 1)
    a = ap.parse_args()
    saida = Path(a.saida).expanduser().resolve()
    saida.mkdir(parents=True, exist_ok=True)
    raw = Raw(saida)
    f = set(a.fontes.split(","))
    if "sidra" in f:
        coletar_sidra(raw, saida)
    if "sicor" in f:
        coletar_sicor(raw, saida, a.ano_credito)
        if not list(caminho_seguro(saida, "tratado").glob("sicor_*Municipio*")):   # API falhou: microdados oficiais
            coletar_sicor_microdados(raw, saida, range(2013, datetime.now().year + 1))
    if "sebrae" in f:
        coletar_paginas(raw, SEBRAE)
    print(f"Coleta concluída. Log: {raw.log}")


if __name__ == "__main__":
    sys.exit(main())
