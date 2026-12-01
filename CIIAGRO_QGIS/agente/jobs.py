"""Gerenciador de tarefas assíncronas e execução de algoritmos via qgis_process.

- Cada solicitação gera uma tarefa com identificador único (uuid4 hex).
- Estados: na_fila → executando → concluida | erro | cancelada.
- Logs com horário, progresso e etapa atual; gravados em processing/logs/<id>.log
  e o estado em processing/logs/<id>.json (sobrevivem ao reinício do agente).
- Cancelamento: sinaliza a tarefa e encerra o processo qgis_process em curso.
- Os algoritmos são chamados com argumentos separados e parâmetros em JSON pela
  entrada padrão (`qgis_process --json run <alg> -`), sem shell.
"""
from __future__ import annotations

import json
import subprocess
import threading
import time
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

from . import config, qgis_detect

ESTADOS_FINAIS = {"concluida", "erro", "cancelada"}


class Cancelada(Exception):
    pass


class Tarefa:
    def __init__(self, tipo: str, params: dict):
        self.id = uuid.uuid4().hex[:16]
        self.tipo = tipo
        self.params = params
        self.estado = "na_fila"
        self.criada = datetime.now().isoformat(timespec="seconds")
        self.iniciada = None
        self.finalizada = None
        self.progresso = 0
        self.etapa = "aguardando"
        self.logs: list[str] = []
        self.erro = None
        self.resultado_id = None
        self.algoritmos: list[dict] = []
        self._cancel = threading.Event()
        self._proc: subprocess.Popen | None = None
        self._lock = threading.Lock()

    # ---------- registro ----------
    def log(self, msg: str):
        linha = f"[{datetime.now().strftime('%H:%M:%S')}] {msg}"
        with self._lock:
            self.logs.append(linha)
        try:
            with open(config.pasta("processing/logs") / f"{self.id}.log", "a", encoding="utf-8") as f:
                f.write(linha + "\n")
        except OSError:
            pass

    def passo(self, n: int, total: int, nome: str):
        self.etapa = f"{n}/{total} · {nome}"
        self.progresso = int(100 * (n - 1) / total)
        self.log(f"Etapa {n}/{total}: {nome}")
        self.persistir()
        self.checar()

    def checar(self):
        if self._cancel.is_set():
            raise Cancelada()

    def para_dict(self, logs: bool = True) -> dict:
        d = {k: getattr(self, k) for k in ("id", "tipo", "estado", "criada", "iniciada", "finalizada", "progresso",
                                           "etapa", "erro", "resultado_id")}
        d["parametros"] = self.params
        d["algoritmos_executados"] = self.algoritmos
        if logs:
            d["logs"] = list(self.logs)
        return d

    def persistir(self):
        try:
            (config.pasta("processing/logs") / f"{self.id}.json").write_text(
                json.dumps(self.para_dict(), ensure_ascii=False, indent=1), encoding="utf-8")
        except OSError:
            pass

    # ---------- qgis_process ----------
    def qgis(self, alg: str, entradas: dict, elipsoide: str | None = None) -> dict:
        """Executa um algoritmo real do QGIS e devolve o dicionário 'results'."""
        self.checar()
        exe = qgis_detect.exe_atual()
        carga = {"inputs": entradas}
        if elipsoide:
            carga["ellipsoid"] = elipsoide
            carga["area_units"] = "m2"
            carga["distance_units"] = "meters"
        args = [exe, "--json", "run", alg, "-"]
        self.log(f"qgis_process run {alg} · entradas: {json.dumps(entradas, ensure_ascii=False)}")
        t0 = time.time()
        cfg = config.carregar()
        p = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                             text=True, encoding="utf-8", errors="replace", env=qgis_detect.ambiente_qgis(),
                             shell=False)
        self._proc = p
        saida = {"out": "", "err": ""}

        def comunicar():
            saida["out"], saida["err"] = p.communicate(json.dumps(carga))

        th = threading.Thread(target=comunicar, daemon=True)
        th.start()
        limite = cfg.get("timeout_algoritmo_s", 3600)
        while th.is_alive():
            th.join(0.3)
            if self._cancel.is_set():
                p.terminate()
                try:
                    p.wait(5)
                except subprocess.TimeoutExpired:
                    p.kill()
                self._proc = None
                raise Cancelada()
            if time.time() - t0 > limite:
                p.kill()
                raise RuntimeError(f"{alg}: tempo limite de {limite}s excedido")
        self._proc = None
        dt = round(time.time() - t0, 2)
        d = None
        try:
            i = saida["out"].find("{")
            d = json.loads(saida["out"][i:]) if i >= 0 else None
        except json.JSONDecodeError:
            d = None
        erros = (d or {}).get("log", {}).get("errors") or []
        reg = {"algoritmo": alg, "tempo_s": dt, "codigo_saida": p.returncode,
               "qgis_version": (d or {}).get("qgis_version"), "gdal_version": (d or {}).get("gdal_version")}
        self.algoritmos.append(reg)
        if p.returncode != 0 or not d or "results" not in d or erros:
            detalhe = " | ".join(str(e) for e in erros)[-800:] or saida["err"].strip()[-800:]
            raise RuntimeError(f"{alg} falhou (código {p.returncode}): {detalhe}")
        self.log(f"   ✓ {alg} concluído em {dt}s")
        return d["results"]

    def cancelar(self):
        self._cancel.set()
        p = self._proc
        if p and p.poll() is None:
            p.terminate()


class Gerenciador:
    def __init__(self):
        cfg = config.carregar()
        self.pool = ThreadPoolExecutor(max_workers=max(1, int(cfg.get("max_tarefas_simultaneas", 1))),
                                       thread_name_prefix="tarefa")
        self.tarefas: dict[str, Tarefa] = {}
        self._carregar_historico()

    def _carregar_historico(self):
        for f in sorted(config.pasta("processing/logs").glob("*.json"))[-200:]:
            try:
                d = json.loads(f.read_text(encoding="utf-8"))
                t = Tarefa(d["tipo"], d.get("parametros", {}))
                t.id = d["id"]
                for k in ("estado", "criada", "iniciada", "finalizada", "progresso", "etapa", "erro", "resultado_id"):
                    setattr(t, k, d.get(k))
                t.algoritmos = d.get("algoritmos_executados", [])
                t.logs = d.get("logs", [])
                if t.estado not in ESTADOS_FINAIS:  # interrompida por reinício do agente
                    t.estado, t.erro = "erro", "Agente reiniciado durante a execução"
                self.tarefas[t.id] = t
            except Exception:
                continue

    def submeter(self, tipo: str, params: dict, fn) -> Tarefa:
        t = Tarefa(tipo, params)
        self.tarefas[t.id] = t
        t.log(f"Tarefa {tipo} criada")
        t.persistir()

        def rodar():
            if t._cancel.is_set():
                t.estado, t.finalizada = "cancelada", datetime.now().isoformat(timespec="seconds")
                t.persistir()
                return
            t.estado = "executando"
            t.iniciada = datetime.now().isoformat(timespec="seconds")
            t.persistir()
            try:
                t.resultado_id = fn(t)
                t.estado, t.progresso, t.etapa = "concluida", 100, "concluída"
                t.log("Tarefa concluída")
            except Cancelada:
                t.estado, t.etapa = "cancelada", "cancelada pelo usuário"
                t.log("Tarefa cancelada")
            except Exception as e:
                t.estado, t.erro = "erro", str(e)
                t.log("ERRO: " + str(e))
                t.log(traceback.format_exc(limit=4))
            t.finalizada = datetime.now().isoformat(timespec="seconds")
            t.persistir()

        self.pool.submit(rodar)
        return t

    def obter(self, tid: str) -> Tarefa | None:
        return self.tarefas.get(tid)

    def cancelar(self, tid: str) -> Tarefa | None:
        t = self.tarefas.get(tid)
        if t and t.estado not in ESTADOS_FINAIS:
            t.log("Cancelamento solicitado")
            t.cancelar()
            if t.estado == "na_fila":
                t.estado = "cancelada"
                t.finalizada = datetime.now().isoformat(timespec="seconds")
                t.persistir()
        return t
