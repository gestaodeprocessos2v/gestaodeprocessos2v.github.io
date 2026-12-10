/* Fila de Trabalho da Vara — Parte 3: área "Metas CNJ" (telas de consulta) e o envio das planilhas do Portal BI (aba Gestão).
   Os números vêm de duas planilhas baixadas à mão do Portal BI do TRF5; a leitura está em metas.js. */
(function () {
  'use strict';
  const P = window.PAINEL, M = window.Metas;
  if (!P || !P.render || !M) return;
  const { st, esc, toast, falha, iso, dataBR, dataHoraBR } = P;
  const $ = sel => document.querySelector(sel);
  const render = () => P.render();
  const LIMITE_PASSO = 300;

  const ultimo = () => st.metas.envios[0] || null;
  const metaPorId = id => M.METAS.find(m => m.id === id);
  const nomeCurto = id => (metaPorId(id) || { nome: id }).nome.replace(' — ', ' · ');
  const rotuloSit = { ok: 'Cumprida', atencao: 'Em andamento', baixo: 'Abaixo', sem: 'Sem dados' };
  // 11ª Vara: sem filas de servidor; o cruzamento usa a lista da 11ª (vara_lista), com o setor de cada tarefa.
  const eh11 = () => st.vara === '11V';
  const setor11 = st_ => P.R.nomeSetor11(st_);
  const serventia = () => P.VARAS[st.vara].serventia;

  // Valor que representa a meta: o da vara toda (1º Grau + JEF); sem ele, o da única instância que tem dados.
  function valorPrincipal(envio, m) {
    const r = envio.resumo || {};
    if (r.vara && r.vara[m.id] != null) return r.vara[m.id];
    for (const inst of M.INSTANCIAS) { const v = r.instancias && r.instancias[inst] ? r.instancias[inst][m.id] : null; if (v != null) return v; }
    return null;
  }
  const valorInst = (envio, inst, m) => { const i = envio.resumo && envio.resumo.instancias ? envio.resumo.instancias[inst] : null; return i ? i[m.id] : null; };

  function sparkline(serie) {
    if (serie.length < 2) return '';
    const w = 120, h = 30, max = Math.max(1.1, ...serie), min = Math.min(0, ...serie);
    const x = i => (i / (serie.length - 1)) * (w - 4) + 2, y = v => h - 2 - ((v - min) / (max - min)) * (h - 4);
    const pts = serie.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" role="img" aria-label="Evolução entre as cargas (de ${esc(M.pct(serie[0]))} para ${esc(M.pct(serie[serie.length - 1]))})"><line x1="0" x2="${w}" y1="${y(1).toFixed(1)}" y2="${y(1).toFixed(1)}" class="spark-meta"/><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  }

  // Meta 3 (total da vara, 1º Grau + JEF): quantas homologatórias faltam hoje e até 19/12 (contagens digitadas na Gestão no envio).
  function estimativaHtml(e) {
    const est = M.estimativaMeta3(e);
    if (!est || !est.vara) return '<div class="meta-est small muted">Sem a estimativa de homologatórias: este envio não trouxe as contagens da Meta 3 do Portal BI.</div>';
    const v = est.vara, p = est.projecao.vara, n = x => x.toLocaleString('pt-BR');
    const txtHoje = v.barreira ? 'Meta cumprida pela cláusula de barreira (IC de 8% ou mais).' : v.falta === 0 ? 'Meta cumprida pela vara.' : `faltam <b class="mono">${n(v.falta)}</b> homologatórias`;
    const ajudaHoje = 'Sentenças homologatórias a mais, com as sentenças do ano já proferidas, para o Índice de Conciliação chegar ao índice de 2024/2025 mais 0,5 ponto percentual. Cada homologatória nova conta também como sentença nova.';
    const faltaAte = p ? p.exigido - v.h : 0;
    const ajudaAte = p ? `Projeção até 19/12, mantendo o ritmo de sentenças e o índice de conciliação atuais. A meta exige ${n(p.exigido)} homologatórias no período; já foram ${n(v.h)}. No ritmo atual virão cerca de ${n(p.ritmo - v.h)}, então o esforço extra é de ${n(p.extra)}.` : '';
    return `<div class="meta-est small"><b>Para cumprir a meta</b>
      <div tabindex="0" role="note" data-balao="${esc(ajudaHoje)}" aria-description="${esc(ajudaHoje)}">Hoje: ${txtHoje}</div>
      ${p ? `<div tabindex="0" role="note" data-balao="${esc(ajudaAte)}" aria-description="${esc(ajudaAte)}">Projeção até 19/12: faltam <b class="mono">${n(faltaAte)}</b> homologatórias</div>` : ''}
    </div>`;
  }

  function cartao(m, envios) {
    const e = envios[0], v = valorPrincipal(e, m), sit = M.situacao(v);
    const anterior = envios[1] ? valorPrincipal(envios[1], m) : null;
    const dif = v != null && anterior != null ? (v - anterior) * 100 : null;
    const difTxt = dif == null || Math.abs(dif) < 0.005 ? '' : `<span class="dif ${dif > 0 ? 'sobe' : 'desce'}" tabindex="0" role="note" data-balao="Em relação à carga anterior" aria-description="Em relação à carga anterior">${dif > 0 ? '▲' : '▼'} ${Math.abs(dif).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} p.p.</span>`;
    const serie = envios.slice().reverse().map(x => valorPrincipal(x, m)).filter(x => x != null);
    const porInst = M.INSTANCIAS.map(inst => ({ inst, v: valorInst(e, inst, m) })).filter(x => x.v != null);
    const pend = m.pend && e.arquivos && e.arquivos.pendentes && e.arquivos.pendentes.porMeta ? e.arquivos.pendentes.porMeta[m.id] : null;
    return `<article class="meta-card ${sit}" aria-label="${esc(m.nome)}">
      <header><h3>${esc(m.nome)}</h3><span class="selo-sit ${sit}">${rotuloSit[sit]}</span></header>
      <p class="muted small">${esc(m.titulo)}</p>
      <div class="valor-linha"><b class="valor mono">${esc(M.pct(v))}</b>${difTxt}</div>
      ${sparkline(serie)}
      <div class="meta-det small">
        ${porInst.length > 1 ? porInst.map(x => `<span>${esc(x.inst)}: <b class="mono">${esc(M.pct(x.v))}</b></span>`).join('') : ''}
        ${pend != null ? `<span>${pend === 0 ? 'Nenhum processo pendente' : `<b class="mono">${pend.toLocaleString('pt-BR')}</b> ${pend === 1 ? 'processo pendente' : 'processos pendentes'}`}</span>` : ''}
      </div>
      ${m.id === 'm3' ? estimativaHtml(e) : ''}
    </article>`;
  }

  function telaVisao() {
    const envios = st.metas.envios, e = ultimo();
    if (st.metas.erro) return `<div class="vazio"><h2>Metas CNJ</h2><p>Não foi possível carregar os dados das metas agora. Tente de novo em instantes.</p></div>`;
    if (!e) return `<div class="vazio"><h2>Metas CNJ</h2><p>Os números das Metas Nacionais do Poder Judiciário de 2026 ainda não foram enviados. ${st.perfil === 'gestor' ? 'Envie os relatórios do Portal BI em Painel do Gestor → Extração de dados.' : 'Aguarde o gestor enviar os dados.'}</p></div>`;
    const com = M.METAS.filter(m => valorPrincipal(e, m) != null);
    const sem = M.METAS.filter(m => valorPrincipal(e, m) == null);
    const cargas = envios.length;
    return `<div class="metas-topo">
        <p class="small muted">Dados da carga do Portal BI de <b>${esc(dataHoraBR(Date.parse(e.carga_bi)))}</b> · enviados ao painel em ${esc(dataHoraBR(Date.parse(e.enviado_em)))} · ${cargas} ${cargas === 1 ? 'carga guardada' : 'cargas guardadas'}.
        Percentual de cumprimento de cada meta (100% ou mais cumpre a meta), ${esc(P.nomeVara())} da Paraíba, 1º Grau e JEF.</p>
      </div>
      <div class="metas-grid">${com.map(m => cartao(m, envios)).join('')}</div>
      ${sem.length ? `<p class="small muted metas-sem"><b>Sem dados nesta carga:</b> ${sem.map(m => esc(m.nome)).join('; ')}. A vara não tem processos nessas metas, ou o Portal BI não trouxe valor.</p>` : ''}`;
  }

  // ---------- lista de pendentes ----------
  async function garantirPendentes() {
    const m = st.metas; if (m.carregando) return;
    const alvo = ultimo() ? ultimo().id : 0;
    if (m.pendEnvio === alvo && m.pend) { garantirOutros(); return; }
    m.carregando = true;
    try {
      const { data, error } = await st.sb.from('metas_pendentes').select('envio_id,atualizado_em,itens').eq('vara', st.vara).maybeSingle();
      if (error) throw error;
      m.pend = data ? data.itens || [] : []; m.pendInfo = data ? { envio: data.envio_id, em: data.atualizado_em } : null; m.pendErro = false;
    } catch (e) { console.error(e); m.pend = []; m.pendInfo = null; m.pendErro = true; }
    await carregarOutros();
    m.pendEnvio = alvo; m.carregando = false;
    if (st.area === 'metas' && st.abaMetas === 'pendentes') render();
  }

  // Processos de tarefas de outros setores da vara (sem fila de servidor), guardados na lista completa. Relê a cada 5 minutos.
  async function carregarOutros() {
    const m = st.metas;
    try {
      const { data, error } = eh11() ? await st.sb.from('vara_lista').select('itens,importado_em').eq('vara', '11V').maybeSingle()
        : await st.sb.from('fora_vara').select('itens,importado_em').eq('id', 1).maybeSingle();
      if (error) throw error;
      m.outros = data ? data.itens || [] : []; m.outrosEm = data ? Date.parse(data.importado_em) : null; m.outrosErro = false;
    } catch (e) { console.error(e); m.outros = m.outros || []; m.outrosErro = true; }
    m.outrosLido = Date.now();
  }
  // Lista nova da 11ª gravada (placar "vara_lista"): as Metas da 11ª releem ao abrir os pendentes.
  const antesVL = P.varaListaMudou;
  P.varaListaMudou = () => { if (eh11() && st.metas) st.metas.outrosLido = 0; const g = st.porVara && st.porVara['11V']; if (g && g.metas) g.metas.outrosLido = 0; if (antesVL) antesVL(); };
  async function garantirOutros() {
    const m = st.metas;
    // Com o placar de versões (atualizacao.js), só relê quando a chave "fora_vara" avisa mudança (que zera outrosLido).
    if (m.carregandoOutros || (m.outrosLido && (st.versoes || Date.now() - m.outrosLido < 5 * 60000))) return;
    m.carregandoOutros = true; const antes = m.outrosEm;
    await carregarOutros(); m.carregandoOutros = false;
    if (m.outrosEm !== antes && st.area === 'metas' && st.abaMetas === 'pendentes') render();
  }

  // Só quem tem perfil Servidor entra no cruzamento (estagiário, residente, Diretor e Gestor ficam de fora).
  const servidores = () => P.pessoas().filter(p => (p.tipo || 'servidor') === 'servidor').map(p => p.id);
  // Cruza com as listas atuais dos servidores e com os outros setores da vara; refeito quando algo muda.
  function cruzar(itens) {
    const c = st.cacheCruz, outros = st.metas.outros || null;
    if (c && c.ver === st.ver && c.itens === itens && c.outros === outros) return c.res;
    const res = eh11() ? M.cruzarPendentes(itens, [], [], outros) : M.cruzarPendentes(itens, st.filas, servidores(), outros);
    st.cacheCruz = { ver: st.ver, itens, outros, res };
    return res;
  }
  const SEM_LISTA = '__sem', OUTROS = '__outros';
  // Setor responsável da tarefa, pela tabela de tarefas (Magistrado, Assessoria, Controle de prazo…).
  const setorDe = tarefa => { const l = st.mapaTarefas && st.mapaTarefas.get(P.R.normTexto(tarefa)); return (l && (l.setor || l.painel)) || 'Outro setor'; };
  const nomeLista = it => !it.lista ? '' : eh11() ? setor11(it.lista.st) : it.lista.outro ? setorDe(it.lista.tarefa) : P.nomeDe(it.lista.pessoa);
  // Filtros por setor, no mesmo seletor dos servidores: valem pela PALAVRA no setor responsável da tarefa (tabela de tarefas), seja o processo
  // de um servidor ou de outro setor da vara; "Assessoria" também traz "Assessoria / Triagem Inicial", por exemplo. Valor, rótulo e palavra.
  const FILTROS_SETOR = [['__set:assessoria', 'Assessoria', 'assessoria'], ['__set:magistrado', 'Magistrado(a)', 'magistrado'], ['__set:sobrestamento', 'Sobrestamento', 'sobrestamento']];
  const casaSetor = (it, valor) => {
    if (valor.startsWith('__s11:')) return !!it.lista && (it.lista.st || '') === valor.slice(6);
    const f = FILTROS_SETOR.find(x => x[0] === valor);
    if (!f || !it.lista || !it.lista.tarefa) return false;
    const l = st.mapaTarefas && st.mapaTarefas.get(P.R.normTexto(it.lista.tarefa));
    return !!l && new RegExp('(^|[^a-z0-9])' + f[2] + '([^a-z0-9]|$)').test(P.R.normTexto(l.setor));
  };

  // Magistrado (titular ou substituta), vindo da lista do PJe: servidor -> cargo judicial do item; outros setores -> letra gravada na importação.
  // Devolve 'T', 'S' ou null (sem informação: não localizado, ou lista de outros setores anterior à letra).
  const magDe = it => !it.lista ? null : it.lista.outro ? (it.lista.mag || null) : P.R.magistradoDeCargo(it.lista.cg);
  // Botões Titular e Substituta, padrão por perfil e letra: iguais aos da Fila e do Geral, definidos em app.js (P.MAGISTRADOS, P.magPadrao, ...).
  const { magPadrao, alternarMag, faixaMagHTML, letraMagHTML } = P;
  const magPassa = it => P.magPassa(st.fMetas, magDe(it));

  // semMeta: ignora o filtro de meta (usado para contar os processos de cada meta no próprio filtro).
  // semMag: ignora os botões de magistrado (usado para contar os processos de cada botão).
  // semServ: ignora o filtro de servidor ou setor (usado para contar as opções dele).
  function pendentesFiltrados(semMeta, semMag, semServ) {
    const f = st.fMetas, busca = f.busca.replace(/\D/g, ''), txt = f.busca.trim().toLowerCase(), serv = semServ ? '' : (f.serv || '');
    const tem = (a, b) => (a != null ? 1 : 0) - (b != null ? 1 : 0);
    return cruzar(st.metas.pend || []).filter(it => (semMeta || !f.meta || (it.m || []).includes(f.meta)) && (semMag || magPassa(it)) && (!f.inst || it.i === f.inst)
      && (!serv || (serv === SEM_LISTA ? !it.lista : serv === OUTROS ? it.lista && it.lista.outro : serv.startsWith('__set:') || serv.startsWith('__s11:') ? casaSetor(it, serv) : it.lista && it.lista.pessoa === serv))
      && (!f.busca.trim() || (busca && it.n.replace(/\D/g, '').includes(busca)) || (it.c || '').toLowerCase().includes(txt)
        || nomeLista(it).toLowerCase().includes(txt) || (it.lista && it.lista.tarefa.toLowerCase().includes(txt))))
      .sort((a, b) => -tem(a.lista, b.lista) || (a.lista ? -tem(a.lista.chegada, b.lista.chegada) || (a.lista.chegada || 0) - (b.lista.chegada || 0) : 0) || a.n.localeCompare(b.n));
  }
  const chegadaTxt = it => it.lista && it.lista.chegada ? dataBR(it.lista.chegada) : '—';
  // Letra do magistrado colada ao fim do número; fica fora de data-n: copiar leva só o número.
  const letraMag = it => letraMagHTML(magDe(it));

  function telaPendentes() {
    const e = ultimo();
    if (st.metas.erro) return `<div class="vazio"><h2>Pendentes por meta</h2><p>Não foi possível carregar os dados das metas agora.</p></div>`;
    if (!e) return `<div class="vazio"><h2>Pendentes por meta</h2><p>A lista de processos pendentes ainda não foi enviada.</p></div>`;
    garantirPendentes();
    if (st.metas.carregando || st.metas.pendEnvio !== e.id) return `<div class="vazio"><h2>Pendentes por meta</h2><p>Carregando a lista…</p></div>`;
    const f = st.fMetas, lista = pendentesFiltrados(), mostrar = lista.slice(0, f.limite);
    const info = st.metas.pendInfo;
    const doEnvio = info && info.envio ? st.metas.envios.find(x => x.id === info.envio) : null;
    const quando = quandoPendentes();
    // só metas com processos (com os demais filtros aplicados), cada uma com a quantidade; a meta escolhida fica na lista mesmo sem processos
    const base = pendentesFiltrados(true), qtdMeta = id => base.filter(it => (it.m || []).includes(id)).length;
    // Botões de magistrado: contados com os outros filtros aplicados, para o botão não sumir nem mudar ao ser desligado.
    const baseMag = pendentesFiltrados(false, true);
    const faixaMag = faixaMagHTML(f, l => baseMag.filter(it => magDe(it) === l).length, 'metas-', 'rot-mag');
    const nenhumMag = P.magOffDe(f).length >= P.MAGISTRADOS.length ? '<div class="vazio"><p>Selecione ao menos um(a) magistrado(a).</p></div>' : '';
    const opMetas = M.METAS.filter(m => m.pend).map(m => ({ m, n: qtdMeta(m.id) })).filter(x => x.n > 0 || f.meta === x.m.id)
      .map(x => `<option value="${x.m.id}"${f.meta === x.m.id ? ' selected' : ''}>${esc(x.m.nome)} (${x.n.toLocaleString('pt-BR')})</option>`).join('');
    const opInst = M.INSTANCIAS.map(i => `<option value="${esc(i)}"${f.inst === i ? ' selected' : ''}>${esc(i)}</option>`).join('');
    // servidores, linha divisória, filtros por setor, linha divisória, e por fim "Outros setores da vara" e "Não localizados"
    // 11ª Vara: os 4 setores (contados com os outros filtros), divisória, demais setores, divisória e os não localizados.
    const base11 = eh11() ? pendentesFiltrados(false, false, true) : [];
    const op11 = ids => ids.map(id => ({ v: '__s11:' + id, rot: setor11(id), n: base11.filter(it => it.lista && (it.lista.st || '') === id).length }))
      .filter(x => x.n || f.serv === x.v).map(x => `<option value="${esc(x.v)}"${f.serv === x.v ? ' selected' : ''}>${esc(x.rot)} (${x.n.toLocaleString('pt-BR')})</option>`).join('');
    const extras11 = eh11() ? op11(P.R.setoresExtras11([...base11.filter(it => it.lista).map(it => it.lista.st || ''), ...(String(f.serv || '').startsWith('__s11:') ? [f.serv.slice(6)] : [])])) : '';
    const opServ = eh11() ? [`<option value="">Todos os setores</option>`, op11(P.R.SETORES_11.map(x => x[0])), extras11 ? '<hr>' + extras11 : '',
      '<hr>', `<option value="${SEM_LISTA}"${f.serv === SEM_LISTA ? ' selected' : ''}>Não localizados</option>`].join('') : [`<option value="">Todos os servidores</option>`, ...servidores().map(id => `<option value="${esc(id)}"${f.serv === id ? ' selected' : ''}>${esc(P.nomeDe(id))}</option>`), '<hr>',
      ...FILTROS_SETOR.map(([v, rot]) => `<option value="${v}"${f.serv === v ? ' selected' : ''}>${esc(rot)}</option>`), '<hr>', `<option value="${OUTROS}"${f.serv === OUTROS ? ' selected' : ''}>Outros setores da vara</option>`, `<option value="${SEM_LISTA}"${f.serv === SEM_LISTA ? ' selected' : ''}>Não localizados</option>`].join('');
    const todos = cruzar(st.metas.pend || []), semLista = todos.filter(it => !it.lista), nOutros = todos.filter(it => it.lista && it.lista.outro).length;
    const alertaSem = semLista.length ? `<div class="aviso novo"><b>${semLista.length.toLocaleString('pt-BR')} ${semLista.length === 1 ? 'processo pendente não foi localizado' : 'processos pendentes não foram localizados'}</b> ${eh11() ? 'na lista do PJe da 11ª Vara' : 'nem nas listas dos servidores nem nas dos outros setores da vara'} (aparecem no fim da tabela). Pode ser processo recém-chegado ou de lista ainda não importada.${st.metas.outrosErro ? ' Não consegui ler a lista dos outros setores agora.' : !st.metas.outrosEm ? ' A lista dos outros setores só passa a existir depois do próximo envio da lista do PJe na Gestão.' : ''} ${semLista.length <= 12 ? 'Números: ' + semLista.map(it => esc(it.n)).join('; ') + '.' : 'Use o filtro “Não localizados” para ver todos.'}</div>` : '';
    const infoOutros = nOutros && !eh11() ? `<p class="small muted"><b class="mono">${nOutros.toLocaleString('pt-BR')}</b> ${nOutros === 1 ? 'processo está' : 'processos estão'} em tarefas de outros setores da vara (como Assessoria, Magistrado(a) ou Controle de prazo); nesses a coluna mostra o setor no lugar do servidor${st.metas.outrosEm ? ` (lista completa de ${esc(dataHoraBR(st.metas.outrosEm))})` : ''}.</p>` : '';
    const linhas = mostrar.map(it => `<tr${it.lista ? '' : ' class="sem-lista"'}><td><button type="button" class="num" data-acao="copiar" data-n="${esc(it.n)}" data-balao="Copiar número" aria-description="Copiar número">${esc(it.n)}${letraMag(it)}</button></td><td>${it.lista ? (it.lista.outro && !eh11() ? `<span class="muted" tabindex="0" role="note" data-balao="Tarefa de outro setor da vara, sem servidor responsável" aria-description="Tarefa de outro setor da vara, sem servidor responsável">${esc(nomeLista(it))}</span>` : esc(nomeLista(it))) : '<span class="muted">Não localizado</span>'}</td><td>${esc(it.lista ? it.lista.tarefa : '')}</td><td class="mono">${esc(chegadaTxt(it))}</td><td>${esc(it.i)}</td><td>${esc(M.formatarClasse((it.c || '').replace(/^\d+\s*-\s*/, '')))}</td><td class="mono">${it.d ? esc(dataBR(Date.parse(it.d + 'T12:00:00'))) : '—'}</td><td>${(it.m || []).map(id => `<span class="chip-meta">${esc(nomeCurto(id))}</span>`).join(' ')}</td></tr>`).join('');
    const aviso = !(st.metas.pend || []).length ? `<div class="vazio"><p>${st.metas.pendErro ? 'Não foi possível carregar a lista agora.' : 'Nenhum processo pendente na última carga.'}</p></div>` : '';
    const diverge = !doEnvio || doEnvio.id !== e.id;
    return `<p class="small muted">Processos da ${esc(P.nomeVara())} que ainda faltam julgar em cada meta (carga do Portal BI de ${esc(quando)}), do mais antigo para o mais novo pela data de entrada na tarefa${eh11() ? '' : ' do servidor responsável'}. Clique no número para copiar.</p>
      ${alertaSem}${infoOutros}
      ${diverge && (st.metas.pend || []).length ? `<div class="aviso novo"><b>Atenção:</b> esta lista é de ${esc(quando)}, e não da carga mais recente dos percentuais (${esc(dataHoraBR(Date.parse(e.carga_bi)))}).${st.perfil === 'gestor' ? ' Envie os dois relatórios da mesma carga em Painel do Gestor → Extração de dados.' : ''}</div>` : ''}
      ${faixaMag}
      <div class="filtros">
        <input type="search" id="metas-busca" placeholder="Buscar por número, classe, ${eh11() ? 'setor' : 'servidor'} ou tarefa" aria-label="Buscar por número, classe, ${eh11() ? 'setor' : 'servidor'} ou tarefa" value="${esc(f.busca)}">
        <select id="metas-filtro-meta" aria-label="Filtrar por meta"><option value="">Todas as metas</option>${opMetas}</select>
        <select id="metas-filtro-inst" aria-label="Filtrar por instância"><option value="">1º Grau e JEF</option>${opInst}</select>
        <select id="metas-filtro-serv" class="sel-linhas" aria-label="${eh11() ? 'Filtrar por setor' : 'Filtrar por servidor'}">${opServ}</select>
        <span class="direita"><span class="small muted mono">${lista.length.toLocaleString('pt-BR')} ${lista.length === 1 ? 'processo' : 'processos'}</span><button class="btn" type="button" data-acao="metas-xlsx"${lista.length && !nenhumMag ? '' : ' disabled'} data-balao="${P.BALAO_PLANILHA('os processos')}" data-balao-dir="dir" aria-description="${P.BALAO_PLANILHA('os processos')}">Baixar planilha</button></span>
      </div>
      ${aviso || nenhumMag || `<section class="painel largo"><div class="tabela-wrap tabela-prioritaria"><table><thead><tr><th>Número do processo</th><th>${eh11() ? 'Setor' : 'Servidor ou setor'}</th><th>Tarefa atual</th><th>Entrada na tarefa</th><th>Instância</th><th>Classe</th><th>1ª distribuição</th><th>Metas pendentes</th></tr></thead><tbody>${linhas || '<tr><td colspan="8">Nenhum processo com esse filtro.</td></tr>'}</tbody></table></div>
      ${lista.length > mostrar.length ? `<div class="linha-botoes"><button class="btn" type="button" data-acao="metas-mais">Mostrar mais ${Math.min(LIMITE_PASSO, lista.length - mostrar.length)}</button><span class="small muted">Mostrando ${mostrar.length} de ${lista.length}</span></div>` : ''}</section>`}`;
  }

  // Planilha (.xlsx) no padrão do painel: os pendentes com os filtros da tela, na mesma ordem, sem o corte do "Mostrar mais".
  const COLUNAS_PEND = [
    { t: 'Número do processo', largura: 27 }, { t: 'Magistrado(a)', largura: 13 }, { t: 'Servidor(a) ou setor', largura: 26 }, { t: 'Tarefa atual', largura: 44 },
    { t: 'Entrada na tarefa', tipo: 'data', largura: 15 }, { t: 'Instância', largura: 10 }, { t: 'Classe', largura: 34 }, { t: '1ª distribuição', tipo: 'data', largura: 15 },
    { t: 'Metas pendentes', largura: 34 },
  ];
  function baixarPendentes() {
    const f = st.fMetas, lista = P.magOffDe(f).length >= P.MAGISTRADOS.length ? [] : pendentesFiltrados();
    const linhas = lista.map(it => [it.n, P.nomeMag(magDe(it)), it.lista ? nomeLista(it) : 'Não localizado', it.lista ? it.lista.tarefa : '',
      it.lista && it.lista.chegada ? it.lista.chegada : null, it.i, M.formatarClasse(it.c), it.d ? Date.parse(it.d + 'T12:00:00') : null, (it.m || []).map(nomeCurto).join(', ')]);
    const serv = f.serv || '', rotServ = !serv ? '' : serv === SEM_LISTA ? 'Não localizados' : serv === OUTROS ? 'Outros setores da vara'
      : serv.startsWith('__s11:') ? setor11(serv.slice(6))
      : serv.startsWith('__set:') ? ((FILTROS_SETOR.find(x => x[0] === serv) || [])[1] || serv) : P.nomeDe(serv);
    const busca = f.busca.trim();
    P.baixarPlanilha({
      arquivo: 'pendentes-metas' + (eh11() ? '-11a-vara' : ''), titulo: 'Metas CNJ · Pendentes', aba: 'Pendentes', colunas: eh11() ? COLUNAS_PEND.map((c, i) => i === 2 ? Object.assign({}, c, { t: 'Setor' }) : c) : COLUNAS_PEND, linhas,
      fonte: 'Carga do Portal BI: ' + quandoPendentes(),
      filtros: [P.textoMagistrados(f), busca && `Busca: “${busca}”`, f.meta && 'Meta: ' + ((metaPorId(f.meta) || {}).nome || f.meta), f.inst && 'Instância: ' + f.inst, rotServ && (eh11() ? 'Setor: ' : 'Servidor(a) ou setor: ') + rotServ],
      total: `${lista.length.toLocaleString('pt-BR')} ${lista.length === 1 ? 'processo' : 'processos'}`,
    });
  }
  // Data da carga do BI da lista de pendentes (a mesma do texto da tela).
  function quandoPendentes() {
    const info = st.metas.pendInfo, doEnvio = info && info.envio ? st.metas.envios.find(x => x.id === info.envio) : null;
    return doEnvio ? dataHoraBR(Date.parse(doEnvio.carga_bi)) : info ? dataHoraBR(Date.parse(info.em)) : '—';
  }

  P.renderMetas = function () {
    const v = $('#v-metas');
    const foco = document.activeElement && document.activeElement.id;
    const pos = foco === 'metas-busca' ? document.activeElement.selectionStart : null;
    v.innerHTML = st.abaMetas === 'pendentes' ? telaPendentes() : telaVisao();
    if (foco === 'metas-busca') { const b = $('#metas-busca'); if (b) { b.focus(); if (pos != null) b.setSelectionRange(pos, pos); } }
  };

  const vm = $('#v-metas');
  let tBusca = null;
  vm.addEventListener('input', e => {
    if (e.target.id !== 'metas-busca') return;
    clearTimeout(tBusca); const val = e.target.value;
    tBusca = setTimeout(() => { st.fMetas.busca = val; st.fMetas.limite = LIMITE_PASSO; render(); }, 200);
  });
  vm.addEventListener('change', e => {
    if (e.target.id === 'metas-filtro-meta') { st.fMetas.meta = e.target.value; st.fMetas.limite = LIMITE_PASSO; render(); }
    else if (e.target.id === 'metas-filtro-inst') { st.fMetas.inst = e.target.value; st.fMetas.limite = LIMITE_PASSO; render(); }
    else if (e.target.id === 'metas-filtro-serv') { st.fMetas.serv = e.target.value; st.fMetas.limite = LIMITE_PASSO; render(); }
  });
  vm.addEventListener('click', async e => {
    const a = e.target.closest('[data-acao]'); if (!a) return;
    if (a.dataset.acao === 'copiar') {
      const n = a.dataset.n;
      try { await navigator.clipboard.writeText(n); toast('Número copiado: ' + n); }
      catch (err) { const r = document.createRange(); r.selectNodeContents(a); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast('Número selecionado. Use Ctrl+C para copiar.'); }
    } else if (a.dataset.acao === 'metas-mag') {
      // liga/desliga o botão: guarda o que está desligado (nada é lembrado entre acessos)
      const v = a.dataset.v;
      alternarMag(st.fMetas, v); st.fMetas.limite = LIMITE_PASSO; render();
      const b = document.querySelector(`#v-metas [data-acao="metas-mag"][data-v="${v}"]`); if (b) b.focus();
    } else if (a.dataset.acao === 'metas-mag-padrao') { st.fMetas.magOff = magPadrao(st.fMetas); st.fMetas.limite = LIMITE_PASSO; render(); }
    else if (a.dataset.acao === 'metas-mais') { st.fMetas.limite += LIMITE_PASSO; render(); }
    else if (a.dataset.acao === 'metas-xlsx') baixarPendentes();
  });

  // ---------- aba Gestão: envio das planilhas ----------
  const imp = () => (st.metasImp = st.metasImp || { resumo: null, pendentes: null, erroResumo: '', erroPendentes: '', carga: '', gravando: false, remover: null, m3: {} });

  // Meta 3 (opcional): sentenças homologatórias e sentenças de cada instância, lidas no Detalhamento do Portal BI.
  const CAMPOS_M3 = [['1º Grau', 'g1'], ['JEF', 'jef']];
  // Devolve {contagens: {inst:{h,s}} só com os pares válidos, erro: texto ou ''}.
  function lerM3() {
    const v = imp().m3 || {}, contagens = {}; let erro = '';
    for (const [inst, k] of CAMPOS_M3) {
      const h = String(v[k + 'h'] == null ? '' : v[k + 'h']).trim(), s = String(v[k + 's'] == null ? '' : v[k + 's']).trim();
      if (!h && !s) continue;
      const par = M.contagensValidas({ h, s });
      if (par) contagens[inst] = par;
      else erro = `Meta 3, ${inst}: informe as duas contagens como números inteiros, com as homologatórias menores ou iguais às sentenças (ou deixe os dois campos em branco).`;
    }
    return { contagens, erro };
  }

  // Meta 3 lida do BI pelo script de extração (não há mais campos para digitar): mostra o que veio.
  function linhaM3(m3) {
    const itens = Object.entries((m3 && m3.contagens) || {});
    if (!itens.length) return (imp().resumo || imp().pendentes) ? '<p class="small muted">Meta 3: sem contagens do BI neste envio (o cartão da Meta 3 fica sem a estimativa).</p>' : '';
    return `<p class="small">Meta 3 (lida do BI): ${itens.map(([inst, v]) => `${esc(inst)}: <b class="mono">${v.h.toLocaleString('pt-BR')}</b> homologatórias em <b class="mono">${v.s.toLocaleString('pt-BR')}</b> sentenças`).join(' · ')}.</p>`;
  }

  async function lerPlanilha(papel, arquivo) {
    const s = imp(), campo = papel === 'resumo' ? 'resumo' : 'pendentes', erro = papel === 'resumo' ? 'erroResumo' : 'erroPendentes';
    s[campo] = null; s[erro] = '';
    if (arquivo) {
      try {
        const x = await M.lerXlsx(await arquivo.arrayBuffer());
        s[campo] = Object.assign({ arquivo: arquivo.name, criadoEm: x.criadoEm, vara: st.vara }, papel === 'resumo' ? { dados: M.lerResumo(x.linhas, serventia()) } : { dados: M.lerPendentes(x.linhas, serventia()) });
      } catch (e) { s[erro] = e.message || 'Não consegui ler a planilha.'; }
    }
    render();
  }

  const cargaMs = () => { const c = imp().carga; const t = c ? new Date(c).getTime() : NaN; return isNaN(t) ? null : t; };
  function avisosEnvio() {
    const s = imp(), av = [];
    if (s.resumo && s.pendentes) av.push(...M.conferir({ criadoResumo: s.resumo.criadoEm, criadoPendentes: s.pendentes.criadoEm, cargaBi: cargaMs() }));
    const c = cargaMs();
    if (c != null) {
      const mais = st.metas.envios.find(x => Date.parse(x.carga_bi) > c);
      if (mais) av.push(`Já existe um envio de uma carga mais nova (${dataHoraBR(Date.parse(mais.carga_bi))}). Este envio entra no histórico, mas a lista de pendentes passa a ser a deste arquivo.`);
    }
    return av;
  }
  const jaEnviada = () => { const c = cargaMs(); return c != null && st.metas.envios.some(x => Math.abs(Date.parse(x.carga_bi) - c) < 60000); };

  function tabelaPrevia(r) {
    const linhas = M.METAS.filter(m => r.dados.metasLidas.includes(m.id)).map(m => {
      const vara = r.dados.vara ? r.dados.vara[m.id] : null, g = r.dados.instancias['1º Grau'] ? r.dados.instancias['1º Grau'][m.id] : null, j = r.dados.instancias.JEF ? r.dados.instancias.JEF[m.id] : null;
      return `<tr><td>${esc(m.nome)}</td><td class="n">${esc(M.pct(vara))}</td><td class="n">${esc(M.pct(g))}</td><td class="n">${esc(M.pct(j))}</td></tr>`;
    }).join('');
    return `<div class="tabela-wrap"><table><thead><tr><th>Meta</th><th>${esc(P.VARAS[st.vara].curto)}</th><th>1º Grau</th><th>JEF</th></tr></thead><tbody>${linhas}</tbody></table></div>`;
  }

  P.painelMetasGestao = function () {
    const s = imp(), r = s.resumo, p = s.pendentes;
    const avisos = avisosEnvio();
    const m3 = lerM3();
    const pronto = r && p && cargaMs() != null && !jaEnviada() && !s.gravando && !m3.erro;
    const prevRes = s.erroResumo ? `<div class="aviso erro">${esc(s.erroResumo)}</div>` : r ? `<div class="previa"><div class="small"><b>Resumo:</b> “${esc(r.arquivo)}”, ${esc(P.VARAS[st.vara].curto)}${r.criadoEm ? `, gerado em ${esc(dataHoraBR(r.criadoEm))}` : ''}.</div>${tabelaPrevia(r)}</div>` : '';
    if (p && !st.metas.outrosLido && !st.metas.carregandoOutros) { st.metas.carregandoOutros = true; carregarOutros().then(() => { st.metas.carregandoOutros = false; render(); }); }
    const semLista = p && st.metas.outrosLido ? (eh11() ? M.cruzarPendentes(p.dados.itens, [], [], st.metas.outros) : M.cruzarPendentes(p.dados.itens, st.filas, servidores(), st.metas.outros)).filter(it => !it.lista) : [];
    const alertaSem = semLista.length ? `<div class="aviso novo"><b>${semLista.length.toLocaleString('pt-BR')} ${semLista.length === 1 ? 'processo pendente não foi localizado' : 'processos pendentes não foram localizados'}</b> ${eh11() ? 'na lista do PJe da 11ª Vara' : 'nas listas dos servidores'}. ${semLista.length <= 12 ? 'Números: ' + semLista.map(it => esc(it.n)).join('; ') + '.' : 'Primeiros: ' + semLista.slice(0, 8).map(it => esc(it.n)).join('; ') + '… A lista completa fica na aba Pendentes (filtro “Não localizados”) depois de gravar.'} Isso não impede a gravação.</div>` : '';
    const prevPend = s.erroPendentes ? `<div class="aviso erro">${esc(s.erroPendentes)}</div>` : p ? `<div class="previa"><div class="small"><b>Pendentes por Meta:</b> “${esc(p.arquivo)}”${p.criadoEm ? `, gerado em ${esc(dataHoraBR(p.criadoEm))}` : ''}.</div>
        <div class="small"><b class="mono">${p.dados.total.toLocaleString('pt-BR')}</b> processos pendentes (${Object.entries(p.dados.porInstancia).map(([i, n]) => `${esc(i)}: <b class="mono">${n.toLocaleString('pt-BR')}</b>`).join(' · ')}). Por meta: ${Object.entries(p.dados.porMeta).filter(([, n]) => n > 0).map(([id, n]) => `${esc(nomeCurto(id))}: <b class="mono">${n.toLocaleString('pt-BR')}</b>`).join(' · ') || 'nenhuma'}.</div></div>` : '';
    const historico = st.metas.envios.slice(0, 8).map(x => `<tr><td>${esc(dataHoraBR(Date.parse(x.carga_bi)))}</td><td>${esc(dataHoraBR(Date.parse(x.enviado_em)))}</td><td class="n">${x.n_pendentes.toLocaleString('pt-BR')}</td><td>${s.remover === x.id
      ? `<button class="btn perigo" type="button" data-acao="metas-remover" data-id="${x.id}">Confirmar remoção</button> <button class="btn discreto" type="button" data-acao="metas-cancelar-remocao">Cancelar</button>`
      : `<button class="btn discreto" type="button" data-acao="metas-pedir-remocao" data-id="${x.id}">Remover</button>`}</td></tr>`).join('');
    return `<section class="painel">
      <h2>Enviar relatórios das Metas CNJ · ${esc(P.nomeVara())}</h2>
      <p>No Portal BI do TRF5 (painel “Metas (a partir de 2025)”), filtre pela serventia <b>${esc(serventia())}</b> e baixe em Excel, na mesma hora, os relatórios <b>Resumo</b> e <b>Pendentes por Meta</b>. Anote a “Última Carga” que aparece no canto superior direito do Portal BI. Os dois arquivos precisam ser da mesma carga.</p>
      <label class="campo"><span>Relatório “Resumo” (.xlsx)</span><input type="file" id="metas-arq-resumo" accept=".xlsx"></label>
      <label class="campo"><span>Relatório “Pendentes por Meta” (.xlsx)</span><input type="file" id="metas-arq-pend" accept=".xlsx"></label>
      <label class="campo"><span>Última Carga do Portal BI (data e hora)</span><input type="datetime-local" id="metas-carga" value="${esc(s.carga)}"></label>
      ${linhaM3(m3)}
      ${m3.erro ? `<div class="aviso erro">${esc(m3.erro)}</div>` : ''}
      ${prevRes}${prevPend}${alertaSem}
      ${jaEnviada() ? '<div class="aviso erro">Essa carga já foi enviada. Se for um reenvio, remova antes o envio anterior da lista abaixo.</div>' : ''}
      ${avisos.map(a => `<div class="aviso novo">${esc(a)}</div>`).join('')}
      <div class="linha-botoes">
        <button class="btn primario" type="button" data-acao="metas-gravar" ${pronto ? '' : 'disabled'}>${s.gravando ? 'Gravando…' : 'Gravar metas'}</button>
        ${r || p || s.carga ? '<button class="btn" type="button" data-acao="metas-cancelar">Limpar</button>' : ''}
      </div>
      ${historico ? `<h3>Últimos envios</h3><div class="tabela-wrap"><table><thead><tr><th>Carga do Portal BI</th><th>Enviado em</th><th>Pendentes</th><th></th></tr></thead><tbody>${historico}</tbody></table></div>` : ''}
    </section>`;
  };

  async function gravarMetas() {
    const s = imp();
    if (!s.resumo || !s.pendentes || cargaMs() == null || s.gravando || jaEnviada() || lerM3().erro) return;
    // arquivo lido com a outra vara escolhida (o Gestor trocou a vara depois de ler): não grava
    if (s.resumo.vara !== st.vara || s.pendentes.vara !== st.vara) { toast('Os relatórios foram lidos para outra vara. Leia de novo.'); return; }
    s.gravando = true; render();
    const sb = st.sb;
    let id = null, gravou = false;
    try {
      const pd = s.pendentes.dados;
      const envio = {
        vara: st.vara, enviado_por: st.email, carga_bi: iso(cargaMs()), n_pendentes: pd.total,
        resumo: Object.assign({ vara: s.resumo.dados.vara, instancias: s.resumo.dados.instancias, metasLidas: s.resumo.dados.metasLidas }, Object.keys(lerM3().contagens).length ? { contagens3: lerM3().contagens } : {}),
        arquivos: {
          resumo: { nome: s.resumo.arquivo, criadoEm: s.resumo.criadoEm },
          pendentes: { nome: s.pendentes.arquivo, criadoEm: s.pendentes.criadoEm, total: pd.total, porMeta: pd.porMeta, porInstancia: pd.porInstancia },
        },
      };
      const ins = await sb.from('metas_envios').insert(envio).select('id').single();
      if (ins.error) throw ins.error;
      id = ins.data.id;
      const { error } = await sb.from('metas_pendentes').upsert({ id: st.vara === '11V' ? 11 : 1, vara: st.vara, envio_id: id, atualizado_em: iso(Date.now()), itens: pd.itens }, { onConflict: 'id' });
      if (error) throw error;
      toast('Metas CNJ gravadas.');
      st.metasImp = null; st.metas.pend = null; st.metas.pendEnvio = null;
      await P.carregar();
      gravou = true;
    } catch (e) {
      if (id != null) { try { await sb.from('metas_envios').delete().eq('id', id); } catch (e2) { console.error(e2); } }
      falha(e); s.gravando = false;
    }
    render();
    return gravou;
  }

  async function removerEnvio(id) {
    const { error } = await st.sb.from('metas_envios').delete().eq('id', id);
    if (error) throw error;
    imp().remover = null; st.metas.pend = null; st.metas.pendEnvio = null;
    toast('Envio removido.'); await P.carregar(); render();
  }

  // Ganchos do painel "Atualizar dados do BI" (extração única e "Gravar tudo")
  P.metasDefinirM3 = c => { const o = {}; for (const k of ['g1h', 'g1s', 'jefh', 'jefs']) if (c && c[k] != null) o[k] = String(c[k]); imp().m3 = o; };
  P.metasPronto = () => { const s = imp(); return !!(s.resumo && s.pendentes && cargaMs() != null && !jaEnviada() && !s.gravando && !lerM3().erro); };
  P.metasMotivo = () => {
    const s = imp();
    if (!s.resumo || !s.pendentes) return 'os dois relatórios ainda não foram lidos';
    if (cargaMs() == null) return 'falta a Última Carga do BI';
    if (jaEnviada()) return 'essa carga do BI já foi enviada';
    const e = lerM3().erro; return e || '';
  };
  P.metasGravar = async () => { if (!P.metasPronto()) return false; return !!(await gravarMetas()); };

  const vg = $('#v-gestao');
  vg.addEventListener('change', e => {
    if (e.target.id === 'metas-arq-resumo') lerPlanilha('resumo', e.target.files && e.target.files[0]);
    else if (e.target.id === 'metas-arq-pend') lerPlanilha('pendentes', e.target.files && e.target.files[0]);
    else if (e.target.id === 'metas-carga') { imp().carga = e.target.value; render(); }
  });
  vg.addEventListener('input', e => {
    if (e.target.id === 'metas-carga') imp().carga = e.target.value;
  });
  vg.addEventListener('click', async e => {
    const a = e.target.closest('[data-acao]'); if (!a || !a.dataset.acao.startsWith('metas-')) return;
    try {
      if (a.dataset.acao === 'metas-gravar') await gravarMetas();
      else if (a.dataset.acao === 'metas-cancelar') { st.metasImp = null; render(); }
      else if (a.dataset.acao === 'metas-pedir-remocao') { imp().remover = Number(a.dataset.id); render(); }
      else if (a.dataset.acao === 'metas-cancelar-remocao') { imp().remover = null; render(); }
      else if (a.dataset.acao === 'metas-remover') await removerEnvio(Number(a.dataset.id));
    } catch (err) { falha(err); }
  });
})();
