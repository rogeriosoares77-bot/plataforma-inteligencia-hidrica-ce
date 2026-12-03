"""Estimativa do fluxo de água virtual (hm³) entre as 12 regiões hidrográficas do Ceará, 2013–ano atual.
Base: matriz 12×12 de 2013 (MIPRH-CE, Tabela 17, notas fiscais IPECE). Atualização anual por RAS
(ajuste biproporcional) com coeficientes de água por R$ fixos de 2013:
  saídas da RH i  = saídas 2013 × [pa_i × índice real da agropecuária_i + (1 − pa_i) × índice real do restante da economia_i]
  entradas da RH j = entradas 2013 × índice real do PIB_j  (reescalonadas para fechar com as saídas)
"""
import json, sys
S = sys.argv[1]
base = json.load(open(S + 'vwbase.json')); agc = json.load(open(S + 'agc.json'))
s25 = json.load(open('/home/claude/build/ext/sidra_2025.json'))
IPCA = {2013: 3717.85, 2014: 3953.15, 2015: 4310.12, 2016: 4686.79, 2017: 4848.31, 2018: 5025.99, 2019: 5213.61, 2020: 5381.06, 2021: 5827.78, 2022: 6368.6, 2023: 6661.15, 2024: 6952.07, 2025: 7300.84, 2026: 7603.49}
PIBBR = {2024: 1342114.9 / 1297741.05, 2025: 1375868.36 / 1342114.9, 2026: 1054029.27 / 1034093.44}   # 2026: jan–set contra jan–set/2025
defl = {y: IPCA[2013] / v for y, v in IPCA.items()}
Y = list(range(2013, 2027)); RH = [r['n'] for r in base['rh']]; nR = len(RH)
mr = [RH.index(r) for r in base['r']]
F0 = base['F']
def val(k, i, y):
    o = agc[k]; r = o['v'][i]
    if not r or y < o['a0'] or y > o['a1']: return None
    return r[y - o['a0']]
# agropecuária: índice de volume físico (Laspeyres, pesos = valor da produção de 2013) por RH
def soma_rh(k, y):
    o = [0.0] * nR
    for i, rh in enumerate(mr): o[rh] += val(k, i, min(y, 2025)) or 0
    return o
Q = {y: {k: soma_rh(k, y) for k in ['temp_ac', 'perm_ac', 'leite_q', 'bov', 'ovos_q', 'cam_q', 'til_q', 'temp_v', 'perm_v', 'leite_v', 'ppm_v', 'aq_v']} for y in Y}
def ind_agro(rh, y):
    q0, q = Q[2013], Q[y]
    comps = [(q0['temp_v'][rh], q['temp_ac'][rh], q0['temp_ac'][rh]), (q0['perm_v'][rh], q['perm_ac'][rh], q0['perm_ac'][rh]),
             (q0['leite_v'][rh], q['leite_q'][rh], q0['leite_q'][rh]), (q0['aq_v'][rh], q['cam_q'][rh] + q['til_q'][rh], q0['cam_q'][rh] + q0['til_q'][rh])]
    outros = q0['ppm_v'][rh] - q0['leite_v'][rh]
    ib = q['bov'][rh] / q0['bov'][rh] if q0['bov'][rh] else None; io = q['ovos_q'][rh] / q0['ovos_q'][rh] if q0['ovos_q'][rh] else None
    idx = [x for x in (ib, io) if x is not None]
    num = sum(w * qt / q0_ for w, qt, q0_ in comps if w > 0 and q0_ > 0); den = sum(w for w, qt, q0_ in comps if w > 0 and q0_ > 0)
    if outros > 0 and idx: num += outros * sum(idx) / len(idx); den += outros
    return num / den if den else 1.0
agro = [[ind_agro(rh, y) for y in Y] for rh in range(nR)]
# PIB e restante da economia (real)
pib22 = s25['pib_vab']['37']; ids = s25['__ids']
rais = base['rais']
def emp(y, tot=False):
    rows = {r[0]: r[1] for r in rais[str(y)]}
    return rows['Total'] if tot else rows['Total'] - rows['Agropecuária']
pibR = [[0.0] * len(Y) for _ in range(nR)]; nag = [[0.0] * len(Y) for _ in range(nR)]
for i, rh in enumerate(mr):
    serie_p, serie_n = {}, {}
    for y in range(2013, 2022):
        p = val('pib', i, y) or 0; a = val('vab_agro', i, y) or 0
        serie_p[y] = p * defl[y]; serie_n[y] = (p - a) * defl[y]
    for y in (2022, 2023):
        p = pib22[str(y)][i] or 0
        serie_p[y] = p * defl[y]; serie_n[y] = serie_n[2021] * (serie_p[y] / serie_p[2021] if serie_p[2021] else 1)
    for y in (2024, 2025, 2026):   # PIB municipal só até 2023: crescimento real do PIB do Brasil (IBGE, Contas Nacionais Trimestrais, tabela 6612)
        serie_p[y] = serie_p[y - 1] * PIBBR[y]; serie_n[y] = serie_n[y - 1] * PIBBR[y]
    for t, y in enumerate(Y):
        pibR[rh][t] += serie_p[y]; nag[rh][t] += serie_n[y]
row0 = [sum(F0[i]) for i in range(nR)]; col0 = [sum(F0[i][j] for i in range(nR)) for j in range(nR)]
out = {'anos': Y, 'rh': RH, 'M': [], 'g': [], 'h': [], 'ia': [], 'in': []}
for t, y in enumerate(Y):
    ia = [agro[i][t] / agro[i][0] for i in range(nR)]; inn = [nag[i][t] / nag[i][0] for i in range(nR)]
    g = [base['rh'][i]['pa'] / 100 * ia[i] + (1 - base['rh'][i]['pa'] / 100) * inn[i] for i in range(nR)]
    h = [pibR[j][t] / pibR[j][0] for j in range(nR)]
    R = [row0[i] * g[i] for i in range(nR)]; C = [col0[j] * h[j] for j in range(nR)]
    k = sum(R) / sum(C); C = [c * k for c in C]
    M = [row[:] for row in F0]
    for _ in range(500):
        for i in range(nR):
            s = sum(M[i]); f = R[i] / s if s else 0; M[i] = [v * f for v in M[i]]
        for j in range(nR):
            s = sum(M[i][j] for i in range(nR)); f = C[j] / s if s else 0
            for i in range(nR): M[i][j] *= f
        err = max(abs(sum(M[i]) - R[i]) for i in range(nR))
        if err < 1e-6: break
    out['M'].append([[round(v, 4) for v in r] for r in M]); out['g'].append([round(v, 4) for v in g]); out['h'].append([round(v, 4) for v in h])
    out['ia'].append([round(v, 4) for v in ia]); out['in'].append([round(v, 4) for v in inn])
    tot = sum(map(sum, M)); inter = tot - sum(M[i][i] for i in range(nR))
    print(y, 'total', round(tot, 1), 'entre RH', round(inter, 1), 'err', f'{err:.1e}')
json.dump(out, open(S + 'vw.json', 'w'), separators=(',', ':'), ensure_ascii=False)
