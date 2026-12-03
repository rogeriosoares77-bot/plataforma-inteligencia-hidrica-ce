/* ===================================================================================================
   INTELIGÊNCIA AGROCLIMÁTICA E IMPACTO DA SECA (aba Inteligência)
   chuva, veranicos, seca, água superficial e subterrânea × produção, rebanhos, VBP, emprego e renda
   =================================================================================================== */
const AGC = __AGC__;
const AGC_ETL_PY = __ETL__;
const AGC_CRED = __CRED__;   // BCB · microdados SICOR (Ceará), agregados por mês
const AGC_CRED_IX = (() => { if (!AGC_CRED) return null; const y0 = +AGC_CRED.m0.slice(0, 4), nY = Math.floor(AGC_CRED.n / 12), anual = k => ({ a0: y0, v: d3.range(nY).map(j => { const a = AGC_CRED.s[k].slice(j * 12, j * 12 + 12); return a.length === 12 && a.every(x => x != null) ? sum(a) : null; }) });
  return { y0, nY, anual, ult: AGC_CRED.mf }; })();
const AGC_COLETA = '03/12/2026';
const AGC_RP = GEO.rhist.P, AGC_NM = AGC_RP[Object.keys(AGC_RP)[0]].length, AGC_YF = 2000 + Math.floor((AGC_NM - 1) / 12), AGC_MF = (AGC_NM - 1) % 12;
const AGC_CLIM = Object.fromEntries(Object.keys(AGC_RP).map(b => { const c = Array(12).fill(0), n = Array(12).fill(0);
  for (let y = 2000; y <= 2025; y++) for (let k = 0; k < 12; k++) { const v = AGC_RP[b][(y - 2000) * 12 + k]; if (v != null) { c[k] += v; n[k]++; } }
  return [b, c.map((s, k) => n[k] ? s / n[k] : 0)]; }));
const AGC_DRV = [['ano', 'Chuva anual', 'anomalia da chuva anual em relação à média 2000–2025', '%', 1], ['quadra', 'Chuva da quadra chuvosa (fev–mai)', 'anomalia da chuva de fevereiro a maio', '%', 1],
  ['verm', 'Veranicos (meses secos na quadra)', 'meses de fev–mai com menos de 50% da chuva média do mês (proxy de veranico)', 'meses', -1], ['spi', 'Seca hidrológica (SPI-12 em dezembro)', 'SPI-12 no fim do ano', 'SPI', 1]];
const AGC_DRVM = Object.fromEntries(AGC_DRV.map(d => [d[0], d]));
function agcRainBac(b, y, kind) {
  const P = AGC_RP[b], C = AGC_CLIM[b]; if (!P || y < 2000 || y > AGC_YF) return null;
  const o = (y - 2000) * 12, last = y === AGC_YF ? AGC_MF : 11;
  if (kind === 'spi') { const s = (GEO.lab.qc[b] || {}).spi12, v = s ? s[o + last] : null; return v == null ? null : { v, n: 0 }; }
  if ((kind === 'quadra' || kind === 'verm') && last < 4) return null;
  const ks = kind === 'ano' ? d3.range(0, last + 1) : [1, 2, 3, 4];
  if (kind === 'verm') return { v: ks.filter(k => (P[o + k] ?? 0) < 0.5 * C[k]).length, n: 0 };
  return { v: sum(ks.map(k => P[o + k] ?? 0)), n: sum(ks.map(k => C[k])) };
}
function agcRain(ws, y, kind) { let sw = 0, v = 0, n = 0; for (const [b, w] of ws) { const r = agcRainBac(b, y, kind); if (!r) continue; sw += w; v += w * r.v; n += w * r.n; }
  if (!sw) return null; v /= sw; n /= sw; return { v, n, a: kind === 'ano' || kind === 'quadra' ? (v / n - 1) * 100 : v }; }
const agcClimSerie = (ws, kind) => { const o = {}; for (let y = 2000; y <= AGC_YF; y++) { const r = agcRain(ws, y, kind); if (r) o[y] = r.a; } return o; };
// variáveis agropecuárias e econômicas (IBGE) + derivadas
const AGC_VARS = [...Object.entries(AGC).map(([k, o]) => ({ k, n: o.n, u: o.u, g: o.g, t: o.t })).filter(v => v.k !== 'pib'),
  { k: 'milho_r', n: 'Milho · produtividade', u: 'kg/ha', g: 'Lavouras', t: 'PAM 1612', f: ['milho_q', 'milho_ac', (q, a) => a > 0 ? q * 1000 / a : null] },
  { k: 'feij_r', n: 'Feijão · produtividade', u: 'kg/ha', g: 'Lavouras', t: 'PAM 1612', f: ['feij_q', 'feij_ac', (q, a) => a > 0 ? q * 1000 / a : null] },
  { k: 'milho_perda', n: 'Milho · área perdida (plantada − colhida)', u: '% da plantada', g: 'Lavouras', t: 'PAM 1612', f: ['milho_ap', 'milho_ac', (p, c) => p > 0 ? (1 - c / p) * 100 : null], lvl: true },
  { k: 'leite_lv', n: 'Leite · litros por vaca ordenhada', u: 'L/vaca/ano', g: 'Pecuária', t: 'PPM 74 e 94', f: ['leite_q', 'vacas', (q, v) => v > 0 ? q * 1000 / v : null] },
  { k: 'leite_rv', n: 'Leite · R$ por vaca ordenhada', u: 'R$/vaca/ano', g: 'Pecuária', t: 'PPM 74 e 94', f: ['leite_v', 'vacas', (q, v) => v > 0 ? q * 1000 / v : null] },
  { k: 'vab_sh', n: 'Peso da agropecuária no PIB municipal', u: '% do PIB', g: 'Economia', t: 'PIB Mun. 5938', f: ['vab_agro', 'pib', (a, p) => p > 0 ? a / p * 100 : null], lvl: true },
  ...(AGC_CRED_IX ? [['cred_tot', 'Crédito rural · valor contratado', 'R$ mil', 'tot', 1e-3], ['cred_cust_agr', 'Crédito rural · custeio agrícola', 'R$ mil', 'cust_agr', 1e-3], ['cred_cust_pec', 'Crédito rural · custeio pecuário', 'R$ mil', 'cust_pec', 1e-3], ['cred_inv', 'Crédito rural · investimento', 'R$ mil', 'inv', 1e-3],
    ['cred_pronaf', 'Crédito rural · Pronaf', 'R$ mil', 'pronaf', 1e-3], ['cred_n', 'Crédito rural · contratos', 'contratos', 'n', 1], ['proagro_seca', 'Proagro · comunicações de perda por seca', 'comunicações', 'cop_seca', 1]]
    .map(([k, n, u, sk, f]) => { const A = AGC_CRED_IX.anual(sk); return { k, n, u, g: 'Crédito rural', t: 'BCB SICOR', st: { a0: A.a0, v: A.v.map(x => x == null ? null : x * f) }, ce: true }; }) : [])];
const AGC_ORD = ['milho_q', 'milho_r', 'milho_ac', 'milho_ap', 'milho_perda', 'milho_v', 'feij_q', 'feij_r', 'feij_ac', 'feij_ap', 'feij_v', 'temp_v', 'temp_ac', 'perm_v', 'perm_ac', 'bov', 'cap', 'ovi', 'vacas', 'leite_q', 'leite_lv', 'leite_v', 'leite_rv', 'ovos_q', 'mel_q', 'ppm_v', 'aq_v', 'cam_q', 'til_q', 'pevs_v', 'vab_agro', 'vab_sh', 'cred_tot', 'cred_cust_agr', 'cred_cust_pec', 'cred_inv', 'cred_pronaf', 'cred_n', 'proagro_seca'];
AGC_VARS.sort((a, b) => AGC_ORD.indexOf(a.k) - AGC_ORD.indexOf(b.k));
const AGC_V = Object.fromEntries(AGC_VARS.map(v => [v.k, v]));
function agcSum(k, idx) { const o = AGC[k], L = o.a1 - o.a0 + 1, v = Array(L).fill(null); for (const i of idx) { const r = o.v[i]; if (!r) continue; for (let j = 0; j < L; j++) if (r[j] != null) v[j] = (v[j] || 0) + r[j]; } return { a0: o.a0, v }; }
function agcSerie(k, idx) { const V = AGC_V[k]; if (V.st) return V.st; if (!V.f) return agcSum(k, idx); const [ka, kb, fn] = V.f, A = agcSum(ka, idx), B = agcSum(kb, idx); return { a0: A.a0, v: A.v.map((x, j) => x == null || B.v[j] == null ? null : fn(x, B.v[j])) }; }
// transformação: desvio da tendência linear (%), variação anual (%) ou nível
function agcTrans(s, mode, k) {
  const out = {}, lvl = k && AGC_V[k] && AGC_V[k].lvl;
  if (mode === 'nivel') { s.v.forEach((v, j) => { if (v != null) out[s.a0 + j] = v; }); return out; }
  if (mode === 'var') { for (let j = 1; j < s.v.length; j++) { const a = s.v[j - 1], b = s.v[j]; if (a != null && b != null) out[s.a0 + j] = lvl ? b - a : a > 0 ? (b / a - 1) * 100 : null; } return out; }
  const ys = s.v.map((v, j) => [s.a0 + j, v]).filter(p => p[1] != null && (lvl || p[1] > 0)); if (ys.length < 5) return out;
  const mx = d3.mean(ys, p => p[0]), my = d3.mean(ys, p => p[1]); let sxy = 0, sxx = 0; ys.forEach(([x, y]) => { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; });
  const b = sxy / sxx, a = my - b * mx; ys.forEach(([x, y]) => { const t = a + b * x; out[x] = lvl ? y - t : (y - t) / my * 100; }); return out;
}
// estatística: Pearson/Spearman, p-valor (t de Student), forma da distribuição
function agcLgamma(x) { const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]; let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let s = 1.000000000190015; for (const k of c) s += k / ++y; return -t + Math.log(2.5066282746310005 * s / x); }
function agcBetacf(a, b, x) { const T = 1e-30, qab = a + b, qap = a + 1, qam = a - 1; let c = 1, d = 1 - qab * x / qap; if (Math.abs(d) < T) d = T; d = 1 / d; let h = d;
  for (let m = 1; m <= 200; m++) { const m2 = 2 * m; let aa = m * (b - m) * x / ((qam + m2) * (a + m2)); d = 1 + aa * d; if (Math.abs(d) < T) d = T; c = 1 + aa / c; if (Math.abs(c) < T) c = T; d = 1 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2)); d = 1 + aa * d; if (Math.abs(d) < T) d = T; c = 1 + aa / c; if (Math.abs(c) < T) c = T; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 3e-7) break; }
  return h; }
function agcIbeta(a, b, x) { if (x <= 0) return 0; if (x >= 1) return 1; const bt = Math.exp(agcLgamma(a + b) - agcLgamma(a) - agcLgamma(b) + a * Math.log(x) + b * Math.log(1 - x)); return x < (a + 1) / (a + b + 2) ? bt * agcBetacf(a, b, x) / a : 1 - bt * agcBetacf(b, a, 1 - x) / b; }
const agcP = (r, n) => { if (r == null || n < 4) return null; const df = n - 2, t2 = r * r * df / Math.max(1e-12, 1 - r * r); return agcIbeta(df / 2, 0.5, df / (df + t2)); };
const agcRank = a => { const ix = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = Array(a.length); for (let i = 0; i < ix.length;) { let j = i; while (j + 1 < ix.length && ix[j + 1][0] === ix[i][0]) j++; for (let k = i; k <= j; k++) r[ix[k][1]] = (i + j) / 2 + 1; i = j + 1; } return r; };
const agcPear = (x, y) => { const mx = d3.mean(x), my = d3.mean(y); let a = 0, b = 0, c = 0; for (let i = 0; i < x.length; i++) { a += (x[i] - mx) * (y[i] - my); b += (x[i] - mx) ** 2; c += (y[i] - my) ** 2; } return b && c ? a / Math.sqrt(b * c) : null; };
const agcShape = a => { const n = a.length, m = d3.mean(a), s = d3.deviation(a) || 1; return { sk: d3.sum(a, v => ((v - m) / s) ** 3) / n, ku: d3.sum(a, v => ((v - m) / s) ** 4) / n - 3 }; };
function agcCorr(X, Y, lag, force) {
  const xs = [], ys = [], yrs = []; for (const k in Y) { const t = +k, xv = X[t - lag], yv = Y[k]; if (xv != null && yv != null && isFinite(xv) && isFinite(yv)) { xs.push(xv); ys.push(yv); yrs.push(t); } }
  const n = xs.length; if (n < 6) return { n, r: null, lag };
  const sx = agcShape(xs), sy = agcShape(ys), sp = force ? force === 'Spearman' : Math.abs(sx.sk) > 1 || Math.abs(sy.sk) > 1 || Math.abs(sx.ku) > 2 || Math.abs(sy.ku) > 2;
  const rp = agcPear(xs, ys), rs = agcPear(agcRank(xs), agcRank(ys)), r = sp ? rs : rp, mx = d3.mean(xs), my = d3.mean(ys);
  const sl = d3.sum(xs, (v, i) => (v - mx) * (ys[i] - my)) / (d3.sum(xs, v => (v - mx) ** 2) || 1);
  return { n, r, rp, rs, met: sp ? 'Spearman' : 'Pearson', why: force ? (force === 'Pearson' ? 'correlação ponto-bisserial com a variável ano de seca (0 ou 1)' : 'por ranking') : sp ? 'distribuição assimétrica ou com valores extremos' : 'distribuições próximas da normal', p: agcP(r, n), sl, xs, ys, yrs, lag };
}
const AGC_LAGS = [0, 1, 2, 3], AGC_LAGM = [0, 1, 3, 6, 12];
const agcBest = cs => cs.filter(c => c.r != null).sort((a, b) => Math.abs(b.r) - Math.abs(a.r))[0] || null;
const agcSig = p => p == null ? '' : p < 0.01 ? '***' : p < 0.05 ? '**' : p < 0.1 ? '*' : '';
const agcCor = r => r == null ? 'transparent' : d3.interpolateRdBu(0.5 + clamp(r, -1, 1) * 0.45);
const agcLagLab = (l, m) => l === 0 ? 't' : 't+' + l + (m ? ' m' : '');
// emprego formal agropecuário (Novo CAGED, mensal) × SPI-12 do Ceará
const AGC_CAGED = (() => { if (typeof EMP === 'undefined') return null; const C = EMP.caged, mi = C.meses.map(s => { const [m, y] = s.split('/'); return (+y - 2000) * 12 + MES_N.indexOf(m); });
  const Y = {}; C.est.forEach((v, j) => { if (j >= 12 && C.est[j - 12] > 0) Y[mi[j]] = (v / C.est[j - 12] - 1) * 100; }); return { Y, mi, ref: C.ref, meses: C.meses }; })();
const AGC_CREDM = (() => { if (!AGC_CRED) return null; const s = AGC_CRED.s.tot, i0 = (+AGC_CRED.m0.slice(0, 4) - 2000) * 12 + (+AGC_CRED.m0.slice(5) - 1), Y = {};
  for (let j = 23; j < s.length; j++) { const wa = s.slice(j - 11, j + 1), wb = s.slice(j - 23, j - 11); if (wa.some(x => x == null) || wb.some(x => x == null)) continue; const a = sum(wa), b = sum(wb); if (b > 0) Y[i0 + j] = (a / b - 1) * 100; } return { Y }; })();
const agcSpiM = ws => { const o = {}; for (let i = 0; i < AGC_NM; i++) { let s = 0, w = 0; ws.forEach(([b, wt]) => { const v = ((GEO.lab.qc[b] || {}).spi12 || [])[i]; if (v != null) { s += v * wt; w += wt; } }); if (w) o[i] = s / w; } return o; };
// água subterrânea (poços SOHIDRA) e outorgas por município
const AGC_POCOS = GEO.mun.map(m => { const a = (SIG2.pocos && SIG2.pocos.byMun[m.n]) || []; let n = 0, q = 0, nq = 0, fam = 0; for (let i = 0; i < a.length; i += 7) { n++; if (a[i + 2] > 0) { q += a[i + 2]; nq++; } fam += a[i + 5] || 0; } return { n, q, qm: nq ? q / nq : 0, fam }; });
let AGC_OUT_ = null; const agcOut = () => { if (AGC_OUT_) return AGC_OUT_; const C = OUTG.cols, cat = OUTG.cat, d = outgDup(), o = GEO.mun.map(() => ({ n: 0, v: 0, pn: 0, pv: 0, iv: 0 }));
  for (let k = 0; k < OUTG.n; k++) { if (d[k] || cat.sit[C.s[k]] === 'ISENTO DE OUTORGA' || (C.f[k] >= 0 && C.f[k] < OUTG_HOJE) || cat.uso[C.u[k]] === 'LANCAMENTO_DE_EFLUENTES') continue; const m = C.m[k]; if (m < 0) continue;
    const r = o[m]; r.n++; r.v += C.v[k]; if (cat.tipo[C.t[k]] === 'POCO') { r.pn++; r.pv += C.v[k]; } if (cat.uso[C.u[k]] === 'IRRIGACAO') r.iv += C.v[k]; }
  return AGC_OUT_ = o; };
// seca atual (Cemaden IIS-3): nível e duração por município
const AGC_IIS = (() => { const ms = cemMeses('iis3'), mo = ms[ms.length - 1]; return { mo, ms, lv: GEO.mun.map((m, i) => cemNiv('iis3', mo, i) || 0),
  dur: GEO.mun.map((m, i) => { let d = 0; for (let j = ms.length - 1; j >= 0; j--) { const v = cemNiv('iis3', ms[j], i); if (v >= 1 && v <= 5) d++; else break; } return d; }),
  pior12: GEO.mun.map((m, i) => Math.min(...ms.slice(-12).map(x => cemNiv('iis3', x, i) || 6))) }; })();
// índice de vulnerabilidade à seca (exposição, sensibilidade, capacidade adaptativa)
const agcPR = a => { const s = a.map((v, i) => [v, i]).filter(x => x[0] != null && isFinite(x[0])).sort((x, y) => x[0] - y[0]), r = Array(a.length).fill(null); s.forEach(([, i], j) => r[i] = s.length > 1 ? j / (s.length - 1) : 0.5); return r; };
const AGC_VUL = (() => { const N = GEO.mun.length, last = (k, i) => { const r = AGC[k].v[i]; if (!r) return 0; for (let j = r.length - 1; j >= 0; j--) if (r[j] != null) return r[j]; return 0; };
  const O = agcOut(), seq = GEO.mun.map((m, i) => { const t = last('temp_v', i) + last('perm_v', i) + last('ppm_v', i); return t > 0 ? (last('milho_v', i) + last('feij_v', i)) / t : 0; });
  const vsh = GEO.mun.map((m, i) => { const p = last('pib', i); return p > 0 ? last('vab_agro', i) / p : 0; });
  const poc = GEO.mun.map((m, i) => AGC_POCOS[i].n / Math.max(m.a, 1) * 100), outv = GEO.mun.map((m, i) => O[i].v / Math.max(m.a, 1));
  const pSeq = agcPR(seq), pVsh = agcPR(vsh), pPoc = agcPR(poc), pOut = agcPR(outv);
  return GEO.mun.map((m, i) => { const lv = AGC_IIS.lv[i], E1 = lv >= 1 && lv <= 6 ? (6 - lv) / 5 : 0, pan = clamp(-(m.pan || 0) / 40), du = clamp(AGC_IIS.dur[i] / 12);
    const E = 0.5 * E1 + 0.25 * pan + 0.25 * du, S = 0.5 * pSeq[i] + 0.5 * pVsh[i], res = clamp(((BACD[BAC_OF(m.r)] || {}).pct ?? 30) / 60);
    const C = 0.4 * res + 0.3 * pPoc[i] + 0.3 * pOut[i], V = 100 * (0.4 * E + 0.35 * S + 0.25 * (1 - C));
    return { m, i, E, S, C, V, seq: seq[i], vsh: vsh[i], poc: AGC_POCOS[i].n, res, lv, dur: AGC_IIS.dur[i] }; }); })();
// catálogo de fontes e indicadores
const AGC_CAT = [
  ['Precipitação mensal por bacia hidrográfica', 'FUNCEME', 'http://www.funceme.br/', 'Download (série incorporada à plataforma)', 'Mensal', 'mm', 'Bacia (12)', 'jan/2000 a nov/2026', 'nov/2026', 'Atualizado', 'Alta', 'Média dos postos pluviométricos da FUNCEME em cada bacia', 'Anomalia % = (P observada − P média 2000–2025) ÷ P média × 100; quadra chuvosa = fev a mai'],
  ['Chuva municipal 2025 e 2026, dias com chuva em nov/2026', 'FUNCEME', 'http://www.funceme.br/', 'Download', 'Mensal', 'mm, dias', 'Município (184)', '2025 a nov/2026', 'nov/2026', 'Atualizado', 'Alta', 'Média dos postos do município', 'Anomalia 2026 em relação à normal do município'],
  ['Chuva diária, dias sem chuva e veranicos', 'FUNCEME (API de postos)', 'https://www.funceme.br/', 'API', 'Diária', 'mm, dias', 'Posto', '—', 'tentativa em ' + AGC_COLETA, 'Erro', '—', 'Sequência de dias secos na quadra chuvosa', 'Não coletado: o certificado TLS do servidor foi recusado. A plataforma usa o proxy mensal de veranico até a série diária estar disponível'],
  ['SPI-3 e SPI-12 por bacia', 'Plataforma (sobre dados FUNCEME)', '—', 'Cálculo', 'Mensal', 'adimensional', 'Bacia', 'jan/2000 a nov/2026', 'nov/2026', 'Atualizado', 'Alta', 'Índice de Precipitação Padronizado (McKee et al., 1993), distribuição gama', 'Média ponderada pela área da bacia no recorte'],
  ['Índice Integrado de Seca (IIS-1, 3 e 6) e alerta da agricultura familiar', 'Cemaden-MCTI', 'https://www.gov.br/cemaden/pt-br/assuntos/monitoramento/impactos-seca', 'Download', 'Mensal', 'classe (1–6)', 'Município', 'jan/2023 a dez/2026', 'dez/2026', 'Atualizado', 'Alta', 'Combina SPI, umidade do solo e saúde da vegetação (VHI)', 'Duração = meses seguidos em seca até o último mês'],
  ['Volume e percentual dos açudes', 'COGERH · Portal Hidrológico', 'https://portal.cogerh.com.br/', 'Download', 'Diária', 'hm³, %', 'Açude, bacia', '19/11/2026 (situação atual)', '19/11/2026', 'Desatualizado', 'Alta', 'Volume armazenado ÷ capacidade × 100', 'Série histórica ainda não incorporada: correlações com armazenamento ficam pendentes'],
  ['Oferta alocável e demanda por bacia', 'COGERH/SRH (plataforma)', '—', 'Cálculo', 'Anual', 'hm³', 'Bacia', 'demanda de 2019; oferta de nov/2026', 'nov/2026', 'Atualizado', 'Média', 'Disponibilidade = oferta alocável (metade do volume armazenado) − demanda', 'Mesma convenção da pré-análise de outorga'],
  ['Outorgas de direito de uso (volume, vazão, uso, manancial)', 'COGERH/SRH · Sistema de Outorgas', 'https://outorga.cogerh.com.br/', 'Download (KMZ)', 'Contínua', 'm³/ano, L/s', 'Ponto, município, bacia', 'vigentes em 25/11/2026', '25/11/2026', 'Atualizado', 'Alta', 'Outorgas vigentes, sem isentas, efluentes e registros repetidos', 'Área irrigada equivalente = V ÷ (3,5 m³/h/ha × 16 h × 365 dias)'],
  ['Poços públicos (vazão, profundidade, famílias)', 'SOHIDRA', 'https://www.sohidra.ce.gov.br/', 'Download (KMZ)', 'Eventual', 'L/h, m', 'Poço, município', 'até ago/2026', 'ago/2026', 'Atualizado', 'Média', 'Cadastro de poços perfurados pelo Estado', 'Poços por 100 km² e vazão média por município'],
  ['Produção agrícola municipal: milho e feijão (área, produção, valor)', 'IBGE · PAM', 'https://servicodados.ibge.gov.br/api/v3/agregados/1612', 'API', 'Anual', 'ha, t, mil R$', 'Município', '2005 a 2025', AGC_COLETA, 'Atualizado', 'Alta', 'Pesquisa anual (tabela 1612)', 'Produtividade = produção ÷ área colhida; área perdida = 1 − colhida ÷ plantada'],
  ['Lavouras temporárias e permanentes (valor e área colhida)', 'IBGE · PAM', 'https://servicodados.ibge.gov.br/api/v3/agregados/1613', 'API', 'Anual', 'ha, mil R$', 'Município', '2005 a 2025', AGC_COLETA, 'Atualizado', 'Alta', 'Tabelas 1612 (total) e 1613 (total)', 'Desvio em relação à tendência linear, em % da média'],
  ['Rebanhos bovino, caprino e ovino', 'IBGE · PPM', 'https://servicodados.ibge.gov.br/api/v3/agregados/3939', 'API', 'Anual', 'cabeças', 'Município', '2005 a 2025', AGC_COLETA, 'Atualizado', 'Alta', 'Efetivo em 31/12 (tabela 3939)', 'Desvio em relação à tendência, em % da média'],
  ['Leite, ovos, mel, vacas ordenhadas e valor da produção animal', 'IBGE · PPM', 'https://servicodados.ibge.gov.br/api/v3/agregados/74', 'API', 'Anual', 'mil L, mil dz, kg, cabeças, mil R$', 'Município', '2005 a 2025', AGC_COLETA, 'Atualizado', 'Alta', 'Tabelas 74 e 94', 'Litros e R$ por vaca ordenhada'],
  ['Aquicultura (valor, camarão, tilápia)', 'IBGE · PPM', 'https://servicodados.ibge.gov.br/api/v3/agregados/3940', 'API', 'Anual', 'kg, mil R$', 'Município', '2013 a 2025', AGC_COLETA, 'Atualizado', 'Alta', 'Tabela 3940', 'Desvio em relação à tendência, em % da média'],
  ['Extração vegetal (valor da produção)', 'IBGE · PEVS', 'https://servicodados.ibge.gov.br/api/v3/agregados/289', 'API', 'Anual', 'mil R$', 'Município', '2005 a 2025', AGC_COLETA, 'Atualizado', 'Alta', 'Tabela 289', 'Desvio em relação à tendência, em % da média'],
  ['PIB municipal e VAB da agropecuária', 'IBGE · PIB dos Municípios', 'https://servicodados.ibge.gov.br/api/v3/agregados/5938', 'API', 'Anual', 'mil R$, %', 'Município', '2010 a 2021', AGC_COLETA, 'Desatualizado', 'Alta', 'Tabela 5938', 'A API devolveu PIB de 2022–2023 sem o VAB da agropecuária; mantida a série até 2021'],
  ['Emprego formal agropecuário (estoque, saldo, salário)', 'MTE · Novo CAGED', 'https://www.gov.br/trabalho-e-emprego/pt-br/assuntos/estatisticas-trabalho/novo-caged', 'Download', 'Mensal', 'vínculos, R$', 'Ceará', 'jan/2020 a ' + (AGC_CAGED ? AGC_CAGED.ref : '—'), AGC_CAGED ? AGC_CAGED.ref : '—', 'Atualizado', 'Alta', 'Estoque de vínculos da seção A da CNAE', 'Variação em 12 meses (%)'],
  ['Emprego e remuneração por setor e município', 'MTE · RAIS', 'https://www.gov.br/trabalho-e-emprego/pt-br/assuntos/estatisticas-trabalho/rais', 'Download', 'Anual', 'vínculos, R$', 'Município', '2022 a 2025', '2025', 'Atualizado', 'Alta', 'Vínculos ativos em 31/12', 'Agregação por setor (agropecuária)'],
  ['Crédito rural (contratos, valor, área, finalidade, atividade, Pronaf)', 'Banco Central · SICOR (microdados)', 'https://www.bcb.gov.br/estabilidadefinanceira/tabelas-credito-rural-proagro', 'Download (microdados oficiais .gz, leitura em fluxo)', 'Mensal', 'R$, contratos, ha', 'Ceará', AGC_CRED ? 'jan/' + AGC_CRED.m0.slice(0, 4) + ' a ' + moLab(AGC_CRED.mf) : '—', AGC_COLETA, AGC_CRED ? 'Atualizado' : 'Erro', 'Alta', 'SICOR_OPERACAO_BASICA_ESTADO (2013–2026): valor da parcela de crédito, área financiada, empreendimento (finalidade e atividade) e programa (Pronaf)', 'Soma mensal do Ceará; anos completos para as séries anuais; desvio em relação à tendência (valores nominais)'],
  ['Proagro: comunicações de perda (evento seca)', 'Banco Central · SICOR (microdados)', 'https://www.bcb.gov.br/htms/sicor/DadosBrutos/SICOR_COP_BASICO.gz', 'Download', 'Mensal', 'comunicações', 'Ceará', AGC_CRED ? '2013 a ' + moLab(AGC_CRED.mf) : '—', AGC_COLETA, AGC_CRED ? 'Atualizado' : 'Erro', 'Alta', 'Comunicações de ocorrência de perdas ligadas a operações do Ceará, evento 48 (seca)', 'Contagem por ano da comunicação'],
  ['Crédito rural (API OData MDCR)', 'Banco Central · SICOR', 'https://olinda.bcb.gov.br/olinda/servico/SICOR/versao/v2/odata/', 'API (OData)', 'Mensal', 'R$, contratos', 'Município, UF', '—', 'tentativa em ' + AGC_COLETA, 'Erro', '—', 'Mesmos dados agregados por município e produto', 'Em 03/12/2026 a API devolveu HTTP 500 até em consultas sem filtro (Faixa, RegiaoUF); substituída pelos microdados. O coletor tenta a API primeiro e usa os microdados se ela falhar'],
  ['Perfil territorial do Ceará (população, empresas, emprego, PIB, destaques do agro)', 'Observatório Sebrae', 'https://observatorio.sebrae.com.br/profile/geo/ceara', 'Scraping controlado (página pública)', 'Mensal', 'diversos', 'Ceará', '2023 a out/2026', AGC_COLETA, 'Atualizado', 'Média', 'Indicadores compilados pelo Sebrae a partir de IBGE, RAIS, Receita Federal e BCB', 'Usado para contexto e validação cruzada (fonte secundária)'],
];
const AGC_SEBRAE = { pop: 9302211, popAno: 2026, emp: 2068766, rem: 2980.97, raisAno: 2025, empresas: 764364, empRef: 'out/2026', pib: 232, pibAno: 2023, pibVar: 8.7, banana: 856.969 };
const AGC_AI_RULES = `Você é analista sênior de risco agroclimático e economia rural do Ceará. Use SOMENTE os números do JSON abaixo, produzidos pelo módulo "Inteligência Agroclimática e Impacto da Seca" da Plataforma de Inteligência Hídrica do Ceará.
Escreva em português do Brasil, em até 450 palavras, com subtítulos curtos. Para cada achado use exatamente a sequência: **Fonte** → **Período** → **Variáveis** → **Método** → **Resultado** → **Interpretação**.
Regras: (1) correlação não é causalidade; diga "está associado a" e cite outros fatores possíveis (preços, crédito, irrigação, mudança tecnológica); (2) informe n, coeficiente, método (Pearson ou Spearman) e significância; trate p ≥ 0,10 como sem evidência; (3) a chuva é a média da bacia, não do município, e o veranico é um proxy mensal; diga isso quando relevante; (4) o crédito rural vem dos microdados do SICOR e é estadual (Ceará), em valores nominais; (5) termine com 3 recomendações práticas para produtores, assistência técnica e gestores, e com as principais incertezas.`;

// fonte curta para o rodapé dos cartões (o método completo fica em Relatórios › Metodologia)
const agcFonte = f => { const t = String(f || ''); const i = t.search(/\.\s/); return (i > 0 ? t.slice(0, i) : t).replace(/\.$/, '') + '.'; };
let ESC_PREF = null;
const agcIrMetodo = () => { ESC_PREF = 'agro'; location.hash = 'relat/metodo'; };
// ---------- gráficos ----------
function AgcScatter({ c, xl, yl }) {
  if (!c || !c.xs) return null; const W = 420, H = 240, m = { l: 46, r: 12, t: 10, b: 34 };
  const x = d3.scaleLinear().domain(d3.extent(c.xs)).nice().range([m.l, W - m.r]), y = d3.scaleLinear().domain(d3.extent(c.ys)).nice().range([H - m.b, m.t]);
  const mx = d3.mean(c.xs), my = d3.mean(c.ys), x0 = x.domain()[0], x1 = x.domain()[1];
  return html`<svg viewBox=${`0 0 ${W} ${H}`} style=${{ width: '100%', height: 'auto' }} role="img" aria-label=${'Dispersão: ' + yl + ' contra ' + xl}>
    ${x.ticks(5).map(t => html`<g key=${'x' + t}><line x1=${x(t)} x2=${x(t)} y1=${m.t} y2=${H - m.b} stroke="var(--line)" /><text x=${x(t)} y=${H - m.b + 14} font-size="10" text-anchor="middle" fill="var(--muted)">${nf(t, Math.abs(t) < 3 && t % 1 ? 1 : 0)}</text></g>`)}
    ${y.ticks(5).map(t => html`<g key=${'y' + t}><line x1=${m.l} x2=${W - m.r} y1=${y(t)} y2=${y(t)} stroke="var(--line)" /><text x=${m.l - 5} y=${y(t) + 3} font-size="10" text-anchor="end" fill="var(--muted)">${nf(t, 0)}</text></g>`)}
    <line x1=${x(x0)} x2=${x(x1)} y1=${y(my + c.sl * (x0 - mx))} y2=${y(my + c.sl * (x1 - mx))} stroke="var(--accent, #2E7D32)" stroke-width="2" stroke-dasharray="5 4" />
    ${c.xs.map((v, i) => html`<g key=${i}><circle cx=${x(v)} cy=${y(c.ys[i])} r="4" fill="#3E7CB1" fill-opacity=".75"><title>${c.yrs[i]}: ${nf(v, 1)} · ${nf(c.ys[i], 1)}</title></circle><text x=${x(v) + 5} y=${y(c.ys[i]) - 4} font-size="8.5" fill="var(--muted)">${String(c.yrs[i]).slice(2)}</text></g>`)}
    <text x=${(m.l + W - m.r) / 2} y=${H - 4} font-size="10.5" text-anchor="middle" fill="var(--ink, #333)">${xl}</text>
    <text transform=${`translate(11,${(m.t + H - m.b) / 2}) rotate(-90)`} font-size="10.5" text-anchor="middle" fill="var(--ink, #333)">${yl}</text></svg>`;
}
function AgcLinhas({ X, Y, xl, yl, drought }) {
  const ys = [...new Set([...Object.keys(X), ...Object.keys(Y)].map(Number))].sort((a, b) => a - b); if (!ys.length) return null;
  const W = 640, H = 220, m = { l: 40, r: 40, t: 12, b: 26 }, x = d3.scaleBand().domain(ys).range([m.l, W - m.r]).padding(0.25);
  const xa = d3.extent(Object.values(X).concat([0])), ya = d3.extent(Object.values(Y).concat([0]));
  const sx = d3.scaleLinear().domain(xa).nice().range([H - m.b, m.t]), sy = d3.scaleLinear().domain(ya).nice().range([H - m.b, m.t]);
  const line = d3.line().defined(d => Y[d] != null).x(d => x(d) + x.bandwidth() / 2).y(d => sy(Y[d]));
  return html`<svg viewBox=${`0 0 ${W} ${H}`} style=${{ width: '100%', height: 'auto' }} role="img" aria-label=${xl + ' e ' + yl + ' por ano'}>
    ${ys.filter(y => drought.includes(y)).map(y => html`<rect key=${'d' + y} x=${x(y) - 2} y=${m.t} width=${x.bandwidth() + 4} height=${H - m.b - m.t} fill="#E8A33D" fill-opacity=".14" />`)}
    ${sx.ticks(4).map(t => html`<text key=${'a' + t} x=${m.l - 5} y=${sx(t) + 3} font-size="9.5" text-anchor="end" fill="#3E7CB1">${nf(t, 0)}</text>`)}
    ${sy.ticks(4).map(t => html`<g key=${'b' + t}><line x1=${m.l} x2=${W - m.r} y1=${sy(t)} y2=${sy(t)} stroke="var(--line)" /><text x=${W - m.r + 5} y=${sy(t) + 3} font-size="9.5" fill="#B5462E">${nf(t, 0)}</text></g>`)}
    ${ys.filter(y => X[y] != null).map(y => html`<rect key=${y} x=${x(y)} width=${x.bandwidth()} y=${Math.min(sx(0), sx(X[y]))} height=${Math.abs(sx(X[y]) - sx(0))} fill="#3E7CB1" fill-opacity=".55"><title>${y}: ${xl} ${nf(X[y], 1)}</title></rect>`)}
    <path d=${line(ys)} fill="none" stroke="#B5462E" stroke-width="2" />
    ${ys.filter(y => Y[y] != null).map(y => html`<circle key=${'c' + y} cx=${x(y) + x.bandwidth() / 2} cy=${sy(Y[y])} r="2.6" fill="#B5462E"><title>${y}: ${yl} ${nf(Y[y], 1)}</title></circle>`)}
    ${ys.filter((y, i) => i % 2 === 0).map(y => html`<text key=${'t' + y} x=${x(y) + x.bandwidth() / 2} y=${H - 8} font-size="9.5" text-anchor="middle" fill="var(--muted)">${y}</text>`)}</svg>
    <div class="legend"><span><i class="sw" style=${{ background: '#3E7CB1', opacity: 0.6 }}></i>${xl} (eixo esquerdo)</span><span><i class="sw" style=${{ background: '#B5462E' }}></i>${yl} (eixo direito)</span><span><i class="sw" style=${{ background: '#E8A33D', opacity: 0.35 }}></i>ano de seca (chuva ≤ 20% abaixo da média)</span></div>`;
}

// ---------- componente principal ----------
function AgroClimaInt({ sample, downloads }) {
  const [t, setT] = useState('ce'), [v, setV] = useState(''), [aba, setAba] = useState('resp'), [drv, setDrv] = useState('ano'), [tr, setTr] = useState('tend'), [grp, setGrp] = useState('todos'), [sel, setSel] = useState('milho_q'), [mapa, setMapa] = useState('V'), [busca, setBusca] = useState(''), [msg, setMsg] = useState('');
  const F = pfMake(t, v, setT, setV), idx = useMemo(() => F.ms.map(m => GEO.mun.indexOf(m)), [F.nome]);
  const bacs = useMemo(() => { const o = {}; F.ms.forEach(m => { const b = BAC_OF(m.r); o[b] = (o[b] || 0) + m.a; }); return Object.entries(o).filter(([b]) => AGC_RP[b]); }, [F.nome]);
  const climA = useMemo(() => agcClimSerie(bacs, 'ano'), [bacs]), X = useMemo(() => agcClimSerie(bacs, drv), [bacs, drv]);
  const seca = useMemo(() => Object.entries(climA).filter(([y, a]) => +y <= 2025 && a <= -20).map(([y]) => +y), [climA]);
  const now = useMemo(() => ({ ano: agcRain(bacs, AGC_YF, 'ano'), quadra: agcRain(bacs, AGC_YF, 'quadra'), verm: agcRain(bacs, AGC_YF, 'verm'), spi: agcRain(bacs, AGC_YF, 'spi'), ano25: agcRain(bacs, 2025, 'ano') }), [bacs]);
  // correlações de todas as variáveis com o indicador climático escolhido
  const M = useMemo(() => AGC_VARS.map(V => { const Y = agcTrans(agcSerie(V.k, idx), tr, V.k), cs = AGC_LAGS.map(l => agcCorr(X, Y, l)), b = agcBest(cs); return { V, Y, cs, b }; }), [idx, X, tr]);
  const MA = useMemo(() => drv === 'ano' && tr === 'tend' ? M : AGC_VARS.map(V => { const Y = agcTrans(agcSerie(V.k, idx), 'tend', V.k), cs = AGC_LAGS.map(l => agcCorr(climA, Y, l)); return { V, Y, cs, b: agcBest(cs) }; }), [M, idx, climA]);
  const byK = Object.fromEntries(MA.map(r => [r.V.k, r]));
  const cagedX = useMemo(() => agcSpiM(bacs.length ? bacs : Object.keys(AGC_RP).map(b => [b, 1])), [bacs]);
  const cagedC = useMemo(() => AGC_CAGED ? AGC_LAGM.map(l => agcCorr(cagedX, AGC_CAGED.Y, l)) : [], [cagedX]), cagedB = agcBest(cagedC);
  const credC = useMemo(() => AGC_CREDM ? AGC_LAGM.map(l => agcCorr(cagedX, AGC_CREDM.Y, l)) : [], [cagedX]), credB = agcBest(credC);
  const credProd = useMemo(() => { if (!AGC_V.cred_cust_agr) return null; const Xc = agcTrans(AGC_V.cred_cust_agr.st, 'tend', 'cred_cust_agr'), out = {};
    ['milho_q', 'feij_q', 'temp_v'].forEach(k => { const Y = agcTrans(agcSerie(k, idx), 'tend', k); out[k] = [0, 1].map(l => agcCorr(Xc, Y, l)); });
    const pos = Object.keys(Xc).map(Number).filter(y => seca.includes(y - 1) && !seca.includes(y)), Ym = agcTrans(agcSerie('milho_q', idx), 'tend', 'milho_q'), Yf = agcTrans(agcSerie('feij_q', idx), 'tend', 'feij_q');
    return { out, Xc, pos: pos.map(y => ({ y, c: Xc[y], m: Ym[y], f: Yf[y] })) }; }, [idx, seca]);
  // impactos em anos de seca e potencial em 2026
  const imp = k => { const r = byK[k]; if (!r) return null; const ys = Object.keys(r.Y).map(Number), s = ys.filter(y => seca.includes(y)), o = ys.filter(y => !seca.includes(y));
    const c0 = r.cs[0], cb = r.b, pot = c0 && c0.r != null && now.ano ? c0.sl * now.ano.a : null;
    return { k, n: r.V.n, u: r.V.u, lvl: r.V.lvl, ms: s.length ? d3.mean(s, y => r.Y[y]) : null, mo: o.length ? d3.mean(o, y => r.Y[y]) : null, ns: s.length, c0, cb, pot }; };
  // resiliência: queda e recuperação na seca mais longa
  const run = useMemo(() => { let best = [], cur = []; for (let y = 2000; y <= 2025; y++) { if (seca.includes(y)) cur.push(y); else { if (cur.length > best.length) best = cur; cur = []; } } if (cur.length > best.length) best = cur; return best; }, [seca]);
  const resil = useMemo(() => ['milho_q', 'feij_q', 'temp_ac', 'perm_ac', 'bov', 'cap', 'ovi', 'vacas', 'leite_q', 'ovos_q', 'mel_q', 'til_q', 'cam_q'].map(k => { const s = agcSerie(k, idx), at = y => s.v[y - s.a0];
    if (!run.length) return null; const r0 = run[0], r1 = run[run.length - 1], pre = [r0 - 3, r0 - 2, r0 - 1].map(at).filter(v => v != null && v > 0); if (pre.length < 2) return null; const base = d3.mean(pre);
    const dur = d3.range(r0, Math.min(r1 + 2, s.a0 + s.v.length)).map(y => [y, at(y)]).filter(p => p[1] != null); if (!dur.length) return null; const fundo = d3.least(dur, p => p[1]);
    const resiste = fundo[1] >= 0.9 * base; let rec = null; if (!resiste) for (let y = fundo[0] + 1; y < s.a0 + s.v.length; y++) { const vv = at(y); if (vv != null && vv >= 0.9 * base) { rec = y; break; } }
    const ult = s.v[s.v.length - 1]; return { k, n: AGC_V[k].n, base, fundo, resiste, queda: (fundo[1] / base - 1) * 100, rec, anos: resiste ? 0 : rec ? rec - fundo[0] : null, hoje: ult != null ? (ult / base - 1) * 100 : null, ultAno: s.a0 + s.v.length - 1 };
  }).filter(Boolean).sort((a, b) => (a.anos ?? 99) - (b.anos ?? 99) || b.queda - a.queda), [idx, run]);
  // água superficial e subterrânea do recorte
  const agua = useMemo(() => { const bs = bacs.map(([b]) => b), B = bs.map(b => BACD[b]).filter(Boolean), vol = sum(B.map(x => x.vol)), cap = sum(B.map(x => x.cap)), dem = sum(B.map(x => sum(x.d19))), aloc = vol / 2;
    const O = agcOut(), o = idx.reduce((a, i) => ({ n: a.n + O[i].n, v: a.v + O[i].v, pn: a.pn + O[i].pn, pv: a.pv + O[i].pv, iv: a.iv + O[i].iv }), { n: 0, v: 0, pn: 0, pv: 0, iv: 0 });
    const P = idx.reduce((a, i) => ({ n: a.n + AGC_POCOS[i].n, q: a.q + AGC_POCOS[i].q, fam: a.fam + AGC_POCOS[i].fam }), { n: 0, q: 0, fam: 0 }), area = sum(F.ms.map(m => m.a));
    return { bs, vol, cap, pct: cap ? vol / cap * 100 : 0, dem, aloc, disp: aloc - dem, o, P, area, aie: o.iv / (3.5 * 16 * 365) }; }, [idx, bacs]);
  const iisSel = idx.map(i => AGC_IIS.lv[i]), emSeca = idx.filter(i => AGC_IIS.lv[i] >= 1 && AGC_IIS.lv[i] <= 5), areaSeca = sum(emSeca.map(i => GEO.mun[i].a)) / Math.max(1, sum(F.ms.map(m => m.a))) * 100;
  const cntCls = [1, 2, 3, 4, 5, 6].map(c => iisSel.filter(x => x === c).length), durMax = d3.max(idx, i => AGC_IIS.dur[i]) || 0, durMed = emSeca.length ? d3.mean(emSeca, i => AGC_IIS.dur[i]) : 0;
  const vulSel = idx.map(i => AGC_VUL[i]).sort((a, b) => b.V - a.V);
  const bacNow = useMemo(() => Object.keys(AGC_RP).filter(b => !F.bac || bacs.some(x => x[0] === b)).map(b => ({ b, a: agcRain([[b, 1]], AGC_YF, 'ano'), q: agcRain([[b, 1]], AGC_YF, 'quadra'), vm: agcRain([[b, 1]], AGC_YF, 'verm'), pct: (BACD[b] || {}).pct })).sort((a, b) => a.a.a - b.a.a), [bacs]);
  const sens = MA.filter(r => r.b && r.b.r != null && !['vab_agro', 'pevs_v'].includes(r.V.k) && r.V.g !== 'Crédito rural' && r.b.p < 0.1 && r.b.r > 0).sort((a, b) => b.b.r - a.b.r);
  const resRAIS = useMemo(() => { if (typeof EMP === 'undefined') return null; const R = EMP.rais;
    if (F.tipo === 'ce') return R.anos.map(a => [a, ((R.ce[a] || []).find(x => x[0] === 'Agropecuária') || [])[1] || 0]);
    const a = R.anos[R.anos.length - 1]; return [[a, sum(F.ms.map(m => ((R.mun[a] || {})[m.n] || {})['Agropecuária']?.[0] || 0))]]; }, [F.nome]);
  const fmtR = c => c && c.r != null ? nf(c.r, 2).replace('-', '−') + agcSig(c.p) : '—';
  const fmtP = v => v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + nf(Math.abs(v), 1) + '%';
  const fmtPP = (v, lvl) => v == null ? '—' : lvl ? (v > 0 ? '+' : v < 0 ? '−' : '') + nf(Math.abs(v), 1) + ' p.p.' : fmtP(v);
  const ctxPer = `${run.length ? 'seca mais longa ' + run[0] + '–' + run[run.length - 1] : 'sem sequência de anos secos'}`;
  const iisTxt = moLab(AGC_IIS.mo);
  const k = sel, selR = M.find(r => r.V.k === k) || M[0], selB = selR.b, DV = AGC_DRVM[drv];
  const trLab = { tend: 'desvio da tendência (% da média)', var: 'variação anual (%)', nivel: 'nível' }[tr];
  const interp = (r, c, xKey = drv, trK = tr) => { if (!c || c.r == null) return 'Série curta demais para testar (menos de 6 anos com dados).';
    const D = AGC_DRVM[xKey], sinal = c.r * D[4] > 0, forte = Math.abs(c.r) >= 0.6 ? 'forte' : Math.abs(c.r) >= 0.4 ? 'moderada' : 'fraca';
    if (c.p >= 0.1) return `Não há evidência estatística de associação (p = ${nf(c.p, 2)}). Com ${c.n} anos, a relação pode existir mas não se distingue do acaso; outros fatores (preço, irrigação, sanidade, crédito) podem dominar.`;
    return `Associação ${forte} e ${sinal ? 'no sentido esperado' : 'no sentido contrário ao esperado'}: ${sinal ? 'anos com menos chuva coincidem com ' + (r.V.lvl ? 'valores menores' : 'resultados abaixo da tendência') : 'anos secos coincidem com resultados acima da tendência, o que sugere efeito de irrigação, de preços ou de estoque'} ${c.lag ? 'com defasagem de ' + c.lag + ' ano(s)' : 'no mesmo ano'}.${xKey === 'ano' || xKey === 'quadra' ? ' Em média, cada 10% a menos de chuva corresponde a ' + fmtPP(-c.sl * 10, r.V.lvl) + ' em ' + r.V.n.toLowerCase() + '.' : ''} Isto é associação, não prova de causa.`; };
  const exportCSV = async () => { if (!downloads) { setMsg('Download indisponível nesta visualização.'); return; }
    const L = ['indicador;unidade;fonte;n;' + AGC_LAGS.map(l => 'r_' + agcLagLab(l)).join(';') + ';metodo;melhor_defasagem;p_valor;sensibilidade_por_1pct'];
    M.forEach(r => L.push([r.V.n, r.V.u, 'IBGE ' + r.V.t, r.b ? r.b.n : '', ...r.cs.map(c => c.r == null ? '' : c.r.toFixed(3)), r.b ? r.b.met : '', r.b ? agcLagLab(r.b.lag) : '', r.b && r.b.p != null ? r.b.p.toFixed(4) : '', r.b ? r.b.sl.toFixed(3) : ''].join(';')));
    try { await downloads.save({ filename: `correlacoes-seca-${F.nome.toLowerCase().replace(/\W+/g, '-')}.csv`, data: '﻿' + L.join('\n') }); setMsg('CSV salvo.'); } catch (e) { setMsg(e.code === 'declined' ? 'Download cancelado.' : 'Não foi possível salvar.'); } };
  const TONS = { ok: 'var(--ok, #2E8F57)', warn: 'var(--warn, #B98A0F)', high: 'var(--high, #C8641E)', info: '#3E7CB1' };
  const Stat = ([l, v, s, tone]) => html`<div key=${l} style=${{ flex: '1 1 130px', minWidth: 0, background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 8, padding: '7px 10px' }}>
    <div style=${{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.3 }}>${l}</div><div style=${{ fontSize: 18, fontWeight: 700, lineHeight: 1.25, color: tone ? TONS[tone] : 'inherit', fontVariantNumeric: 'tabular-nums' }}>${v}</div>${s ? html`<div style=${{ fontSize: 11, color: 'var(--muted)', lineHeight: 1.3 }}>${s}</div>` : null}</div>`;
  const QA = ({ n, q, tone = 'info', head, stats, items, children, fonte, wide }) => html`<article class="card" style=${{ padding: 0, overflow: 'hidden', gridColumn: wide ? '1 / -1' : undefined, borderTop: '3px solid ' + TONS[tone], display: 'flex', flexDirection: 'column', minWidth: 0 }}>
    <header style=${{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '12px 14px 0' }}><span aria-hidden="true" style=${{ flex: '0 0 26px', height: 26, borderRadius: 13, background: TONS[tone], color: '#fff', fontWeight: 700, fontSize: 12.5, display: 'grid', placeItems: 'center' }}>${n}</span>
      <div style=${{ minWidth: 0 }}><h3 style=${{ fontSize: 12.5, color: 'var(--muted)', fontWeight: 600, margin: 0 }}>${q}</h3><p style=${{ fontSize: 15.5, fontWeight: 700, lineHeight: 1.35, margin: '2px 0 0' }}>${head}</p></div></header>
    <div style=${{ padding: '10px 14px 12px', display: 'grid', gap: 10, flex: 1, alignContent: 'start' }}>
      ${stats && stats.filter(Boolean).length ? html`<div style=${{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>${stats.filter(Boolean).map(s => Stat(s))}</div>` : null}
      ${items && items.filter(Boolean).length ? html`<ul style=${{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.55, display: 'grid', gap: 4 }}>${items.filter(Boolean).map((t, i) => html`<li key=${i}>${t}</li>`)}</ul>` : null}
      ${children || null}</div>
    <div style=${{ borderTop: '1px solid var(--line)', padding: '6px 14px', fontSize: 11.5, color: 'var(--muted)' }}>Fonte: ${agcFonte(fonte)}</div></article>`;
  const Sec = (t, sub, kids) => html`<section style=${{ display: 'grid', gap: 10 }}><div style=${{ borderBottom: '1px solid var(--line)', paddingBottom: 4 }}><h3 style=${{ margin: 0, fontSize: 15 }}>${t}</h3><div style=${{ fontSize: 12, color: 'var(--muted)' }}>${sub}</div></div>
    <div style=${{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 480px), 1fr))', gap: 12, alignItems: 'stretch' }}>${kids}</div></section>`;
  const impRows = ks => ks.map(imp).filter(Boolean);
  const TabImp = ({ ks }) => html`<div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12.5 }}><thead><tr><th>Indicador</th><th class="r">Nos anos de seca</th><th class="r">Nos demais anos</th><th class="r">Correlação com a chuva</th><th class="r">Efeito provável da chuva de ${AGC_YF}</th></tr></thead>
    <tbody>${impRows(ks).map(x => html`<tr key=${x.k}><td>${x.n}</td><td class="r num" style=${{ color: x.ms < -5 ? TONS.high : undefined, fontWeight: x.ms < -5 ? 700 : 400 }}>${fmtPP(x.ms, x.lvl)}</td><td class="r num">${fmtPP(x.mo, x.lvl)}</td><td class="r num">${x.cb && x.cb.p < 0.1 ? fmtR(x.cb) + ' (' + agcLagLab(x.cb.lag) + ')' : html`<span style=${{ color: 'var(--muted)' }}>sem evidência</span>`}</td><td class="r num">${x.c0 && x.c0.p < 0.1 ? fmtPP(x.pot, x.lvl) : html`<span style=${{ color: 'var(--muted)' }}>—</span>`}</td></tr>`)}</tbody></table></div>`;
  const B = t => html`<b>${t}</b>`;
  // valores usados nas respostas
  const worstLv = d3.min(iisSel.filter(x => x >= 1)), worst = worstLv && worstLv <= 5 ? CEM.leg.iis[worstLv - 1] : null, sev12 = idx.filter(i => AGC_IIS.pior12[i] <= 3).length;
  const topSeca = emSeca.slice().sort((a, b) => AGC_IIS.lv[a] - AGC_IIS.lv[b] || AGC_IIS.dur[b] - AGC_IIS.dur[a]).slice(0, 6).map(i => GEO.mun[i].n);
  const aA = now.ano ? now.ano.a : 0, aQ = now.quadra ? now.quadra.a : null, vm = now.verm ? now.verm.v : null, dCh = d3.mean(F.ms, m => sv(m, 'f_dias')) || 0;
  const iM = imp('milho_q'), iF = imp('feij_q'), iT = imp('temp_v'), iL = imp('leite_q'), iB = imp('bov'), iV = imp('vab_agro');
  const lagKs = ['milho_q', 'feij_q', 'temp_v', 'perm_v', 'bov', 'cap', 'ovi', 'vacas', 'leite_q', 'ppm_v', 'vab_agro', 'cred_cust_agr'].map(k => byK[k]).filter(r => r && r.b && r.b.p < 0.1);
  const tnA = a => a <= -20 ? 'high' : a <= -10 ? 'warn' : 'ok';
  const cr = AGC_CRED && AGC_V.cred_tot ? (() => { const A = AGC_V.cred_tot.st, Ac = AGC_V.cred_cust_agr.st, Pr = AGC_V.cred_pronaf.st, ps = AGC_V.proagro_seca.st, L = A.v.length - 1;
    return { A, y: A.a0 + L, tot: A.v[L], tot0: A.v[0], y0: A.a0, pr: Pr.v[L] / A.v[L] * 100, cust: Ac.v[L], cop: sum(ps.v.filter(x => x != null)), cop17: sum(Object.entries(AGC_CRED.copAno).filter(([a]) => +a <= 2017).map(([, n]) => n)), ia: imp('cred_tot'), ic: imp('cred_cust_agr'), rc: byK.cred_cust_agr, rp: byK.proagro_seca }; })() : null;
  const resBest = resil.filter(r => r.resiste || r.anos != null), resWorst = resil.filter(r => !r.resiste && r.rec == null);
  const resumo = [
    html`${B('Chuva:')} ${AGC_YF} está ${aA >= 0 ? 'acima' : 'abaixo'} da média (${fmtP(aA)} até ${MES_N[AGC_MF]}${aQ != null ? '; quadra chuvosa ' + fmtP(aQ) : ''}).`,
    html`${B('Seca agora:')} ${emSeca.length ? `${emSeca.length} de ${idx.length} municípios em seca, a mais grave ${worst ? worst.toLowerCase() : '—'}.` : 'nenhum município em seca segundo o Cemaden.'}`,
    html`${B('Água:')} açudes com ${nf(agua.pct, 1)}% da capacidade; ${nf(agua.P.n)} poços públicos no recorte.`,
    iM && iM.ms != null ? html`${B('Impacto histórico:')} nos anos de seca, a produção de milho ficou ${fmtP(iM.ms)} da tendência${iF && iF.ms != null ? ' e a de feijão ' + fmtP(iF.ms) : ''}.` : null,
    cr && credB ? html`${B('Crédito:')} R$ ${nf(cr.tot / 1e3, 0)} milhões contratados em ${cr.y}; o crédito cresce menos em meses mais secos (r = ${fmtR(credB)}).` : null];

  const respostas = html`<div style=${{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 22 }}>
    <div class="iblock" style=${{ margin: 0 }}><b style=${{ fontSize: 14 }}>Em resumo · ${F.nome}</b><ul style=${{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13.5, lineHeight: 1.6 }}>${resumo.filter(Boolean).map((t, i) => html`<li key=${i}>${t}</li>`)}</ul></div>

    ${Sec('Clima e seca agora', 'Situação atual da chuva e da seca no recorte', [
      html`<${QA} key="1" n="1" q="Onde está ocorrendo seca?" tone=${emSeca.length / Math.max(1, idx.length) > 0.3 ? 'high' : emSeca.length ? 'warn' : 'ok'}
        head=${emSeca.length ? `${emSeca.length} de ${idx.length} municípios estão em seca` : 'Nenhum município do recorte está em seca'}
        stats=${[['Municípios em seca', nf(emSeca.length), 'de ' + idx.length], ['Área afetada', nf(areaSeca, 0) + '%', 'do recorte'], ['Classe mais grave', worst || 'Normal', iisTxt, worstLv <= 3 ? 'high' : worst ? 'warn' : 'ok']]}
        items=${[emSeca.length ? html`Por classe: ${cntCls.slice(0, 5).map((c, j) => c ? `${c} em seca ${CEM.leg.iis[j].toLowerCase()}` : null).filter(Boolean).join(', ')}.` : null, topSeca.length ? html`Municípios mais afetados: ${topSeca.join(', ')}.` : null, 'O mapa está na aba Território e vulnerabilidade.']}
        fonte=${`Cemaden-MCTI, Índice Integrado de Seca de 3 meses (IIS-3), ${iisTxt}. Conta os municípios nas classes fraca a excepcional.`} />`,
      html`<${QA} key="2" n="2" q="Qual a intensidade e a duração do evento?" tone=${worstLv <= 3 ? 'high' : worst ? 'warn' : 'ok'}
        head=${worst ? `Seca ${worst.toLowerCase()}, há ${nf(durMed, 0)} meses em média` : 'Sem seca ativa no recorte'}
        stats=${[['Intensidade atual', worst || 'Normal'], ['Duração média', nf(durMed, 1) + ' meses', 'municípios em seca'], ['Duração máxima', durMax + ' meses', 'seguidos'], ['Seca severa ou pior', nf(sev12), 'municípios em 12 meses', sev12 ? 'high' : 'ok']]}
        fonte=${`Cemaden-MCTI, IIS-3, jan/2023 a ${iisTxt}. Duração = meses consecutivos em seca (classes 1 a 5) até o último mês.`} />`,
      html`<${QA} key="3" n="3" q="Como estão as chuvas em relação à média histórica?" tone=${tnA(aA)}
        head=${`Chuva ${aA >= 0 ? 'acima' : 'abaixo'} da média em ${AGC_YF}: ${fmtP(aA)}`}
        stats=${[['Jan–' + MES_N[AGC_MF] + '/' + AGC_YF, now.ano ? nf(now.ano.v, 0) + ' mm' : '—', 'média ' + (now.ano ? nf(now.ano.n, 0) : '—') + ' mm', tnA(aA)], ['Quadra chuvosa', aQ != null ? fmtP(aQ) : '—', 'fev–mai', aQ != null ? tnA(aQ) : null], ['Ano de 2025', now.ano25 ? fmtP(now.ano25.a) : '—', 'chuva anual', now.ano25 ? tnA(now.ano25.a) : null]]}
        items=${[bacNow.length > 1 ? html`Bacias mais secas em ${AGC_YF}: ${bacNow.slice(0, 3).map(b => b.b + ' (' + fmtP(b.a.a) + ')').join(', ')}.` : null, seca.length ? html`Anos de seca desde 2000 (chuva 20% ou mais abaixo da média): ${seca.join(', ')}.` : null]}
        fonte=${`FUNCEME, postos pluviométricos (média por bacia), jan/2000 a ${MES_N[AGC_MF]}/${AGC_YF}. Anomalia = (chuva observada − média 2000–2025) ÷ média × 100, comparando os mesmos meses.`} />`,
      html`<${QA} key="4" n="4" q="Quantos dias de veranico ocorreram?" tone=${vm >= 2 ? 'high' : vm >= 1 ? 'warn' : 'ok'}
        head=${vm ? `${vm} de 4 meses da quadra chuvosa tiveram menos da metade da chuva normal` : 'A quadra chuvosa não teve meses de veranico forte'}
        stats=${[['Meses secos na quadra', vm != null ? vm + ' de 4' : '—', 'fev–mai/' + AGC_YF, vm >= 2 ? 'high' : vm ? 'warn' : 'ok'], ['Dias com chuva', nf(dCh, 1), 'nov/' + AGC_YF + ', média'], ['Dias sem chuva', nf(30 - dCh, 0), 'nov/' + AGC_YF]]}
        items=${['A contagem exata de dias de veranico precisa da chuva diária da FUNCEME, cuja API não pôde ser acessada nesta coleta. Por isso o indicador é mensal.']}
        fonte=${'FUNCEME. Proxy de veranico = meses de fevereiro a maio com chuva abaixo de 50% da média do mês. Dias com chuva por posto em novembro/' + AGC_YF + '.'} />`])}

    ${Sec('Água disponível', 'Reservatórios, poços e outorgas', [
      html`<${QA} key="5" n="5" q="Qual a situação da disponibilidade hídrica superficial e subterrânea?" tone=${agua.pct < 20 ? 'high' : agua.pct < 35 ? 'warn' : 'ok'} wide=${true}
        head=${`Açudes com ${nf(agua.pct, 1)}% da capacidade; a oferta ${agua.disp >= 0 ? 'cobre' : 'não cobre'} a demanda estimada`}
        stats=${[['Armazenamento', nf(agua.pct, 1) + '%', fmtHm(agua.vol) + ' de ' + fmtHm(agua.cap), agua.pct < 20 ? 'high' : agua.pct < 35 ? 'warn' : 'ok'], ['Oferta − demanda', (agua.disp < 0 ? '−' : '+') + fmtHm(Math.abs(agua.disp)), 'demanda ' + fmtHm(agua.dem), agua.disp < 0 ? 'high' : 'ok'], ['Poços públicos', nf(agua.P.n), nf(agua.P.n / Math.max(agua.area, 1) * 100, 1) + ' por 100 km²'], ['Outorgas de poço', fmtHm(agua.o.pv / 1e6), nf(agua.o.pn) + ' outorgas/ano'], ['Área irrigada equivalente', nf(agua.aie) + ' ha', 'outorgas de irrigação']]}
        items=${[html`${B('Superficial:')} oferta alocável (metade do volume guardado) de ${fmtHm(agua.aloc)} para uma demanda de ${fmtHm(agua.dem)}.`, html`${B('Subterrânea:')} vazão média de ${nf(agua.P.n ? agua.P.q / agua.P.n : 0)} L/h por poço público, atendendo ${nf(agua.P.fam)} famílias.`]}
        fonte=${'COGERH (açudes em 19/11/2026; outorgas vigentes em 25/11/2026, sem repetidas) e SOHIDRA (poços, ago/2026). Índice de armazenamento = volume ÷ capacidade × 100. Disponibilidade = oferta − demanda. Área irrigada equivalente = V ÷ (3,5 m³/h/ha × 16 h × 365 dias).'} />`])}

    ${Sec('Impactos na produção, na renda e no crédito', 'O que aconteceu nos anos de seca, em relação à tendência de cada série', [
      html`<${QA} key="6" n="6" q="Quais atividades agropecuárias estão mais expostas?" tone="warn" wide=${true}
        head=${sens.length ? `${sens[0].V.n.split(' · ')[0]} é a atividade que mais depende da chuva` : 'Nenhuma atividade com associação significativa'}
        fonte=${'IBGE (PAM, PPM, PEVS) × FUNCEME, 2005–2025. Correlação entre a anomalia da chuva anual e o desvio de cada série em relação à tendência, defasagens de 0 a 3 anos; Pearson ou Spearman conforme a distribuição. * p < 0,10 · ** p < 0,05 · *** p < 0,01.'}>
        ${sens.length ? html`<div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12.5 }}><thead><tr><th>Atividade (indicador mais sensível)</th><th class="r">Correlação</th><th class="r">Reage em</th><th class="r">Se chover 10% menos</th></tr></thead>
          <tbody>${sens.filter((r, i, A) => A.findIndex(x => x.V.n.split(' · ')[0] === r.V.n.split(' · ')[0]) === i).slice(0, 6).map(r => html`<tr key=${r.V.k}><td>${r.V.n}</td><td class="r num">${fmtR(r.b)}</td><td class="r num">${agcLagLab(r.b.lag)}</td><td class="r num">${fmtPP(-r.b.sl * 10, r.V.lvl)}</td></tr>`)}</tbody></table></div>` : null}<//>`,
      html`<${QA} key="7" n="7" q="Qual o impacto sobre produção, produtividade e VBP?" tone=${iM && iM.ms < -20 ? 'high' : 'warn'} wide=${true}
        head=${iM && iM.ms != null ? `Nos anos de seca, a produção de milho ficou ${fmtP(iM.ms)} da tendência` : 'Sem anos de seca no recorte'}
        stats=${[iM && iM.ms != null ? ['Milho · produção', fmtP(iM.ms), 'nos anos de seca', 'high'] : null, iF && iF.ms != null ? ['Feijão · produção', fmtP(iF.ms), 'nos anos de seca', iF.ms < 0 ? 'high' : 'ok'] : null, iT && iT.ms != null ? ['Lavouras temporárias · valor', fmtP(iT.ms), 'nos anos de seca', iT.ms < 0 ? 'warn' : 'ok'] : null, iM && iM.c0 && iM.c0.p < 0.1 ? ['Milho com a chuva de ' + AGC_YF, fmtP(iM.pot), 'efeito provável', iM.pot < 0 ? 'high' : 'ok'] : null]}
        fonte=${`IBGE (PAM, PPM) × FUNCEME, 2005–2025. Anos de seca: ${seca.join(', ') || 'nenhum'}. Desvio = (valor − tendência linear) ÷ média da série. Efeito provável = inclinação da regressão no mesmo ano × anomalia da chuva de jan–${MES_N[AGC_MF]}/${AGC_YF}, mostrado só quando p < 0,10.`}>
        <${TabImp} ks=${['milho_q', 'milho_r', 'milho_perda', 'feij_q', 'feij_r', 'temp_v', 'perm_v', 'ppm_v']} /><//>`,
      html`<${QA} key="8" n="8" q="Qual o impacto sobre rebanhos e produção leiteira?" tone="warn" wide=${true}
        head=${iL && iL.ms != null ? `A produção de leite ficou ${fmtP(iL.ms)} da tendência nos anos de seca; os rebanhos reagem com atraso` : 'Rebanhos reagem com atraso à seca'}
        stats=${[iL && iL.ms != null ? ['Leite · produção', fmtP(iL.ms), 'nos anos de seca', iL.ms < 0 ? 'high' : 'ok'] : null, iB && iB.cb ? ['Rebanho bovino', agcLagLab(iB.cb.lag), 'defasagem de maior associação'] : null, iL && iL.cb ? ['Leite', agcLagLab(iL.cb.lag), 'defasagem de maior associação'] : null]}
        items=${['O efetivo costuma cair no ano seguinte à seca, com venda e morte de animais por falta de forragem e água.']}
        fonte=${'IBGE · PPM (tabelas 3939, 74 e 94) × FUNCEME, 2005–2025. Mesmo método do item 7.'}>
        <${TabImp} ks=${['bov', 'cap', 'ovi', 'vacas', 'leite_q', 'leite_lv']} /><//>`,
      html`<${QA} key="9" n="9" q="Qual o impacto sobre emprego, ocupação e renda?" wide=${true} tone=${iV && iV.ms < -3 ? 'warn' : 'info'}
        head=${iV && iV.ms != null ? `A renda da agropecuária (VAB) ficou ${fmtP(iV.ms)} da tendência nos anos de seca` : 'Sem anos de seca na série de renda'}
        stats=${[iV && iV.ms != null ? ['VAB agro na seca', fmtP(iV.ms), 'demais anos ' + fmtP(iV.mo), iV.ms < 0 ? 'high' : 'ok'] : null, resRAIS ? ['Emprego formal agro', nf(resRAIS[resRAIS.length - 1][1]), 'RAIS ' + resRAIS[resRAIS.length - 1][0]] : null, cagedB && cagedB.r != null ? ['Emprego × SPI-12', fmtR(cagedB), 'CAGED, ' + cagedB.n + ' meses'] : null]}
        items=${[cagedB && cagedB.r < 0 && cagedB.p < 0.1 ? 'O emprego com carteira cresceu mais em meses de pouca chuva. Ele se concentra na fruticultura irrigada, nas granjas e na aquicultura e depende pouco da chuva; não significa que a seca gere empregos.' : null,
          resRAIS && resRAIS.length > 1 ? html`Vínculos formais na agropecuária: ${resRAIS.map(([a, n]) => a + ': ' + nf(n)).join(' · ')}.` : null,
          'O emprego formal é uma parte pequena da ocupação rural, que é majoritariamente familiar e informal.']}
        fonte=${`MTE (Novo CAGED até ${AGC_CAGED ? AGC_CAGED.ref : '—'}; RAIS 2022–2025), IBGE (PIB dos Municípios 2010–2021) e Observatório Sebrae (${nf(AGC_SEBRAE.emp)} empregos formais no Ceará, RAIS ${AGC_SEBRAE.raisAno}). Correlação mensal com defasagens de 0, 1, 3, 6 e 12 meses.`} />`,
      html`<${QA} key="10" n="10" q="Qual o impacto sobre o crédito rural?" tone="info" wide=${true}
        head=${cr ? `O crédito rural cresce menos em períodos secos; as perdas por seca no Proagro se concentraram em 2013–2017` : 'Sem dados de crédito rural'}
        stats=${cr ? [['Crédito contratado', 'R$ ' + nf(cr.tot / 1e3, 0) + ' mi', cr.y + ' (R$ ' + nf(cr.tot0 / 1e3, 0) + ' mi em ' + cr.y0 + ')'], ['Pelo Pronaf', nf(cr.pr, 0) + '%', 'do valor de ' + cr.y], ['Custeio agrícola', 'R$ ' + nf(cr.cust / 1e3, 0) + ' mi', cr.y], credB ? ['Crédito × SPI-12', fmtR(credB), 'variação em 12 meses, n = ' + credB.n, credB.p < 0.1 ? 'ok' : null] : null, ['Perdas por seca (Proagro)', nf(cr.cop), nf(cr.cop17) + ' até 2017', 'warn']] : []}
        items=${cr ? [
          credB && credB.p < 0.1 && credB.r > 0 ? html`${B('Seca × crédito (mensal):')} quando o SPI-12 cai (mais seco), o crédito contratado cresce menos (r = ${fmtR(credB)}, ${credB.lag} meses de defasagem).` : null,
          html`${B('Seca × crédito (anual):')} sem associação estatística com a chuva anual (${cr.rc && cr.rc.b ? 'melhor r = ' + fmtR(cr.rc.b) + ', n = ' + cr.rc.b.n : 'série curta'}). A série começa em 2013 e tem só quatro anos secos.`,
          credProd ? html`${B('Crédito × produção:')} o custeio agrícola anda no sentido contrário da produção de milho (r = ${fmtR(credProd.out.milho_q[1])} com o crédito do ano anterior). O custeio é contratado antes da colheita e ficou acima da tendência nos anos secos de 2013–2015, quando a produção caiu; não significa que o crédito reduza a produção.` : null,
          credProd ? html`${B('Recuperação após a seca:')} ${credProd.pos.length ? credProd.pos.map(p => `em ${p.y}, custeio agrícola ${fmtP(p.c)} da tendência, milho ${fmtP(p.m)} e feijão ${fmtP(p.f)}`).join('; ') + '. Só um ano pós-seca cabe na série, então não há como testar estatisticamente.' : 'não há ano pós-seca dentro da série de crédito.'}` : null,
          html`${B('Proagro:')} ${Object.entries(AGC_CRED.copAno).filter(([a]) => +a <= 2018).map(([a, n]) => a + ': ' + nf(n)).join(' · ')} comunicações de perda; depois, poucas por ano.`] : []}
        fonte=${`Banco Central do Brasil, microdados do SICOR (operações e comunicações de perda do Proagro), Ceará, jan/${AGC_CRED ? AGC_CRED.m0.slice(0, 4) : ''} a ${AGC_CRED ? moLab(AGC_CRED.mf) : ''}. Valores nominais; desvio em relação à tendência. O crédito é estadual: no recorte de bacia ou município continua sendo o do Ceará. Os microdados de 2016 não têm março a junho, e 2016 fica fora das séries anuais. A API OData do SICOR estava com erro 500 e foi substituída pelos microdados oficiais.`} />`])}

    ${Sec('Vulnerabilidade, tempo de resposta e recuperação', 'Onde agir primeiro e o que se recupera mais rápido', [
      html`<${QA} key="11" n="11" q="Quais municípios e cadeias produtivas apresentam maior vulnerabilidade?" tone="high"
        head=${vulSel.length ? `Mais vulneráveis: ${vulSel.slice(0, 3).map(x => x.m.n).join(', ')}` : '—'}
        items=${[sens.length ? html`Cadeias mais sensíveis à chuva: ${[...new Set(sens.slice(0, 5).map(r => r.V.n.split(' · ')[0]))].join(', ')}.` : null]}
        fonte=${'Cemaden, FUNCEME, IBGE, COGERH e SOHIDRA. Índice = 40% exposição + 35% sensibilidade + 25% × (1 − capacidade adaptativa), de 0 a 100. Detalhes e mapa na aba Território e vulnerabilidade.'}>
        <ol style=${{ margin: 0, paddingLeft: 0, listStyle: 'none', display: 'grid', gap: 5 }}>${vulSel.slice(0, 8).map((x, i) => html`<li key=${x.m.n} style=${{ display: 'grid', gridTemplateColumns: '18px minmax(0,1fr) 110px 30px', gap: 8, alignItems: 'center', fontSize: 13 }}>
          <span style=${{ color: 'var(--muted)', fontSize: 12 }}>${i + 1}</span><span style=${{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>${x.m.n}</span>
          <span style=${{ height: 8, background: 'var(--line)', borderRadius: 4, overflow: 'hidden' }}><span style=${{ display: 'block', height: '100%', width: clamp(x.V / 100) * 100 + '%', background: TONS.high }}></span></span><b style=${{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>${nf(x.V, 0)}</b></li>`)}</ol><//>`,
      html`<${QA} key="12" n="12" q="Qual foi a defasagem entre o evento climático e o impacto observado?" tone="info"
        head=${'Lavouras reagem no mesmo ano; rebanhos e leite, de 1 a 3 anos depois'}
        fonte=${'IBGE, MTE e BCB × FUNCEME. Séries anuais testadas em t, t+1, t+2 e t+3 anos; emprego e crédito mensais em t, t+1, t+3, t+6 e t+12 meses. Mostra a defasagem de maior |r| entre as significativas (p < 0,10).'}>
        <div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12.5 }}><thead><tr><th>Indicador</th><th class="r">Reage em</th><th class="r">Correlação</th></tr></thead>
          <tbody>${lagKs.map(r => html`<tr key=${r.V.k}><td>${r.V.n}</td><td class="r num"><b>${r.b.lag === 0 ? 'mesmo ano' : r.b.lag + ' ano' + (r.b.lag > 1 ? 's' : '') + ' depois'}</b></td><td class="r num">${fmtR(r.b)}</td></tr>`)}
            ${cagedB && cagedB.p < 0.1 ? html`<tr><td>Emprego formal agropecuário (CAGED)</td><td class="r num"><b>${cagedB.lag ? cagedB.lag + ' meses depois' : 'mesmo mês'}</b></td><td class="r num">${fmtR(cagedB)}</td></tr>` : null}
            ${credB && credB.p < 0.1 ? html`<tr><td>Crédito rural contratado (SICOR)</td><td class="r num"><b>${credB.lag ? credB.lag + ' meses depois' : 'mesmo mês'}</b></td><td class="r num">${fmtR(credB)}</td></tr>` : null}</tbody></table></div><//>`,
      html`<${QA} key="13" n="13" q="Quais atividades apresentam maior capacidade de resistência ou recuperação?" tone="ok" wide=${true}
        head=${run.length && resBest.length ? `${resBest[0].n.split(' · ')[0]} resistiu melhor à seca de ${run[0]}–${run[run.length - 1]}${resWorst.length ? '; ' + resWorst.map(r => r.n.split(' · ')[0].toLowerCase()).slice(0, 2).join(' e ') + (resWorst.length > 1 ? ' ainda não voltaram' : ' ainda não voltou') + ' ao nível anterior' : ''}` : 'Sem sequência de anos secos para medir recuperação'}
        fonte=${'IBGE (PAM, PPM), quantidades físicas (sem efeito de preço). Resistência = pior ano ÷ média dos 3 anos antes da seca. Recuperação = anos entre o pior ano e a volta a 90% dessa média.'}>
        ${run.length ? html`<div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12.5 }}><thead><tr><th>Atividade</th><th class="r">Pior ano</th><th class="r">Queda no pior ano</th><th>Recuperação</th><th class="r">Hoje × antes da seca</th></tr></thead>
          <tbody>${resil.map(r => { const t = r.resiste ? 'ok' : r.rec ? (r.anos <= 2 ? 'ok' : 'warn') : 'high'; return html`<tr key=${r.k}><td>${r.n}</td><td class="r num">${r.fundo[0]}</td><td class="r num">${fmtP(r.queda)}</td>
            <td><span style=${{ display: 'inline-block', padding: '1px 8px', borderRadius: 10, fontSize: 12, background: TONS[t], color: '#fff' }}>${r.resiste ? 'não chegou a cair 10%' : r.rec ? 'recuperou em ' + r.anos + ' ano' + (r.anos === 1 ? '' : 's') : 'não recuperou'}</span></td>
            <td class="r num" style=${{ color: r.hoje < 0 ? TONS.high : undefined }}>${fmtP(r.hoje)} <small style=${{ color: 'var(--muted)' }}>(${r.ultAno})</small></td></tr>`; })}</tbody></table></div>` : null}<//>`])}
  </div>`;

  const Xseca = useMemo(() => { const o = {}; for (let y = 2000; y <= 2025; y++) if (climA[y] != null) o[y] = seca.includes(y) ? 1 : 0; return o; }, [climA, seca]);
  const ver = useMemo(() => MA.map(r => { const cs = agcBest(AGC_LAGS.map(l => agcCorr(Xseca, r.Y, l, 'Pearson'))); let dif = null;
    if (cs && cs.xs) { const a = cs.ys.filter((_, i) => cs.xs[i] === 1), b = cs.ys.filter((_, i) => cs.xs[i] === 0); if (a.length && b.length) dif = d3.mean(a) - d3.mean(b); }
    return { V: r.V, cc: r.b, cs, dif, ns: cs && cs.xs ? cs.xs.filter(x => x === 1).length : 0 }; }), [MA, Xseca]);
  const vered = c => !c || c.r == null ? ['Sem dados', 'nd'] : c.p < 0.05 ? ['Sim', 'sim'] : c.p < 0.1 ? ['Indício', 'ind'] : ['Não', 'nao'];
  const forca = r => Math.abs(r) >= 0.6 ? 'forte' : Math.abs(r) >= 0.4 ? 'moderada' : 'fraca';
  const BADGE = { sim: ['var(--ok, #2E8F57)', '#fff'], ind: ['var(--warn, #B98A0F)', '#fff'], nao: ['transparent', 'var(--muted)'], nd: ['transparent', 'var(--muted)'] };
  const Bdg = ([t, k]) => html`<span style=${{ display: 'inline-block', minWidth: 58, textAlign: 'center', padding: '1px 8px', borderRadius: 10, fontSize: 12, fontWeight: 700, background: BADGE[k][0], color: BADGE[k][1], border: k === 'nao' || k === 'nd' ? '1px solid var(--line)' : '0' }}>${t}</span>`;
  const verF = ver.filter(x => grp === 'todos' || x.V.g === grp), simC = verF.filter(x => x.cc && x.cc.p < 0.05), simS = verF.filter(x => x.cs && x.cs.p < 0.05);
  const leitura = x => { const c = x.cc && x.cc.p < 0.1, sc = x.cs && x.cs.p < 0.1, inv = c && x.cc.r < 0;
    if (c && sc) return (x.dif < 0 ? 'Cai nos anos de seca' : 'Sobe nos anos de seca') + ' e ' + (inv ? 'anda no sentido inverso da chuva' : 'acompanha o volume de chuva');
    if (c) return (inv ? 'Anda no sentido inverso da chuva' : 'Acompanha o volume de chuva') + '; a diferença nos anos de seca não é significativa';
    if (sc) return (x.dif < 0 ? 'Cai' : 'Sobe') + ' nos anos de seca, sem relação linear com o volume de chuva';
    return 'Sem correlação detectada no período';
  };
  const corrTab = html`<div style=${{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 14 }}>
    <div class="row" style=${{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
      <label class="f">Indicador climático<select value=${drv} onChange=${e => setDrv(e.target.value)}>${AGC_DRV.map(d => html`<option key=${d[0]} value=${d[0]}>${d[1]}</option>`)}</select></label>
      <label class="f">Transformação da série<select value=${tr} onChange=${e => setTr(e.target.value)}><option value="tend">Desvio da tendência (recomendado)</option><option value="var">Variação anual</option><option value="nivel">Nível (sem ajuste)</option></select></label>
      <label class="f">Grupo<select value=${grp} onChange=${e => setGrp(e.target.value)}><option value="todos">Todos</option>${['Lavouras', 'Pecuária', 'Aquicultura', 'Extrativismo', 'Economia', 'Crédito rural'].map(g => html`<option key=${g} value=${g}>${g}</option>`)}</select></label>
      <button class="btn" onClick=${exportCSV}>Exportar correlações (CSV)</button>${msg && html`<span class="note" style=${{ margin: 0 }}>${msg}</span>`}</div>
    <div class="iblock" style=${{ margin: 0 }}><b style=${{ fontSize: 14 }}>Existe correlação? · ${F.nome}${grp !== 'todos' ? ' · ' + grp : ''}</b>
      <div style=${{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
        <div style=${{ flex: '1 1 260px', background: 'var(--panel, #fff)', border: '1px solid var(--line)', borderRadius: 8, padding: '8px 12px' }}><div style=${{ fontSize: 12, color: 'var(--muted)' }}>Com o volume de chuva</div><div style=${{ fontSize: 22, fontWeight: 700 }}>${simC.length} <span style=${{ fontSize: 13, fontWeight: 400, color: 'var(--muted)' }}>de ${verF.length} variáveis</span></div><div style=${{ fontSize: 12, color: 'var(--muted)' }}>com correlação significativa ${'(p < 0,05)'}</div></div>
        <div style=${{ flex: '1 1 260px', background: 'var(--panel, #fff)', border: '1px solid var(--line)', borderRadius: 8, padding: '8px 12px' }}><div style=${{ fontSize: 12, color: 'var(--muted)' }}>Com a ocorrência de seca</div><div style=${{ fontSize: 22, fontWeight: 700 }}>${simS.length} <span style=${{ fontSize: 13, fontWeight: 400, color: 'var(--muted)' }}>de ${verF.length} variáveis</span></div><div style=${{ fontSize: 12, color: 'var(--muted)' }}>mudam de forma significativa nos anos de seca (${seca.join(', ') || 'nenhum'})</div></div></div>
      <div class="scroll-x" style=${{ marginTop: 10 }}><table class="tbl" style=${{ fontSize: 12.5, minWidth: 820 }}><thead><tr><th>Variável</th><th>Com o volume de chuva</th><th>Com a ocorrência de seca</th><th>Leitura</th></tr></thead>
        <tbody>${verF.map(x => html`<tr key=${x.V.k} style=${{ cursor: 'pointer', fontWeight: x.V.k === k ? 700 : 400 }} onClick=${() => setSel(x.V.k)}><td>${x.V.n}${x.V.ce && F.tipo !== 'ce' ? html` <small style=${{ color: 'var(--muted)' }}>· Ceará</small>` : ''}</td>
          <td style=${{ whiteSpace: 'nowrap' }}>${Bdg(vered(x.cc))} ${x.cc && x.cc.r != null ? html`<span style=${{ fontSize: 12 }}>${x.cc.p < 0.1 ? forca(x.cc.r) + ', ' + (x.cc.r > 0 ? 'direta' : 'inversa') : ''}</span> <small style=${{ color: 'var(--muted)' }}>r ${nf(x.cc.r, 2)} · ${agcLagLab(x.cc.lag)} · n ${x.cc.n}</small>` : ''}</td>
          <td style=${{ whiteSpace: 'nowrap' }}>${Bdg(vered(x.cs))} ${x.cs && x.cs.r != null ? html`<span style=${{ fontSize: 12, color: x.cs.p < 0.1 ? undefined : 'var(--muted)' }}>${x.dif != null ? (x.cs.p < 0.1 ? '' : 'dif. ') + (x.dif < 0 ? 'cai ' : 'sobe ') + fmtPP(Math.abs(x.dif), x.V.lvl).replace('+', '') : ''}</span> <small style=${{ color: 'var(--muted)' }}>r ${nf(x.cs.r, 2)} · ${agcLagLab(x.cs.lag)} · ${x.ns} anos secos</small>` : ''}</td>
          <td style=${{ fontSize: 12 }}>${leitura(x)}</td></tr>`)}</tbody></table></div>
      <div style=${{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6, lineHeight: 1.5 }}><b>Sim</b>: ${'p < 0,05'} · <b>Indício</b>: p entre 0,05 e 0,10 · <b>Não</b>: p ≥ 0,10 · ocorrência de seca = ano com chuva 20% ou mais abaixo da média · correlação não prova causa. <button class="lnk" style=${{ whiteSpace: 'normal', textAlign: 'left' }} onClick=${agcIrMetodo}>Como foi calculado</button></div></div>
    <b style=${{ fontSize: 13 }}>Detalhe por defasagem</b>
    <div class="note" style=${{ marginTop: 0 }}>Correlação entre ${DV[2]} (ano t − defasagem) e o ${trLab} de cada variável (ano t). Azul: direta; vermelho: inversa. ${'* p < 0,10 · ** p < 0,05 · *** p < 0,01'}. Clique numa linha para ver o gráfico.</div>
    <div class="scroll-x"><table class="tbl" style=${{ minWidth: 760, fontSize: 12.5 }}><thead><tr><th>Variável</th><th>Fonte</th>${AGC_LAGS.map(l => html`<th key=${l} class="r">${agcLagLab(l)}</th>`)}<th class="r">n</th><th>Método</th><th class="r">Melhor defasagem</th><th class="r">Sensibilidade</th></tr></thead>
      <tbody>${M.filter(r => grp === 'todos' || r.V.g === grp).map(r => html`<tr key=${r.V.k} style=${{ cursor: 'pointer', fontWeight: r.V.k === k ? 700 : 400 }} onClick=${() => setSel(r.V.k)}><td>${r.V.n} <small style=${{ color: 'var(--muted)' }}>${r.V.u}${r.V.ce && F.tipo !== 'ce' ? ' · Ceará' : ''}</small></td><td style=${{ fontSize: 11.5, color: 'var(--muted)', whiteSpace: 'nowrap' }}>${r.V.t}</td>
        ${r.cs.map((c, j) => html`<td key=${j} class="r num" style=${{ background: c.r != null && c.p < 0.1 ? agcCor(c.r) : 'transparent', color: c.r != null && Math.abs(c.r) > 0.6 && c.p < 0.1 ? '#fff' : undefined }}>${fmtR(c)}</td>`)}
        <td class="r num">${r.b ? r.b.n : '—'}</td><td style=${{ fontSize: 11.5 }}>${r.b ? r.b.met : '—'}</td><td class="r num">${r.b ? agcLagLab(r.b.lag) : '—'}</td><td class="r num">${r.b && (drv === 'ano' || drv === 'quadra') && r.b.p < 0.1 ? fmtPP(r.b.sl * 10, r.V.lvl && tr !== 'nivel') + ' por +10%' : '—'}</td></tr>`)}</tbody></table></div>
    <div class="grid"><div class="c6" style=${{ minWidth: 0 }}><b style=${{ fontSize: 13 }}>${selR.V.n} × ${DV[1].toLowerCase()} · ${selB ? agcLagLab(selB.lag) : ''}</b><${AgcScatter} c=${selB} xl=${DV[1] + (DV[3] === '%' ? ' (anomalia %)' : ' (' + DV[3] + ')')} yl=${selR.V.n.split(' · ').pop() + ' (' + trLab + ')'} /></div>
      <div class="c6" style=${{ minWidth: 0 }}><b style=${{ fontSize: 13 }}>Série no tempo</b><${AgcLinhas} X=${X} Y=${selR.Y} xl=${DV[1]} yl=${selR.V.n.split(' · ').pop()} drought=${seca} /></div></div>
    <div class="iblock"><b>Leitura do resultado</b>
      <ol style=${{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
        <li><b>Fonte:</b> FUNCEME (chuva da bacia) e IBGE ${selR.V.t} (${selR.V.n}).</li>
        <li><b>Período:</b> ${selB && selB.yrs ? selB.yrs[0] + '–' + selB.yrs[selB.yrs.length - 1] + ' (' + selB.n + ' anos)' : '—'} · recorte ${F.nome}.</li>
        <li><b>Variáveis:</b> ${DV[2]} (x, ano t − ${selB ? selB.lag : 0}) e ${selR.V.n.toLowerCase()} em ${trLab} (y, ano t).</li>
        <li><b>Método:</b> ${selB ? `${selB.met} (${selB.why}); defasagens de 0 a 3 anos, escolhida a de maior |r|; p-valor pelo teste t com n − 2 graus de liberdade.` : '—'}</li>
        <li><b>Resultado:</b> ${selB ? `r = ${fmtR(selB)} (Pearson ${nf(selB.rp, 2)}, Spearman ${nf(selB.rs, 2)}), p = ${nf(selB.p, 3)}, n = ${selB.n}.` : '—'}</li>
        <li><b>Interpretação:</b> ${interp(selR, selB)}</li></ol></div>
    <div><b style=${{ fontSize: 13 }}>Emprego formal agropecuário (Novo CAGED, Ceará) × SPI-12 · defasagens mensais</b>
      <div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12.5 }}><thead><tr>${AGC_LAGM.map(l => html`<th key=${l} class="r">${agcLagLab(l, 1)}</th>`)}<th class="r">n</th><th>Método</th></tr></thead>
        <tbody><tr>${cagedC.map((c, j) => html`<td key=${j} class="r num" style=${{ background: c.r != null && c.p < 0.1 ? agcCor(c.r) : 'transparent' }}>${fmtR(c)}</td>`)}<td class="r num">${cagedB ? cagedB.n : '—'}</td><td>${cagedB ? cagedB.met : '—'}</td></tr></tbody></table></div>
      ${AGC_CREDM && html`<b style=${{ fontSize: 13, display: 'block', marginTop: 10 }}>Crédito rural contratado (SICOR, Ceará) × SPI-12 · defasagens mensais</b>
      <div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12.5 }}><thead><tr>${AGC_LAGM.map(l => html`<th key=${l} class="r">${agcLagLab(l, 1)}</th>`)}<th class="r">n</th><th>Método</th></tr></thead>
        <tbody><tr>${credC.map((c, j) => html`<td key=${j} class="r num" style=${{ background: c.r != null && c.p < 0.1 ? agcCor(c.r) : 'transparent' }}>${fmtR(c)}</td>`)}<td class="r num">${credB ? credB.n : '—'}</td><td>${credB ? credB.met : '—'}</td></tr></tbody></table></div>`}
      <div class="note">y = variação do estoque de vínculos em 12 meses (remove a sazonalidade das safras); x = SPI-12 médio do ${F.tipo === 'ce' ? 'Ceará' : 'recorte'} no mês t − defasagem. No crédito, y = variação em 12 meses do valor contratado nos últimos 12 meses. CAGED e crédito são estaduais: o recorte muda apenas a chuva.</div></div>
    <div><b style=${{ fontSize: 13 }}>Pares de referência pedidos para a análise</b>
      <div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12.5 }}><thead><tr><th>Par</th><th>Séries usadas</th><th class="r">r (melhor defasagem)</th><th class="r">Defasagem</th><th class="r">n</th><th>Situação</th></tr></thead><tbody>
        ${[['Chuva × Produção', 'ano', 'milho_q'], ['Chuva × Produtividade', 'ano', 'milho_r'], ['Chuva × VBP', 'ano', 'temp_v'], ['Chuva × Renda', 'ano', 'vab_agro'], ['Veranico × Produção', 'verm', 'feij_q'], ['Veranico × Produtividade', 'verm', 'feij_r'], ['Seca × Rebanho', 'spi', 'cap'], ['Seca × Produção de leite', 'spi', 'leite_q'], ['Seca × VBP', 'spi', 'ppm_v'], ['Seca × Emprego', 'caged', null], ['Disponibilidade hídrica × Produção irrigada', null, null, 'Série histórica dos açudes ainda não incorporada (só a situação atual)'], ['Disponibilidade hídrica × Produtividade', null, null, 'Idem'], ['Crédito rural × Produção', 'credprod', null], ['Crédito rural × Recuperação após a seca', 'credrec', null], ['Seca × Crédito rural', 'ano', 'cred_cust_agr'], ['Seca × Proagro (perdas por seca)', 'ano', 'proagro_seca']].map(([p, d, kk, st]) => {
          if (!d) return html`<tr key=${p}><td>${p}</td><td>—</td><td class="r">—</td><td class="r">—</td><td class="r">—</td><td style=${{ color: 'var(--muted)' }}>${st}</td></tr>`;
          if (d === 'credprod') { const c = credProd && agcBest([...credProd.out.milho_q]); return html`<tr key=${p}><td>${p}</td><td>Custeio agrícola × Milho · produção</td><td class="r num">${fmtR(c)}</td><td class="r num">${c ? agcLagLab(c.lag) : '—'}</td><td class="r num">${c ? c.n : '—'}</td><td>${c && c.p < 0.1 ? (c.r > 0 ? 'Significativo, sentido esperado' : 'Significativo, sentido inverso (ver item 10)') : 'Sem evidência'}</td></tr>`; }
          if (d === 'credrec') return html`<tr key=${p}><td>${p}</td><td>Custeio agrícola e produção nos anos seguintes à seca</td><td class="r">—</td><td class="r">t+1</td><td class="r num">${credProd ? credProd.pos.length : 0}</td><td>Descritivo (poucos anos pós-seca na série desde 2013); ver item 10</td></tr>`;
          if (d === 'caged') return html`<tr key=${p}><td>${p}</td><td>SPI-12 × emprego agropecuário (CAGED)</td><td class="r num">${fmtR(cagedB)}</td><td class="r num">${cagedB ? cagedB.lag + ' m' : '—'}</td><td class="r num">${cagedB ? cagedB.n : '—'}</td><td>${cagedB && cagedB.p < 0.1 ? (cagedB.r > 0 ? 'Significativo, sentido esperado' : 'Significativo, sentido inverso') : 'Sem evidência'}</td></tr>`;
          if (!AGC_V[kk]) return null; const Y = agcTrans(agcSerie(kk, idx), 'tend', kk), Xd = agcClimSerie(bacs, d), b = agcBest(AGC_LAGS.map(l => agcCorr(Xd, Y, l)));
          return html`<tr key=${p}><td>${p}</td><td>${AGC_DRVM[d][1]} × ${AGC_V[kk].n}</td><td class="r num">${fmtR(b)}</td><td class="r num">${b ? agcLagLab(b.lag) : '—'}</td><td class="r num">${b ? b.n : '—'}</td><td>${b && b.p < 0.1 ? (b.r * AGC_DRVM[d][4] > 0 ? 'Significativo, sentido esperado' : 'Significativo, sentido inverso') : 'Sem evidência'}</td></tr>`; })}</tbody></table></div></div>
  </div>`;

  const MAPAS = { V: ['Índice de vulnerabilidade à seca', x => x.V, d3.interpolateYlOrRd, [20, 80], v => nf(v, 0)], E: ['Exposição atual', x => x.E * 100, d3.interpolateOrRd, [0, 100], v => nf(v, 0)], S: ['Sensibilidade econômica', x => x.S * 100, d3.interpolatePuRd, [0, 100], v => nf(v, 0)],
    C: ['Capacidade adaptativa', x => x.C * 100, d3.interpolateGnBu, [0, 100], v => nf(v, 0)], pan: ['Anomalia da chuva em 2026 (%)', x => x.m.pan || 0, t => d3.interpolateRdBu(t), [-60, 60], v => fmtP(v)], dur: ['Meses seguidos em seca (IIS-3)', x => x.dur, d3.interpolateOranges, [0, 24], v => nf(v, 0)] };
  const MP = MAPAS[mapa], scM = d3.scaleSequential(MP[2]).domain(MP[3]).clamp(true);
  const terr = html`<div style=${{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 12 }}>
    <div class="seg" style=${{ display: 'flex', flexWrap: 'wrap', width: '100%' }}>${Object.entries(MAPAS).map(([kk, d]) => html`<button key=${kk} aria-pressed=${mapa === kk} onClick=${() => setMapa(kk)}>${d[0]}</button>`)}</div>
    <div class="grid"><div class="c6" style=${{ minWidth: 0 }}><${GeoMap} height=${430} fill=${m => { const x = AGC_VUL[GEO.mun.indexOf(m)]; return x ? scM(MP[1](x)) : '#eee'; }} focusReg=${F.bac ? BAC_RH(F.bac) : null} picked=${F.mun ? MUNI[F.mun] : null} onPick=${m => { if (m) { setT('mun'); setV(m.n); } }}
        tipFn=${m => { const x = AGC_VUL[GEO.mun.indexOf(m)]; return `<b>${m.n}</b>Vulnerabilidade: <b>${nf(x.V, 0)}</b><br>Exposição ${nf(x.E * 100, 0)} · sensibilidade ${nf(x.S * 100, 0)} · capacidade ${nf(x.C * 100, 0)}<br>IIS-3 (${iisTxt}): ${x.lv ? CEM.leg.iis[x.lv - 1] : '—'} · ${x.dur} meses em seca<br>Chuva 2026: ${fmtP(m.pan || 0)} · ${x.poc} poços SOHIDRA`; }} />
        <div class="legend"><span>${MP[0]}:</span>${d3.range(5).map(j => { const v = MP[3][0] + (MP[3][1] - MP[3][0]) * j / 4; return html`<span key=${j}><i class="sw" style=${{ background: scM(v) }}></i>${MP[4](v)}</span>`; })}</div></div>
      <div class="c6" style=${{ minWidth: 0 }}><b style=${{ fontSize: 13 }}>Municípios mais vulneráveis · ${F.nome}</b><div class="scroll-x" style=${{ maxHeight: 420, overflow: 'auto' }}><table class="tbl" style=${{ fontSize: 12.5 }}><thead><tr><th>Município</th><th class="r">Índice</th><th class="r">Exposição</th><th class="r">Sensibilidade</th><th class="r">Capacidade</th><th>IIS-3</th></tr></thead>
        <tbody>${vulSel.slice(0, 25).map(x => html`<tr key=${x.m.n} style=${{ cursor: 'pointer' }} onClick=${() => { setT('mun'); setV(x.m.n); }}><td>${x.m.n}</td><td class="r num"><b>${nf(x.V, 0)}</b></td><td class="r num">${nf(x.E * 100, 0)}</td><td class="r num">${nf(x.S * 100, 0)}</td><td class="r num">${nf(x.C * 100, 0)}</td><td>${x.lv ? html`<span style=${{ background: CEM.leg.iiscol[x.lv - 1], border: '1px solid var(--line)', borderRadius: 4, padding: '0 5px', fontSize: 11.5 }}>${CEM.leg.iis[x.lv - 1]}</span>` : '—'}</td></tr>`)}</tbody></table></div></div></div>
    <div class="note" style=${{ marginTop: 0 }}>Índice de 0 a 100 (quanto maior, mais vulnerável) que combina exposição à seca, sensibilidade da economia e capacidade de adaptação. Pesos e variáveis em <button class="lnk" style=${{ whiteSpace: 'normal', textAlign: 'left' }} onClick=${agcIrMetodo}>Relatórios › Metodologia</button>. Não é um índice oficial: use para priorizar ações.</div>
    <div><b style=${{ fontSize: 13 }}>Chuva de ${AGC_YF} por bacia</b><div class="scroll-x"><table class="tbl" style=${{ fontSize: 12.5 }}><thead><tr><th>Bacia</th><th class="r">Chuva jan–${MES_N[AGC_MF]}</th><th class="r">Média histórica</th><th class="r">Anomalia</th><th class="r">Quadra chuvosa</th><th class="r">Meses secos na quadra</th><th class="r">Açudes</th></tr></thead>
      <tbody>${bacNow.map(b => html`<tr key=${b.b}><td>${b.b}</td><td class="r num">${nf(b.a.v, 0)} mm</td><td class="r num">${nf(b.a.n, 0)} mm</td><td class="r num">${fmtP(b.a.a)}</td><td class="r num">${b.q ? fmtP(b.q.a) : '—'}</td><td class="r num">${b.vm ? b.vm.v : '—'} de 4</td><td class="r num">${b.pct != null ? nf(b.pct, 1) + '%' : '—'}</td></tr>`)}</tbody></table></div></div>
  </div>`;

  const ctx = { recorte: F.nome, cenario: { nome: 'clima observado até ' + MES_N[AGC_MF] + '/' + AGC_YF }, fontes: AGC_CAT.map(r => `${r[0]} · ${r[1]} · ${r[7]} · ${r[9]}`),
    chuva: { anomalia_ano_pct: now.ano && +now.ano.a.toFixed(1), anomalia_quadra_pct: now.quadra && +now.quadra.a.toFixed(1), meses_secos_quadra: now.verm && now.verm.v, anomalia_2025_pct: now.ano25 && +now.ano25.a.toFixed(1), anos_de_seca: seca, seca_mais_longa: run },
    seca_atual: { mes: iisTxt, municipios_em_seca: emSeca.length, municipios_total: idx.length, area_pct: +areaSeca.toFixed(0), classes: Object.fromEntries(CEM.leg.iis.map((l, j) => [l, cntCls[j]])), duracao_media_meses: +durMed.toFixed(1), duracao_max: durMax },
    agua: { acudes_pct: +agua.pct.toFixed(1), disponibilidade_hm3: +agua.disp.toFixed(1), pocos_sohidra: agua.P.n, outorgas_poco_hm3: +(agua.o.pv / 1e6).toFixed(2), area_irrigada_equivalente_ha: Math.round(agua.aie) },
    correlacoes_chuva_anual: MA.filter(r => r.b && r.b.r != null).map(r => ({ variavel: r.V.n, fonte: 'IBGE ' + r.V.t, r: +r.b.r.toFixed(2), metodo: r.b.met, p: +r.b.p.toFixed(3), n: r.b.n, defasagem_anos: r.b.lag })),
    emprego_caged: cagedB && { r: +cagedB.r.toFixed(2), p: +cagedB.p.toFixed(3), n: cagedB.n, defasagem_meses: cagedB.lag, metodo: cagedB.met },
    impactos_anos_seca: impRows(['milho_q', 'milho_r', 'feij_q', 'feij_r', 'temp_v', 'bov', 'cap', 'ovi', 'leite_q', 'vab_agro']).map(x => ({ variavel: x.n, desvio_anos_seca_pct: x.ms && +x.ms.toFixed(1), desvio_demais_pct: x.mo && +x.mo.toFixed(1), potencial_2026_pct: x.c0 && x.c0.p < 0.1 && x.pot != null ? +x.pot.toFixed(1) : null })),
    resiliencia: resil.map(r => ({ atividade: r.n, queda_pct: +r.queda.toFixed(1), recuperou_em_anos: r.anos })), municipios_mais_vulneraveis: vulSel.slice(0, 10).map(x => ({ municipio: x.m.n, indice: Math.round(x.V) })), credito_rural: AGC_CRED ? { fonte: 'BCB microdados SICOR, Ceará', anual_R$_mil: Object.fromEntries(AGC_V.cred_tot.st.v.map((v, j) => [AGC_V.cred_tot.st.a0 + j, v && Math.round(v)])), correlacao_mensal_spi12: credB && { r: +credB.r.toFixed(2), p: +credB.p.toFixed(3), defasagem_meses: credB.lag }, proagro_seca_por_ano: Object.fromEntries(AGC_V.proagro_seca.st.v.map((v, j) => [AGC_V.proagro_seca.st.a0 + j, v])), pos_seca: credProd && credProd.pos } : 'indisponível', sebrae: AGC_SEBRAE };

  return html`<div style=${{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 16 }}><div class="card"><div class="ch"><div><h2>Inteligência Agroclimática e Impacto da Seca</h2><div class="sub">Chuva, veranicos, seca, água superficial e subterrânea × produção, rebanhos, VBP, emprego e renda · FUNCEME, Cemaden, COGERH, SOHIDRA, IBGE, MTE, Observatório Sebrae · coleta de ${AGC_COLETA}</div></div><span class="src">dados oficiais</span></div>
    <${ProdFiltroBar} t=${t} v=${v} setT=${setT} setV=${setV} sub="" />
    ${t === 'mun' && html`<div class="note" style=${{ marginTop: 6 }}>Para o município, a chuva usada nas correlações é a da bacia ${F.bac}; produção, rebanhos e economia são do município.</div>`}
    <div class="kpis" style=${{ margin: '12px 0' }}>
      <div class="kpi"><div class="l">Chuva jan–${MES_N[AGC_MF]}/${AGC_YF}</div><div class="v">${now.ano ? fmtP(now.ano.a) : '—'}</div><div class="s">${now.ano ? nf(now.ano.v, 0) + ' mm, média ' + nf(now.ano.n, 0) + ' mm' : ''}</div></div>
      <div class="kpi"><div class="l">Municípios em seca (${iisTxt})</div><div class="v">${emSeca.length} de ${idx.length}</div><div class="s">${nf(areaSeca, 0)}% da área · até ${durMax} meses seguidos</div></div>
      <div class="kpi"><div class="l">Quadra chuvosa ${AGC_YF}</div><div class="v">${now.quadra ? fmtP(now.quadra.a) : '—'}</div><div class="s">${now.verm ? now.verm.v + ' de 4 meses abaixo de 50% da média' : ''}</div></div>
      <div class="kpi"><div class="l">Açudes das bacias</div><div class="v">${nf(agua.pct, 1)}%</div><div class="s">${fmtHm(agua.vol)} de ${fmtHm(agua.cap)}</div></div>
      <div class="kpi"><div class="l">Anos de seca desde 2000</div><div class="v">${seca.length}</div><div class="s">${seca.length ? seca.join(', ') : 'nenhum com chuva ≤ −20%'}</div></div></div>
    <div class="seg" role="tablist" style=${{ marginBottom: 12, display: 'flex', flexWrap: 'wrap', width: 'fit-content', maxWidth: '100%' }}>${[['resp', 'Respostas-chave'], ['corr', 'Correlações e defasagens'], ['terr', 'Território e vulnerabilidade']].map(([kk, l]) => html`<button key=${kk} role="tab" aria-pressed=${aba === kk} aria-selected=${aba === kk} onClick=${() => setAba(kk)}>${l}</button>`)}</div>
    ${aba === 'resp' ? respostas : aba === 'corr' ? corrTab : terr}
    <div style=${{ marginTop: 14, fontSize: 12.5, color: 'var(--muted)' }}>Fontes, fórmulas, métodos estatísticos, catálogo de dados e coleta automatizada: <button class="lnk" style=${{ whiteSpace: 'normal', textAlign: 'left' }} onClick=${agcIrMetodo}>Relatórios › Metodologia e dados › Inteligência agroclimática</button></div></div>
    ${(aba === 'resp' || aba === 'corr') && html`<${AIPanel} sample=${sample} title=${'Interpretação por IA · ' + F.nome} context=${ctx} rules=${AGC_AI_RULES} label="Interpretar resultados" />`}</div>`;
}

// ---------- Relatórios › Metodologia e dados › Inteligência agroclimática ----------
function MetodoAgroclima({ downloads }) {
  const [busca, setBusca] = useState(''), [msg, setMsg] = useState('');
  const salvarETL = async () => { if (!downloads) { try { await navigator.clipboard.writeText(AGC_ETL_PY); setMsg('Script copiado para a área de transferência.'); } catch (e) { setMsg('Download indisponível nesta visualização.'); } return; }
    try { await downloads.save({ filename: 'coleta_agroclima.py.txt', data: AGC_ETL_PY }); setMsg('Script salvo como coleta_agroclima.py.txt: remova o “.txt” do nome antes de executar.'); } catch (e) { setMsg(e.code === 'declined' ? 'Download cancelado.' : 'Não foi possível salvar.'); } };
  const catRows = AGC_CAT.filter(r => !busca || r.join(' ').toLowerCase().includes(busca.toLowerCase()));
  const stCor = s => s === 'Atualizado' ? 'var(--ok, #2E7D32)' : s === 'Erro' ? 'var(--high, #B5462E)' : '#B7791F';
  const catTab = html`<div style=${{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 12 }}>
    <div class="row" style=${{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}><label class="f" style=${{ minWidth: 260 }}>Buscar no catálogo<input type="search" value=${busca} onInput=${e => setBusca(e.target.value)} placeholder="indicador, fonte, unidade…" /></label>
      <span class="note" style=${{ margin: 0 }}>${AGC_CAT.filter(r => r[9] === 'Atualizado').length} fontes atualizadas · ${AGC_CAT.filter(r => r[9] === 'Desatualizado').length} desatualizadas · ${AGC_CAT.filter(r => r[9] === 'Erro').length} com erro</span></div>
    <div class="scroll-x"><table class="tbl" style=${{ minWidth: 1500, fontSize: 12 }}><thead><tr><th>Indicador</th><th>Fonte</th><th>URL</th><th>Método</th><th>Periodicidade</th><th>Unidade</th><th>Escala</th><th>Período</th><th>Última atualização</th><th>Status</th><th>Qualidade</th><th>Metodologia</th><th>Transformação</th></tr></thead>
      <tbody>${catRows.map(r => html`<tr key=${r[0]}><td><b>${r[0]}</b></td><td>${r[1]}</td><td style=${{ maxWidth: 180, wordBreak: 'break-all' }}>${r[2].startsWith('http') ? html`<a href=${r[2]} target="_blank" rel="noopener noreferrer">${r[2].replace(/^https?:\/\//, '')}</a>` : r[2]}</td><td>${r[3]}</td><td>${r[4]}</td><td>${r[5]}</td><td>${r[6]}</td><td>${r[7]}</td><td>${r[8]}</td><td><b style=${{ color: stCor(r[9]) }}>${r[9]}</b></td><td>${r[10]}</td><td>${r[11]}</td><td>${r[12]}</td></tr>`)}</tbody></table></div>
    <div class="grid"><div class="c6" style=${{ minWidth: 0 }}><b style=${{ fontSize: 13 }}>Arquitetura e linhagem dos dados</b>
      <ol style=${{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12.5, lineHeight: 1.6 }}>
        <li><b>Fontes</b>: APIs oficiais (IBGE, BCB), arquivos oficiais (FUNCEME, COGERH, SOHIDRA, Cemaden, MTE) e páginas públicas (Observatório Sebrae), nesta ordem de preferência.</li>
        <li><b>Coleta</b>: script com limite de requisições, repetição com espera crescente, verificação de certificado e consulta ao robots.txt antes de qualquer leitura de página.</li>
        <li><b>RAW</b>: resposta bruta guardada com URL, data/hora, hash SHA-256 e assinatura da estrutura; respostas idênticas não são duplicadas e mudanças de estrutura geram alerta.</li>
        <li><b>ETL</b>: padronização por código IBGE do município, ano e unidade; coleta incremental (só períodos novos).</li>
        <li><b>Banco</b>: tabelas tratadas em JSON, prontas para carga no PostgreSQL/PostGIS.</li>
        <li><b>Indicadores e modelos</b>: anomalias, SPI, índices de armazenamento e disponibilidade, correlações e defasagens (nesta página), índice de vulnerabilidade.</li>
        <li><b>IA</b>: leitura automática dos resultados no formato Fonte → Período → Variáveis → Método → Resultado → Interpretação.</li></ol></div>
      <div class="c6" style=${{ minWidth: 0 }}><b style=${{ fontSize: 13 }}>Registro das coletas deste módulo</b>
        <div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12 }}><thead><tr><th>Data</th><th>Fonte</th><th>Resultado</th></tr></thead><tbody>
          ${[[AGC_COLETA, 'IBGE API v3 (PAM, PPM, PEVS, PIB, 2005–2024)', 'OK · 27 séries, 184 municípios'], [AGC_COLETA, 'IBGE API v3 (incremento 2025)', 'OK · PAM e PPM 2025 incorporados; PIB 2022–2023 sem VAB da agropecuária'], [AGC_COLETA, 'BCB SICOR (API OData)', 'Erro · HTTP 500 até sem filtro'], [AGC_COLETA, 'BCB SICOR (microdados 2013–2026 e Proagro)', AGC_CRED ? 'OK · ' + nf(AGC_CRED.nCE) + ' operações do Ceará lidas em fluxo' : 'Erro'], [AGC_COLETA, 'FUNCEME (chuva diária)', 'Erro · certificado TLS recusado; não contornado'], [AGC_COLETA, 'Observatório Sebrae (perfil do Ceará)', 'OK · página pública lida uma vez']].map(r => html`<tr key=${r[1]}><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`)}</tbody></table></div>
        <div class="row" style=${{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}><button class="btn pri" onClick=${salvarETL}>${downloads ? 'Baixar script de coleta (Python)' : 'Copiar script de coleta (Python)'}</button></div>
        <div class="note">O script roda no computador ou servidor da equipe (Python 3.9+, sem bibliotecas extras) e pode ser agendado diariamente, semanalmente ou mensalmente. Esta página é estática: os números mudam quando a plataforma é republicada com a nova coleta.</div></div></div>
  </div>`;


  const H = t => html`<h3 style=${{ fontSize: 14.5, margin: '0 0 6px' }}>${t}</h3>`;
  const FR = (n, f, d) => html`<tr key=${n}><td><b>${n}</b></td><td style=${{ fontFamily: 'var(--mono, ui-monospace, monospace)', fontSize: 12 }}>${f}</td><td>${d}</td></tr>`;
  const UL = items => html`<ul style=${{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6, display: 'grid', gap: 3 }}>${items.map((t, i) => html`<li key=${i}>${t}</li>`)}</ul>`;
  return html`<div style=${{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 16 }}>
    <div class="card"><div class="ch"><div><h2>Metodologia · Inteligência Agroclimática e Impacto da Seca</h2><div class="sub">Fontes, fórmulas, métodos estatísticos, critérios de leitura, limitações e coleta automatizada do módulo da aba Inteligência</div></div><span class="src">metodologia</span></div>
      ${H('Objetivo')}
      <p style=${{ fontSize: 13, lineHeight: 1.6, margin: 0 }}>Avaliar, por município, bacia e Ceará, como a chuva, os veranicos, a seca e a disponibilidade de água superficial e subterrânea se relacionam com produção, produtividade, rebanhos, VBP, emprego, renda e crédito rural. O módulo mede associações estatísticas e defasagens; ele não estabelece relações de causa.</p></div>

    <div class="card">${H('Indicadores e fórmulas')}
      <div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12.5, minWidth: 720 }}><thead><tr><th>Indicador</th><th>Fórmula</th><th>Observação</th></tr></thead><tbody>
        ${FR('Anomalia de chuva', '(P observada − P média) ÷ P média × 100', 'Média 2000–2025 dos mesmos meses, por bacia (postos FUNCEME); recortes com mais de uma bacia usam média ponderada pela área')}
        ${FR('Quadra chuvosa', 'Soma da chuva de fevereiro a maio', 'Período decisivo para lavouras de sequeiro no Ceará')}
        ${FR('Veranico (proxy mensal)', 'nº de meses de fev–mai com P < 50% da média do mês', 'Substitui a contagem de dias secos enquanto a chuva diária da FUNCEME não estiver acessível')}
        ${FR('Ano de seca', 'Anomalia anual ≤ −20%', 'Define a variável "ocorrência de seca" (1 = ano seco, 0 = demais)')}
        ${FR('SPI-12', 'Índice de Precipitação Padronizado em 12 meses (distribuição gama)', 'Seca hidrológica; usado nas séries mensais de emprego e crédito')}
        ${FR('Índice Integrado de Seca (IIS)', 'Combinação de SPI, umidade do solo e saúde da vegetação (VHI)', 'Cemaden-MCTI; classes 1 (excepcional) a 6 (normal); duração = meses seguidos nas classes 1 a 5')}
        ${FR('Índice de armazenamento', 'Volume armazenado ÷ capacidade × 100', 'Açudes monitorados pela COGERH')}
        ${FR('Disponibilidade hídrica', 'Oferta − demanda', 'Oferta alocável = metade do volume armazenado; demanda por setor da bacia')}
        ${FR('Área irrigada equivalente', 'V (hm³/ano) × 1.000.000 ÷ (3,5 × 16 × 365)', '3,5 m³/h/ha, 16 h/dia, 365 dias; estimativa, não é área efetivamente irrigada')}
        ${FR('Desvio da tendência', '(valor − tendência linear) ÷ média da série × 100', 'Remove o crescimento de longo prazo e parte da inflação dos valores nominais')}
        ${FR('Produtividade', 'Produção × 1.000 ÷ área colhida (kg/ha)', 'Calculada sobre os totais do recorte')}
        ${FR('Área perdida', '1 − área colhida ÷ área plantada', 'Em pontos percentuais')}
        ${FR('Litros e R$ por vaca', 'Produção (ou valor) de leite ÷ vacas ordenhadas', 'PPM, tabelas 74 e 94')}
        ${FR('Crédito mensal', 'Valor dos últimos 12 meses ÷ 12 meses anteriores − 1', 'Remove a sazonalidade das safras; o mesmo vale para o emprego do CAGED')}</tbody></table></div></div>

    <div class="card">${H('Métodos estatísticos')}
      ${UL([html`<b>Correlação com o volume de chuva:</b> Pearson quando as duas séries têm distribuição próxima da normal; Spearman (por ranking) quando a assimetria passa de 1 ou a curtose de 2.`,
        html`<b>Correlação com a ocorrência de seca:</b> correlação ponto-bisserial entre a série e a variável ano de seca (0 ou 1). "Cai" ou "sobe" é a diferença média entre os anos secos e os demais.`,
        html`<b>Significância:</b> teste t com n − 2 graus de liberdade. Sim = ${'p < 0,05'}; Indício = p entre 0,05 e 0,10; Não = p ≥ 0,10.`,
        html`<b>Defasagens:</b> séries anuais testadas em t, t+1, t+2 e t+3 anos; séries mensais (emprego e crédito) em t, t+1, t+3, t+6 e t+12 meses. Vale a defasagem de maior |r|.`,
        html`<b>Sensibilidade:</b> inclinação da regressão linear do desvio da série sobre a anomalia de chuva ("se chover 10% menos").`,
        html`<b>Efeito provável da chuva atual:</b> sensibilidade no mesmo ano × anomalia da chuva do ano corrente; mostrado só quando ${'p < 0,10'}.`,
        html`<b>Resistência e recuperação:</b> na sequência mais longa de anos secos, compara o pior ano com a média dos 3 anos anteriores e conta os anos até voltar a 90% dessa média (quantidades físicas, sem efeito de preço).`])}</div>

    <div class="card">${H('Índice de vulnerabilidade à seca (0 a 100)')}
      ${UL([html`<b>Exposição (40%)</b>: classe atual do IIS-3 do Cemaden (50%), déficit de chuva do ano da FUNCEME (25%, máximo em −40%) e meses seguidos em seca (25%, máximo em 12 meses).`,
        html`<b>Sensibilidade (35%)</b>: peso do milho e do feijão de sequeiro no valor da produção agropecuária (50%) e peso da agropecuária no PIB municipal (50%), em posição relativa entre os 184 municípios.`,
        html`<b>Capacidade adaptativa (25%, entra como 1 − capacidade)</b>: reserva dos açudes da bacia (40%, plena a partir de 60%), poços públicos da SOHIDRA por 100 km² (30%) e volume outorgado por km² (30%).`])}
      <div class="note">Pesos definidos pela plataforma para triagem territorial; não é um índice oficial. Use para priorizar visitas técnicas e ações, conferindo com os boletins do Cemaden e da FUNCEME.</div></div>

    <div class="card">${H('Método de cada resposta-chave')}
      <div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12.5, minWidth: 720 }}><thead><tr><th>Pergunta</th><th>Fontes</th><th>Método</th></tr></thead><tbody>
        ${[['1. Onde está ocorrendo seca?', 'Cemaden-MCTI (IIS-3)', 'Municípios e área nas classes fraca a excepcional no último mês'],
          ['2. Intensidade e duração', 'Cemaden-MCTI (IIS-3, desde jan/2023)', 'Classe mais grave; meses consecutivos em seca até o último mês'],
          ['3. Chuva × média histórica', 'FUNCEME', 'Anomalia do ano, da quadra chuvosa e do ano anterior; bacias mais secas'],
          ['4. Veranicos', 'FUNCEME', 'Proxy mensal de veranico e dias com chuva no último mês'],
          ['5. Água superficial e subterrânea', 'COGERH, SOHIDRA', 'Armazenamento, oferta − demanda, poços públicos, outorgas de poço, área irrigada equivalente'],
          ['6. Atividades mais expostas', 'IBGE (PAM, PPM, PEVS) × FUNCEME', 'Séries com correlação positiva e significativa com a chuva anual'],
          ['7. Produção, produtividade e VBP', 'IBGE (PAM, PPM) × FUNCEME', 'Desvio da tendência nos anos de seca × demais anos; efeito provável da chuva atual'],
          ['8. Rebanhos e leite', 'IBGE (PPM 3939, 74, 94)', 'Igual ao item 7, com defasagem de maior associação'],
          ['9. Emprego, ocupação e renda', 'MTE (CAGED, RAIS), IBGE (PIB), Observatório Sebrae', 'Correlação mensal com SPI-12; VAB da agropecuária nos anos de seca'],
          ['10. Crédito rural', 'BCB (microdados SICOR e Proagro)', 'Valor por finalidade e Pronaf; correlação anual e mensal com a chuva; crédito × produção; perdas por seca'],
          ['11. Vulnerabilidade', 'Cemaden, FUNCEME, IBGE, COGERH, SOHIDRA', 'Índice de vulnerabilidade à seca'],
          ['12. Defasagem', 'Todas as séries acima', 'Defasagem significativa de maior |r| por indicador'],
          ['13. Resistência e recuperação', 'IBGE (PAM, PPM)', 'Queda no pior ano e anos até voltar a 90% do nível pré-seca']].map(r => html`<tr key=${r[0]}><td><b>${r[0]}</b></td><td>${r[1]}</td><td>${r[2]}</td></tr>`)}</tbody></table></div></div>

    <div class="card">${H('Interpretação por IA')}
      <p style=${{ fontSize: 13, lineHeight: 1.6, margin: 0 }}>A IA lê apenas os números calculados no recorte e escreve cada achado na sequência Fonte → Período → Variáveis → Método → Resultado → Interpretação, tratando ${'p ≥ 0,10'} como ausência de evidência e lembrando que correlação não é causalidade.</p></div>

    <div class="card">${H('Cuidados e limitações')}
      ${UL(['Correlação não é causalidade: preço, crédito, irrigação, sanidade e tecnologia também mudam a produção.',
        'Com cerca de 20 anos de dados, só associações a partir de |r| ≈ 0,44 alcançam p abaixo de 0,05; testar muitas variáveis e defasagens aumenta a chance de achados ao acaso. Prefira resultados coerentes entre recortes e defasagens.',
        'A chuva histórica é a média da bacia, não do município.',
        'Veranico em dias depende da chuva diária da FUNCEME, que não pôde ser coletada (certificado TLS recusado); usa-se o proxy mensal.',
        'Os açudes só têm a situação atual; as correlações com armazenamento histórico ficam pendentes.',
        'O crédito rural é estadual (os microdados de operações não trazem o município) e está em valores nominais; os microdados de 2016 não têm março a junho, e 2016 fica fora das séries anuais.',
        'A API OData do SICOR devolveu erro 500 até em consultas sem filtro; os dados vêm dos microdados oficiais do mesmo sistema.',
        'O VAB da agropecuária vai até 2021 (a API do IBGE devolveu 2022–2023 sem essa variável).'])}</div>

    <div class="card">${H('Catálogo de fontes, linhagem e coleta automatizada')}${catTab}</div>
  </div>`;
}
