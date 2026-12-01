"""Atualiza a cópia embutida do núcleo em processing/scripts/qgis_toolbox_ndwi_otsu.py."""
import base64
import re
from pathlib import Path

S = Path(__file__).resolve().parent.parent / "processing" / "scripts"
b = base64.b64encode((S / "ciiagro_ndwi_otsu.py").read_bytes()).decode()
linhas = "\n".join(f'    "{b[i:i + 100]}"' for i in range(0, len(b), 100))
f = S / "qgis_toolbox_ndwi_otsu.py"
t = f.read_text(encoding="utf-8")
t = re.sub(r"_NUCLEO_B64 = \(\n.*?\n\)\n", "_NUCLEO_B64 = (\n" + linhas + "\n)\n", t, flags=re.S)
f.write_text(t, encoding="utf-8")
print("núcleo embutido atualizado")
