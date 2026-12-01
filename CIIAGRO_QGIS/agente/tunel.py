"""Modo web remoto: túnel autenticado iniciado pelo próprio agente.

Usa o cloudflared (Cloudflare Tunnel) em modo "quick tunnel": a conexão é de
SAÍDA, do Windows para a Cloudflare — nenhuma porta do Windows é aberta para a
internet. Todas as rotas continuam exigindo o token do agente, e somente as
origens listadas em "tunel.origens_remotas" passam pelo CORS.

Observação: o Artifact do Claude bloqueia chamadas de rede para fora do seu
domínio (política de segurança do navegador). O túnel serve para quando a
plataforma estiver publicada num domínio próprio (ex.: servidor da FAEC/SENAR).
"""
from __future__ import annotations

import re
import shutil
import subprocess
import threading
from pathlib import Path

_proc: subprocess.Popen | None = None
url_publica: str | None = None


def iniciar(cloudflared: str | None, porta: int, ao_obter_url) -> str | None:
    global _proc
    exe = cloudflared or shutil.which("cloudflared") or shutil.which("cloudflared.exe")
    if not exe or not Path(exe).exists():
        raise RuntimeError("cloudflared não encontrado. Instale-o (winget install Cloudflare.cloudflared) "
                           "ou informe o caminho em config/agente.json → tunel.cloudflared")
    _proc = subprocess.Popen([exe, "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{int(porta)}"],
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                             errors="replace", shell=False)
    pronto = threading.Event()

    def ler():
        global url_publica
        for linha in _proc.stdout:
            m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", linha)
            if m and not url_publica:
                url_publica = m.group(0)
                ao_obter_url(url_publica)
                pronto.set()

    threading.Thread(target=ler, daemon=True).start()
    pronto.wait(40)
    return url_publica


def parar():
    if _proc and _proc.poll() is None:
        _proc.terminate()
