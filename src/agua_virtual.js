/* ===== ÁGUA VIRTUAL ENTRE REGIÕES HIDROGRÁFICAS, 2013 A 2026 (estimativa anual por RAS) ===== */
const VW = __VW__;
const VW_PRELIM = 2026;
const vwInter = M => sum(M.map((r, i) => sum(r) - r[i]));
function AguaVirtualSerie({ downloads }) {
  const N = VW.rh.length, [y, setY] = useState(VW.anos[VW.anos.length - 1]), [intra, setIntra] = useState(true), [sel, setSel] = useState(null), [msg, setMsg] = useState('');
  const [show, hide] = useTip();
  const t = VW.anos.indexOf(y), M = VW.M[t], M0 = VW.M[0], nome = n => n === 'Metropolitanas' ? 'Metropolitana' : n;
  const tot = sum(M.map(sum)), inter = vwInter(M), inter0 = vwInter(M0);
  const reg = VW.rh.map((n, i) => { const out = sum(M[i]) - M[i][i], inn = sum(M.map(r => r[i])) - M[i][i], out0 = sum(M0[i]) - M0[i][i], inn0 = sum(M0.map(r => r[i])) - M0[i][i];
    return { i, n: nome(n), out, inn, saldo: inn - out, out0, inn0, vOut: out0 ? (out / out0 - 1) * 100 : null, g: VW.g[t][i], ia: VW.ia[t][i] }; });
  const maxV = d3.max(M.flatMap((r, i) => r.filter((v, j) => intra || i !== j))) || 1, c = d3.scaleSqrt().domain([0, maxV]).range([0, 1]).clamp(true);
  const bg = (v, dim) => v <= 0 ? 'transparent' : `color-mix(in srgb, var(--water) ${Math.round((0.08 + 0.8 * c(v)) * (dim ? 30 : 100))}%, transparent)`;
  const fg = v => c(v) > 0.6 ? 'var(--bg)' : 'var(--fg)';
  const top = M.flatMap((r, i) => r.map((v, j) => ({ i, j, v }))).filter(x => x.i !== x.j).sort((a, b) => b.v - a.v).slice(0, 6);
  const exp = reg.slice().sort((a, b) => a.saldo - b.saldo)[0], imp = reg.slice().sort((a, b) => b.saldo - a.saldo)[0];
  const serie = VW.anos.map((a, k) => ({ a, inter: vwInter(VW.M[k]), tot: sum(VW.M[k].map(sum)) }));
  const W = 640, H = 170, m = { l: 36, r: 10, t: 10, b: 22 }, x = d3.scaleBand().domain(VW.anos).range([m.l, W - m.r]).padding(0.25), yS = d3.scaleLinear().domain([0, d3.max(serie, s => s.inter) * 1.15]).nice().range([H - m.b, m.t]);
  const fmtP = v => v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + nf(Math.abs(v), 1) + '%';
  const csv = async () => { const L = ['ano;origem;destino;hm3;tipo'];
    VW.anos.forEach((a, k) => VW.M[k].forEach((r, i) => r.forEach((v, j) => L.push([a, nome(VW.rh[i]), nome(VW.rh[j]), v.toFixed(4).replace('.', ','), (i === j ? 'interno' : 'entre RH') + (a === 2013 ? ' (MIPRH-CE)' : a === VW_PRELIM ? ' (preliminar)' : ' (estimado)')].join(';')))));
    if (!downloads) { setMsg('Download indisponível nesta visualização.'); return; }
    try { await downloads.save({ filename: 'agua-virtual-rh-ceara-2013-' + VW_PRELIM + '.csv', data: '﻿' + L.join('\n') }); setMsg('CSV salvo.'); } catch (e) { setMsg(e.code === 'declined' ? 'Download cancelado.' : 'Não foi possível salvar.'); } };
  return html`<div class="card"><div class="ch"><div><h2>Fluxo de água virtual (hm³) entre as regiões hidrográficas do Ceará, 2013 a ${VW_PRELIM}</h2>
      <div class="sub">2013: matriz da MIPRH-CE (Tabela 17). 2014 a 2025: estimativa anual. ${VW_PRELIM}: preliminar. Linhas = origem (saídas) · colunas = destino (entradas)</div></div><span class="src">estimativa</span></div>
    <div class="row" style=${{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 10 }}>
      <label class="f">Ano<select value=${y} onChange=${e => setY(+e.target.value)}>${VW.anos.map(a => html`<option key=${a} value=${a}>${a}${a === 2013 ? ' (base MIPRH-CE)' : a === VW_PRELIM ? ' (preliminar)' : ''}</option>`)}</select></label>
      <label style=${{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked=${intra} onChange=${e => setIntra(e.target.checked)} /> Incluir fluxos internos de cada região (diagonal) nos totais</label>
      <button class="btn" onClick=${csv}>Baixar série completa (CSV)</button>${msg && html`<span class="note" style=${{ margin: 0 }}>${msg}</span>`}</div>
    <div class="kpis" style=${{ marginBottom: 12 }}>
      <div class="kpi"><div class="l">Fluxo entre regiões · ${y}</div><div class="v">${nf(inter, 1)} hm³</div><div class="s">${fmtP((inter / inter0 - 1) * 100)} em relação a 2013 (${nf(inter0, 1)} hm³)</div></div>
      <div class="kpi"><div class="l">Fluxo total, com internos</div><div class="v">${nf(tot, 1)} hm³</div><div class="s">2013: ${nf(sum(M0.map(sum)), 1)} hm³</div></div>
      <div class="kpi"><div class="l">Maior exportadora líquida</div><div class="v" style=${{ fontSize: 20 }}>${exp.n}</div><div class="s">saldo −${nf(Math.abs(exp.saldo), 1)} hm³ (entradas − saídas)</div></div>
      <div class="kpi"><div class="l">Maior importadora líquida</div><div class="v" style=${{ fontSize: 20 }}>${imp.n}</div><div class="s">saldo +${nf(imp.saldo, 1)} hm³</div></div></div>
    <div class="grid"><div class="c6" style=${{ minWidth: 0 }}><b style=${{ fontSize: 13 }}>Água virtual que circula entre as regiões, por ano (hm³)</b>
      <svg viewBox=${`0 0 ${W} ${H}`} style=${{ width: '100%', height: 'auto' }} role="img" aria-label="Fluxo de água virtual entre regiões por ano">
        ${yS.ticks(4).map(v => html`<g key=${v}><line x1=${m.l} x2=${W - m.r} y1=${yS(v)} y2=${yS(v)} stroke="var(--line)" /><text x=${m.l - 5} y=${yS(v) + 3} font-size="9.5" text-anchor="end" fill="var(--muted)">${nf(v, 0)}</text></g>`)}
        ${serie.map(s => html`<g key=${s.a} style=${{ cursor: 'pointer' }} onClick=${() => setY(s.a)}><rect x=${x(s.a)} y=${yS(s.inter)} width=${x.bandwidth()} height=${yS(0) - yS(s.inter)} fill="var(--water)" fill-opacity=${s.a === y ? 1 : s.a === VW_PRELIM ? 0.35 : 0.6} stroke=${s.a === VW_PRELIM ? 'var(--water)' : 'none'} stroke-dasharray="3 2"><title>${s.a}: ${nf(s.inter, 1)} hm³ entre regiões (${nf(s.tot, 1)} hm³ com internos)</title></rect>
          <text x=${x(s.a) + x.bandwidth() / 2} y=${H - 7} font-size="9.5" text-anchor="middle" fill=${s.a === y ? 'var(--fg)' : 'var(--muted)'} font-weight=${s.a === y ? 700 : 400}>${String(s.a).slice(2)}</text></g>`)}</svg>
      <div class="note" style=${{ marginTop: 0 }}>Clique numa barra para ver o ano. A barra tracejada (${VW_PRELIM}) é preliminar.</div></div>
      <div class="c6" style=${{ minWidth: 0 }}><b style=${{ fontSize: 13 }}>Maiores fluxos entre regiões · ${y}</b>
        <ol style=${{ margin: '6px 0 0', paddingLeft: 0, listStyle: 'none', display: 'grid', gap: 6 }}>${top.map((f, k) => html`<li key=${k} style=${{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 120px 64px', gap: 8, alignItems: 'center', fontSize: 13 }}>
          <span style=${{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>${nome(VW.rh[f.i])} → ${nome(VW.rh[f.j])}</span>
          <span style=${{ height: 8, background: 'var(--line)', borderRadius: 4, overflow: 'hidden' }}><span style=${{ display: 'block', height: '100%', width: f.v / top[0].v * 100 + '%', background: 'var(--water)' }}></span></span>
          <b style=${{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>${nf(f.v, 2)}</b></li>`)}</ol></div></div>
    <div class="scroll-x" style=${{ marginTop: 12 }}><table class="mtx" aria-label=${'Matriz origem-destino de água virtual entre regiões hidrográficas, ' + y}>
      <thead><tr><th class="corner">Regiões · ${y}</th>${VW.rh.map((n, j) => html`<th key=${j} scope="col" class=${sel === j ? 'on' : ''} onClick=${() => setSel(sel === j ? null : j)}><span>${nome(n)}</span></th>`)}<th scope="col" class="tot"><span>Total</span></th></tr></thead>
      <tbody>${M.map((row, i) => html`<tr key=${i}><th scope="row" class=${sel === i ? 'on' : ''} onClick=${() => setSel(sel === i ? null : i)}>${nome(VW.rh[i])}</th>
        ${row.map((v, j) => { const dim = sel != null && sel !== i && sel !== j, hid = !intra && i === j; return html`<td key=${j} class=${'num' + (i === j ? ' diag' : '')} style=${{ background: hid ? 'transparent' : bg(v, dim), color: hid ? 'var(--muted)' : fg(v), opacity: dim ? 0.45 : 1 }}
          onMouseMove=${e => show(e, `<b>${nome(VW.rh[i])} → ${nome(VW.rh[j])}</b>${nf(v, 2)} hm³ em ${y}${i === j ? ' (fluxo interno)' : ''}<br>2013: ${nf(M0[i][j], 2)} hm³ (${fmtP(M0[i][j] ? (v / M0[i][j] - 1) * 100 : null)})`)} onMouseLeave=${hide}>${hid ? '—' : nf(v, 2)}</td>`; })}
        <td class="num tot">${nf(intra ? sum(row) : sum(row) - row[i], 2)}</td></tr>`)}</tbody>
      <tfoot><tr><th scope="row">Total</th>${VW.rh.map((n, j) => html`<td key=${j} class="num tot">${nf(sum(M.map(r => r[j])) - (intra ? 0 : M[j][j]), 2)}</td>`)}<td class="num tot">${nf(intra ? tot : inter, 2)}</td></tr></tfoot></table></div>
    <b style=${{ fontSize: 13, display: 'block', marginTop: 12 }}>Balanço de água virtual entre regiões · ${y}</b>
    <div class="scroll-x"><table class="tbl" style=${{ fontSize: 12.5, minWidth: 640 }}><thead><tr><th>Região hidrográfica</th><th class="r">Saídas para outras RH</th><th class="r">Entradas de outras RH</th><th class="r">Saldo (entradas − saídas)</th><th class="r">Saídas × 2013</th><th class="r">Índice da produção de origem</th></tr></thead>
      <tbody>${reg.slice().sort((a, b) => b.out - a.out).map(r => html`<tr key=${r.n} style=${{ cursor: 'pointer', fontWeight: sel === r.i ? 700 : 400 }} onClick=${() => setSel(sel === r.i ? null : r.i)}><td>${r.n}</td><td class="r num">${nf(r.out, 2)}</td><td class="r num">${nf(r.inn, 2)}</td>
        <td class="r num" style=${{ color: r.saldo < 0 ? 'var(--high)' : 'var(--ok)' }}>${(r.saldo > 0 ? '+' : r.saldo < 0 ? '−' : '') + nf(Math.abs(r.saldo), 2)}</td><td class="r num">${fmtP(r.vOut)}</td><td class="r num">${nf(r.g * 100, 0)}</td></tr>`)}</tbody></table></div>
    <div class="note">Estimativa da plataforma a partir da matriz de 2013 (MIPRH-CE), da produção agropecuária anual do IBGE (PAM, PPM) e do PIB (IBGE). Saldo negativo = exportadora líquida de água virtual. Índice da produção de origem: 100 = 2013. ${y === VW_PRELIM ? `Ano de ${VW_PRELIM} preliminar: repete a produção agropecuária de 2025 (PAM e PPM de ${VW_PRELIM} saem em 2027) e usa o PIB do Brasil de jan–set.` : ''} Método completo em <button class="lnk" style=${{ whiteSpace: 'normal', textAlign: 'left' }} onClick=${() => { ESC_PREF = 'vw'; location.hash = 'relat/metodo'; }}>Relatórios › Metodologia e dados › Água virtual 2013–${VW_PRELIM}</button>.</div>
  </div>`;
}
function MetodoAguaVirtual() {
  const UL = items => html`<ul style=${{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6, display: 'grid', gap: 3 }}>${items.map((t, i) => html`<li key=${i}>${t}</li>`)}</ul>`;
  return html`<div style=${{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 16 }}>
    <div class="card"><div class="ch"><div><h2>Metodologia · Fluxo de água virtual entre regiões hidrográficas, 2013 a ${VW_PRELIM}</h2><div class="sub">Atualização anual da matriz de 2013 da MIPRH-CE com coeficientes de água fixos</div></div><span class="src">metodologia</span></div>
      <h3 style=${{ fontSize: 14.5, margin: '0 0 6px' }}>Ponto de partida</h3>
      <p style=${{ fontSize: 13, lineHeight: 1.6, margin: 0 }}>A matriz 12 × 12 de 2013 (Tabela 17 da MIPRH-CE, construída com notas fiscais do IPECE) mede, em hm³, a água usada para produzir os bens que cada região hidrográfica vende às demais. Não existe matriz oficial para os anos seguintes; os valores de 2014 em diante são estimativas da plataforma.</p></div>
    <div class="card"><h3 style=${{ fontSize: 14.5, margin: '0 0 6px' }}>Como cada ano é estimado</h3>
      ${UL([html`<b>Coeficientes fixos:</b> a quantidade de água por unidade produzida e a estrutura de comércio entre regiões são as de 2013 (hipótese usual dos modelos insumo-produto).`,
        html`<b>Saídas de cada região (origem):</b> saídas de 2013 × [participação da agropecuária no uso de água da região × índice de volume da agropecuária + (1 − participação) × índice real do restante da economia].`,
        html`<b>Índice de volume da agropecuária:</b> índice de Laspeyres com pesos do valor da produção de 2013: área colhida das lavouras temporárias e permanentes (PAM), produção de leite, efetivo bovino e produção de ovos (PPM) e produção de camarão e tilápia (PPM, aquicultura). Usa quantidades físicas para não confundir alta de preços com mais água.`,
        html`<b>Restante da economia:</b> PIB municipal menos o VAB da agropecuária (IBGE, PIB dos Municípios), deflacionado pelo IPCA médio do ano; 2022–2023 pelo PIB total; 2024 em diante pelo crescimento real do PIB do Brasil (IBGE, Contas Nacionais Trimestrais: +3,4% em 2024, +2,5% em 2025 e +1,9% em ${VW_PRELIM}, jan–set).`,
        html`<b>Entradas de cada região (destino):</b> entradas de 2013 × índice real do PIB da região, reescalonadas para somar o mesmo total das saídas.`,
        html`<b>Distribuição origem–destino:</b> ajuste biproporcional (RAS) da matriz de 2013 até que linhas e colunas batam com as saídas e entradas do ano (erro menor que 0,000001 hm³). Fluxos que eram zero em 2013 continuam zero.`,
        html`<b>${VW_PRELIM}:</b> preliminar. Repete a produção agropecuária de 2025 (PAM e PPM de ${VW_PRELIM} só saem em 2027) e usa o PIB do Brasil de janeiro a setembro.`])}</div>
    <div class="card"><h3 style=${{ fontSize: 14.5, margin: '0 0 6px' }}>Limitações</h3>
      ${UL(['Os coeficientes de água por produto e as rotas de comércio podem ter mudado desde 2013 (novas áreas irrigadas, mudança de culturas, novos polos industriais).',
        'A seca reduz a água disponível, mas a estimativa só capta o efeito pela queda de produção; não modela racionamento nem mudança na eficiência de irrigação.',
        'O PIB municipal e o VAB da agropecuária vêm do IBGE com defasagem; após 2023 o restante da economia acompanha o crescimento do Brasil, igual em todas as regiões.',
        'Valores são estimativas de ordem de grandeza para comparar anos e regiões; não substituem uma nova matriz insumo-produto com dados de notas fiscais.'])}
      <div class="note">Fontes: MIPRH-CE (Tabela 17, 2013); IBGE · PAM (tabelas 1612 e 1613), PPM (74, 94, 3939 e 3940), PIB dos Municípios (5938), IPCA (1737), Contas Nacionais Trimestrais (6612). Consulta em 03/12/2026.</div></div>
  </div>`;
}
