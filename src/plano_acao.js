/* ===== PLANO DE AÇÃO ESTRUTURADO (IA) · segurança hídrica e desenvolvimento econômico regional ===== */
const PLANO_EIXOS = ['Segurança hídrica', 'Desenvolvimento econômico', 'Governança e gestão', 'Resiliência climática e ambiental', 'Conhecimento e monitoramento'];
const PLANO_PRAZOS = ['Curto (0–12 meses)', 'Médio (1–3 anos)', 'Longo (3–10 anos)'];
const PLANO_RULES = `Você é planejador sênior de recursos hídricos e desenvolvimento regional do Ceará. Com base SOMENTE nos dados do JSON (Plataforma de Inteligência Hídrica e Desenvolvimento Econômico do Ceará), elabore um PLANO DE AÇÃO de gestão e planejamento para o recorte indicado, com foco em segurança hídrica e desenvolvimento econômico regional.
Responda APENAS com um objeto JSON válido, sem texto antes ou depois, neste formato:
{"sintese": "3 a 4 frases com o diagnóstico que justifica o plano, citando números do JSON",
 "objetivos": [{"codigo": "O1", "objetivo": "...", "indicador": "...", "linha_base": "valor atual do JSON", "meta": "meta proposta e ano"}],
 "acoes": [{"codigo": "A1", "eixo": "um de: ${PLANO_EIXOS.join(' | ')}", "objetivo": "O1", "acao": "ação concreta, verbo no infinitivo", "justificativa": "por que, com número do JSON", "responsaveis": ["órgão líder", "parceiros"], "prazo": "um de: ${PLANO_PRAZOS.join(' | ')}", "prioridade": "Alta | Média | Baixa", "indicador": "...", "meta": "...", "fonte_recurso": "..."}],
 "riscos": [{"risco": "...", "mitigacao": "..."}],
 "monitoramento": "como e com que frequência acompanhar, que painéis e indicadores da plataforma usar",
 "premissas": "limitações dos dados e premissas assumidas"}
Regras: 3 a 5 objetivos; 10 a 16 ações cobrindo os 5 eixos (pelo menos 2 por eixo), priorizadas pelos pontos críticos do JSON (IVHE, componentes, reservas, alertas, impactos econômicos, municípios críticos). Use responsáveis reais do Ceará e do Brasil quando couber: SRH, COGERH, FUNCEME, SOHIDRA, IPECE, SDE, ADECE, SDA, EMATERCE, SEMA, SEMACE, Cemaden, ANA, comitês de bacia, prefeituras, FAEC/SENAR (ATeG), BNB, Banco do Brasil, Sebrae. Fontes de recurso plausíveis (FECOP, Novo PAC, BNB/FNE, Pronaf, Fundo Estadual de Recursos Hídricos, cobrança pelo uso da água, emendas, PPP). Metas são propostas: deixe claro que são metas e não dados. Não invente dados que não estejam no JSON. SEMPRE que citar um grupo de açudes, municípios, bacias, propriedades ou programas, escreva a relação COMPLETA de nomes (use as listas do JSON, como reservatorios_coerencia.acudes_por_faixa_nomes e municipios_por_classe_IVHE); nunca resuma com 'entre outros', 'etc.' ou apenas a quantidade. Português do Brasil, frases curtas.`;

const DET_SCHEMA = `{"objetivo_especifico": "...", "territorio_alvo": "municípios, bacias ou propriedades e por quê, com números do JSON", "publico": "quem se beneficia",
 "etapas": [{"etapa": "E1 título curto", "descricao": "o que fazer", "prazo": "ex.: meses 1–3", "responsavel": "órgão", "produto": "entrega verificável"}],
 "recursos": {"equipe": "...", "insumos_infraestrutura": "...", "custo_estimado": "faixa em R$ com a base do cálculo, ou 'a orçar' se não houver base", "fontes": "..."},
 "indicadores": [{"tipo": "processo | resultado | impacto", "indicador": "...", "linha_base": "valor do JSON ou 'a levantar'", "meta": "...", "fonte_dado": "..."}],
 "marcos": ["marco verificável com data relativa"], "riscos": [{"risco": "...", "mitigacao": "..."}],
 "articulacao": "como os órgãos se coordenam (comitê de bacia, COGERH, prefeituras etc.)", "dados_da_plataforma": ["painéis e indicadores da plataforma que acompanham a ação"]}`;
const DET_RULES = `Você é planejador sênior de recursos hídricos e desenvolvimento regional do Ceará. Detalhe a execução da ação indicada, usando SOMENTE os números do JSON de dados (não invente dados; custos sem base devem ser "a orçar" ou faixa com a base explícita). Responda APENAS com um objeto JSON válido neste formato:
${DET_SCHEMA}
Regras: 4 a 7 etapas em ordem lógica; 3 a 6 indicadores com pelo menos um de cada tipo; 2 a 4 riscos; SEMPRE que citar um grupo de açudes, municípios, bacias, propriedades ou programas, escreva a relação COMPLETA de nomes (use as listas do JSON, como reservatorios_coerencia.acudes_por_faixa_nomes e municipios_por_classe_IVHE); nunca resuma com 'entre outros', 'etc.' ou apenas a quantidade. Português do Brasil, frases curtas e operacionais.`;
const sampleJSON = async (sample, prompt, signal) => { if (typeof sample.json === 'function') return await sample.json(prompt, { signal, cache: false, modelTier: 'complex' });
  const r = await sample(prompt, { signal, cache: false }), t = r.text, a = t.indexOf('{'), b = t.lastIndexOf('}'); return JSON.parse(t.slice(a, b + 1)); };
const SAMPLE_ERR = { cancelled: '', formato: 'A resposta veio fora do formato esperado. Tente de novo.', not_granted: 'A IA não foi autorizada nesta visualização.', sampling_disabled: 'A IA não está disponível para esta conta.', rate_limited: 'Muitos pedidos seguidos. Tente de novo em instantes.', refused: 'O modelo não respondeu a este pedido.' };
function DetalheView({ d }) {
  if (!d) return null; const B = t => html`<b style=${{ fontSize: 12.5 }}>${t}</b>`, sm = { fontSize: 12.5, lineHeight: 1.5 };
  return html`<div style=${{ display: 'grid', gap: 10, padding: '10px 12px', background: 'var(--panel2)', border: '1px solid var(--line)', borderRadius: 8 }}>
    <div style=${{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,240px),1fr))', gap: 10, ...sm }}>
      <div>${B('Objetivo específico')}<div>${d.objetivo_especifico}</div></div><div>${B('Território-alvo')}<div>${d.territorio_alvo}</div></div><div>${B('Público beneficiado')}<div>${d.publico}</div></div></div>
    <div>${B('Etapas de execução')}<div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12, minWidth: 700 }}><thead><tr><th>Etapa</th><th>O que fazer</th><th>Prazo</th><th>Responsável</th><th>Entrega</th></tr></thead>
      <tbody>${(d.etapas || []).map((e, i) => html`<tr key=${i}><td><b style=${{ fontWeight: 600 }}>${e.etapa}</b></td><td>${e.descricao}</td><td style=${{ whiteSpace: 'nowrap' }}>${e.prazo}</td><td>${e.responsavel}</td><td>${e.produto}</td></tr>`)}</tbody></table></div></div>
    <div>${B('Indicadores de acompanhamento')}<div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12, minWidth: 640 }}><thead><tr><th>Tipo</th><th>Indicador</th><th>Linha de base</th><th>Meta</th><th>Fonte do dado</th></tr></thead>
      <tbody>${(d.indicadores || []).map((x, i) => html`<tr key=${i}><td style=${{ textTransform: 'capitalize' }}>${x.tipo}</td><td>${x.indicador}</td><td>${x.linha_base}</td><td>${x.meta}</td><td>${x.fonte_dado}</td></tr>`)}</tbody></table></div></div>
    <div style=${{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,260px),1fr))', gap: 10, ...sm }}>
      <div>${B('Recursos')}<ul style=${{ margin: '2px 0 0', paddingLeft: 18 }}><li>Equipe: ${d.recursos?.equipe}</li><li>Insumos e infraestrutura: ${d.recursos?.insumos_infraestrutura}</li><li>Custo estimado: ${d.recursos?.custo_estimado}</li><li>Fontes: ${d.recursos?.fontes}</li></ul></div>
      <div>${B('Marcos')}<ol style=${{ margin: '2px 0 0', paddingLeft: 18 }}>${(d.marcos || []).map((m, i) => html`<li key=${i}>${m}</li>`)}</ol></div>
      <div>${B('Riscos e mitigação')}<ul style=${{ margin: '2px 0 0', paddingLeft: 18 }}>${(d.riscos || []).map((r, i) => html`<li key=${i}>${r.risco} → ${r.mitigacao}</li>`)}</ul></div></div>
    <div style=${sm}>${B('Articulação institucional')} ${d.articulacao}</div>
    ${d.dados_da_plataforma?.length ? html`<div style=${{ fontSize: 12, color: 'var(--muted)' }}>Acompanhar na plataforma: ${d.dados_da_plataforma.join(' · ')}</div>` : null}</div>`;
}
const detMd = d => !d ? [] : ['', `**Objetivo específico:** ${d.objetivo_especifico}`, `**Território-alvo:** ${d.territorio_alvo}`, `**Público:** ${d.publico}`, '', '| Etapa | O que fazer | Prazo | Responsável | Entrega |', '|---|---|---|---|---|', ...(d.etapas || []).map(e => `| ${e.etapa} | ${e.descricao} | ${e.prazo} | ${e.responsavel} | ${e.produto} |`), '',
  '| Tipo | Indicador | Linha de base | Meta | Fonte |', '|---|---|---|---|---|', ...(d.indicadores || []).map(x => `| ${x.tipo} | ${x.indicador} | ${x.linha_base} | ${x.meta} | ${x.fonte_dado} |`), '',
  `**Recursos:** equipe: ${d.recursos?.equipe}; insumos: ${d.recursos?.insumos_infraestrutura}; custo: ${d.recursos?.custo_estimado}; fontes: ${d.recursos?.fontes}`, `**Marcos:** ${(d.marcos || []).join('; ')}`, `**Riscos:** ${(d.riscos || []).map(r => r.risco + ' → ' + r.mitigacao).join('; ')}`, `**Articulação:** ${d.articulacao}`];
function PlanoAcao({ sample, downloads, context, titulo }) {
  const [P, setP] = useState(null), [st, setSt] = useState('idle'), [msg, setMsg] = useState(''), [vista, setVista] = useState('eixo'), [det, setDet] = useState({}), [aberto, setAberto] = useState({});
  const ctl = useRef(null);
  useEffect(() => { ctl.current?.abort(); setP(null); setSt('idle'); setMsg(''); setDet({}); setAberto({}); }, [JSON.stringify(context)]);
  const prompt = PLANO_RULES + '\n\nRECORTE: ' + titulo + '\n\nDADOS:\n' + JSON.stringify(context, null, 1);
  const parse = t => { const a = t.indexOf('{'), b = t.lastIndexOf('}'); return JSON.parse(t.slice(a, b + 1)); };
  const run = async () => {
    if (!sample) return; ctl.current?.abort(); const c = new AbortController(); ctl.current = c; setSt('thinking'); setP(null); setMsg(''); setDet({}); setAberto({});
    try {
      let obj; if (typeof sample.json === 'function') obj = await sample.json(prompt, { signal: c.signal, cache: false, modelTier: 'complex' });
      else { const r = await sample(prompt, { signal: c.signal, cache: false }); obj = parse(r.text); }
      if (!obj || !Array.isArray(obj.acoes)) throw { code: 'formato' };
      setP(obj); setSt('done');
    } catch (e) {
      setSt('idle');
      const M = { cancelled: '', formato: 'A resposta veio fora do formato esperado. Tente de novo.', not_granted: 'A IA não foi autorizada nesta visualização.', sampling_disabled: 'A IA não está disponível para esta conta.', rate_limited: 'Muitos pedidos seguidos. Tente de novo em instantes.', refused: 'O modelo não respondeu a este pedido.' };
      setMsg(e && e.code in M ? M[e.code] : 'Não foi possível gerar o plano. Tente de novo.');
    }
  };
  const acoes = P ? P.acoes.map(a => ({ ...a, responsaveis: Array.isArray(a.responsaveis) ? a.responsaveis : [a.responsaveis].filter(Boolean) })) : [];
  const detalhar = async a => { if (!sample) return; setAberto(o => ({ ...o, [a.codigo]: true })); setDet(o => ({ ...o, [a.codigo]: { st: 'thinking' } }));
    try { const d = await sampleJSON(sample, DET_RULES + '\n\nRECORTE: ' + titulo + '\n\nAÇÃO A DETALHAR:\n' + JSON.stringify(a, null, 1) + '\n\nOBJETIVOS DO PLANO:\n' + JSON.stringify(P.objetivos || []) + '\n\nDADOS:\n' + JSON.stringify(context), undefined);
      if (!d || !Array.isArray(d.etapas)) throw { code: 'formato' }; setDet(o => ({ ...o, [a.codigo]: { st: 'done', d } })); }
    catch (e) { setDet(o => ({ ...o, [a.codigo]: { st: 'erro', msg: (e && SAMPLE_ERR[e.code]) || 'Não foi possível detalhar. Tente de novo.' } })); } };
  const [lote, setLote] = useState(false);
  const detalharAlta = async () => { setLote(true); for (const a of acoes.filter(x => /alta/i.test(x.prioridade) && !(det[x.codigo] && det[x.codigo].st === 'done'))) await detalhar(a); setLote(false); };
  const corPr = p => /alta/i.test(p) ? 'var(--high, #C8641E)' : /m[ée]dia/i.test(p) ? 'var(--warn, #B98A0F)' : 'var(--ok, #2E8F57)';
  const Pr = ({ p }) => html`<span style=${{ background: corPr(p), color: '#fff', borderRadius: 10, padding: '1px 8px', fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap' }}>${p || '—'}</span>`;
  const prazoIx = p => { const i = PLANO_PRAZOS.findIndex(x => (p || '').toLowerCase().startsWith(x.split(' ')[0].toLowerCase())); return i < 0 ? 1 : i; };
  const eixos = P ? [...new Set([...PLANO_EIXOS.filter(e => acoes.some(a => a.eixo === e)), ...acoes.map(a => a.eixo)])] : [];
  const md = () => { if (!P) return ''; const L = [`# Plano de ação · ${titulo}`, '', '_Segurança hídrica e desenvolvimento econômico regional · gerado por IA a partir dos indicadores da Plataforma de Inteligência Hídrica do Ceará_', '', '## Síntese', P.sintese || '', '', '## Objetivos', '| Código | Objetivo | Indicador | Linha de base | Meta |', '|---|---|---|---|---|',
      ...(P.objetivos || []).map(o => `| ${o.codigo} | ${o.objetivo} | ${o.indicador} | ${o.linha_base || ''} | ${o.meta} |`), '', '## Ações'];
    eixos.forEach(e => { L.push('', `### ${e}`, '| Código | Ação | Prioridade | Prazo | Responsáveis | Indicador | Meta | Fonte de recurso |', '|---|---|---|---|---|---|---|---|');
      acoes.filter(a => a.eixo === e).forEach(a => L.push(`| ${a.codigo} | ${a.acao} | ${a.prioridade} | ${a.prazo} | ${a.responsaveis.join(', ')} | ${a.indicador} | ${a.meta} | ${a.fonte_recurso || ''} |`)); });
    const dd = acoes.filter(a => det[a.codigo] && det[a.codigo].st === 'done'); if (dd.length) { L.push('', '## Detalhamento das ações'); dd.forEach(a => L.push('', `### ${a.codigo} · ${a.acao}`, ...detMd(det[a.codigo].d))); }
    L.push('', '## Riscos', '| Risco | Mitigação |', '|---|---|', ...(P.riscos || []).map(r => `| ${r.risco} | ${r.mitigacao} |`), '', '## Monitoramento', P.monitoramento || '', '', '## Premissas e limitações', P.premissas || '');
    return L.join('\n'); };
  const salvar = async tipo => { if (!P) return;
    const nome = 'plano-acao-' + titulo.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-');
    const data = tipo === 'md' ? md() : '﻿' + ['codigo;eixo;objetivo;acao;prioridade;prazo;responsaveis;indicador;meta;fonte_recurso;justificativa', ...acoes.map(a => [a.codigo, a.eixo, a.objetivo, a.acao, a.prioridade, a.prazo, a.responsaveis.join(', '), a.indicador, a.meta, a.fonte_recurso, a.justificativa].map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(';'))].join('\n');
    if (!downloads) { try { await navigator.clipboard.writeText(data); setMsg('Conteúdo copiado para a área de transferência.'); } catch (e) { setMsg('Download indisponível nesta visualização.'); } return; }
    try { await downloads.save({ filename: nome + (tipo === 'md' ? '.md' : '.csv'), data }); setMsg('Arquivo salvo.'); } catch (e) { setMsg(e.code === 'declined' ? 'Download cancelado.' : 'Não foi possível salvar.'); } };
  const TH = t => html`<th>${t}</th>`;
  const linhaAcao = a => { const D = det[a.codigo], ab = aberto[a.codigo]; return [html`<tr key=${a.codigo}><td class="num" style=${{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>${a.codigo}</td><td><b style=${{ fontWeight: 600 }}>${a.acao}</b>${a.justificativa ? html`<div style=${{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>${a.justificativa}</div>` : null}
      <div style=${{ marginTop: 4 }}>${D && D.st === 'done' ? html`<button class="lnk" onClick=${() => setAberto(o => ({ ...o, [a.codigo]: !ab }))}>${ab ? 'Ocultar detalhamento' : 'Ver detalhamento'}</button>` : D && D.st === 'thinking' ? html`<span style=${{ fontSize: 12, color: 'var(--muted)' }}>Detalhando…</span>` : sample ? html`<button class="lnk" onClick=${() => detalhar(a)}>Detalhar ação →</button>` : null}</div></td>
    <td><${Pr} p=${a.prioridade} /></td><td style=${{ whiteSpace: 'nowrap', fontSize: 12 }}>${(a.prazo || '').replace(/ \(/, '\n(')}</td><td style=${{ fontSize: 12 }}>${a.responsaveis.join(', ')}</td><td style=${{ fontSize: 12 }}>${a.indicador}${a.meta ? html`<div style=${{ color: 'var(--muted)' }}>Meta: ${a.meta}</div>` : null}</td><td style=${{ fontSize: 12 }}>${a.fonte_recurso || '—'}</td></tr>`,
    ab && D && (D.st === 'done' || D.st === 'erro') ? html`<tr key=${a.codigo + '-d'}><td colSpan="7" style=${{ padding: '4px 6px 12px' }}>${D.st === 'done' ? html`<${DetalheView} d=${D.d} />` : html`<div class="note" style=${{ margin: 0 }}>${D.msg}</div>`}</td></tr>` : null]; };
  const tabAcoes = lista => html`<div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12.5, minWidth: 900, tableLayout: 'fixed', width: '100%' }}><colgroup>${[5, 31, 9, 12, 15, 16, 12].map((w, i) => html`<col key=${i} style=${{ width: w + '%' }} />`)}</colgroup><thead><tr>${['Cód.', 'Ação', 'Prioridade', 'Prazo', 'Responsáveis', 'Indicador e meta', 'Fonte de recurso'].map(TH)}</tr></thead><tbody>${lista.map(linhaAcao)}</tbody></table></div>`;
  const nAlta = acoes.filter(a => /alta/i.test(a.prioridade)).length;
  return html`<div class="card"><div class="ch"><div><h2>Plano de ação · ${titulo}</h2><div class="sub">Gestão e planejamento com foco em segurança hídrica e desenvolvimento econômico regional · a IA estrutura objetivos, ações, responsáveis, prazos, metas e riscos a partir dos indicadores deste recorte</div></div>
      <div class="row" style=${{ gap: 8, flexWrap: 'wrap' }}>${sample ? (st === 'thinking' ? html`<button class="btn" onClick=${() => ctl.current?.abort()}>Parar</button>` : html`<button class="btn pri" onClick=${run}>${P ? 'Gerar de novo' : 'Gerar plano de ação'}</button>`)
        : html`<button class="btn" onClick=${async () => { try { await navigator.clipboard.writeText(prompt); setMsg('Prompt copiado: cole numa conversa com o Claude.'); } catch (e) { setMsg('Não foi possível copiar.'); } }}>Copiar prompt com os dados</button>`}
        ${P && sample ? html`<button class="btn" disabled=${lote} onClick=${detalharAlta}>${lote ? 'Detalhando…' : 'Detalhar ações de prioridade alta'}</button>` : null}
        ${P ? html`<button class="btn" onClick=${() => salvar('md')}>Baixar plano (.md)</button><button class="btn" onClick=${() => salvar('csv')}>Baixar ações (.csv)</button>` : null}</div></div>
    ${msg && html`<div class="note" style=${{ marginTop: 0 }}>${msg}</div>`}
    ${st === 'thinking' && html`<div class="note" style=${{ marginTop: 0 }}>Elaborando o plano para ${titulo}… isso pode levar até um minuto.</div>`}
    ${!P && st !== 'thinking' && html`<div class="note" style=${{ marginTop: 0 }}>O plano usa os mesmos dados do diagnóstico acima (nível e cenário escolhidos). Os números vêm da plataforma; metas, prazos e fontes de recurso são propostas da IA e devem ser validadas pelos órgãos responsáveis.</div>`}
    ${P && html`<div style=${{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 16 }}>
      <div class="iblock" style=${{ margin: 0 }}><b>Síntese</b><p style=${{ margin: '4px 0 0', fontSize: 13.5, lineHeight: 1.55 }}>${P.sintese}</p></div>
      <div class="kpis" style=${{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,160px),1fr))' }}>
        <div class="kpi"><div class="l">Objetivos</div><div class="v">${(P.objetivos || []).length}</div></div>
        <div class="kpi"><div class="l">Ações</div><div class="v">${acoes.length}</div><div class="s">${nAlta} de prioridade alta</div></div>
        ${PLANO_PRAZOS.map((p, i) => html`<div key=${p} class="kpi"><div class="l">${p.split(' (')[0]} prazo</div><div class="v">${acoes.filter(a => prazoIx(a.prazo) === i).length}</div><div class="s">${p.split(' (')[1].replace(')', '')}</div></div>`)}</div>
      <div><b style=${{ fontSize: 14 }}>Objetivos estratégicos</b><div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12.5, minWidth: 720 }}><thead><tr>${['Cód.', 'Objetivo', 'Indicador', 'Linha de base', 'Meta proposta'].map(TH)}</tr></thead>
        <tbody>${(P.objetivos || []).map(o => html`<tr key=${o.codigo}><td class="num" style=${{ color: 'var(--muted)' }}>${o.codigo}</td><td><b style=${{ fontWeight: 600 }}>${o.objetivo}</b></td><td>${o.indicador}</td><td>${o.linha_base || '—'}</td><td>${o.meta}</td></tr>`)}</tbody></table></div></div>
      <div><div class="row" style=${{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}><b style=${{ fontSize: 14 }}>Ações</b>
        <div class="seg">${[['eixo', 'Por eixo'], ['prazo', 'Por prazo'], ['prio', 'Por prioridade']].map(([k, l]) => html`<button key=${k} aria-pressed=${vista === k} onClick=${() => setVista(k)}>${l}</button>`)}</div></div>
        ${vista === 'eixo' ? eixos.map(e => html`<div key=${e} style=${{ marginTop: 10 }}><div style=${{ fontWeight: 700, fontSize: 13, margin: '0 0 4px', color: 'var(--water)' }}>${e}</div>${tabAcoes(acoes.filter(a => a.eixo === e))}</div>`)
          : vista === 'prazo' ? html`<div style=${{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,300px),1fr))', gap: 10, marginTop: 10 }}>${PLANO_PRAZOS.map((p, i) => html`<div key=${p} style=${{ border: '1px solid var(--line)', borderRadius: 8, padding: 10 }}><b style=${{ fontSize: 13 }}>${p}</b>
              <ul style=${{ margin: '6px 0 0', paddingLeft: 0, listStyle: 'none', display: 'grid', gap: 6 }}>${acoes.filter(a => prazoIx(a.prazo) === i).map(a => html`<li key=${a.codigo} style=${{ fontSize: 12.5, lineHeight: 1.4 }}><${Pr} p=${a.prioridade} /> <b style=${{ fontWeight: 600 }}>${a.codigo}</b> ${a.acao}<div style=${{ fontSize: 11.5, color: 'var(--muted)' }}>${a.eixo} · ${a.responsaveis[0] || ''}</div></li>`)}</ul></div>`)}</div>`
          : html`<div style=${{ marginTop: 10 }}>${tabAcoes(acoes.slice().sort((a, b) => ['Alta', 'Média', 'Baixa'].indexOf(a.prioridade) - ['Alta', 'Média', 'Baixa'].indexOf(b.prioridade) || prazoIx(a.prazo) - prazoIx(b.prazo)))}</div>`}</div>
      <div class="grid"><div class="c7" style=${{ minWidth: 0 }}><b style=${{ fontSize: 14 }}>Riscos e mitigação</b><div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12.5 }}><thead><tr>${['Risco', 'Mitigação'].map(TH)}</tr></thead><tbody>${(P.riscos || []).map((r, i) => html`<tr key=${i}><td>${r.risco}</td><td>${r.mitigacao}</td></tr>`)}</tbody></table></div></div>
        <div class="c5" style=${{ minWidth: 0, display: 'grid', gap: 10, alignContent: 'start' }}><div class="iblock" style=${{ margin: 0 }}><b>Monitoramento</b><p style=${{ margin: '4px 0 0', fontSize: 13, lineHeight: 1.5 }}>${P.monitoramento}</p></div>
          <div class="iblock" style=${{ margin: 0 }}><b>Premissas e limitações</b><p style=${{ margin: '4px 0 0', fontSize: 13, lineHeight: 1.5 }}>${P.premissas}</p></div></div></div>
      <div class="note" style=${{ marginTop: 0 }}>Plano gerado por IA (Claude) a partir dos indicadores da plataforma para ${titulo}. Metas, prazos, responsáveis e fontes de recurso são propostas para discussão e precisam de validação técnica e institucional.</div></div>`}
  </div>`;
}

const REC_RULES = `Você é planejador sênior de recursos hídricos e desenvolvimento regional do Ceará. A seguir estão o DIAGNÓSTICO gerado pela IA e os DADOS da plataforma. Transforme cada recomendação do diagnóstico em uma ação detalhada e executável, usando SOMENTE os números do JSON. Responda APENAS com um objeto JSON válido:
{"recomendacoes": [{"codigo": "R1", "titulo": "recomendação em uma frase, verbo no infinitivo", "eixo": "Segurança hídrica | Desenvolvimento econômico | Governança e gestão | Resiliência climática e ambiental | Conhecimento e monitoramento", "prioridade": "Alta | Média | Baixa", "prazo": "Curto (0–12 meses) | Médio (1–3 anos) | Longo (3–10 anos)", "responsaveis": ["órgão líder", "parceiros"], "detalhe": ${DET_SCHEMA}}]}
Regras: uma entrada para cada recomendação do diagnóstico (gestão hídrica, ATeG e política pública), no máximo 9; cada detalhe com 4 a 6 etapas, 3 a 5 indicadores e 2 a 3 riscos. SEMPRE que citar um grupo de açudes, municípios, bacias, propriedades ou programas, escreva a relação COMPLETA de nomes a partir do JSON; nunca use 'entre outros', 'etc.' ou apenas a quantidade. Português do Brasil.`;
function DiagDetalhe({ sample, downloads, context, diag, titulo }) {
  const [R, setR] = useState(null), [st, setSt] = useState('idle'), [msg, setMsg] = useState(''), [ab, setAb] = useState({}); const ctl = useRef(null);
  useEffect(() => { ctl.current?.abort(); setR(null); setSt('idle'); setMsg(''); setAb({}); }, [JSON.stringify(context), diag]);
  const run = async () => { if (!sample || !diag) return; ctl.current?.abort(); const c = new AbortController(); ctl.current = c; setSt('thinking'); setR(null); setMsg('');
    try { const o = await sampleJSON(sample, REC_RULES + '\n\nRECORTE: ' + titulo + '\n\nDIAGNÓSTICO:\n' + diag + '\n\nDADOS:\n' + JSON.stringify(context), c.signal);
      if (!o || !Array.isArray(o.recomendacoes)) throw { code: 'formato' }; setR(o.recomendacoes); setAb(Object.fromEntries(o.recomendacoes.slice(0, 1).map(r => [r.codigo, true]))); setSt('done'); }
    catch (e) { setSt('idle'); setMsg((e && SAMPLE_ERR[e.code]) ?? 'Não foi possível detalhar. Tente de novo.'); } };
  const salvar = async () => { if (!R) return; const L = [`# Recomendações detalhadas · ${titulo}`, '', '_Geradas por IA a partir do diagnóstico e dos indicadores da Plataforma de Inteligência Hídrica do Ceará_'];
    R.forEach(r => L.push('', `## ${r.codigo} · ${r.titulo}`, `Eixo: ${r.eixo} · Prioridade: ${r.prioridade} · Prazo: ${r.prazo} · Responsáveis: ${(r.responsaveis || []).join(', ')}`, ...detMd(r.detalhe)));
    const data = L.join('\n'), nome = 'recomendacoes-detalhadas-' + titulo.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-') + '.md';
    if (!downloads) { try { await navigator.clipboard.writeText(data); setMsg('Conteúdo copiado para a área de transferência.'); } catch (e) { setMsg('Download indisponível nesta visualização.'); } return; }
    try { await downloads.save({ filename: nome, data }); setMsg('Arquivo salvo.'); } catch (e) { setMsg(e.code === 'declined' ? 'Download cancelado.' : 'Não foi possível salvar.'); } };
  const corPr = p => /alta/i.test(p) ? 'var(--high, #C8641E)' : /m[ée]dia/i.test(p) ? 'var(--warn, #B98A0F)' : 'var(--ok, #2E8F57)';
  return html`<div class="card"><div class="ch"><div><h2>Recomendações do diagnóstico, detalhadas · ${titulo}</h2><div class="sub">Cada recomendação do Diagnóstico por IA vira uma ação com etapas, responsáveis, prazos, indicadores, recursos, marcos e riscos</div></div>
      <div class="row" style=${{ gap: 8, flexWrap: 'wrap' }}>${sample ? (st === 'thinking' ? html`<button class="btn" onClick=${() => ctl.current?.abort()}>Parar</button>` : html`<button class="btn pri" disabled=${!diag} onClick=${run}>${R ? 'Detalhar de novo' : 'Detalhar recomendações'}</button>`) : null}
        ${R ? html`<button class="btn" onClick=${salvar}>Baixar (.md)</button>` : null}</div></div>
    ${msg && html`<div class="note" style=${{ marginTop: 0 }}>${msg}</div>`}
    ${!diag && html`<div class="note" style=${{ marginTop: 0 }}>Gere primeiro o Diagnóstico por IA acima; depois detalhe as recomendações.</div>`}
    ${st === 'thinking' && html`<div class="note" style=${{ marginTop: 0 }}>Detalhando as recomendações… isso pode levar até um minuto.</div>`}
    ${R && html`<div style=${{ display: 'grid', gap: 10 }}>${R.map(r => html`<div key=${r.codigo} style=${{ border: '1px solid var(--line)', borderRadius: 10, overflow: 'hidden' }}>
      <button onClick=${() => setAb(o => ({ ...o, [r.codigo]: !o[r.codigo] }))} aria-expanded=${!!ab[r.codigo]} style=${{ all: 'unset', cursor: 'pointer', display: 'grid', gridTemplateColumns: '34px minmax(0,1fr) auto', gap: 10, alignItems: 'center', padding: '10px 12px', width: '100%', boxSizing: 'border-box' }}>
        <span style=${{ fontWeight: 700, color: 'var(--muted)' }}>${r.codigo}</span><span><b style=${{ fontSize: 14 }}>${r.titulo}</b><div style=${{ fontSize: 12, color: 'var(--muted)' }}>${r.eixo} · ${r.prazo} · ${(r.responsaveis || []).join(', ')}</div></span>
        <span style=${{ display: 'flex', gap: 8, alignItems: 'center' }}><span style=${{ background: corPr(r.prioridade), color: '#fff', borderRadius: 10, padding: '1px 8px', fontSize: 11.5, fontWeight: 700 }}>${r.prioridade}</span><span aria-hidden="true">${ab[r.codigo] ? '▾' : '▸'}</span></span></button>
      ${ab[r.codigo] ? html`<div style=${{ padding: '0 12px 12px' }}><${DetalheView} d=${r.detalhe} /></div>` : null}</div>`)}
      <div class="note" style=${{ marginTop: 0 }}>Detalhamento gerado por IA a partir do diagnóstico e dos indicadores da plataforma. Custos, prazos e metas são propostas e precisam de validação técnica e institucional.</div></div>`}
  </div>`;
}
