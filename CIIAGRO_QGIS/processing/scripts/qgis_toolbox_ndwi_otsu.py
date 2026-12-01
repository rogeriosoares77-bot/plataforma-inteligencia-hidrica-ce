"""Algoritmo de Processamento do QGIS: "CIIAGRO · NDWI + Otsu (máscara de água)".

Para usar dentro do QGIS 3.44: Caixa de Ferramentas de Processamento →
ícone Python → "Adicionar script à caixa de ferramentas…" → selecione este
arquivo. Também pode ser executado pela linha de comando:
    qgis_process run "<caminho>\\qgis_toolbox_ndwi_otsu.py" -- VERDE=... NIR=... SAIDA_NDWI=... SAIDA_MASCARA=...

Usa o mesmo núcleo científico do agente (ciiagro_ndwi_otsu.py), embutido abaixo.
Para regenerar após alterar o núcleo: python ferramentas/embutir_nucleo.py
"""
import os
import sys

from qgis.core import (QgsProcessing, QgsProcessingAlgorithm, QgsProcessingException,
                       QgsProcessingParameterBoolean, QgsProcessingParameterEnum, QgsProcessingParameterNumber,
                       QgsProcessingParameterRasterDestination, QgsProcessingParameterRasterLayer,
                       QgsProcessingParameterVectorDestination, QgsProcessingParameterFileDestination)

# Cópia embutida do núcleo ciiagro_ndwi_otsu.py (o QGIS copia apenas este arquivo para a pasta de scripts).
_NUCLEO_B64 = (
    "IiIiTsO6Y2xlbyBjaWVudMOtZmljbyBORFdJL090c3UgKENJSUFHUk8gwrcgUElIREUtQ0UpLgoKU2NyaXB0IHBlcnNvbmFsaXph"
    "ZG8gdXNhZG8gcGVsbyBhZ2VudGUgbG9jYWwgZSBwZWxvIGFsZ29yaXRtbyBkZSBQcm9jZXNzYW1lbnRvCmRvIFFHSVMgKHFnaXNf"
    "dG9vbGJveF9uZHdpX290c3UucHkpLiBEZXBlbmRlIGFwZW5hcyBkZSBHREFMIGUgTnVtUHksIHF1ZQphY29tcGFuaGFtIHF1YWxx"
    "dWVyIGluc3RhbGHDp8OjbyBkbyBRR0lTIDMueC4KCk5EV0kgKE1jRmVldGVycywgMTk5NikgPSAoVmVyZGUg4oiSIE5JUikgLyAo"
    "VmVyZGUgKyBOSVIpCgpQcmVzZXRzIHBvciBzZW5zb3IgKENvbGXDp8OjbyAyIFVTR1MpOgotIExhbmRzYXQgOC85IE9MSTogVmVy"
    "ZGUgQjMsIE5JUiBCNSDCtyBMMlNQOiDPgSA9IDIsNzVlLTXCt0ROIOKIkiAwLDIKLSBMYW5kc2F0IDcgRVRNKyBlIDQvNSBUTTog"
    "VmVyZGUgQjIsIE5JUiBCNCDCtyBMMlNQOiDPgSA9IDIsNzVlLTXCt0ROIOKIkiAwLDIKLSBMYW5kc2F0IDHigJM1IE1TUyAoTGFu"
    "ZHNhdCAyKTogVmVyZGUgQjQgKDAsNeKAkzAsNiDCtW0pLCBOSVIgQjYgKDAsN+KAkzAsOCDCtW0pIGUKICBCNyAoMCw44oCTMSwx"
    "IMK1bSkuIFByb2R1dG8gTDEgZW0gTkQgKHNlbSBMMikuIE8gTkRXSSDDqSBjYWxjdWxhZG8gZW0gZHVhcwogIHZhcmlhbnRlcyAo"
    "QjQvQjYgZSBCNC9CNyk7IGNvbSBvIGFycXVpdm8gTVRMLCBvcyBORCBzw6NvIGNvbnZlcnRpZG9zIGVtCiAgcmVmbGVjdMOibmNp"
    "YSBUT0EgKFJFRkxFQ1RBTkNFX01VTFQvQUREIHBvciBiYW5kYTsgbyBzZW5vIGRhIGVsZXZhw6fDo28gc29sYXIgc2UKICBjYW5j"
    "ZWxhIG5hIHJhesOjbykuIFBpeGVsIG5vbWluYWwgZGUgNjAgbTsgdmFsb3IgMCA9IHByZWVuY2hpbWVudG8uCi0gU2VudGluZWwt"
    "MiBNU0kgTDJBOiBWZXJkZSBCMDMsIE5JUiBCMDggwrcgz4EgPSBETi8xMDAwMCAob2Zmc2V0IGNvbmZpZ3Vyw6F2ZWwpLgoKT3Rz"
    "dSAoMTk3OSk6IGxpbWlhciBxdWUgbWF4aW1pemEgYSB2YXJpw6JuY2lhIGVudHJlIGNsYXNzZXMgZG8gaGlzdG9ncmFtYSBkbwpO"
    "RFdJLCBjYWxjdWxhZG8gY29tIDI1NiBjbGFzc2VzIGZpeGFzIGVtIFviiJIxLCAxXSAocmVwcm9kdXTDrXZlbDogbWVzbW8gZGFk"
    "byDihpIKbWVzbW8gaGlzdG9ncmFtYSDihpIgbWVzbW8gbGltaWFyKS4gUXVhbGlkYWRlOiBzZXBhcmFiaWxpZGFkZSDOtyA9IM+D"
    "wrJCL8+DwrJULApjb2VmaWNpZW50ZSBiaW1vZGFsIGRlIEFzaG1hbiAoRCkgZSBwcm9mdW5kaWRhZGUgZG8gdmFsZS4KIiIiCmZy"
    "b20gX19mdXR1cmVfXyBpbXBvcnQgYW5ub3RhdGlvbnMKCmltcG9ydCBoYXNobGliCmltcG9ydCBqc29uCmltcG9ydCBtYXRoCmlt"
    "cG9ydCByZQpmcm9tIHBhdGhsaWIgaW1wb3J0IFBhdGgKCmltcG9ydCBudW1weSBhcyBucApmcm9tIG9zZ2VvIGltcG9ydCBnZGFs"
    "LCBvZ3IsIG9zcgoKZ2RhbC5Vc2VFeGNlcHRpb25zKCkKb2dyLlVzZUV4Y2VwdGlvbnMoKQpvc3IuVXNlRXhjZXB0aW9ucygpCgpO"
    "T0RBVEFfTkRXSSA9IC05OTk5LjAKClNFTlNPUkVTID0gewogICAgImxhbmRzYXQ4Xzlfb2xpIjogeyJub21lIjogIkxhbmRzYXQg"
    "OC85IE9MSSAoQzIgTDJTUCkiLCAidmVyZGUiOiAiQjMiLCAibmlyIjogWyJCNSJdLCAiZXNjYWxhIjogMi43NWUtMDUsCiAgICAg"
    "ICAgICAgICAgICAgICAgICAgIm9mZnNldCI6IC0wLjIsICJub2RhdGFfZW50cmFkYSI6IDAsICJwaXhlbF9tIjogMzB9LAogICAg"
    "ImxhbmRzYXQ3X2V0bSI6IHsibm9tZSI6ICJMYW5kc2F0IDcgRVRNKyAoQzIgTDJTUCkiLCAidmVyZGUiOiAiQjIiLCAibmlyIjog"
    "WyJCNCJdLCAiZXNjYWxhIjogMi43NWUtMDUsCiAgICAgICAgICAgICAgICAgICAgICJvZmZzZXQiOiAtMC4yLCAibm9kYXRhX2Vu"
    "dHJhZGEiOiAwLCAicGl4ZWxfbSI6IDMwfSwKICAgICJsYW5kc2F0NF81X3RtIjogeyJub21lIjogIkxhbmRzYXQgNC81IFRNIChD"
    "MiBMMlNQKSIsICJ2ZXJkZSI6ICJCMiIsICJuaXIiOiBbIkI0Il0sICJlc2NhbGEiOiAyLjc1ZS0wNSwKICAgICAgICAgICAgICAg"
    "ICAgICAgICJvZmZzZXQiOiAtMC4yLCAibm9kYXRhX2VudHJhZGEiOiAwLCAicGl4ZWxfbSI6IDMwfSwKICAgICJsYW5kc2F0Ml9t"
    "c3MiOiB7Im5vbWUiOiAiTGFuZHNhdCAyIE1TUyAoQzIgTDEpIiwgInZlcmRlIjogIkI0IiwgIm5pciI6IFsiQjYiLCAiQjciXSwg"
    "ImVzY2FsYSI6IDEuMCwKICAgICAgICAgICAgICAgICAgICAgIm9mZnNldCI6IDAuMCwgIm5vZGF0YV9lbnRyYWRhIjogMCwgInBp"
    "eGVsX20iOiA2MCwKICAgICAgICAgICAgICAgICAgICAgIm5vdGEiOiAiTVNTOiBiYW5kYXMgNCAodmVyZGUpLCA1ICh2ZXJtZWxo"
    "byksIDYgZSA3IChpbmZyYXZlcm1lbGhvIHByw7N4aW1vKS4gTkRXSSBlbSBkdWFzICIKICAgICAgICAgICAgICAgICAgICAgICAg"
    "ICAgICAidmFyaWFudGVzIEI0L0I2IGUgQjQvQjc7IGEgbcOhc2NhcmEgcHJpbmNpcGFsIHVzYSBhIHZhcmlhbnRlIGVzY29saGlk"
    "YSBlIG8gcmVsYXTDs3JpbyAiCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgImNvbXBhcmEgYXMgZHVhcyAoY29uY29yZMOi"
    "bmNpYSBlIElvVSkuIn0sCiAgICAic2VudGluZWwyX21zaSI6IHsibm9tZSI6ICJTZW50aW5lbC0yIE1TSSAoTDJBKSIsICJ2ZXJk"
    "ZSI6ICJCMDMiLCAibmlyIjogWyJCMDgiXSwgImVzY2FsYSI6IDFlLTQsCiAgICAgICAgICAgICAgICAgICAgICAib2Zmc2V0Ijog"
    "MC4wLCAibm9kYXRhX2VudHJhZGEiOiAwLCAicGl4ZWxfbSI6IDEwfSwKICAgICJwZXJzb25hbGl6YWRvIjogeyJub21lIjogIlBl"
    "cnNvbmFsaXphZG8iLCAidmVyZGUiOiBOb25lLCAibmlyIjogW05vbmVdLCAiZXNjYWxhIjogMS4wLCAib2Zmc2V0IjogMC4wLAog"
    "ICAgICAgICAgICAgICAgICAgICAgIm5vZGF0YV9lbnRyYWRhIjogTm9uZSwgInBpeGVsX20iOiBOb25lfSwKfQoKCiMgLS0tLS0t"
    "LS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0gbWV0YWRhZG9zCmRlZiBp"
    "bmZvX3Jhc3RlcihjYW1pbmhvOiBzdHIgfCBQYXRoKSAtPiBkaWN0OgogICAgZHMgPSBnZGFsLk9wZW4oc3RyKGNhbWluaG8pKQog"
    "ICAgZ3QgPSBkcy5HZXRHZW9UcmFuc2Zvcm0oKQogICAgc3JzID0gb3NyLlNwYXRpYWxSZWZlcmVuY2UoKQogICAgd2t0ID0gZHMu"
    "R2V0UHJvamVjdGlvbigpCiAgICBlcHNnID0gTm9uZQogICAgcHJvamV0YWRvID0gTm9uZQogICAgaWYgd2t0OgogICAgICAgIHNy"
    "cy5JbXBvcnRGcm9tV2t0KHdrdCkKICAgICAgICBzcnMuQXV0b0lkZW50aWZ5RVBTRygpCiAgICAgICAgZXBzZyA9IHNycy5HZXRB"
    "dXRob3JpdHlDb2RlKE5vbmUpCiAgICAgICAgcHJvamV0YWRvID0gYm9vbChzcnMuSXNQcm9qZWN0ZWQoKSkKICAgIGIgPSBkcy5H"
    "ZXRSYXN0ZXJCYW5kKDEpCiAgICB4MCwgeTAgPSBndFswXSwgZ3RbM10KICAgIHgxLCB5MSA9IHgwICsgZ3RbMV0gKiBkcy5SYXN0"
    "ZXJYU2l6ZSArIGd0WzJdICogZHMuUmFzdGVyWVNpemUsIHkwICsgZ3RbNF0gKiBkcy5SYXN0ZXJYU2l6ZSArIGd0WzVdICogZHMu"
    "UmFzdGVyWVNpemUKICAgIG91dCA9IHsiYXJxdWl2byI6IFBhdGgoY2FtaW5obykubmFtZSwgImxhcmd1cmEiOiBkcy5SYXN0ZXJY"
    "U2l6ZSwgImFsdHVyYSI6IGRzLlJhc3RlcllTaXplLCAiYmFuZGFzIjogZHMuUmFzdGVyQ291bnQsCiAgICAgICAgICAgInRpcG8i"
    "OiBnZGFsLkdldERhdGFUeXBlTmFtZShiLkRhdGFUeXBlKSwgIm5vZGF0YSI6IGIuR2V0Tm9EYXRhVmFsdWUoKSwgImdlb3RyYW5z"
    "Zm9ybSI6IGxpc3QoZ3QpLAogICAgICAgICAgICJyZXNvbHVjYW8iOiBbYWJzKGd0WzFdKSwgYWJzKGd0WzVdKV0sICJleHRlbnNh"
    "byI6IFttaW4oeDAsIHgxKSwgbWluKHkwLCB5MSksIG1heCh4MCwgeDEpLCBtYXgoeTAsIHkxKV0sCiAgICAgICAgICAgImVwc2ci"
    "OiBmIkVQU0c6e2Vwc2d9IiBpZiBlcHNnIGVsc2UgTm9uZSwgImNyc193a3QiOiB3a3QsICJwcm9qZXRhZG8iOiBwcm9qZXRhZG8s"
    "CiAgICAgICAgICAgInVuaWRhZGUiOiBzcnMuR2V0TGluZWFyVW5pdHNOYW1lKCkgaWYgd2t0IGFuZCBwcm9qZXRhZG8gZWxzZSAo"
    "ImdyYXUiIGlmIHdrdCBlbHNlIE5vbmUpfQogICAgZHMgPSBOb25lCiAgICByZXR1cm4gb3V0CgoKZGVmIG1lc21hX2dyYWRlKGE6"
    "IGRpY3QsIGI6IGRpY3QsIHRvbDogZmxvYXQgPSAxZS02KSAtPiBib29sOgogICAgaWYgYVsibGFyZ3VyYSJdICE9IGJbImxhcmd1"
    "cmEiXSBvciBhWyJhbHR1cmEiXSAhPSBiWyJhbHR1cmEiXToKICAgICAgICByZXR1cm4gRmFsc2UKICAgIGlmIChhWyJlcHNnIl0g"
    "b3IgYVsiY3JzX3drdCJdKSAhPSAoYlsiZXBzZyJdIG9yIGJbImNyc193a3QiXSk6CiAgICAgICAgcmV0dXJuIEZhbHNlCiAgICBy"
    "ZXR1cm4gYWxsKGFicyh4IC0geSkgPD0gdG9sICogbWF4KDEsIGFicyh4KSkgZm9yIHgsIHkgaW4gemlwKGFbImdlb3RyYW5zZm9y"
    "bSJdLCBiWyJnZW90cmFuc2Zvcm0iXSkpCgoKZGVmIGxlcl9tdGwoY2FtaW5obzogc3RyIHwgUGF0aCkgLT4gZGljdDoKICAgICIi"
    "IkNvZWZpY2llbnRlcyBkZSByZWZsZWN0w6JuY2lhIFRPQSBwb3IgYmFuZGEgZG8gYXJxdWl2byAqX01UTC50eHQuIiIiCiAgICB0"
    "eHQgPSBQYXRoKGNhbWluaG8pLnJlYWRfdGV4dChlbmNvZGluZz0idXRmLTgiLCBlcnJvcnM9Imlnbm9yZSIpCiAgICBjbyA9IHt9"
    "CiAgICBmb3IgdGlwbywgY2hhdmUgaW4gKCgibXVsdCIsICJSRUZMRUNUQU5DRV9NVUxUX0JBTkRfIiksICgiYWRkIiwgIlJFRkxF"
    "Q1RBTkNFX0FERF9CQU5EXyIpKToKICAgICAgICBmb3IgbSBpbiByZS5maW5kaXRlcihjaGF2ZSArIHIiKFxkKylccyo9XHMqKFst"
    "XGQuRWUrXSspIiwgdHh0KToKICAgICAgICAgICAgY28uc2V0ZGVmYXVsdChmIkJ7bS5ncm91cCgxKX0iLCB7fSlbdGlwb10gPSBm"
    "bG9hdChtLmdyb3VwKDIpKQogICAgc2UgPSByZS5zZWFyY2gociJTVU5fRUxFVkFUSU9OXHMqPVxzKihbLVxkLl0rKSIsIHR4dCkK"
    "ICAgIHJldHVybiB7ImJhbmRhcyI6IGNvLCAiZWxldmFjYW9fc29sYXIiOiBmbG9hdChzZS5ncm91cCgxKSkgaWYgc2UgZWxzZSBO"
    "b25lfQoKCmRlZiBmb3JtdWxhX25kd2koc2E6IGZsb2F0LCBvYTogZmxvYXQsIHNiOiBmbG9hdCwgb2I6IGZsb2F0LCBuZF9pbikg"
    "LT4gc3RyOgogICAgIiIiRXhwcmVzc8OjbyBnZGFsX2NhbGMgZG8gTkRXSSBjb20gcmVlc2NhbGEgKEEgPSB2ZXJkZSwgQiA9IE5J"
    "UikuIFNvbWVudGUgbsO6bWVyb3MgdmFsaWRhZG9zLiIiIgogICAgZiA9IGxhbWJkYSB2OiByZXByKGZsb2F0KHYpKSAgIyBub3Fh"
    "OiBFNzMxCiAgICBnID0gZiIoQSp7ZihzYSl9K3tmKG9hKX0pIgogICAgbiA9IGYiKEIqe2Yoc2IpfSt7ZihvYil9KSIKICAgIGNv"
    "bmQgPSBmIigoe2d9K3tufSk8PTApIgogICAgaWYgbmRfaW4gaXMgbm90IE5vbmU6CiAgICAgICAgY29uZCA9IGYiKEE9PXtmKG5k"
    "X2luKX0pfChCPT17ZihuZF9pbil9KXwiICsgY29uZAogICAgcmV0dXJuIGYid2hlcmUoe2NvbmR9LHtOT0RBVEFfTkRXSX0sY2xp"
    "cCgoe2d9LXtufSkvbWF4aW11bSh7Z30re259LDFlLTkpLC0xLDEpKSIKCgpkZWYgbmR3aV9udW1weSh2ZXJkZTogc3RyLCBuaXI6"
    "IHN0ciwgc2FpZGE6IHN0ciwgc2E9MS4wLCBvYT0wLjAsIHNiPTEuMCwgb2I9MC4wLCBuZF9pbj1Ob25lLCBibG9jbz0xMDI0KSAt"
    "PiBzdHI6CiAgICAiIiJBbHRlcm5hdGl2YSBlbSBHREFML051bVB5IHBvciBibG9jb3MgKG1lc21hIGbDs3JtdWxhKSwgdXNhZGEg"
    "c2UgbyBnZGFsX2NhbGMgbsOjbyBlc3RpdmVyIGRpc3BvbsOtdmVsLiIiIgogICAgZGcsIGRuID0gZ2RhbC5PcGVuKHN0cih2ZXJk"
    "ZSkpLCBnZGFsLk9wZW4oc3RyKG5pcikpCiAgICBiZywgYm4gPSBkZy5HZXRSYXN0ZXJCYW5kKDEpLCBkbi5HZXRSYXN0ZXJCYW5k"
    "KDEpCiAgICBkcnYgPSBnZGFsLkdldERyaXZlckJ5TmFtZSgiR1RpZmYiKQogICAgb3V0ID0gZHJ2LkNyZWF0ZShzdHIoc2FpZGEp"
    "LCBkZy5SYXN0ZXJYU2l6ZSwgZGcuUmFzdGVyWVNpemUsIDEsIGdkYWwuR0RUX0Zsb2F0MzIsCiAgICAgICAgICAgICAgICAgICAg"
    "IFsiQ09NUFJFU1M9REVGTEFURSIsICJUSUxFRD1ZRVMiLCAiQklHVElGRj1JRl9TQUZFUiJdKQogICAgb3V0LlNldEdlb1RyYW5z"
    "Zm9ybShkZy5HZXRHZW9UcmFuc2Zvcm0oKSkKICAgIG91dC5TZXRQcm9qZWN0aW9uKGRnLkdldFByb2plY3Rpb24oKSkKICAgIGJv"
    "ID0gb3V0LkdldFJhc3RlckJhbmQoMSkKICAgIGJvLlNldE5vRGF0YVZhbHVlKE5PREFUQV9ORFdJKQogICAgZm9yIHkgaW4gcmFu"
    "Z2UoMCwgZGcuUmFzdGVyWVNpemUsIGJsb2NvKToKICAgICAgICBoID0gbWluKGJsb2NvLCBkZy5SYXN0ZXJZU2l6ZSAtIHkpCiAg"
    "ICAgICAgQSA9IGJnLlJlYWRBc0FycmF5KDAsIHksIGRnLlJhc3RlclhTaXplLCBoKS5hc3R5cGUoImZsb2F0NjQiKQogICAgICAg"
    "IEIgPSBibi5SZWFkQXNBcnJheSgwLCB5LCBkZy5SYXN0ZXJYU2l6ZSwgaCkuYXN0eXBlKCJmbG9hdDY0IikKICAgICAgICBHLCBO"
    "ID0gQSAqIHNhICsgb2EsIEIgKiBzYiArIG9iCiAgICAgICAgcyA9IEcgKyBOCiAgICAgICAgaW52YWwgPSBzIDw9IDAKICAgICAg"
    "ICBpZiBuZF9pbiBpcyBub3QgTm9uZToKICAgICAgICAgICAgaW52YWwgfD0gKEEgPT0gbmRfaW4pIHwgKEIgPT0gbmRfaW4pCiAg"
    "ICAgICAgd2l0aCBucC5lcnJzdGF0ZShkaXZpZGU9Imlnbm9yZSIsIGludmFsaWQ9Imlnbm9yZSIpOgogICAgICAgICAgICByID0g"
    "bnAuY2xpcCgoRyAtIE4pIC8gbnAubWF4aW11bShzLCAxZS05KSwgLTEsIDEpCiAgICAgICAgcltpbnZhbF0gPSBOT0RBVEFfTkRX"
    "SQogICAgICAgIGJvLldyaXRlQXJyYXkoci5hc3R5cGUoImZsb2F0MzIiKSwgMCwgeSkKICAgIGJvLkZsdXNoQ2FjaGUoKQogICAg"
    "b3V0ID0gTm9uZQogICAgcmV0dXJuIHN0cihzYWlkYSkKCgojIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0t"
    "LS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tIGhpc3RvZ3JhbWEgZSBPdHN1CmRlZiBoaXN0b2dyYW1hKGNhbWluaG86IHN0ciB8"
    "IFBhdGgsIGNsYXNzZXM6IGludCA9IDI1NiwgZmFpeGE9KC0xLjAsIDEuMCkpIC0+IGRpY3Q6CiAgICBkcyA9IGdkYWwuT3Blbihz"
    "dHIoY2FtaW5obykpCiAgICBiID0gZHMuR2V0UmFzdGVyQmFuZCgxKQogICAgY29udCA9IGIuR2V0SGlzdG9ncmFtKG1pbj1mYWl4"
    "YVswXSwgbWF4PWZhaXhhWzFdLCBidWNrZXRzPWNsYXNzZXMsIGluY2x1ZGVfb3V0X29mX3JhbmdlPTAsIGFwcHJveF9vaz0wKQog"
    "ICAgZHMgPSBOb25lCiAgICBib3JkYXMgPSBucC5saW5zcGFjZShmYWl4YVswXSwgZmFpeGFbMV0sIGNsYXNzZXMgKyAxKQogICAg"
    "Y29udCA9IFtpbnQoYykgZm9yIGMgaW4gY29udF0KICAgIGggPSBoYXNobGliLnNoYTI1Nihqc29uLmR1bXBzKGNvbnQpLmVuY29k"
    "ZSgpKS5oZXhkaWdlc3QoKVs6MTZdCiAgICByZXR1cm4geyJjbGFzc2VzIjogY2xhc3NlcywgImZhaXhhIjogbGlzdChmYWl4YSks"
    "ICJib3JkYXMiOiBbcm91bmQoZmxvYXQoeCksIDYpIGZvciB4IGluIGJvcmRhc10sCiAgICAgICAgICAgICJjb250YWdlbnMiOiBj"
    "b250LCAibl92YWxpZG9zIjogaW50KHN1bShjb250KSksICJoYXNoIjogaH0KCgpkZWYgb3RzdShoaXN0OiBkaWN0LCBmYWl4YV9s"
    "aW1pYXI9Tm9uZSkgLT4gZGljdDoKICAgICIiIk90c3UgY2zDoXNzaWNvIHNvYnJlIG8gaGlzdG9ncmFtYSBmaXhvLiBSZXRvcm5h"
    "IGxpbWlhciBlIGluZGljYWRvcmVzIGRlIHF1YWxpZGFkZS4iIiIKICAgIGMgPSBucC5hc2FycmF5KGhpc3RbImNvbnRhZ2VucyJd"
    "LCBkdHlwZT0iZmxvYXQ2NCIpCiAgICBib3JkYXMgPSBucC5hc2FycmF5KGhpc3RbImJvcmRhcyJdKQogICAgY2VudHJvcyA9IChi"
    "b3JkYXNbOi0xXSArIGJvcmRhc1sxOl0pIC8gMgogICAgbiA9IGMuc3VtKCkKICAgIGlmIG4gPT0gMDoKICAgICAgICByYWlzZSBW"
    "YWx1ZUVycm9yKCJIaXN0b2dyYW1hIHZhemlvOiBuZW5odW0gcGl4ZWwgdsOhbGlkbyBkZSBORFdJIikKICAgIHAgPSBjIC8gbgog"
    "ICAgdzAgPSBucC5jdW1zdW0ocCkKICAgIG11ID0gbnAuY3Vtc3VtKHAgKiBjZW50cm9zKQogICAgbXVfdCA9IG11Wy0xXQogICAg"
    "dzEgPSAxIC0gdzAKICAgIHdpdGggbnAuZXJyc3RhdGUoZGl2aWRlPSJpZ25vcmUiLCBpbnZhbGlkPSJpZ25vcmUiKToKICAgICAg"
    "ICBzYjIgPSAobXVfdCAqIHcwIC0gbXUpICoqIDIgLyAodzAgKiB3MSkKICAgIHNiMiA9IG5wLm5hbl90b19udW0oc2IyLCBuYW49"
    "MC4wLCBwb3NpbmY9MC4wKQogICAgdmFsaWRvID0gbnAub25lc19saWtlKHNiMiwgZHR5cGU9Ym9vbCkKICAgIHZhbGlkb1stMV0g"
    "PSBGYWxzZQogICAgaWYgZmFpeGFfbGltaWFyOgogICAgICAgIGxvLCBoaSA9IGZhaXhhX2xpbWlhcgogICAgICAgIHZhbGlkbyAm"
    "PSAoYm9yZGFzWzE6XSA+PSBsbykgJiAoYm9yZGFzWzE6XSA8PSBoaSkKICAgIGlmIG5vdCB2YWxpZG8uYW55KCk6CiAgICAgICAg"
    "cmFpc2UgVmFsdWVFcnJvcigiRmFpeGEgZGUgbGltaWFyIHNlbSBjbGFzc2VzIHbDoWxpZGFzIikKICAgIGsgPSBpbnQobnAuYXJn"
    "bWF4KG5wLndoZXJlKHZhbGlkbywgc2IyLCAtMSkpKQogICAgdCA9IGZsb2F0KGJvcmRhc1trICsgMV0pICAjIMOhZ3VhOiBORFdJ"
    "ID4gdAogICAgc3QyID0gZmxvYXQobnAuc3VtKHAgKiAoY2VudHJvcyAtIG11X3QpICoqIDIpKQogICAgVzAsIFcxID0gZmxvYXQo"
    "dzBba10pLCBmbG9hdCh3MVtrXSkKICAgIG0wID0gZmxvYXQobXVba10gLyBXMCkgaWYgVzAgPiAwIGVsc2UgZmxvYXQoIm5hbiIp"
    "CiAgICBtMSA9IGZsb2F0KChtdV90IC0gbXVba10pIC8gVzEpIGlmIFcxID4gMCBlbHNlIGZsb2F0KCJuYW4iKQogICAgdjAgPSBm"
    "bG9hdChucC5zdW0ocFs6ayArIDFdICogKGNlbnRyb3NbOmsgKyAxXSAtIG0wKSAqKiAyKSAvIFcwKSBpZiBXMCA+IDAgZWxzZSAw"
    "LjAKICAgIHYxID0gZmxvYXQobnAuc3VtKHBbayArIDE6XSAqIChjZW50cm9zW2sgKyAxOl0gLSBtMSkgKiogMikgLyBXMSkgaWYg"
    "VzEgPiAwIGVsc2UgMC4wCiAgICBldGEgPSBmbG9hdChzYjJba10gLyBzdDIpIGlmIHN0MiA+IDAgZWxzZSAwLjAKICAgIEQgPSBm"
    "bG9hdChtYXRoLnNxcnQoMikgKiBhYnMobTEgLSBtMCkgLyBtYXRoLnNxcnQodjAgKyB2MSkpIGlmICh2MCArIHYxKSA+IDAgZWxz"
    "ZSBmbG9hdCgiaW5mIikKICAgICMgcHJvZnVuZGlkYWRlIGRvIHZhbGU6IDEg4oiSIGgobGltaWFyKS9taW4ocGljb3MgZGUgY2Fk"
    "YSBjbGFzc2UpIGVtIGhpc3RvZ3JhbWEgc3Vhdml6YWRvCiAgICBocyA9IG5wLmNvbnZvbHZlKGMsIG5wLm9uZXMoNSkgLyA1LCBt"
    "b2RlPSJzYW1lIikKICAgIHBpY28wLCBwaWNvMSA9IGhzWzprICsgMV0ubWF4KGluaXRpYWw9MCksIGhzW2sgKyAxOl0ubWF4KGlu"
    "aXRpYWw9MCkKICAgIHZhbGUgPSBmbG9hdCgxIC0gaHNba10gLyBtaW4ocGljbzAsIHBpY28xKSkgaWYgbWluKHBpY28wLCBwaWNv"
    "MSkgPiAwIGVsc2UgMC4wCiAgICBpZiBldGEgPj0gMC43NSBhbmQgRCA+PSAyOgogICAgICAgIHEgPSAiYm9hIgogICAgZWxpZiBl"
    "dGEgPj0gMC41IGFuZCBEID49IDEuNToKICAgICAgICBxID0gIm1vZGVyYWRhIgogICAgZWxzZToKICAgICAgICBxID0gImJhaXhh"
    "IgogICAgcmV0dXJuIHsibWV0b2RvIjogIk90c3UgKDE5NzkpLCBoaXN0b2dyYW1hIGZpeG8iLCAibGltaWFyIjogcm91bmQodCwg"
    "NiksICJpbmRpY2VfY2xhc3NlIjogaywKICAgICAgICAgICAgInNpZ21hMl9lbnRyZV9jbGFzc2VzIjogcm91bmQoZmxvYXQoc2Iy"
    "W2tdKSwgOCksICJzaWdtYTJfdG90YWwiOiByb3VuZChzdDIsIDgpLAogICAgICAgICAgICAic2VwYXJhYmlsaWRhZGVfZXRhIjog"
    "cm91bmQoZXRhLCA0KSwgImFzaG1hbl9EIjogcm91bmQoRCwgMykgaWYgbWF0aC5pc2Zpbml0ZShEKSBlbHNlIE5vbmUsCiAgICAg"
    "ICAgICAgICJwcm9mdW5kaWRhZGVfdmFsZSI6IHJvdW5kKHZhbGUsIDQpLCAiZnJhY2FvX2FndWEiOiByb3VuZChXMSwgNiksICJm"
    "cmFjYW9fbmFvX2FndWEiOiByb3VuZChXMCwgNiksCiAgICAgICAgICAgICJtZWRpYV9hZ3VhIjogcm91bmQobTEsIDQpLCAibWVk"
    "aWFfbmFvX2FndWEiOiByb3VuZChtMCwgNCksICJxdWFsaWRhZGUiOiBxLAogICAgICAgICAgICAiZmFpeGFfbGltaWFyIjogbGlz"
    "dChmYWl4YV9saW1pYXIpIGlmIGZhaXhhX2xpbWlhciBlbHNlIE5vbmUsCiAgICAgICAgICAgICJjdXJ2YV9zaWdtYTIiOiBbcm91"
    "bmQoZmxvYXQoeCksIDgpIGZvciB4IGluIHNiMl0sICJoaXN0b2dyYW1hX2hhc2giOiBoaXN0WyJoYXNoIl19CgoKZGVmIGNvbmNv"
    "cmRhbmNpYShtYXNrX2E6IHN0ciwgbWFza19iOiBzdHIpIC0+IGRpY3Q6CiAgICAiIiJDb25jb3Jkw6JuY2lhIGVudHJlIGR1YXMg"
    "bcOhc2NhcmFzIGJpbsOhcmlhcyAoZXguOiBNU1MgQjQvQjYgw5cgQjQvQjcpLiIiIgogICAgYSA9IGdkYWwuT3BlbihzdHIobWFz"
    "a19hKSkuUmVhZEFzQXJyYXkoKQogICAgYiA9IGdkYWwuT3BlbihzdHIobWFza19iKSkuUmVhZEFzQXJyYXkoKQogICAgdiA9IChh"
    "ICE9IDI1NSkgJiAoYiAhPSAyNTUpCiAgICBBLCBCID0gKGEgPT0gMSkgJiB2LCAoYiA9PSAxKSAmIHYKICAgIGludGVyLCB1bmkg"
    "PSBpbnQoKEEgJiBCKS5zdW0oKSksIGludCgoQSB8IEIpLnN1bSgpKQogICAgbiA9IGludCh2LnN1bSgpKQogICAgcG8gPSBmbG9h"
    "dCgoKEEgPT0gQikgJiB2KS5zdW0oKSAvIG4pIGlmIG4gZWxzZSAwCiAgICBwYSwgcGIgPSBBLnN1bSgpIC8gbiBpZiBuIGVsc2Ug"
    "MCwgQi5zdW0oKSAvIG4gaWYgbiBlbHNlIDAKICAgIHBlID0gcGEgKiBwYiArICgxIC0gcGEpICogKDEgLSBwYikKICAgIGthcHBh"
    "ID0gKHBvIC0gcGUpIC8gKDEgLSBwZSkgaWYgcGUgPCAxIGVsc2UgMS4wCiAgICByZXR1cm4geyJjb25jb3JkYW5jaWEiOiByb3Vu"
    "ZChwbywgNCksICJrYXBwYSI6IHJvdW5kKGZsb2F0KGthcHBhKSwgNCksICJpb3VfYWd1YSI6IHJvdW5kKGludGVyIC8gdW5pLCA0"
    "KSBpZiB1bmkgZWxzZSBOb25lLAogICAgICAgICAgICAicGl4ZWxzX2FndWFfYSI6IGludChBLnN1bSgpKSwgInBpeGVsc19hZ3Vh"
    "X2IiOiBpbnQoQi5zdW0oKSl9CgoKZGVmIGVzdGF0aXN0aWNhc19tYXNjYXJhKGNhbWluaG86IHN0cikgLT4gZGljdDoKICAgIGRz"
    "ID0gZ2RhbC5PcGVuKHN0cihjYW1pbmhvKSkKICAgIGd0ID0gZHMuR2V0R2VvVHJhbnNmb3JtKCkKICAgIGEgPSBkcy5HZXRSYXN0"
    "ZXJCYW5kKDEpLlJlYWRBc0FycmF5KCkKICAgIGFndWEgPSBpbnQoKGEgPT0gMSkuc3VtKCkpCiAgICB2YWxpZG9zID0gaW50KChh"
    "ICE9IDI1NSkuc3VtKCkpCiAgICBweCA9IGFicyhndFsxXSAqIGd0WzVdKQogICAgaW5mID0gaW5mb19yYXN0ZXIoY2FtaW5obykK"
    "ICAgIGFyZWEgPSBhZ3VhICogcHggLyAxZTQgaWYgaW5mWyJwcm9qZXRhZG8iXSBlbHNlIE5vbmUKICAgIHJldHVybiB7InBpeGVs"
    "c19hZ3VhIjogYWd1YSwgInBpeGVsc192YWxpZG9zIjogdmFsaWRvcywgImFyZWFfcGl4ZWxfbTIiOiBweCBpZiBpbmZbInByb2pl"
    "dGFkbyJdIGVsc2UgTm9uZSwKICAgICAgICAgICAgImFyZWFfYWd1YV9oYV9yYXN0ZXIiOiByb3VuZChhcmVhLCAyKSBpZiBhcmVh"
    "IGlzIG5vdCBOb25lIGVsc2UgTm9uZX0KCgojIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0t"
    "LS0tLS0tLS0tLS0tLS0tLS0tIHByb2R1dG9zIHBhcmEgbyBuYXZlZ2Fkb3IKZGVmIF9wYWxldGFfbmR3aSh2OiBucC5uZGFycmF5"
    "KSAtPiBucC5uZGFycmF5OgogICAgIiIiUmFtcGEgbWFycm9tIOKGkiBiZWdlIOKGkiBhenVsIHBhcmEgTkRXSSBlbSBb4oiSMSwg"
    "MV0gKFJHQkEpLiIiIgogICAgc3RvcHMgPSBucC5hcnJheShbLTEuMCwgLTAuNCwgLTAuMSwgMC4wLCAwLjE1LCAwLjQsIDEuMF0p"
    "CiAgICBjb2xzID0gbnAuYXJyYXkoW1sxMjAsIDcyLCAzMl0sIFsxODEsIDEzNCwgNzldLCBbMjI4LCAyMTQsIDE3Ml0sIFsyNDAs"
    "IDI0MCwgMjMyXSwgWzE0MCwgMTk2LCAyMzBdLAogICAgICAgICAgICAgICAgICAgICBbMzMsIDExMywgMTgxXSwgWzgsIDQ4LCAx"
    "MDddXSwgZHR5cGU9ImZsb2F0NjQiKQogICAgb3V0ID0gbnAuemVyb3Modi5zaGFwZSArICg0LCksIGR0eXBlPSJ1aW50OCIpCiAg"
    "ICBmb3IgaSBpbiByYW5nZSgzKToKICAgICAgICBvdXRbLi4uLCBpXSA9IG5wLmludGVycCh2LCBzdG9wcywgY29sc1s6LCBpXSku"
    "YXN0eXBlKCJ1aW50OCIpCiAgICBvdXRbLi4uLCAzXSA9IDIzMAogICAgcmV0dXJuIG91dAoKCmRlZiBwbmdfd2ViKGNhbWluaG86"
    "IHN0ciwgc2FpZGFfcG5nOiBzdHIsIHRpcG86IHN0ciwgbGFyZ3VyYV9tYXg6IGludCA9IDE0MDApIC0+IGRpY3Q6CiAgICAiIiJS"
    "ZXByb2pldGEgcGFyYSBFUFNHOjQzMjYgKG1lbcOzcmlhKSBlIGdyYXZhIFBORyBSR0JBICsgbGltaXRlcyBnZW9ncsOhZmljb3Mu"
    "IiIiCiAgICBpbmYgPSBpbmZvX3Jhc3RlcihjYW1pbmhvKQogICAgdyA9IG1pbihsYXJndXJhX21heCwgaW5mWyJsYXJndXJhIl0p"
    "CiAgICBkcyA9IGdkYWwuV2FycCgiIiwgc3RyKGNhbWluaG8pLCBmb3JtYXQ9Ik1FTSIsIGRzdFNSUz0iRVBTRzo0MzI2Iiwgd2lk"
    "dGg9dywgaGVpZ2h0PTAsCiAgICAgICAgICAgICAgICAgICByZXNhbXBsZUFsZz0ibmVhciIgaWYgdGlwbyA9PSAibWFzY2FyYSIg"
    "ZWxzZSAiYmlsaW5lYXIiLAogICAgICAgICAgICAgICAgICAgc3JjTm9kYXRhPU5PREFUQV9ORFdJIGlmIHRpcG8gPT0gIm5kd2ki"
    "IGVsc2UgMjU1LCBkc3ROb2RhdGE9Tk9EQVRBX05EV0kgaWYgdGlwbyA9PSAibmR3aSIgZWxzZSAyNTUpCiAgICBndCA9IGRzLkdl"
    "dEdlb1RyYW5zZm9ybSgpCiAgICBhID0gZHMuR2V0UmFzdGVyQmFuZCgxKS5SZWFkQXNBcnJheSgpCiAgICBpZiB0aXBvID09ICJu"
    "ZHdpIjoKICAgICAgICByZ2JhID0gX3BhbGV0YV9uZHdpKG5wLmNsaXAoYSwgLTEsIDEpKQogICAgICAgIHJnYmFbYSA9PSBOT0RB"
    "VEFfTkRXSSwgM10gPSAwCiAgICBlbHNlOgogICAgICAgIHJnYmEgPSBucC56ZXJvcyhhLnNoYXBlICsgKDQsKSwgZHR5cGU9InVp"
    "bnQ4IikKICAgICAgICByZ2JhW2EgPT0gMV0gPSBbMCwgOTgsIDIwNCwgMjM1XQogICAgICAgIHJnYmFbYSA9PSAwXSA9IFswLCAw"
    "LCAwLCAwXQogICAgbWVtID0gZ2RhbC5HZXREcml2ZXJCeU5hbWUoIk1FTSIpLkNyZWF0ZSgiIiwgYS5zaGFwZVsxXSwgYS5zaGFw"
    "ZVswXSwgNCwgZ2RhbC5HRFRfQnl0ZSkKICAgIGZvciBpIGluIHJhbmdlKDQpOgogICAgICAgIG1lbS5HZXRSYXN0ZXJCYW5kKGkg"
    "KyAxKS5Xcml0ZUFycmF5KHJnYmFbLi4uLCBpXSkKICAgIGdkYWwuR2V0RHJpdmVyQnlOYW1lKCJQTkciKS5DcmVhdGVDb3B5KHN0"
    "cihzYWlkYV9wbmcpLCBtZW0pCiAgICBQYXRoKHN0cihzYWlkYV9wbmcpICsgIi5hdXgueG1sIikudW5saW5rKG1pc3Npbmdfb2s9"
    "VHJ1ZSkKICAgIHgwLCB5MSA9IGd0WzBdLCBndFszXQogICAgeDEsIHkwID0geDAgKyBndFsxXSAqIGEuc2hhcGVbMV0sIHkxICsg"
    "Z3RbNV0gKiBhLnNoYXBlWzBdCiAgICByZXR1cm4geyJsaW1pdGVzIjogW3JvdW5kKHgwLCA3KSwgcm91bmQoeTAsIDcpLCByb3Vu"
    "ZCh4MSwgNyksIHJvdW5kKHkxLCA3KV0sICJsYXJndXJhIjogYS5zaGFwZVsxXSwgImFsdHVyYSI6IGEuc2hhcGVbMF19CgoKZGVm"
    "IGdlb2pzb25fd2ViKGdwa2c6IHN0ciwgc2FpZGE6IHN0ciwgdG9sZXJhbmNpYV9ncmF1czogZmxvYXQgPSAwLjAwMDIsIG1heF9m"
    "ZWljb2VzOiBpbnQgPSA2MDAwKSAtPiBkaWN0OgogICAgIiIiUG9sw61nb25vcyBlbSBXR1M4NCBzaW1wbGlmaWNhZG9zIChwYXJh"
    "IHZpc3VhbGl6YcOnw6NvKSwgb3JkZW5hZG9zIHBvciDDoXJlYS4iIiIKICAgIHNyYyA9IG9nci5PcGVuKHN0cihncGtnKSkKICAg"
    "IGx5ciA9IHNyYy5HZXRMYXllcigwKQogICAgZHN0X3NycyA9IG9zci5TcGF0aWFsUmVmZXJlbmNlKCkKICAgIGRzdF9zcnMuSW1w"
    "b3J0RnJvbUVQU0coNDMyNikKICAgIGRzdF9zcnMuU2V0QXhpc01hcHBpbmdTdHJhdGVneShvc3IuT0FNU19UUkFESVRJT05BTF9H"
    "SVNfT1JERVIpCiAgICBzcmNfc3JzID0gbHlyLkdldFNwYXRpYWxSZWYoKQogICAgaWYgc3JjX3NyczoKICAgICAgICBzcmNfc3Jz"
    "LlNldEF4aXNNYXBwaW5nU3RyYXRlZ3kob3NyLk9BTVNfVFJBRElUSU9OQUxfR0lTX09SREVSKQogICAgdHIgPSBvc3IuQ29vcmRp"
    "bmF0ZVRyYW5zZm9ybWF0aW9uKHNyY19zcnMsIGRzdF9zcnMpIGlmIHNyY19zcnMgZWxzZSBOb25lCiAgICBmZWF0cyA9IFtdCiAg"
    "ICBmb3IgZiBpbiBseXI6CiAgICAgICAgZyA9IGYuR2V0R2VvbWV0cnlSZWYoKQogICAgICAgIGlmIGcgaXMgTm9uZToKICAgICAg"
    "ICAgICAgY29udGludWUKICAgICAgICBnID0gZy5DbG9uZSgpCiAgICAgICAgaWYgdHI6CiAgICAgICAgICAgIGcuVHJhbnNmb3Jt"
    "KHRyKQogICAgICAgIGcgPSBnLlNpbXBsaWZ5UHJlc2VydmVUb3BvbG9neSh0b2xlcmFuY2lhX2dyYXVzKQogICAgICAgIHByb3Bz"
    "ID0ge2s6IGYuR2V0RmllbGQoaykgZm9yIGsgaW4gKCJpZCIsICJhcmVhX2hhIiwgInBlcmltZXRyb19tIikgaWYgZi5HZXRGaWVs"
    "ZEluZGV4KGspID49IDB9CiAgICAgICAgZmVhdHMuYXBwZW5kKChwcm9wcy5nZXQoImFyZWFfaGEiKSBvciAwLCB7InR5cGUiOiAi"
    "RmVhdHVyZSIsICJwcm9wZXJ0aWVzIjogcHJvcHMsCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAg"
    "ICAgICAgImdlb21ldHJ5IjoganNvbi5sb2FkcyhnLkV4cG9ydFRvSnNvbihbIkNPT1JESU5BVEVfUFJFQ0lTSU9OPTYiXSkpfSkp"
    "CiAgICBmZWF0cy5zb3J0KGtleT1sYW1iZGEgeDogLXhbMF0pCiAgICB0b3RhbCA9IGxlbihmZWF0cykKICAgIGZjID0geyJ0eXBl"
    "IjogIkZlYXR1cmVDb2xsZWN0aW9uIiwgImZlYXR1cmVzIjogW2YgZm9yIF8sIGYgaW4gZmVhdHNbOm1heF9mZWljb2VzXV19CiAg"
    "ICBQYXRoKHNhaWRhKS53cml0ZV90ZXh0KGpzb24uZHVtcHMoZmMsIHNlcGFyYXRvcnM9KCIsIiwgIjoiKSksIGVuY29kaW5nPSJ1"
    "dGYtOCIpCiAgICByZXR1cm4geyJmZWljb2VzIjogdG90YWwsICJleHBvcnRhZGFzIjogbWluKHRvdGFsLCBtYXhfZmVpY29lcyl9"
    "Cg=="
)


def _nucleo():
    if "ciiagro_ndwi_otsu" in sys.modules:
        return sys.modules["ciiagro_ndwi_otsu"]
    import base64
    import types
    m = types.ModuleType("ciiagro_ndwi_otsu")
    exec(compile(base64.b64decode(_NUCLEO_B64).decode("utf-8"), "ciiagro_ndwi_otsu.py", "exec"), m.__dict__)
    sys.modules["ciiagro_ndwi_otsu"] = m
    return m


class CiiagroNdwiOtsu(QgsProcessingAlgorithm):
    SENSORES = ["landsat8_9_oli", "landsat7_etm", "landsat4_5_tm", "landsat2_mss", "sentinel2_msi", "personalizado"]

    def name(self):
        return "ndwi_otsu"

    def displayName(self):
        return "NDWI + Otsu (máscara de água)"

    def group(self):
        return "CIIAGRO · PIHDE-CE"

    def groupId(self):
        return "ciiagro"

    def shortHelpString(self):
        return ("Calcula o NDWI (verde − NIR)/(verde + NIR), o limiar de Otsu em histograma fixo de 256 classes "
                "em [−1, 1], a máscara de água refinada (sieve) e os polígonos com área elipsoidal (ha). "
                "Para Landsat 2 MSS use Verde = B4 e NIR = B6 ou B7.")

    def createInstance(self):
        return CiiagroNdwiOtsu()

    def initAlgorithm(self, config=None):
        self.addParameter(QgsProcessingParameterRasterLayer("VERDE", "Banda verde"))
        self.addParameter(QgsProcessingParameterRasterLayer("NIR", "Banda infravermelho próximo (NIR)"))
        self.addParameter(QgsProcessingParameterEnum("SENSOR", "Sensor (define escala/offset)", options=self.SENSORES,
                                                     defaultValue=0))
        self.addParameter(QgsProcessingParameterNumber("AREA_MIN", "Área mínima dos corpos (ha)",
                                                       QgsProcessingParameterNumber.Double, 0.5, minValue=0))
        self.addParameter(QgsProcessingParameterBoolean("OITO", "Conectividade de 8 vizinhos", True))
        self.addParameter(QgsProcessingParameterRasterDestination("SAIDA_NDWI", "NDWI"))
        self.addParameter(QgsProcessingParameterRasterDestination("SAIDA_MASCARA", "Máscara de água"))
        self.addParameter(QgsProcessingParameterVectorDestination("SAIDA_VETOR", "Corpos hídricos",
                                                                  QgsProcessing.TypeVectorPolygon, optional=True))
        self.addParameter(QgsProcessingParameterFileDestination("SAIDA_RELATORIO", "Relatório Otsu (JSON)",
                                                                "JSON (*.json)", optional=True))

    def processAlgorithm(self, params, context, feedback):
        import json
        import math

        import processing
        nucleo = _nucleo()

        verde = self.parameterAsRasterLayer(params, "VERDE", context)
        nir = self.parameterAsRasterLayer(params, "NIR", context)
        if not verde or not nir:
            raise QgsProcessingException("Bandas inválidas")
        sid = self.SENSORES[self.parameterAsEnum(params, "SENSOR", context)]
        s = nucleo.SENSORES[sid]
        out_ndwi = self.parameterAsOutputLayer(params, "SAIDA_NDWI", context)
        out_mask = self.parameterAsOutputLayer(params, "SAIDA_MASCARA", context)
        amin = self.parameterAsDouble(params, "AREA_MIN", context)
        oito = self.parameterAsBool(params, "OITO", context)
        vg, vn = verde.source(), nir.source()
        if verde.width() != nir.width() or verde.height() != nir.height() or verde.crs() != nir.crs():
            feedback.pushInfo("Alinhando NIR à grade da banda verde")
            e = verde.extent()
            vn = processing.run("gdal:warpreproject", {
                "INPUT": vn, "TARGET_CRS": verde.crs(), "RESAMPLING": 1, "TARGET_RESOLUTION": verde.rasterUnitsPerPixelX(),
                "TARGET_EXTENT": f"{e.xMinimum()},{e.xMaximum()},{e.yMinimum()},{e.yMaximum()} [{verde.crs().authid()}]",
                "OUTPUT": "TEMPORARY_OUTPUT"}, context=context, feedback=feedback, is_child_algorithm=True)["OUTPUT"]
        feedback.setProgress(10)
        nucleo.ndwi_numpy(vg, vn, out_ndwi, s["escala"], s["offset"], s["escala"], s["offset"], s["nodata_entrada"])
        feedback.setProgress(40)
        h = nucleo.histograma(out_ndwi)
        o = nucleo.otsu(h)
        feedback.pushInfo(f"Limiar Otsu = {o['limiar']:.4f} · η = {o['separabilidade_eta']} · qualidade {o['qualidade']}")
        bruta = processing.run("gdal:rastercalculator", {
            "INPUT_A": out_ndwi, "BAND_A": 1, "FORMULA": f"where(A=={nucleo.NODATA_NDWI},255,A>{o['limiar']!r})",
            "NO_DATA": 255, "RTYPE": 0, "OUTPUT": "TEMPORARY_OUTPUT"}, context=context, feedback=feedback,
            is_child_algorithm=True)["OUTPUT"]
        px = verde.rasterUnitsPerPixelX() * verde.rasterUnitsPerPixelY()
        lim_px = max(1, math.ceil(amin * 1e4 / px)) if verde.crs().isGeographic() is False else 4
        processing.run("gdal:sieve", {"INPUT": bruta, "THRESHOLD": lim_px, "EIGHT_CONNECTEDNESS": oito,
                                      "OUTPUT": out_mask}, context=context, feedback=feedback, is_child_algorithm=True)
        feedback.setProgress(75)
        res = {"SAIDA_NDWI": out_ndwi, "SAIDA_MASCARA": out_mask, "LIMIAR": o["limiar"], "QUALIDADE": o["qualidade"]}
        out_vet = self.parameterAsOutputLayer(params, "SAIDA_VETOR", context)
        if out_vet:
            pol = processing.run("gdal:polygonize", {"INPUT": out_mask, "BAND": 1, "FIELD": "DN", "EIGHT_CONNECTEDNESS": oito,
                                                     "OUTPUT": "TEMPORARY_OUTPUT"}, context=context, feedback=feedback,
                                 is_child_algorithm=True)["OUTPUT"]
            ag = processing.run("native:extractbyexpression", {"INPUT": pol, "EXPRESSION": '"DN" = 1', "OUTPUT": "TEMPORARY_OUTPUT"},
                                context=context, feedback=feedback, is_child_algorithm=True)["OUTPUT"]
            res["SAIDA_VETOR"] = processing.run("native:fieldcalculator", {
                "INPUT": ag, "FIELD_NAME": "area_ha", "FIELD_TYPE": 0, "FIELD_PRECISION": 4,
                "FORMULA": "$area / 10000", "OUTPUT": out_vet}, context=context, feedback=feedback,
                is_child_algorithm=True)["OUTPUT"]
        rel = self.parameterAsFileOutput(params, "SAIDA_RELATORIO", context)
        if rel:
            with open(rel, "w", encoding="utf-8") as f:
                json.dump({"sensor": sid, "histograma": h, "otsu": o}, f, ensure_ascii=False)
            res["SAIDA_RELATORIO"] = rel
        feedback.setProgress(100)
        return res
