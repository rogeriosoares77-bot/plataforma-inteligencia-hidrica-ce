// ===================== Área irrigada equivalente ao volume outorgado (COGERH) =====================
// A = V(hm³) × 1.000.000 / (q × Hd × D) · estimativa técnico-hídrica: não é área efetivamente irrigada.
const AIO_SIS = [['gotejamento', 'Gotejamento', 0.90], ['micro', 'Microaspersão', 0.85], ['pivo', 'Pivô central', 0.80], ['aspersao', 'Aspersão convencional', 0.75], ['sulco', 'Sulcos / inundação', 0.60]];
const AIO_BAC = (() => { const N = s => ATG_NORM(s).replace(/ /g, '_'); const al = { LITORANEA: 'Litoral' }; return OUTG.cat.bacia.map(b => al[b] || BAC_N.find(x => N(x) === b) || b); })();
const f2 = v => v == null || !isFinite(v) ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function AreaIrrigavelOutorga({ mn }) {
  const C = OUTG.cols, cat = OUTG.cat, N = OUTG.n;
  const [esc, setEsc] = useState('ce'), [mun, setMun] = useState(mn || 'Limoeiro do Norte'), [bac, setBac] = useState('Baixo Jaguaribe');
  const [uso, setUso] = useState('IRRIGACAO'), [man, setMan] = useState('todos'), [ano, setAno] = useState('hoje');
  const [vMin, setVMin] = useState(''), [vMax, setVMax] = useState(''), [qMin, setQMin] = useState(''), [qMax, setQMax] = useState('');
  const [q, setQ] = useState(3.5), [hd, setHd] = useState(16), [dias, setDias] = useState(365), [dedup, setDedup] = useState(false);
  const [cult, setCult] = useState('Banana'), [sis, setSis] = useState('gotejamento'), [pePct, setPePct] = useState(60), [ciclos, setCiclos] = useState(2), [verMod, setVerMod] = useState(false);
  const iM = GEO.mun.findIndex(m => m.n === mun);
  const ativa = k => { if (cat.sit[C.s[k]] === 'ISENTO DE OUTORGA') return false; if (ano === 'hoje') return !(C.f[k] >= 0 && C.f[k] < OUTG_HOJE);
    const a0 = (+ano - 2000) * 12, a1 = a0 + 11; return (C.i[k] < 0 || C.i[k] <= a1) && (C.f[k] < 0 || C.f[k] >= a0); };
  const { sel, dups } = useMemo(() => { const r = [], vis = new Map(); let d = 0;
    for (let k = 0; k < N; k++) {
      if (uso !== 'todos' && cat.uso[C.u[k]] !== uso) continue; if (uso === 'todos' && cat.uso[C.u[k]] === 'LANCAMENTO_DE_EFLUENTES') continue;
      if (man !== 'todos' && cat.tipo[C.t[k]] !== man) continue; if (!ativa(k)) continue;
      if (esc === 'bac' && AIO_BAC[C.b[k]] !== bac) continue; if (esc === 'mun' && C.m[k] !== iM) continue;
      const qls = C.q[k] / 100; if (vMin !== '' && C.v[k] < +vMin) continue; if (vMax !== '' && C.v[k] > +vMax) continue; if (qMin !== '' && qls < +qMin) continue; if (qMax !== '' && qls > +qMax) continue;
      const key = C.x[k] + '|' + C.y[k] + '|' + C.u[k] + '|' + C.v[k] + '|' + C.q[k]; if (vis.has(key)) { d++; if (dedup) continue; } else vis.set(key, k);
      r.push(k); }
    return { sel: r, dups: d }; }, [esc, mun, bac, uso, man, ano, vMin, vMax, qMin, qMax, dedup]);
  const Vm3 = sel.reduce((s, k) => s + C.v[k], 0), Vhm3 = Vm3 / 1e6, Hano = hd * dias, Qmed = Vm3 / Math.max(Hano, 1e-9), A = Qmed / q;
  const A365 = Vm3 / (q * hd * 365), A360 = Vm3 / (q * hd * 360);
  const QoutM3h = sel.reduce((s, k) => s + C.q[k] / 100, 0) * 3.6, Aq = QoutM3h / q;
  // modelo ajustado por cultura
  const [, kc, ciclo, , ] = cpar(cult), Ea = (AIO_SIS.find(s => s[0] === sis) || AIO_SIS[0])[2];
  const m0 = esc === 'mun' ? GEO.mun[iM] : null, Pn = (m0 && m0.pnorm) || d3.mean(GEO.mun, m => m.pnorm || 800);
  const perene = ciclo === 'P', ETo = perene ? ET0A : ET0SECA * ciclo, ETc = kc * ETo * (perene ? 1 : ciclos);
  const Pe = perene ? Math.min(Pn * pePct / 100, ETc) : 0, Nliq = Math.max(0, ETc - Pe), Vliq = Nliq * 10, Vbr = Vliq / Ea;
  const Aaj = Vbr > 0 ? Vm3 / Vbr : null, qEq = Vbr / Math.max(Hano, 1e-9);
  // consistência
  const qMed = sel.length ? d3.median(sel, k => C.v[k] / Math.max(C.q[k] / 100 * 3.6, 1e-9)) : null; // horas/ano implícitas (V/Q)
  const chk = [
    ['Volume em m³/ano na base, convertido para hm³ (÷ 1.000.000)', true, `mediana por outorga ${f2(d3.median(sel, k => C.v[k]) || 0)} m³/ano · soma ${f2(Vhm3)} hm³/ano`],
    ['Vazão da base em L/s, convertida para m³/h (× 3,6)', true, `soma ${f2(QoutM3h)} m³/h outorgados`],
    ['Período de operação', dias === 365 || dias === 360, `${dias} dias/ano${dias === 365 || dias === 360 ? '' : ' (fora de 360 ou 365: confira o cenário)'}`],
    ['Horas por dia entre 1 e 24', hd > 0 && hd <= 24, `${f2(hd)} h/dia`],
    ['Vazão de referência por hectare positiva', q > 0, `${f2(q)} m³/h/ha`],
    ['Outorgas duplicadas (mesmo ponto, uso, volume e vazão)', dups === 0 || dedup, `${dups} registros repetidos${dedup ? ' removidos da soma' : ' incluídos na soma'}`],
    ['Volume corresponde ao período', true, ano === 'hoje' ? 'outorgas vigentes hoje, com volume anual' : `outorgas vigentes em algum mês de ${ano}, com volume anual`],
    ['Soma conferida', Math.abs(Vm3 - sel.reduce((s, k) => s + C.v[k], 0)) < 1, `${nf(sel.length)} outorgas somadas · horas implícitas (V ÷ vazão) na mediana: ${f2(qMed)} h/ano`]];
  // por bacia e município (mesmos filtros, sem o recorte territorial)
  const porMun = useMemo(() => { const a = GEO.mun.map(() => ({ n: 0, v: 0, q: 0 })); for (let k = 0; k < N; k++) {
      if (uso !== 'todos' && cat.uso[C.u[k]] !== uso) continue; if (uso === 'todos' && cat.uso[C.u[k]] === 'LANCAMENTO_DE_EFLUENTES') continue; if (man !== 'todos' && cat.tipo[C.t[k]] !== man) continue; if (!ativa(k)) continue;
      const qls = C.q[k] / 100; if (vMin !== '' && C.v[k] < +vMin) continue; if (vMax !== '' && C.v[k] > +vMax) continue; if (qMin !== '' && qls < +qMin) continue; if (qMax !== '' && qls > +qMax) continue;
      const m = C.m[k]; if (m < 0) continue; a[m].n++; a[m].v += C.v[k]; a[m].q += qls * 3.6; } return a; }, [uso, man, ano, vMin, vMax, qMin, qMax]);
  const areaDe = v => v / (q * hd * dias);
  const munRows = GEO.mun.map((m, i) => ({ m, b: BAC_OF(m.r), ...porMun[i], A: areaDe(porMun[i].v) })).filter(r => r.n > 0).sort((a, b) => b.A - a.A);
  const bacRows = BAC_N.map(b => { const rs = munRows.filter(r => r.b === b); return { b, n: sum(rs.map(r => r.n)), v: sum(rs.map(r => r.v)), q: sum(rs.map(r => r.q)) }; }).filter(r => r.n).map(r => ({ ...r, A: areaDe(r.v) })).sort((a, b) => b.A - a.A);
  const amax = d3.quantile(munRows.map(r => r.A).sort(d3.ascending), 0.97) || 1, cs = d3.scaleSequentialSqrt(t => d3.interpolateYlGn(0.12 + 0.88 * t)).domain([0, amax]);
  const rot = esc === 'ce' ? 'Ceará' : esc === 'bac' ? 'Bacia ' + bac : mun;
  const Inp = (l, v, s, st, u, w = 90) => html`<label class="f">${l}<span class="row" style=${{ gap: 6 }}><input type="number" value=${v} step=${st} min="0" onInput=${e => s(e.target.value === '' ? '' : +e.target.value)} style=${{ width: w }} /><small style=${{ color: 'var(--muted)' }}>${u}</small></span></label>`;
  const passo = (n, t, f, r) => html`<tr><td class="mono" style=${{ color: 'var(--water)', width: 26 }}>${n}</td><td>${t}</td><td class="mono" style=${{ fontSize: 12 }}>${f}</td><td class="r num"><b>${r}</b></td></tr>`;
  const Sel = (l, v, s, ops, w) => html`<label class="f" style=${{ minWidth: w || 0 }}>${l}<select value=${v} onChange=${e => s(e.target.value)}>${ops.map(([k, t]) => html`<option key=${k} value=${k}>${t}</option>`)}</select></label>`;
  const culturas = Object.keys(CPAR).filter(c => LROWS.some(x => x.c === c && x.irr)).sort((a, b) => a.localeCompare(b, 'pt'));
  return html`<div class="card"><div class="ch"><div><h2>Área irrigada equivalente ao volume outorgado</h2><div class="sub">Área potencialmente irrigável equivalente: quantos hectares o volume anual outorgado pela COGERH atenderia, com a vazão de referência por hectare e o tempo de operação escolhidos · não é área efetivamente irrigada</div></div><span class="src">COGERH · modelo</span></div>
    <div class="pfbar" style=${{ marginTop: 4 }}><b>Recorte</b><div class="seg">${[['ce', 'Ceará'], ['bac', 'Bacia'], ['mun', 'Município']].map(([k, l]) => html`<button key=${k} aria-pressed=${esc === k} onClick=${() => setEsc(k)}>${l}</button>`)}</div>
      ${esc === 'bac' && html`<select value=${bac} onChange=${e => setBac(e.target.value)} aria-label="Bacia">${PF_BACS.map(b => html`<option key=${b}>${b}</option>`)}</select>`}
      ${esc === 'mun' && html`<select value=${mun} onChange=${e => setMun(e.target.value)} aria-label="Município">${PF_MUNS.map(n => html`<option key=${n}>${n}</option>`)}</select>`}</div>
    <div class="row" style=${{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 10 }}>
      ${Sel('Finalidade de uso', uso, setUso, [['todos', 'Todos os usos consuntivos'], ...Object.entries(OUTG_USO).filter(([k]) => k !== 'LANCAMENTO_DE_EFLUENTES').map(([k, v]) => [k, v[0]])], 180)}
      ${Sel('Manancial', man, setMan, [['todos', 'Todos'], ...Object.entries(OUTG_TIPO)])}
      ${Sel('Ano', ano, setAno, [['hoje', 'Vigentes hoje'], ...d3.range(2026, 2019, -1).map(a => [String(a), 'Vigentes em ' + a])])}
      ${Inp('Volume mín.', vMin, setVMin, 1000, 'm³/ano', 100)}${Inp('Volume máx.', vMax, setVMax, 1000, 'm³/ano', 100)}${Inp('Vazão mín.', qMin, setQMin, 0.5, 'L/s', 70)}${Inp('Vazão máx.', qMax, setQMax, 0.5, 'L/s', 70)}</div>
    <div class="row" style=${{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 8 }}>
      ${Inp('Vazão de referência (q)', q, v => setQ(v === '' ? 0 : v), 0.1, 'm³/h/ha')}${Inp('Operação (Hd)', hd, v => setHd(v === '' ? 0 : v), 1, 'h/dia', 70)}
      <label class="f">Dias por ano (D)<span class="row" style=${{ gap: 6 }}><span class="seg">${[365, 360].map(d => html`<button key=${d} aria-pressed=${dias === d} onClick=${() => setDias(d)}>${d}</button>`)}</span><input type="number" value=${dias} min="1" max="366" onInput=${e => setDias(+e.target.value || 0)} style=${{ width: 70 }} aria-label="Dias por ano" /></span></label>
      <label class="chk" style=${{ fontSize: 12.5 }}><input type="checkbox" checked=${dedup} onChange=${e => setDedup(e.target.checked)} /> Remover outorgas duplicadas (${dups})</label>
      <button class="btn" onClick=${() => { setQ(3.5); setHd(16); setDias(365); }}>Cenário-base (3,5 · 16 h · 365 d)</button></div>
    <div class="kpis" style=${{ marginTop: 12 }}>
      <${Kpi} l=${'Volume outorgado · ' + rot} v=${f2(Vhm3)} u=" hm³/ano" s=${f2(Vm3) + ' m³/ano · ' + nf(sel.length) + ' outorgas'} />
      <${Kpi} l="Vazão equivalente" v=${f2(Qmed)} u=" m³/h" s=${'em ' + f2(Hano) + ' h/ano (' + hd + ' h × ' + dias + ' dias)'} />
      <${Kpi} l="Área irrigada equivalente ao volume outorgado" v=${f2(A)} u=" ha" s=${'com q = ' + f2(q) + ' m³/h/ha'} />
      <${Kpi} l="Cenários 365 × 360 dias" v=${f2(A365)} u=" ha" s=${'360 dias: ' + f2(A360) + ' ha (+' + f2(A360 - A365) + ' ha)'} /></div>
    <div class="grid" style=${{ marginTop: 12 }}>
      <div class="c6" style=${{ minWidth: 0 }}><h3 style=${{ fontSize: 13.5, margin: '0 0 6px' }}>Memória de cálculo</h3>
        <div class="scroll-x"><table class="tbl tbx-skip"><tbody>
          ${passo(1, 'Conversão do volume', 'V(m³) = V(hm³) × 1.000.000', f2(Vhm3) + ' × 1.000.000 = ' + f2(Vm3) + ' m³/ano')}
          ${passo(2, 'Tempo anual de operação', 'H(ano) = Hd × D', f2(hd) + ' × ' + dias + ' = ' + f2(Hano) + ' h/ano')}
          ${passo(3, 'Vazão média equivalente', 'Q = V(m³) ÷ H(ano)', f2(Vm3) + ' ÷ ' + f2(Hano) + ' = ' + f2(Qmed) + ' m³/h')}
          ${passo(4, 'Área irrigada equivalente', 'A = Q ÷ q', f2(Qmed) + ' ÷ ' + f2(q) + ' = ' + f2(A) + ' ha')}
          ${passo(5, 'Fórmula consolidada', 'A = V(hm³) × 10⁶ ÷ (q × Hd × D)', f2(Vhm3) + ' × 10⁶ ÷ (' + f2(q) + ' × ' + f2(hd) + ' × ' + dias + ') = ' + f2(A) + ' ha')}
        </tbody></table></div>
        <div class="formula" style=${{ marginTop: 8 }}>Volume outorgado ${f2(Vhm3)} hm³/ano → vazão equivalente ${f2(Qmed)} m³/h → área irrigada equivalente ${f2(A)} ha</div>
        <div class="note">Comparação: a soma das vazões outorgadas (${f2(QoutM3h)} m³/h) dividida por q daria ${f2(Aq)} ha, pois cada outorga define a vazão máxima de captação e não a média anual.</div></div>
      <div class="c6" style=${{ minWidth: 0 }}><h3 style=${{ fontSize: 13.5, margin: '0 0 6px' }}>Controle de consistência</h3>
        <ul style=${{ listStyle: 'none', padding: 0, margin: 0, fontSize: 12.5, lineHeight: 1.55 }}>${chk.map(([t, ok, d]) => html`<li key=${t} style=${{ marginBottom: 4 }}><span style=${{ color: ok ? 'var(--ok)' : 'var(--high)', fontWeight: 700, marginRight: 6 }}>${ok ? '✓' : '!'}</span>${t}<div style=${{ color: 'var(--muted)', fontSize: 11.5, marginLeft: 18 }}>${d}</div></li>`)}</ul></div></div>
    <div class="iblock" style=${{ marginTop: 12, borderLeftColor: 'var(--warn)' }}><b>Como interpretar.</b> O resultado é a área irrigada equivalente ao volume outorgado (área potencialmente irrigável), sob a premissa de ${f2(q)} m³/h/ha durante ${f2(hd)} h/dia por ${dias} dias. Não é a área efetivamente irrigada: o volume outorgado não é necessariamente captado nem usado, e a área cultivada depende da cultura, do sistema e da chuva. Compare com a área irrigada da LSPA na aba Produção.</div>
    <div style=${{ marginTop: 12 }}><button class="btn" aria-expanded=${verMod} onClick=${() => setVerMod(!verMod)}>${verMod ? 'Ocultar' : 'Mostrar'} área tecnicamente ajustada por cultura</button></div>
    ${verMod && html`<div style=${{ marginTop: 10 }}>
      <div class="row" style=${{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        ${Sel('Cultura', cult, setCult, culturas.map(c => [c, c]), 170)}${Sel('Sistema de irrigação', sis, setSis, AIO_SIS.map(([k, l, e]) => [k, l + ' (Ea ' + nf(e * 100, 0) + '%)']), 200)}
        ${perene ? Inp('Chuva efetiva', pePct, v => setPePct(v === '' ? 0 : v), 5, '% da normal') : Inp('Ciclos por ano', ciclos, v => setCiclos(v === '' ? 1 : v), 1, 'ciclos', 60)}</div>
      <div class="scroll-x" style=${{ marginTop: 8 }}><table class="tbl tbx-skip"><tbody>
        ${passo('a', 'Evapotranspiração de referência (ETo)', perene ? 'ETo anual (FAO-56, média do CE)' : 'ETo da estiagem × duração do ciclo', f2(ETo) + ' mm' + (perene ? '/ano' : '/ciclo'))}
        ${passo('b', 'Evapotranspiração da cultura (ETc)', 'ETc = Kc × ETo' + (perene ? '' : ' × ciclos'), f2(kc) + ' × ' + f2(ETo) + (perene ? '' : ' × ' + ciclos) + ' = ' + f2(ETc) + ' mm/ano')}
        ${passo('c', 'Precipitação efetiva', perene ? 'Pe = ' + pePct + '% da chuva normal (até a ETc)' : 'safra na estiagem: Pe = 0', f2(Pe) + ' mm/ano')}
        ${passo('d', 'Necessidade hídrica líquida', 'NH = ETc − Pe', f2(Nliq) + ' mm = ' + f2(Vliq) + ' m³/ha/ano')}
        ${passo('e', 'Volume bruto', 'V(bruto) = V(líquido) ÷ Ea', f2(Vliq) + ' ÷ ' + f2(Ea) + ' = ' + f2(Vbr) + ' m³/ha/ano')}
        ${passo('f', 'Área tecnicamente ajustada', 'A = V(outorgado) ÷ V(bruto)', f2(Vm3) + ' ÷ ' + f2(Vbr) + ' = ' + f2(Aaj) + ' ha')}
      </tbody></table></div>
      <div class="note">Vazão por hectare implícita nessa cultura e sistema: ${f2(qEq)} m³/h/ha em ${f2(Hano)} h/ano (premissa simplificada: ${f2(q)}). Kc e ciclo da tabela de coeficientes da plataforma (FAO-56); ETo de ${esc === 'mun' ? 'Ceará (média estadual)' : 'Ceará (média estadual)'} e chuva normal ${m0 ? 'do município' : 'média dos municípios'} (${f2(Pn)} mm). Solo, disponibilidade hídrica e volume efetivamente captado ainda não entram no cálculo.</div></div>`}
    <div class="grid" style=${{ marginTop: 14 }}>
      <div class="c6" style=${{ minWidth: 0 }}><h3 style=${{ fontSize: 13.5, margin: '0 0 6px' }}>Área irrigada equivalente por município</h3>
        <${GeoMap} height=${360} fill=${m => { const r = porMun[GEO.mun.indexOf(m)]; return r && r.v > 0 ? cs(areaDe(r.v)) : '#E9ECEA'; }} picked=${esc === 'mun' ? MUNI[mun] : null} onPick=${m => { if (m) { setEsc('mun'); setMun(m.n); } }}
          tipFn=${m => { const r = porMun[GEO.mun.indexOf(m)]; return `<b>${m.n}</b><br>${r && r.n ? `${nf(r.n)} outorgas · ${f2(r.v / 1e6)} hm³/ano<br>Área equivalente: ${f2(areaDe(r.v))} ha` : 'sem outorgas no filtro'}`; }} />
        <div style=${{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', fontSize: 12, marginTop: 6 }}>${[0, 0.25, 0.5, 0.75, 1].map(t => html`<span key=${t} style=${{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><i style=${{ width: 16, height: 12, borderRadius: 3, background: cs(t * amax), display: 'inline-block', border: '1px solid rgba(0,0,0,.12)' }}></i>${t === 1 ? '≥ ' : ''}${nf(t * amax)} ha</span>`)}<span style=${{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><i style=${{ width: 16, height: 12, borderRadius: 3, background: '#E9ECEA', display: 'inline-block' }}></i>sem outorga</span></div></div>
      <div class="c6" style=${{ minWidth: 0 }}><h3 style=${{ fontSize: 13.5, margin: '0 0 6px' }}>Por bacia hidrográfica</h3>
        <div class="scroll-x"><table class="tbl"><thead><tr><th>Bacia</th><th class="r">Outorgas</th><th class="r">Volume (hm³/ano)</th><th class="r">Vazão equivalente (m³/h)</th><th class="r">Área equivalente (ha)</th></tr></thead>
          <tbody>${bacRows.map(r => html`<tr key=${r.b} style=${{ cursor: 'pointer' }} onClick=${() => { setEsc('bac'); setBac(r.b); }}><td>${r.b}</td><td class="r num">${nf(r.n)}</td><td class="r num">${f2(r.v / 1e6)}</td><td class="r num">${f2(r.v / Hano)}</td><td class="r num">${f2(r.A)}</td></tr>`)}
          <tr style=${{ fontWeight: 700 }}><td>Ceará</td><td class="r num">${nf(sum(bacRows.map(r => r.n)))}</td><td class="r num">${f2(sum(bacRows.map(r => r.v)) / 1e6)}</td><td class="r num">${f2(sum(bacRows.map(r => r.v)) / Hano)}</td><td class="r num">${f2(sum(bacRows.map(r => r.A)))}</td></tr></tbody></table></div></div></div>
    <h3 style=${{ fontSize: 13.5, margin: '14px 0 6px' }}>Por município</h3>
    <div class="scroll-x" style=${{ maxHeight: 380, overflow: 'auto' }}><table class="tbl"><thead><tr><th>Município</th><th>Bacia</th><th class="r">Outorgas</th><th class="r">Volume (hm³/ano)</th><th class="r">Vazão outorgada (m³/h)</th><th class="r">Vazão equivalente (m³/h)</th><th class="r">Área equivalente (ha)</th></tr></thead>
      <tbody>${munRows.map(r => html`<tr key=${r.m.n} style=${{ cursor: 'pointer', fontWeight: esc === 'mun' && r.m.n === mun ? 700 : 400 }} onClick=${() => { setEsc('mun'); setMun(r.m.n); }}><td>${r.m.n}</td><td>${r.b}</td><td class="r num">${nf(r.n)}</td><td class="r num">${f2(r.v / 1e6)}</td><td class="r num">${f2(r.q)}</td><td class="r num">${f2(r.v / Hano)}</td><td class="r num">${f2(r.A)}</td></tr>`)}</tbody></table></div>
    <div class="note">Fonte: ${OUTG.fonte}. Filtros de sub-bacia, usuário/outorgado, cultura e sistema de irrigação não estão no arquivo público de outorgas; cultura e sistema entram como parâmetros da área tecnicamente ajustada. Diferença entre os conceitos: volume outorgado (autorizado) ≥ volume efetivamente utilizado; área irrigável potencial (este indicador) ≠ área efetivamente irrigada (LSPA/IBGE, Censo Agropecuário).</div></div>`;
}
