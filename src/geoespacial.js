/* ===== GEOESPACIAL REAL · NDVI SENTINEL-2 E RELEVO COPERNICUS DEM ===== */
const GEOSAT = geeGs(__GEOSAT__);
const GEOSAT_PY = __GEOSAT_PY__;
const GS_CLS_D = ['0–3% plano', '3–8% suave ondulado', '8–20% ondulado', '20–45% forte ondulado', 'acima de 45% montanhoso'];
const GS_CLS_N = ['abaixo de 0 (água, sombra residual)', '0 a 0,2 (solo exposto ou vegetação seca)', '0,2 a 0,5 (vegetação intermediária)', 'acima de 0,5 (vegetação densa)'];
const GS_CAT = { real: ['Dado real', '#1F6E43', '#E3F1E8'], calc: ['Dado calculado', '#1D4F91', '#E2ECF8'], est: ['Dado estimado', '#7A5A00', '#FBF1D3'], mod: ['Dado modelado', '#6B3FA0', '#EFE7F8'], demo: ['Dado demonstrativo', '#8A2D2D', '#F8E3E3'] };
const GsCat = ({ k }) => html`<span style=${{ display: 'inline-block', padding: '1px 8px', borderRadius: 10, fontSize: 11.5, fontWeight: 700, color: GS_CAT[k][1], background: GS_CAT[k][2] }}>${GS_CAT[k][0]}</span>`;
const GS_I = k => GEOSAT.seas.indexOf(k), GS_ANOS = [...new Set(GEOSAT.seas.map(s => +s.slice(0, 4)))], GS_YF = GS_ANOS[GS_ANOS.length - 1];
const gsNd = (i, k) => { const v = GEOSAT.n[i][GS_I(k)]; return v == null ? null : v; };
// indicadores por município
const GS_MUN = GEOSAT.n.map((row, i) => {
  const m = GEO.mun[i], d = GEOSAT.d[i], sec = GS_ANOS.map(y => [y, gsNd(i, y + '-seca')]).filter(x => x[1] != null), chv = GS_ANOS.map(y => [y, gsNd(i, y + '-chuva')]).filter(x => x[1] != null);
  const hist = k => { const v = GS_ANOS.filter(y => y < GS_YF).map(y => gsNd(i, y + '-' + k)).filter(x => x != null); return v.length >= 3 ? d3.mean(v) : null; };
  const atual = gsNd(i, GS_YF + '-seca'), hS = hist('seca'), atualC = gsNd(i, GS_YF + '-chuva'), hC = hist('chuva');
  const tend = sec.length >= 4 ? (() => { const mx = d3.mean(sec, s => s[0]), my = d3.mean(sec, s => s[1]); return d3.sum(sec, s => (s[0] - mx) * (s[1] - my)) / d3.sum(sec, s => (s[0] - mx) ** 2); })() : null;
  const hc = GEOSAT.h[i][GS_I(GS_YF + '-chuva')], area = m.a; // km²
  const sl = d ? Math.tan(d[3] * Math.PI / 180) * 100 : null;
  return { i, m, atual, hS, anom: atual != null && hS != null ? atual - hS : null, anomP: atual != null && hS ? (atual - hS) / hS * 100 : null, atualC, hC, anomC: atualC != null && hC != null ? atualC - hC : null, tend,
    veg: hc ? (hc[2] + hc[3]) * area : null, estr: hc ? (hc[0] + hc[1]) * area : null, alt: d ? d[0] : null, altMin: d ? d[1] : null, altMax: d ? d[2] : null, decl: sl,
    cls: d ? d.slice(4, 9) : null, altaDecl: d ? (d[7] + d[8]) * area : null, resD: d ? d[9] : null, resN: d ? d[10] : null,
    ivhe: atualC != null && atual != null ? (atualC + atual) / 2 : null };
});
// com NDVI/relevo recalculados no Earth Engine, os demais módulos (IVHE, WebGIS, IA) passam a usar os mesmos valores
if (GEOSAT.meta.gee) GS_MUN.forEach(g => { if (g.ivhe != null) { g.m.ndvi = +g.ivhe.toFixed(3); g.m.ndviAno = GS_YF; } if (g.decl != null) g.m.slope = +g.decl.toFixed(1); g.m.srcGeo = 'NDVI Sentinel-2 e declividade Copernicus DEM · Google Earth Engine (' + GEOSAT.meta.processado + ')'; });
// índices modelados (dependem dos dados calculados): potencial de escoamento e vulnerabilidade topográfica (0–100)
GS_MUN.forEach(g => { if (g.decl == null || g.ivhe == null) { g.esc = null; g.vtop = null; return; }
  g.esc = Math.round(100 * clamp(0.6 * clamp(g.decl / 25) + 0.4 * clamp((0.8 - g.ivhe) / 0.6)));
  g.vtop = Math.round(100 * clamp(0.5 * clamp(g.decl / 25) + 0.3 * clamp((g.cls[3] + g.cls[4]) / 0.3) + 0.2 * clamp((0.8 - g.ivhe) / 0.6))); });
function gsAgg(idx) { const G = idx.map(i => GS_MUN[i]), w = g => g.m.a, wm = (f) => { const v = G.filter(g => f(g) != null); const W = d3.sum(v, w); return W ? d3.sum(v, g => f(g) * w(g)) / W : null; };
  const serie = k => Object.fromEntries(GS_ANOS.map(y => [y, wm(g => gsNd(g.i, y + '-' + k))]).filter(x => x[1] != null));
  const cls = [0, 1, 2, 3, 4].map(j => wm(g => g.cls ? g.cls[j] : null));
  return { n: G.length, area: d3.sum(G, w), atual: wm(g => g.atual), hS: wm(g => g.hS), atualC: wm(g => g.atualC), hC: wm(g => g.hC), tend: wm(g => g.tend), veg: d3.sum(G, g => g.veg || 0), estr: d3.sum(G, g => g.estr || 0),
    alt: wm(g => g.alt), altMin: d3.min(G, g => g.altMin), altMax: d3.max(G, g => g.altMax), decl: wm(g => g.decl), cls, altaDecl: d3.sum(G, g => g.altaDecl || 0), esc: wm(g => g.esc), vtop: wm(g => g.vtop),
    sS: serie('seca'), sC: serie('chuva'), semDado: G.filter(g => g.atual == null).map(g => g.m.n) }; }
// cruzamento entre municípios (Spearman)
function gsCross(idx, fx, fy) { const P = idx.map(i => [fx(GS_MUN[i]), fy(GS_MUN[i])]).filter(([a, b]) => a != null && b != null && isFinite(a) && isFinite(b));
  const n = P.length; if (n < 8) return { n, r: null }; const r = agcPear(agcRank(P.map(p => p[0])), agcRank(P.map(p => p[1]))); return { n, r, p: agcP(r, n) }; }
const gsLeit = c => c.r == null ? 'dados insuficientes (menos de 8 municípios)' : c.p < 0.05 ? (Math.abs(c.r) >= 0.5 ? 'forte' : Math.abs(c.r) >= 0.3 ? 'moderada' : 'fraca') + (c.r > 0 ? ', positiva' : ', negativa') + ' e significativa' : 'sem relação estatística';
function GsSerie({ S, C }) {
  const W = 640, H = 210, m = { l: 40, r: 12, t: 12, b: 26 }, x = d3.scalePoint().domain(GS_ANOS).range([m.l, W - m.r]).padding(0.4), y = d3.scaleLinear().domain([0, 0.9]).range([H - m.b, m.t]);
  const ln = o => d3.line().defined(a => o[a] != null).x(a => x(a)).y(a => y(o[a]))(GS_ANOS);
  return html`<svg viewBox=${`0 0 ${W} ${H}`} style=${{ width: '100%', height: 'auto' }} role="img" aria-label="NDVI médio por estação e ano">
    ${[0, 0.2, 0.4, 0.6, 0.8].map(t => html`<g key=${t}><line x1=${m.l} x2=${W - m.r} y1=${y(t)} y2=${y(t)} stroke="var(--line)" /><text x=${m.l - 5} y=${y(t) + 3} font-size="10" text-anchor="end" fill="var(--muted)">${nf(t, 1)}</text></g>`)}
    <path d=${ln(C)} fill="none" stroke="#2E7D32" stroke-width="2.2" /><path d=${ln(S)} fill="none" stroke="#B5762E" stroke-width="2.2" />
    ${GS_ANOS.map(a => html`<g key=${a}>${C[a] != null && html`<circle cx=${x(a)} cy=${y(C[a])} r="3.2" fill="#2E7D32"><title>${a} quadra chuvosa: ${nf(C[a], 3)}</title></circle>`}${S[a] != null && html`<circle cx=${x(a)} cy=${y(S[a])} r="3.2" fill="#B5762E"><title>${a} estação seca: ${nf(S[a], 3)}</title></circle>`}<text x=${x(a)} y=${H - 8} font-size="10" text-anchor="middle" fill="var(--muted)">${a}</text></g>`)}</svg>
    <div class="legend"><span><i class="sw" style=${{ background: '#2E7D32' }}></i>quadra chuvosa (mar–mai)</span><span><i class="sw" style=${{ background: '#B5762E' }}></i>estação seca (set–nov)</span></div>`;
}
function GeoSat({ idx, nome, downloads }) {
  const [mi, setMi] = useState(idx.length === 1 ? idx[0] : null);
  const A = useMemo(() => gsAgg(idx), [idx]);
  const ws = useMemo(() => [...d3.rollup(idx.map(i => GEO.mun[i]), v => d3.sum(v, m => m.a), m => BAC_OF(m.r))], [idx]);
  const chuvaQ = useMemo(() => agcClimSerie(ws, 'quadra'), [ws]);
  const tCorr = useMemo(() => agcCorr(chuvaQ, A.sC, 0), [A, chuvaQ]);
  const iis = typeof AGC_IIS !== 'undefined' ? AGC_IIS.lv : null;
  const base = idx.length >= 8 ? idx : GEO.mun.map((m, i) => i), baseNome = idx.length >= 8 ? nome : 'Ceará (184 municípios; o recorte tem menos de 8)';
  const pares = [
    ['NDVI × Precipitação', 'anomalia do NDVI da quadra chuvosa ' + GS_YF + ' × anomalia da chuva da quadra (FUNCEME)', g => g.anomC, g => g.m.pan],
    ['NDVI × Veranico / seca', 'NDVI da estação seca ' + GS_YF + ' × nível de seca do IIS3 (Cemaden-MCTI; 0 = sem seca)', g => g.atual, g => iis ? (iis[g.i] >= 1 && iis[g.i] <= 5 ? 6 - iis[g.i] : 0) : null],
    ['NDVI × Disponibilidade hídrica', 'NDVI da estação seca ' + GS_YF + ' × volume da bacia (COGERH, %)', g => g.atual, g => { const b = BACD[BAC_OF(g.m.r)]; return b ? b.pct : null; }],
    ['NDVI × Declividade', 'NDVI médio ' + GS_YF + ' × declividade média (%)', g => g.ivhe, g => g.decl],
    ['NDVI × Produtividade', 'NDVI da quadra chuvosa × rendimento de milho e feijão (PAM 2025, índice)', g => gsNd(g.i, '2025-chuva'), g => g.m.prodKg ? g.m.prod : null],
    ['NDVI × Produção agrícola', 'NDVI da quadra chuvosa 2025 × rendimento milho + feijão (kg/ha, PAM 2025)', g => gsNd(g.i, '2025-chuva'), g => g.m.prodKg || null],
    ['Declividade × Produção', 'declividade média × rendimento milho + feijão (kg/ha)', g => g.decl, g => g.m.prodKg || null],
    ['Declividade × Erosão (desertificação)', 'declividade média × índice de desertificação (PAE-CE)', g => g.decl, g => g.m.des],
    ['Altitude (MDE) × Chuva', 'altitude média × anomalia da chuva da quadra ' + GS_YF, g => g.alt, g => g.m.pan],
    ['Altitude (MDE) × Disponibilidade hídrica', 'altitude média × volume da bacia (COGERH, %)', g => g.alt, g => { const b = BACD[BAC_OF(g.m.r)]; return b ? b.pct : null; }],
  ].map(([t, d, fx, fy]) => ({ t, d, c: gsCross(base, fx, fy) }));
  const G = mi != null ? GS_MUN[mi] : null;
  const csv = () => { const H = ['codigo_ibge', 'municipio', 'ndvi_seca_' + GS_YF, 'ndvi_seca_media_hist', 'anomalia_ndvi', 'anomalia_ndvi_pct', 'ndvi_chuva_' + GS_YF, 'ndvi_chuva_media_hist', 'tendencia_ndvi_ano', 'area_vegetada_km2', 'area_estresse_km2', 'altitude_media_m', 'altitude_min_m', 'altitude_max_m', 'declividade_media_pct', ...GS_CLS_D.map(c => 'pct_' + c.split(' ')[0]), 'area_alta_declividade_km2', 'pot_escoamento_0a100', 'vuln_topografica_0a100', 'res_efetiva_ndvi_m', 'res_efetiva_mde_m', ...GEOSAT.seas.map(s => 'ndvi_' + s)];
    const f = v => v == null ? 'Dado não disponível' : typeof v === 'number' ? String(+v.toFixed(4)).replace('.', ',') : v;
    const L = GS_MUN.map(g => [GEO.mun[g.i].id, g.m.n, g.atual, g.hS, g.anom, g.anomP, g.atualC, g.hC, g.tend, g.veg, g.estr, g.alt, g.altMin, g.altMax, g.decl, ...(g.cls || [null, null, null, null, null]).map(v => v == null ? null : v * 100), g.altaDecl, g.esc, g.vtop, g.resN, g.resD, ...GEOSAT.seas.map(s => gsNd(g.i, s))].map(f).join(';'));
    const blob = new Blob(['﻿' + [H.join(';'), ...L].join('\n')], { type: 'text/csv' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'ndvi_mde_municipios_ce.csv'; a.click(); };
  const K = (l, v, s, cat) => html`<div class="kpi"><div class="l">${l}</div><div class="v" style=${{ fontSize: 20 }}>${v}</div><div class="s">${s}</div><div style=${{ marginTop: 4 }}><${GsCat} k=${cat} /></div></div>`;
  const fN = v => v == null ? 'Dado não disponível' : nf(v, 2);
  return html`<div style=${{ display: 'grid', gap: 14 }}>
    <section style=${{ display: 'grid', gap: 8 }}><div style=${{ borderBottom: '1px solid var(--line)', paddingBottom: 4 }}><h3 style=${{ margin: 0, fontSize: 15 }}>Visualizador geoespacial · satélite, NDVI, DEM e NWI</h3><div style=${{ fontSize: 12, color: 'var(--muted)' }}>Alterne as camadas mantendo o mesmo enquadramento; arraste para mover, role para aproximar</div></div>
      ${typeof GEOVIS !== 'undefined' ? html`<${GeoVisual} idx=${idx} nome=${nome} downloads=${downloads} />` : html`<div class="note">Imagens do visualizador não carregadas nesta versão.</div>`}</section>
    <div class="note" style=${{ margin: 0 }}>NDVI calculado a partir de imagens <b>Sentinel-2 L2A</b> (bandas B04 e B08, máscara de nuvem e sombra pela banda SCL) e relevo do <b>Copernicus DEM GLO-30</b>, ${GEOSAT.meta.gee ? 'processados no Google Earth Engine (projeto ' + (GEOSAT.meta.projeto || '—') + ', estatística zonal a ' + GEOSAT.meta.escala_m + ' m) sobre a malha municipal do IBGE.' : 'lidos como COG no catálogo STAC do Microsoft Planetary Computer e recortados pela malha municipal do IBGE.'} Processado em ${GEOSAT.meta.processado}. Escopo: <b>${nome}</b> (${A.n} município${A.n > 1 ? 's' : ''}).</div>
    <div style=${{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>Categorias: ${Object.keys(GS_CAT).map(k => html`<${GsCat} key=${k} k=${k} />`)}</div>
    <div class="grid" style=${{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,170px),1fr))', gap: 10 }}>
      ${K('NDVI atual', fN(A.atual), 'estação seca (set–nov) ' + GS_YF, 'calc')}
      ${K('NDVI médio histórico', fN(A.hS), 'estação seca ' + GS_ANOS[0] + '–' + (GS_YF - 1), 'calc')}
      ${K('Anomalia do NDVI', A.atual != null && A.hS != null ? (A.atual - A.hS >= 0 ? '+' : '') + nf(A.atual - A.hS, 3) : 'Dado não disponível', A.hS ? pct((A.atual - A.hS) / A.hS * 100, 1) + ' frente ao histórico' : '', 'calc')}
      ${K('Tendência do NDVI', A.tend != null ? (A.tend >= 0 ? '+' : '') + nf(A.tend, 4) + '/ano' : 'Dado não disponível', 'estação seca ' + GS_ANOS[0] + '–' + GS_YF, 'calc')}
      ${K('NDVI na quadra chuvosa', fN(A.atualC), 'mar–mai ' + GS_YF + ' · histórico ' + fN(A.hC), 'calc')}
      ${K('Área vegetada', nf(A.veg, 0) + ' km²', 'NDVI ≥ 0,2 na quadra chuvosa ' + GS_YF + ' (' + nf(A.veg / A.area * 100, 0) + '%)', 'calc')}
      ${K('Área com estresse vegetativo', nf(A.estr, 0) + ' km²', 'NDVI < 0,2 na quadra chuvosa ' + GS_YF + ' (' + nf(A.estr / A.area * 100, 0) + '%)', 'calc')}
      ${K('Altitude média', A.alt != null ? nf(A.alt, 0) + ' m' : 'Dado não disponível', 'mín. ' + nf(A.altMin, 0) + ' m · máx. ' + nf(A.altMax, 0) + ' m', 'calc')}
      ${K('Declividade média', A.decl != null ? nf(A.decl, 1) + '%' : 'Dado não disponível', 'Copernicus DEM, SIRGAS 2000 / UTM 24S', 'calc')}
      ${K('Área em alta declividade', nf(A.altaDecl, 0) + ' km²', 'acima de 20% (' + nf(A.altaDecl / A.area * 100, 1) + '% da área)', 'calc')}
      ${K('Potencial de escoamento', A.esc != null ? nf(A.esc, 0) + '/100' : 'Dado não disponível', '60% declividade + 40% falta de cobertura vegetal', 'mod')}
      ${K('Vulnerabilidade hídrica e topográfica', A.vtop != null ? nf(A.vtop, 0) + '/100' : 'Dado não disponível', 'declividade, relevo forte e NDVI', 'mod')}
      ${K('Drenagem e acumulação de fluxo', 'MDE ~830 m', 'rede no visualizador acima e no módulo de drenagem; a 30 m exige processamento local (ETL --hidrologia)', 'calc')}</div>
    ${A.semDado.length > 0 && html`<div class="note" style=${{ margin: 0, color: 'var(--warn)' }}>Dado não disponível (sem pixel válido sem nuvem na estação seca ${GS_YF}): ${A.semDado.join(', ')}.</div>`}
    <div class="grid" style=${{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,320px),1fr))', gap: 14 }}>
      <div style=${{ minWidth: 0 }}><b style=${{ fontSize: 13 }}>Série temporal do NDVI · ${nome}</b><${GsSerie} S=${A.sS} C=${A.sC} />
        <div class="note" style=${{ margin: 0 }}>Média ponderada pela área. NDVI da quadra chuvosa × chuva da quadra (FUNCEME), ${GS_ANOS[0]}–${GS_YF}: ${tCorr.r == null ? 'dados insuficientes' : 'r = ' + nf(tCorr.r, 2) + ' (' + tCorr.met + ', n = ' + tCorr.n + ', p = ' + nf(tCorr.p, 3) + ') · ' + gsLeit(tCorr)}.</div></div>
      <div style=${{ minWidth: 0 }}><b style=${{ fontSize: 13 }}>Área por classe de declividade</b>
        <div style=${{ display: 'grid', gap: 6, marginTop: 8 }}>${GS_CLS_D.map((c, j) => html`<div key=${c} style=${{ display: 'grid', gridTemplateColumns: 'minmax(0,150px) minmax(0,1fr) 130px', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
          <span>${c}</span><div style=${{ height: 10, background: 'var(--panel2)', borderRadius: 2 }}><div style=${{ height: '100%', width: (A.cls[j] || 0) * 100 + '%', background: ['#C7E9C0', '#A1D99B', '#FDD49E', '#FC8D59', '#B30000'][j], borderRadius: 2 }}></div></div>
          <span class="num" style=${{ textAlign: 'right' }}>${nf((A.cls[j] || 0) * 100, 1)}% · ${nf((A.cls[j] || 0) * A.area, 0)} km²</span></div>`)}</div>
        <div class="note">Classes Embrapa (configuráveis no ETL). Inclinação por pixel calculada sobre o MDE reprojetado para UTM; a declividade média em % é a tangente da inclinação média em graus.</div></div></div>
    <div><b style=${{ fontSize: 13 }}>Cruzamentos analíticos · ${baseNome}</b>
      <div class="scroll-x"><table class="tbl" style=${{ fontSize: 12.5, minWidth: 640 }}><thead><tr><th>Cruzamento</th><th>Variáveis</th><th class="r">r (Spearman)</th><th class="r">n</th><th>Leitura</th></tr></thead><tbody>
        ${pares.map(p => html`<tr key=${p.t}><td><b>${p.t}</b></td><td style=${{ color: 'var(--muted)' }}>${p.d}</td><td class="r num">${p.c.r == null ? '—' : nf(p.c.r, 2)}</td><td class="r num">${p.c.n}</td><td>${gsLeit(p.c)}</td></tr>`)}</tbody></table></div>
      <div class="note">Correlação de postos entre municípios (p ${'<'} 0,05 = significativa). NDVI × VBP e NDVI × crédito rural ficam para quando o VBP e o crédito estiverem por município; hoje o crédito SICOR está agregado no estado.</div></div>
    <div><div class="row" style=${{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}><b style=${{ fontSize: 13 }}>Rastreabilidade por município</b>
      <select value=${mi == null ? '' : mi} onChange=${e => setMi(e.target.value === '' ? null : +e.target.value)} style=${{ maxWidth: '100%' }}><option value="">Escolha um município</option>${idx.slice().sort((a, b) => GEO.mun[a].n.localeCompare(GEO.mun[b].n)).map(i => html`<option key=${i} value=${i}>${GEO.mun[i].n}</option>`)}</select>
      <button class="btn" onClick=${csv}>Baixar resultados (.csv)</button>
      <button class="btn" onClick=${() => { const b = new Blob([GEOSAT_PY], { type: 'text/plain' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'geoespacial_etl.py.txt'; a.click(); }}>Baixar ETL (Python)</button></div>
      ${G && html`<div style=${{ display: 'grid', gap: 8, marginTop: 8 }}>
        <div class="grid" style=${{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,160px),1fr))', gap: 8, fontSize: 12.5 }}>
          <div><b>NDVI seca ${GS_YF}</b><br />${fN(G.atual)} (histórico ${fN(G.hS)}; anomalia ${G.anomP == null ? '—' : pct(G.anomP, 1)})</div>
          <div><b>NDVI quadra ${GS_YF}</b><br />${fN(G.atualC)} (histórico ${fN(G.hC)})</div>
          <div><b>Altitude</b><br />${G.alt == null ? 'Dado não disponível' : nf(G.alt, 0) + ' m (' + nf(G.altMin, 0) + '–' + nf(G.altMax, 0) + ' m)'}</div>
          <div><b>Declividade média</b><br />${G.decl == null ? 'Dado não disponível' : nf(G.decl, 1) + '% · alta declividade ' + nf(G.altaDecl, 1) + ' km²'}</div></div>
        <div class="scroll-x"><table class="tbl" style=${{ fontSize: 12, minWidth: 640 }}><thead><tr><th>Estação</th><th class="r">NDVI médio</th><th class="r">Pixels válidos</th><th>Cenas Sentinel-2 (data · nuvem da cena)</th></tr></thead><tbody>
          ${GEOSAT.seas.slice().reverse().map(s => { const j = GS_I(s), v = GEOSAT.n[mi][j], tl = (GEOSAT.t[mi][j] || '').split('|').filter(Boolean);
            return html`<tr key=${s}><td>${s.replace('-chuva', ' · quadra chuvosa').replace('-seca', ' · estação seca')}</td><td class="r num">${v == null ? 'Dado não disponível' : nf(v, 3)}</td><td class="r num">${GEOSAT.v[mi][j] == null ? '—' : nf(GEOSAT.v[mi][j] * 100, 0) + '%'}</td>
              <td style=${{ fontSize: 11.5 }}>${tl.length ? tl.map(t => { const sc = GEOSAT.sc[s][t]; return sc ? html`<div key=${t}><code>${sc[0]}</code> · ${sc[1].split('-').reverse().join('/')} · ${nf(sc[2], 1)}%</div>` : null; }) : 'nenhuma cena abaixo do limite de nuvens'}</td></tr>`; })}</tbody></table></div>
        <div class="note" style=${{ margin: 0 }}><b>Metadados.</b> Fonte: ESA Copernicus Sentinel-2 (satélites 2A, 2B e 2C, sensor MSI), produto L2A (reflectância de superfície), ${GEOSAT.meta.gee ? 'via Google Earth Engine (COPERNICUS/S2_SR_HARMONIZED e COPERNICUS/DEM/GLO30).' : 'via Microsoft Planetary Computer (STAC + COG).'} Resolução nativa 10 m; resolução efetiva da estatística zonal neste município ≈ ${nf(G.resN, 0)} m (leitura limitada a 1.024 pixels por lado). Resolução temporal: cena de menor nuvem por bloco MGRS em cada estação (limite de ${GEOSAT.meta.nuvem_chuva}% de nuvem na quadra chuvosa e ${GEOSAT.meta.nuvem_seca}% na estação seca). Máscara: SCL classes 4 e 5 (vegetação e solo); nuvem, sombra, cirro e água excluídos. Algoritmo: NDVI = (B08 − B04)/(B08 + B04), com correção do deslocamento de −1.000 nas cenas com baseline 04.00 ou posterior (desde 25/01/2022) e exclusão de pixels com B08 + B04 muito baixo (denominador próximo de zero). Quando a cena de menor nuvem cobre só uma faixa do município, a estatística foi refeita com cenas de até 20% de pixels sem dado. Relevo: Copernicus DEM GLO-30 (${G.resD ? 'resolução efetiva ≈ ' + nf(G.resD, 0) + ' m' : '—'}), reprojetado para SIRGAS 2000 / UTM 24S (EPSG:31984), inclinação por pixel (algoritmo slope do TiTiler/rio-tiler). Processamento: ${GEOSAT.meta.processado}, versão ${GEOSAT.meta.versao}. Limitações: sobreposição entre blocos MGRS vizinhos conta pixels duas vezes nas bordas; cenas de datas diferentes podem compor o mesmo município; o MDE é de superfície (inclui copa de árvores e edificações).</div></div>`}
    </div>
    <div class="note" style=${{ margin: 0 }}><b>Propriedades ATeG.</b> As propriedades exibidas na plataforma são exemplos demonstrativos e não têm polígono do CAR. O NDVI e a declividade por imóvel (mínimo, máximo, média, mediana, desvio-padrão, área por classe e série temporal) são calculados pelo ETL com <code>--car imovel.geojson</code>, na mesma cadeia, assim que os polígonos do CAR/SICAR forem carregados. Os mesmos itens STAC abrem no GeoLibre para conferência visual e análise de terreno (slope, aspect, hillshade, hidrologia).</div>
  </div>`;
}
function MetodoGeoSat() {
  return html`<div style=${{ display: 'grid', gap: 10, fontSize: 13.5, lineHeight: 1.5 }}>
    <p style=${{ margin: 0 }}>Os indicadores de NDVI e declividade deixaram de ser demonstrativos e passaram a <b>dado calculado a partir de fonte geoespacial real</b>. A cadeia é a mesma para município e para imóvel rural:</p>
    <div class="formula" style=${{ whiteSpace: 'normal' }}>geometria (malha IBGE ou CAR) → catálogo STAC (Planetary Computer) → Sentinel-2 L2A de menor nuvem por bloco MGRS e estação → B04 + B08 + SCL → máscara de nuvem e sombra → NDVI = (B08 − B04)/(B08 + B04) → recorte pelo polígono → estatística zonal → série temporal e anomalia</div>
    <div class="formula" style=${{ whiteSpace: 'normal' }}>geometria → Copernicus DEM GLO-30 → reprojeção para SIRGAS 2000 / UTM 24S → declividade → classes (0–3, 3–8, 8–20, 20–45, acima de 45%) → altitude mínima, média e máxima</div>
    <ul style=${{ margin: 0, paddingLeft: 18 }}>
      <li><b>Série:</b> quadra chuvosa (março a maio) e estação seca (setembro a novembro), ${GS_ANOS[0]} a ${GS_YF}. NDVI atual = estação seca ${GS_YF}; histórico = média ${GS_ANOS[0]}–${GS_YF - 1}; anomalia = observado − histórico e (observado − histórico)/histórico × 100; tendência = inclinação da reta por ano.</li>
      <li><b>Nuvens:</b> limite configurável (${GEOSAT.meta.nuvem_chuva}% na quadra chuvosa e ${GEOSAT.meta.nuvem_seca}% na estação seca nesta versão); pixels de nuvem, sombra e água são excluídos pela banda SCL. Sem pixel válido o resultado é "Dado não disponível".</li>
      <li><b>Uso no IVHE:</b> o componente V (cobertura vegetal) usa a média do NDVI da quadra chuvosa e da estação seca de ${GS_YF}; onde não há cena válida em ${GS_YF} (${GEO.mun.filter(m => m.ndviAno && m.ndviAno !== GS_YF).map(m => m.n + ' usa ' + m.ndviAno).join('; ') || 'nenhum município'}), usa o ano mais recente com dado. O componente R (relevo) usa a declividade média do MDE.</li>
      <li><b>Índices modelados:</b> potencial de escoamento (60% declividade/25%, 40% déficit de NDVI frente a 0,8) e vulnerabilidade hídrica e topográfica (50% declividade, 30% área acima de 20%, 20% déficit de NDVI), ambos de 0 a 100.</li>
      <li><b>Ainda não calculado:</b> direção e acumulação de fluxo, rede de drenagem, divisores e microbacias. Exigem processamento hidrológico do MDE inteiro (ETL com <code>--hidrologia</code>, pysheds, ou ferramentas de terreno do GeoLibre/WhiteboxTools).</li>
      <li><b>Arquitetura recomendada:</b> Sentinel-2 + Copernicus DEM + STAC + GeoLibre + PostGIS, com o CAR para recortar cada imóvel ATeG.</li></ul>
    <div class="note" style=${{ margin: 0 }}>Categorias de dado na plataforma: <b>real</b> (chuva FUNCEME, açudes COGERH, IBGE, SICOR), <b>calculado</b> (NDVI, declividade, altitude), <b>estimado</b> (água virtual 2014–2026), <b>modelado</b> (IVHE, impactos MIPRH, índices de escoamento) e <b>demonstrativo</b> (propriedades ATeG de exemplo, ETo e chuva normal do WebGIS).</div></div>`;
}
