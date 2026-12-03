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
Regras: 3 a 5 objetivos; 10 a 16 ações cobrindo os 5 eixos (pelo menos 2 por eixo), priorizadas pelos pontos críticos do JSON (IVHE, componentes, reservas, alertas, impactos econômicos, municípios críticos). Use responsáveis reais do Ceará e do Brasil quando couber: SRH, COGERH, FUNCEME, SOHIDRA, IPECE, SDE, ADECE, SDA, EMATERCE, SEMA, SEMACE, Cemaden, ANA, comitês de bacia, prefeituras, FAEC/SENAR (ATeG), BNB, Banco do Brasil, Sebrae. Fontes de recurso plausíveis (FECOP, Novo PAC, BNB/FNE, Pronaf, Fundo Estadual de Recursos Hídricos, cobrança pelo uso da água, emendas, PPP). Metas são propostas: deixe claro que são metas e não dados. Não invente dados que não estejam no JSON. Português do Brasil, frases curtas.`;

function PlanoAcao({ sample, downloads, context, titulo }) {
  const [P, setP] = useState(null), [st, setSt] = useState('idle'), [msg, setMsg] = useState(''), [vista, setVista] = useState('eixo');
  const ctl = useRef(null);
  useEffect(() => { ctl.current?.abort(); setP(null); setSt('idle'); setMsg(''); }, [JSON.stringify(context)]);
  const prompt = PLANO_RULES + '\n\nRECORTE: ' + titulo + '\n\nDADOS:\n' + JSON.stringify(context, null, 1);
  const parse = t => { const a = t.indexOf('{'), b = t.lastIndexOf('}'); return JSON.parse(t.slice(a, b + 1)); };
  const run = async () => {
    if (!sample) return; ctl.current?.abort(); const c = new AbortController(); ctl.current = c; setSt('thinking'); setP(null); setMsg('');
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
  const corPr = p => /alta/i.test(p) ? 'var(--high, #C8641E)' : /m[ée]dia/i.test(p) ? 'var(--warn, #B98A0F)' : 'var(--ok, #2E8F57)';
  const Pr = ({ p }) => html`<span style=${{ background: corPr(p), color: '#fff', borderRadius: 10, padding: '1px 8px', fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap' }}>${p || '—'}</span>`;
  const prazoIx = p => { const i = PLANO_PRAZOS.findIndex(x => (p || '').toLowerCase().startsWith(x.split(' ')[0].toLowerCase())); return i < 0 ? 1 : i; };
  const eixos = P ? [...new Set([...PLANO_EIXOS.filter(e => acoes.some(a => a.eixo === e)), ...acoes.map(a => a.eixo)])] : [];
  const md = () => { if (!P) return ''; const L = [`# Plano de ação · ${titulo}`, '', '_Segurança hídrica e desenvolvimento econômico regional · gerado por IA a partir dos indicadores da Plataforma de Inteligência Hídrica do Ceará_', '', '## Síntese', P.sintese || '', '', '## Objetivos', '| Código | Objetivo | Indicador | Linha de base | Meta |', '|---|---|---|---|---|',
      ...(P.objetivos || []).map(o => `| ${o.codigo} | ${o.objetivo} | ${o.indicador} | ${o.linha_base || ''} | ${o.meta} |`), '', '## Ações'];
    eixos.forEach(e => { L.push('', `### ${e}`, '| Código | Ação | Prioridade | Prazo | Responsáveis | Indicador | Meta | Fonte de recurso |', '|---|---|---|---|---|---|---|---|');
      acoes.filter(a => a.eixo === e).forEach(a => L.push(`| ${a.codigo} | ${a.acao} | ${a.prioridade} | ${a.prazo} | ${a.responsaveis.join(', ')} | ${a.indicador} | ${a.meta} | ${a.fonte_recurso || ''} |`)); });
    L.push('', '## Riscos', '| Risco | Mitigação |', '|---|---|', ...(P.riscos || []).map(r => `| ${r.risco} | ${r.mitigacao} |`), '', '## Monitoramento', P.monitoramento || '', '', '## Premissas e limitações', P.premissas || '');
    return L.join('\n'); };
  const salvar = async tipo => { if (!P) return;
    const nome = 'plano-acao-' + titulo.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-');
    const data = tipo === 'md' ? md() : '﻿' + ['codigo;eixo;objetivo;acao;prioridade;prazo;responsaveis;indicador;meta;fonte_recurso;justificativa', ...acoes.map(a => [a.codigo, a.eixo, a.objetivo, a.acao, a.prioridade, a.prazo, a.responsaveis.join(', '), a.indicador, a.meta, a.fonte_recurso, a.justificativa].map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(';'))].join('\n');
    if (!downloads) { try { await navigator.clipboard.writeText(data); setMsg('Conteúdo copiado para a área de transferência.'); } catch (e) { setMsg('Download indisponível nesta visualização.'); } return; }
    try { await downloads.save({ filename: nome + (tipo === 'md' ? '.md' : '.csv'), data }); setMsg('Arquivo salvo.'); } catch (e) { setMsg(e.code === 'declined' ? 'Download cancelado.' : 'Não foi possível salvar.'); } };
  const TH = t => html`<th>${t}</th>`;
  const linhaAcao = a => html`<tr key=${a.codigo}><td class="num" style=${{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>${a.codigo}</td><td><b style=${{ fontWeight: 600 }}>${a.acao}</b>${a.justificativa ? html`<div style=${{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>${a.justificativa}</div>` : null}</td>
    <td><${Pr} p=${a.prioridade} /></td><td style=${{ whiteSpace: 'nowrap', fontSize: 12 }}>${(a.prazo || '').replace(/ \(/, '\n(')}</td><td style=${{ fontSize: 12 }}>${a.responsaveis.join(', ')}</td><td style=${{ fontSize: 12 }}>${a.indicador}${a.meta ? html`<div style=${{ color: 'var(--muted)' }}>Meta: ${a.meta}</div>` : null}</td><td style=${{ fontSize: 12 }}>${a.fonte_recurso || '—'}</td></tr>`;
  const tabAcoes = lista => html`<div class="scroll-x"><table class="tbl tbx-skip" style=${{ fontSize: 12.5, minWidth: 900, tableLayout: 'fixed', width: '100%' }}><colgroup>${[5, 31, 9, 12, 15, 16, 12].map((w, i) => html`<col key=${i} style=${{ width: w + '%' }} />`)}</colgroup><thead><tr>${['Cód.', 'Ação', 'Prioridade', 'Prazo', 'Responsáveis', 'Indicador e meta', 'Fonte de recurso'].map(TH)}</tr></thead><tbody>${lista.map(linhaAcao)}</tbody></table></div>`;
  const nAlta = acoes.filter(a => /alta/i.test(a.prioridade)).length;
  return html`<div class="card"><div class="ch"><div><h2>Plano de ação · ${titulo}</h2><div class="sub">Gestão e planejamento com foco em segurança hídrica e desenvolvimento econômico regional · a IA estrutura objetivos, ações, responsáveis, prazos, metas e riscos a partir dos indicadores deste recorte</div></div>
      <div class="row" style=${{ gap: 8, flexWrap: 'wrap' }}>${sample ? (st === 'thinking' ? html`<button class="btn" onClick=${() => ctl.current?.abort()}>Parar</button>` : html`<button class="btn pri" onClick=${run}>${P ? 'Gerar de novo' : 'Gerar plano de ação'}</button>`)
        : html`<button class="btn" onClick=${async () => { try { await navigator.clipboard.writeText(prompt); setMsg('Prompt copiado: cole numa conversa com o Claude.'); } catch (e) { setMsg('Não foi possível copiar.'); } }}>Copiar prompt com os dados</button>`}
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
