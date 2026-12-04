# Integração Earth Engine: substituições de dados por produtos recalculados (window.__GEE_OVR ou pacote importado)
p = 'plataforma-agua-valor-ce.html'; s = open(p, encoding='utf-8').read()
H = r'''const GEE_OVR = (() => { let o = null; try { o = window.__GEE_OVR || JSON.parse(localStorage.getItem('ciiagro_gee_ovr') || 'null'); } catch (e) { o = window.__GEE_OVR || null; } return o && typeof o === 'object' ? o : {}; })();
const geeGs = b => { const o = GEE_OVR.geosat; return o && Array.isArray(o.n) && o.n.length === b.n.length && Array.isArray(o.seas) && o.seas.length ? { ...b, ...o, meta: { ...b.meta, ...o.meta, gee: true } } : b; };
const geeAc = b => { const o = GEE_OVR.acudes; if (!o) return b; const r = { ...b }; for (const k in o) if (k in b && o[k] && o[k].img && o[k].hist) r[k] = { ...o[k], gee: true }; return r; };
const geeDr = (k, b) => { const o = GEE_OVR[k]; return o && o.W === b.W && o.H === b.H && o.dem && o.cls ? { ...b, ...o, gee: true } : b; };
'''
if 'const GEE_OVR = ' not in s:
    k = s.index('const HERO_IMG = '); s = s[:k] + H + s[k:]
def wrap(nome, fn):
    global s
    a = s.index(f'const {nome} = '); b = s.index('\n', a)
    lin = s[a:b]
    if fn in lin[:80]: return
    corpo = lin[len(f'const {nome} = '):].rstrip()
    assert corpo.endswith(';'), nome
    s = s[:a] + f'const {nome} = {fn}{corpo[:-1]});' + s[b:]
wrap('S2_ACUDES', 'geeAc(')
wrap('DREN_DATA', "geeDr('dren_rmf', ")
wrap('DREN_CE', "geeDr('dren_ce', ")
old = "Fonte: contém dados modificados Copernicus Sentinel-2 (ESA, 2026), cenas ${tiles}, acesso pelo Earth Search / AWS Open Data. Processamento CIIAGRO: reflectância = ND × 0,0001; nuvens excluídas pelas classes 9 e 10 da SCL;"
new = "Fonte: contém dados modificados Copernicus Sentinel-2 (ESA, ${C.dia.slice(0, 4)}), cenas ${tiles}, ${C.gee ? 'processadas no Google Earth Engine (COPERNICUS/S2_SR_HARMONIZED, cena de menor nuvem do período); nuvens e sombras excluídas pelas classes 3, 8, 9 e 10 da SCL; espelho = maior polígono de água vetorizado;' : 'acesso pelo Earth Search / AWS Open Data. Processamento CIIAGRO: reflectância = ND × 0,0001; nuvens excluídas pelas classes 9 e 10 da SCL;'}"
if old in s: s = s.replace(old, new)
s = s.replace("Para novas datas e outros açudes, use a subaba <b>Processamento QGIS</b>.", "Para novas datas, use <b>Recalcular</b> na Integração com o Google Earth Engine (Inteligência › NDVI e relevo) ou a subaba <b>Processamento QGIS</b> para outros açudes.")
open(p, 'w', encoding='utf-8').write(s); print('gee_build ok')
