"""Gera cenas SINTÉTICAS (apenas para o teste de integração) em data/landsat/_teste/.

- TESTE_L8: bandas B3 (verde) e B5 (NIR), 30 m, UInt16 em escala Coleção 2 L2SP.
- TESTE_L2MSS: bandas B4, B6 e B7, 60 m, Byte (ND). A B7 é gravada em grade
  deslocada para exercitar o alinhamento automático.
Área: entorno do açude Castanhão (UTM 24S, EPSG:32724). Os corpos d'água são
formas artificiais — NÃO usar como dado real.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from osgeo import gdal, osr

gdal.UseExceptions()
RAIZ = Path(__file__).resolve().parent.parent
OUT = RAIZ / "data" / "landsat" / "_teste"


def agua(nx, ny, px, x0, y0, rng):
    xs = x0 + (np.arange(nx) + 0.5) * px
    ys = y0 - (np.arange(ny) + 0.5) * px
    X, Y = np.meshgrid(xs, ys)
    m = np.zeros((ny, nx), bool)
    cx, cy = x0 + nx * px / 2, y0 - ny * px / 2
    for (dx, dy, a, b, ang) in [(-4000, 2500, 5200, 1700, 0.6), (5200, -3800, 2400, 900, -0.3), (-6500, -6000, 1300, 1100, 0),
                                (6800, 6200, 800, 650, 0.2), (0, -9000, 600, 400, 1.0)]:
        c, s = np.cos(ang), np.sin(ang)
        u = ((X - cx - dx) * c + (Y - cy - dy) * s) / a
        v = (-(X - cx - dx) * s + (Y - cy - dy) * c) / b
        m |= u ** 2 + v ** 2 + 0.15 * np.sin(5 * np.arctan2(v, u)) < 1
    for _ in range(40):  # pequenos barreiros
        px0, py0 = cx + rng.uniform(-11000, 11000), cy + rng.uniform(-11000, 11000)
        r = rng.uniform(60, 260)
        m |= (X - px0) ** 2 + (Y - py0) ** 2 < r * r
    rio = np.abs((Y - cy) - 3500 * np.sin((X - cx) / 4200)) < 110
    return m | rio


def gravar(caminho, arr, gt, tipo, nodata=0):
    srs = osr.SpatialReference()
    srs.ImportFromEPSG(32724)
    ds = gdal.GetDriverByName("GTiff").Create(str(caminho), arr.shape[1], arr.shape[0], 1, tipo, ["COMPRESS=DEFLATE"])
    ds.SetGeoTransform(gt)
    ds.SetProjection(srs.ExportToWkt())
    ds.GetRasterBand(1).WriteArray(arr)
    ds.GetRasterBand(1).SetNoDataValue(nodata)
    ds = None


def main():
    rng = np.random.default_rng(42)
    x0, y0, lado = 546000.0, 9404000.0, 24000.0
    # Landsat 8/9
    d = OUT / "TESTE_L8"
    d.mkdir(parents=True, exist_ok=True)
    n = int(lado / 30)
    w = agua(n, n, 30, x0, y0, rng)
    verde = np.where(w, 0.085, 0.07) + rng.normal(0, 0.008, w.shape)
    nir = np.where(w, 0.025, 0.24) + rng.normal(0, 0.02, w.shape)
    dn = lambda r: np.clip((r + 0.2) / 2.75e-05, 1, 65535).astype("uint16")  # noqa: E731
    gt = (x0, 30, 0, y0, 0, -30)
    v, ni = dn(verde), dn(nir)
    v[:, :8] = 0
    ni[:, :8] = 0  # faixa de preenchimento
    gravar(d / "TESTE_L8_SR_B3.TIF", v, gt, gdal.GDT_UInt16)
    gravar(d / "TESTE_L8_SR_B5.TIF", ni, gt, gdal.GDT_UInt16)
    # Landsat 2 MSS
    d = OUT / "TESTE_L2MSS"
    d.mkdir(parents=True, exist_ok=True)
    n = int(lado / 60)
    w = agua(n, n, 60, x0, y0, np.random.default_rng(7))
    b4 = np.where(w, 34, 30) + rng.normal(0, 2.2, w.shape)
    b6 = np.where(w, 9, 46) + rng.normal(0, 3.5, w.shape)
    gt = (x0, 60, 0, y0, 0, -60)
    gravar(d / "TESTE_LM02_B4.TIF", np.clip(b4, 1, 127).astype("uint8"), gt, gdal.GDT_Byte)
    gravar(d / "TESTE_LM02_B6.TIF", np.clip(b6, 1, 127).astype("uint8"), gt, gdal.GDT_Byte)
    # B7 em grade deslocada (meio pixel) e 1 coluna a mais → força o alinhamento
    w7 = agua(n + 1, n, 60, x0 - 30, y0 + 30, np.random.default_rng(7))
    b7s = np.where(w7, 4, 52) + rng.normal(0, 3.5, w7.shape)
    gravar(d / "TESTE_LM02_B7.TIF", np.clip(b7s, 1, 127).astype("uint8"), (x0 - 30, 60, 0, y0 + 30, 0, -60), gdal.GDT_Byte)
    print("Cenas sintéticas gravadas em", OUT)


if __name__ == "__main__":
    sys.exit(main())
