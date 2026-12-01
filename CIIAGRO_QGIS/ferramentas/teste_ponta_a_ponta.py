"""Teste de integração obrigatório (ponta a ponta) contra o agente em execução.

1 agente ativo (/health) · 2–3 conexão e versão do QGIS · 4 algoritmos
5 solicitação (mesma API usada pelo aplicativo) · 6 algoritmo real no QGIS
7 raster de saída · 8 recuperação do resultado (pacote web)
O passo 9 (exibir no mapa) é feito na interface: http://127.0.0.1:8765/app#clima/qgis
"""
from __future__ import annotations

import json
import sys
import time
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
CFG = json.loads((RAIZ / "config" / "agente.json").read_text(encoding="utf-8"))
BASE = f"http://127.0.0.1:{CFG['porta']}"
H = {"Authorization": "Bearer " + CFG["token"], "Content-Type": "application/json"}
REL = []


def req(metodo, rota, corpo=None):
    r = urllib.request.Request(BASE + rota, method=metodo, headers=H,
                               data=json.dumps(corpo).encode() if corpo is not None else None)
    with urllib.request.urlopen(r, timeout=300) as resp:
        return json.loads(resp.read().decode("utf-8"))


def passo(n, nome, ok, det=""):
    REL.append({"passo": n, "nome": nome, "ok": bool(ok), "detalhe": det})
    print(f"[{'OK ' if ok else 'FALHA'}] {n}. {nome} {det}")
    if not ok:
        fim(1)


def esperar(job):
    while True:
        j = req("GET", f"/processing/jobs/{job}")
        if j["estado"] in ("concluida", "erro", "cancelada"):
            return j
        time.sleep(1)


def fim(code):
    (RAIZ / "processing" / "logs" / "teste_ponta_a_ponta.json").write_text(json.dumps(REL, ensure_ascii=False, indent=1),
                                                                         encoding="utf-8")
    sys.exit(code)


def main():
    espera = int(sys.argv[sys.argv.index("--aguardar") + 1]) if "--aguardar" in sys.argv else 0
    t0 = time.time()
    while True:
        try:
            h = req("GET", "/health")
            break
        except Exception as e:
            if time.time() - t0 >= espera:
                passo(1, "Inicializar o agente local", False, f"agente não responde em {BASE}: {e}")
            time.sleep(2)
    passo(1, "Inicializar o agente local", h["status"] == "ok", h["versao"])
    v = req("GET", "/qgis/version")
    passo(2, "Confirmar conexão com o QGIS", bool(v["versao"].get("qgis")), v["executavel"])
    passo(3, "Consultar a versão", True, f"QGIS {v['versao']['qgis']} · GDAL {v['versao'].get('gdal')}"
          + ("" if v["recomendada"] else " (atenção: recomendado 3.44)"))
    a = req("GET", "/qgis/algorithms")
    passo(4, "Listar algoritmos disponíveis", a["total"] > 0 and not a["faltando"],
          f"{a['total']} algoritmos; faltando: {a['faltando'] or 'nenhum'}")
    j = req("POST", "/processing/teste-raster", {})
    passo(5, "Enviar solicitação pela API do aplicativo", "job_id" in j, j["job_id"])
    r = esperar(j["job_id"])
    passo(6, "Executar algoritmo real no QGIS", r["estado"] == "concluida",
          ", ".join(x["algoritmo"] for x in r["algoritmos_executados"]) or r.get("erro"))
    m = req("GET", f"/results/{r['resultado_id']}")
    passo(7, "Gerar arquivo raster de saída", m["raster"]["largura"] > 0,
          f"{m['arquivos']['raster']} ({m['raster']['largura']}×{m['raster']['altura']})")
    pw = req("GET", f"/results/{r['resultado_id']}/web")
    passo(8, "Recuperar o resultado (pacote web)", bool(pw["web"]["mascara"]["png_base64"]),
          f"limites {pw['web']['mascara']['limites']}")
    teste = RAIZ / "data" / "landsat" / "_teste"
    if (teste / "TESTE_L8").exists():
        j = req("POST", "/processing/pipeline", {"sensor": "landsat8_9_oli", "verde": "landsat/_teste/TESTE_L8/TESTE_L8_SR_B3.TIF",
                                                 "nir": "landsat/_teste/TESTE_L8/TESTE_L8_SR_B5.TIF", "area_minima_ha": 0.5})
        r = esperar(j["job_id"])
        ok = r["estado"] == "concluida"
        det = r.get("erro") or ""
        if ok:
            m = req("GET", f"/results/{r['resultado_id']}")
            det = (f"limiar Otsu {m['resumo']['limiar']:.3f} ({m['resumo']['qualidade']}) · {m['resumo']['n_corpos']} corpos · "
                   f"{m['resumo']['area_total_ha']:,} ha")
        passo("8b", "Fluxo NDWI/Otsu completo (Landsat 8, cena sintética)", ok, det)
    if (teste / "TESTE_L2MSS").exists():
        d = "landsat/_teste/TESTE_L2MSS/"
        j = req("POST", "/processing/pipeline", {"sensor": "landsat2_mss", "verde": d + "TESTE_LM02_B4.TIF",
                                                 "nir_b6": d + "TESTE_LM02_B6.TIF", "nir_b7": d + "TESTE_LM02_B7.TIF",
                                                 "variante_mss": "ambas", "area_minima_ha": 1})
        r = esperar(j["job_id"])
        ok = r["estado"] == "concluida"
        det = r.get("erro") or ""
        if ok:
            m = req("GET", f"/results/{r['resultado_id']}")
            c = m.get("comparacao_variantes", {})
            det = f"B4/B6 × B4/B7: kappa {c.get('kappa')} · IoU {c.get('iou_agua')} · {m['resumo']['n_corpos']} corpos"
        passo("8c", "Fluxo Landsat 2 MSS (B4/B6 e B4/B7, com alinhamento)", ok, det)
    print(f"\nPasso 9: abra {BASE}/app#clima/qgis e carregue o último resultado no mapa.")
    fim(0)


if __name__ == "__main__":
    main()
