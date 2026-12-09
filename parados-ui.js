/* Fila de Trabalho da Vara — área "Processos Parados" (só gestor, diretor e magistrado(a)): processos dos setores do painel
   e das tarefas fora das filas há mais dias que o limite. Os dados são os das filas e os de fora_vara.parados, gravados no
   envio do PJe+R; a regra está em R.linhasPorSetor (regras.js). */
(function () {
  'use strict';
  const P = window.PAINEL;
  if (!P || !P.render) return;
  const { st, R, esc, toast, dataBR, dataHoraBR, ms, nomeDe, faixaMagHTML, magPassa, magOffDe, alternarMag, magPadrao, letraMagHTML, numeroHTML, MAGISTRADOS, SETORES, NOME_SETOR } = P;
  const $ = sel => document.querySelector(sel);
  const render = () => P.render();
  const nBR = n => Number(n || 0).toLocaleString('pt-BR');
  const LIMITE_PADRAO = 120;
  const CHAVES_SETOR = SETORES.map(s => s[0]);
  const podeVer = () => P.PERFIS_PARADOS.includes(st.perfil);
  const processos = ls => new Set(ls.map(l => R.soDigitos(l.n))).size;
  const acima = (l, limite) => l.dias != null && l.dias > limite;

  // Tarefas fora das filas (fora_vara.parados): lidas ao abrir a área e de novo quando chega uma lista nova do PJe+R.
  // 11ª Vara (sem filas): a lista inteira vem de vara_lista.parados, com o setor de cada tarefa (um dos 4 da 11ª).
  const eh11 = () => st.vara === '11V';
  const extPorVara = { '2V': { itens: [], em: null, lidoLista: -1, carregando: false, erro: false }, '11V': { itens: [], em: null, lidoLista: -1, carregando: false, erro: false } };
  const extDe = () => extPorVara[st.vara] || extPorVara['2V'];
  async function carregarExtras(ultimaLista) {
    const vara = st.vara, ext = extPorVara[vara];
    ext.carregando = true;
    try {
      const { data, error } = vara === '11V' ? await st.sb.from('vara_lista').select('parados,importado_em').eq('vara', '11V').maybeSingle()
        : await st.sb.from('fora_vara').select('parados,importado_em').eq('id', 1).maybeSingle();
      if (error) throw error;
      ext.itens = (data && data.parados) || []; ext.em = data ? ms(data.importado_em) : null; ext.erro = false;
    } catch (e) { console.error(e); ext.erro = true; }
    ext.lidoLista = ultimaLista; ext.carregando = false;
    if (st.area === 'parados') render();
  }
  P.paradosRecarregar = () => { extPorVara['2V'].lidoLista = -1; };
  const antesVL = P.varaListaMudou;
  P.varaListaMudou = () => { extPorVara['11V'].lidoLista = -1; if (antesVL) antesVL(); if (st.area === 'parados') render(); };

  // Nome do setor: os seis do painel pelo nome de sempre; os de fora das filas pelo "Setor responsável" da tarefa.
  // Se um nome de fora repetir o de um setor do painel (ex.: tarefa de Secretaria sem a etiqueta exigida), ganha "(fora das filas)".
  const NOMES_PAINEL = new Set(SETORES.map(s => R.normTexto(s[1])));
  let rotExtras = new Map();
  const NOME_S11 = Object.assign(Object.fromEntries(R.SETORES_11), { [R.SEM_CADASTRO_11]: 'Sem cadastro' });
  const rotuloSetor = s => (eh11() ? NOME_S11[s] : NOME_SETOR[s]) || rotExtras.get(s) || '';
  function nomearExtras(base) {
    rotExtras = new Map();
    for (const l of base) if (l.rotSetor && !rotExtras.has(l.s)) rotExtras.set(l.s, NOMES_PAINEL.has(R.normTexto(l.rotSetor)) ? l.rotSetor + ' (fora das filas)' : l.rotSetor);
  }
  // Ordem das opções de fora das filas: alfabética, com "Sem cadastro" e "Sem setor responsável" no fim.
  const FIM = [R.SETOR_SEM_CADASTRO, 'Sem setor responsável'].map(x => 'x:' + R.normTexto(x));
  const ordemExtra = (a, b) => (FIM.indexOf(a) - FIM.indexOf(b)) || rotuloSetor(a).localeCompare(rotuloSetor(b), 'pt-BR');
  const BALAO_SEM_SERVIDOR = 'Tarefa sem fila de servidor no painel';

  // Planilha (.xlsx) no padrão do painel (P.baixarPlanilha): a lista da última tela desenhada (mesmos filtros e mesma ordem).
  const BALAO_XLSX = P.BALAO_PLANILHA('os processos');
  let listaAtual = [];
  const COLUNAS_XLSX = [
    { t: 'Número do processo', largura: 27 }, { t: 'Magistrado(a)', largura: 13 }, { t: 'Situação', largura: 22 }, { t: 'Classe', largura: 14 },
    { t: 'Tarefa', largura: 48 }, { t: 'Setor', largura: 22 }, { t: 'Data de chegada', tipo: 'data', largura: 15 }, { t: 'Dias na tarefa', tipo: 'numero', largura: 14 },
    { t: 'Servidor(a) responsável', largura: 30 },
  ];
  // Data e hora da lista do PJe em uso: o envio mais recente gravado nas filas.
  const dataLista = () => eh11() ? (extDe().em || 0) : st.filas.reduce((m, r) => Math.max(m, ms(r.importado_em) || 0), 0);
  const situacaoTexto = l => [l.tipo === 'urgente' && 'Urgente', l.tipo === 'prioritaria' && 'Prioritária', l.sg && 'Sigiloso', l.concluido && 'Concluído pelo(a) servidor(a)'].filter(Boolean).join('; ');
  function baixarPlanilha() {
    const f = st.fParados, ls = listaAtual, lista = dataLista();
    const linhas = ls.map(l => [l.n, ({ T: 'Titular', S: 'Substituta' })[l.mag] || '', situacaoTexto(l), l.c || '', l.t || '', rotuloSetor(l.s), l.ch, l.dias, ...(eh11() ? [] : [l.resp ? nomeDe(l.resp) : ''])]);
    // Só os filtros escolhidos (padrão do painel); o limite de dias, ou "Mostrar todos", sempre aparece, porque define a lista.
    P.baixarPlanilha({
      arquivo: 'processos-parados-' + (eh11() ? '11a-vara-' : '') + (rotuloSetor(f.setor) || 'todos'), titulo: 'Processos Parados', aba: f.todos ? 'Todos' : 'Parados', colunas: eh11() ? COLUNAS_XLSX.slice(0, -1) : COLUNAS_XLSX, linhas,
      fonte: 'Lista do PJe: ' + (lista ? dataHoraBR(lista) : 'ainda não enviada'),
      filtros: [P.textoMagistrados(f), f.setor && 'Setor: ' + rotuloSetor(f.setor), f.servidor && 'Servidor(a): ' + nomeDe(f.servidor),
        f.todos ? 'Todos os processos (Mostrar todos)' : `Parados há mais de ${nBR(f.limite)} dias`],
      total: totalLista(ls),
    });
  }

  // Mesma ordem e mesmos nomes da Fila de Trabalho; Setor depois de Tarefa; Dias na tarefa e Servidor responsável em seguida.
  const COLUNAS = [
    ['n', 'Número do processo'], ['c', 'Classe'], ['t', 'Tarefa'], ['s', 'Setor'], ['ch', 'Data de chegada'], ['dias', 'Dias na tarefa', 'n'], ['resp', 'Servidor responsável'],
  ];
  const valorOrdem = (l, c) => (c === 'resp' ? (l.resp ? nomeDe(l.resp) : '') : c === 's' ? rotuloSetor(l.s) : l[c]);
  function ordenar(ls, f) {
    const dir = f.dir;
    return [...ls].sort((a, b) => {
      const x = valorOrdem(a, f.ordem), y = valorOrdem(b, f.ordem);
      const vazioX = x == null || x === '', vazioY = y == null || y === '';
      if (vazioX || vazioY) return vazioX === vazioY ? 0 : vazioX ? 1 : -1; // sem valor fica sempre no fim
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'pt-BR');
      return (c * dir) || (b.dias || 0) - (a.dias || 0) || String(a.n).localeCompare(String(b.n));
    });
  }

  const BALAO_CONCLUIDO = 'O servidor marcou como concluído no painel, mas o processo continua nesta tarefa do PJe';
  function selos(l) {
    const s = [];
    if (l.tipo === 'urgente') s.push('<span class="selo urgente">Urgente</span>');
    if (l.tipo === 'prioritaria') s.push('<span class="selo prioritaria">Prioritária</span>');
    if (l.sg) s.push('<span class="selo sigilo">Sigiloso</span>');
    if (l.concluido) s.push(`<span class="selo feito" tabindex="0" role="note" data-balao="${BALAO_CONCLUIDO}" aria-description="${BALAO_CONCLUIDO}">Concluído pelo servidor</span>`);
    return s.length ? `<div class="selos">${s.join('')}</div>` : '';
  }

  function linhaHTML(l, limite, semResp) {
    return `<tr${acima(l, limite) ? '' : ' class="par-abaixo"'}>
      <td class="nowrap"><button type="button" class="num" data-acao="copiar" data-n="${esc(l.n)}" data-balao="Copiar número" aria-description="Copiar número">${numeroHTML(l.n)}${letraMagHTML(l.mag)}</button>${selos(l)}${window.PAINEL.etiquetaRecomendacao ? window.PAINEL.etiquetaRecomendacao(l) : ''}</td>
      <td>${esc(l.c || '—')}</td><td>${esc(l.t || '—')}</td><td>${esc(rotuloSetor(l.s) || '—')}</td><td class="nowrap">${l.ch ? dataBR(l.ch) : '—'}</td>
      <td class="n par-dias">${l.dias == null ? '—' : nBR(l.dias)}</td>${semResp ? '' : `<td>${l.resp ? esc(nomeDe(l.resp)) : `<span class="muted" tabindex="0" role="note" data-balao="${BALAO_SEM_SERVIDOR}" aria-description="${BALAO_SEM_SERVIDOR}">—</span>`}</td>`}</tr>`;
  }

  function resumoTarefas(todos, limite) {
    const m = new Map();
    for (const l of todos) {
      const g = m.get(l.t) || m.set(l.t, { t: l.t, total: 0, parados: 0, maior: 0 }).get(l.t);
      g.total++;
      if (acima(l, limite)) { g.parados++; g.maior = Math.max(g.maior, l.dias); }
    }
    const gs = [...m.values()].filter(g => g.parados).sort((a, b) => b.parados - a.parados || b.maior - a.maior || String(a.t).localeCompare(String(b.t), 'pt-BR'));
    if (!gs.length) return '';
    const pct = g => Math.round((g.parados / g.total) * 100) + '%';
    return `<section class="painel largo"><h3>Onde se concentram</h3><div class="tabela-wrap"><table class="par-tabela"><thead><tr><th>Tarefa</th><th class="n">Total na tarefa</th><th class="n">Parados</th><th class="n">% parado</th><th class="n">Mais antigo (dias)</th></tr></thead><tbody>
      ${gs.map(g => `<tr><td>${esc(g.t || '—')}</td><td class="n">${nBR(g.total)}</td><td class="n">${nBR(g.parados)}</td><td class="n">${pct(g)}</td><td class="n">${nBR(g.maior)}</td></tr>`).join('')}
      </tbody></table></div></section>`;
  }

  // Gráfico por servidor (só em Secretaria e Triagem inicial): processos da lista de cada servidor do setor, com os outros filtros
  // aplicados, menos o de servidor; o servidor escolhido no filtro fica em destaque.
  const SETORES_GRAFICO = ['secretaria', 'triagem'];
  function graficoServidores(ls, f) {
    const n = contarPor(ls.filter(l => l.resp), 'resp');
    const gs = [...n].sort((a, b) => b[1] - a[1] || nomeDe(a[0]).localeCompare(nomeDe(b[0]), 'pt-BR'));
    if (!gs.length) return '';
    const max = gs[0][1] || 1;
    return `<section class="painel largo"><div class="par-rank">${gs.map(([id, v]) =>
      `<div class="par-rank-lin${id === f.servidor ? ' escolhido' : ''}"><span class="par-rank-nome">${esc(nomeDe(id))}</span><span class="prod-barra"><i style="width:${(v / max) * 100}%"></i></span><b class="mono">${nBR(v)}</b></div>`).join('')}</div></section>`;
  }

  // 11ª Vara, todos os setores: gráfico com os processos de cada setor (com os outros filtros aplicados).
  function graficoSetores(ls) {
    const n = contarPor(ls, 's');
    const gs = [...n].sort((a, b) => b[1] - a[1] || rotuloSetor(a[0]).localeCompare(rotuloSetor(b[0]), 'pt-BR'));
    if (!gs.length) return '';
    const max = gs[0][1] || 1;
    return `<section class="painel largo"><div class="par-rank">${gs.map(([id, v]) =>
      `<div class="par-rank-lin"><span class="par-rank-nome">${esc(rotuloSetor(id))}</span><span class="prod-barra"><i style="width:${(v / max) * 100}%"></i></span><b class="mono">${nBR(v)}</b></div>`).join('')}</div></section>`;
  }

  // Opções de um filtro: só as que têm processos, com a quantidade. A opção já escolhida fica no menu mesmo com zero.
  const opcaoHTML = (x, rot, n, atual) => `<option value="${esc(x)}"${x === atual ? ' selected' : ''}>${esc(rot)} (${nBR(n)})</option>`;
  function contarPor(ls, campo) {
    const grupos = new Map();
    for (const l of ls) (grupos.get(l[campo]) || grupos.set(l[campo], new Set()).get(l[campo])).add(R.soDigitos(l.n));
    return new Map([...grupos].map(([k, nums]) => [k, nums.size]));
  }
  // Processos da lista; se algum estiver em duas tarefas, avisa as linhas, para a tabela não parecer maior que o total.
  function totalLista(ls) {
    const n = processos(ls), txt = `${nBR(n)} ${n === 1 ? 'processo' : 'processos'}`;
    return n === ls.length ? txt : `${txt} em ${nBR(ls.length)} linhas`;
  }

  function tela() {
    const f = st.fParados;
    const ext = extDe(), so11 = eh11();
    const base = so11 ? R.linhasDaVara(ext.itens)
      : R.linhasPorSetor({ filas: st.filas, extras: ext.itens, setores: CHAVES_SETOR, tarefas: st.mapaTarefas, marcas: P.marcasVigentesTodas(), urgencias: st.urgencias, prazos: P.prazosRetorno() });
    if (so11) rotExtras = new Map(); else nomearExtras(base);
    const nenhumMag = magOffDe(f).length >= MAGISTRADOS.length;
    // ign: o filtro que fica de fora, para contar as opções dele com os outros aplicados.
    const passa = (l, ign) => (ign === 'mag' || (!nenhumMag && magPassa(f, l.mag)))
      && (ign === 'setor' || !f.setor || l.s === f.setor)
      && (ign === 'servidor' || !f.servidor || l.resp === f.servidor);
    const naLista = l => f.todos || acima(l, f.limite);
    const todos = base.filter(l => passa(l));
    const parados = todos.filter(l => acima(l, f.limite));
    const lista = ordenar(f.todos ? todos : parados, f);
    listaAtual = nenhumMag ? [] : lista;
    const nProc = processos(todos), nPar = processos(parados);
    const maior = todos.reduce((m, l) => Math.max(m, l.dias || 0), 0);
    const ultimaLista = dataLista();
    const faixa = faixaMagHTML(f, letra => processos(base.filter(l => l.mag === letra && passa(l, 'mag'))), 'par-', 'rot-mag-parados');
    const nSetor = contarPor(base.filter(l => passa(l, 'setor') && naLista(l)), 's');
    const nServ = contarPor(base.filter(l => passa(l, 'servidor') && naLista(l)), 'resp');
    // Setores: os seis do painel, divisória e os setores das tarefas fora das filas.
    const setoresTela = so11 ? [...R.SETORES_11, [R.SEM_CADASTRO_11, 'Sem cadastro']] : SETORES;
    const opSetores = setoresTela.filter(([x]) => nSetor.get(x) || x === f.setor).map(([x, rot]) => opcaoHTML(x, rot, nSetor.get(x) || 0, f.setor)).join('');
    const idsExtra = new Set([...nSetor.keys()].filter(x => rotExtras.has(x))); if (f.setor && !so11 && !NOME_SETOR[f.setor]) idsExtra.add(f.setor);
    const opExtras = [...idsExtra].sort(ordemExtra).map(x => opcaoHTML(x, rotuloSetor(x) || x.slice(2), nSetor.get(x) || 0, f.setor)).join('');
    const idsServ = new Set([...nServ.keys()].filter(Boolean)); if (f.servidor) idsServ.add(f.servidor);
    const opServ = [...idsServ].sort((a, b) => nomeDe(a).localeCompare(nomeDe(b), 'pt-BR')).map(id => opcaoHTML(id, nomeDe(id), nServ.get(id) || 0, f.servidor)).join('');
    const nomeSetor = rotuloSetor(f.setor);
    const th = ([c, r, cls]) => `<th${cls ? ` class="${cls}"` : ''} aria-sort="${f.ordem === c ? (f.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" class="prod-th" data-acao="par-ordem" data-campo="${c}">${r}${f.ordem === c ? (f.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
    const tituloLista = f.todos ? (nomeSetor ? `Todos os processos de ${nomeSetor}` : 'Todos os processos') : `Parados há mais de ${nBR(f.limite)} dias`;
    const corpo = nenhumMag ? '<div class="vazio"><p>Selecione ao menos um(a) magistrado(a).</p></div>'
      : !lista.length ? `<div class="vazio"><p>${f.todos ? 'Nenhum processo com esses filtros.' : `Nenhum processo com esses filtros há mais de ${nBR(f.limite)} dias.`}</p></div>`
      : `${resumoTarefas(todos, f.limite)}<section class="painel largo"><h3>${esc(tituloLista)}</h3><div class="tabela-wrap"><table class="par-tabela"><thead><tr>${(so11 ? COLUNAS.slice(0, -1) : COLUNAS).map(th).join('')}</tr></thead><tbody>${lista.map(l => linhaHTML(l, f.limite, so11)).join('')}</tbody></table></div></section>`;
    return `<div class="contagens par-contagens">
        <div class="tile"><span>${esc(nomeSetor ? `Processos em ${nomeSetor}` : 'Processos')}</span><b>${nBR(nProc)}</b></div>
        <div class="tile"><span>Parados há mais de ${nBR(f.limite)} dias</span><b>${nBR(nPar)}</b></div>
        <div class="tile"><span>% parado</span><b>${nProc ? (nPar / nProc * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '0,0'}%</b></div>
        <div class="tile"><span>Maior tempo (dias)</span><b>${nBR(maior)}</b></div>
      </div>
      <p class="atualizacao">Lista do PJe: ${ultimaLista ? dataHoraBR(ultimaLista) : 'ainda não enviada'} · ${so11 ? 'Setor pela tarefa, conforme o cadastro do Gestor (tarefas marcadas como “Ignorar” não entram)' : 'Inclui as tarefas fora das filas (menos as desmarcadas em “Nos Parados” na tabela de tarefas)'} · Dias contados desde a chegada na tarefa · Clique no número para copiar.</p>
      ${ext.erro ? '<div class="aviso">Não consegui ler agora os processos das tarefas fora das filas; a tela mostra só os das filas.</div>' : ''}
      ${faixa}
      <div class="filtros par-filtros">
        <select id="par-setor" class="sel-linhas" aria-label="Filtrar por setor"><option value="">Todos os setores</option>${opSetores}${opExtras ? '<hr>' + opExtras : ''}</select>
        ${so11 ? '' : `<select id="par-servidor" aria-label="Filtrar por servidor"><option value="">Todos os servidores</option>${opServ}</select>`}
        <label class="campo"><span>Parado há mais de</span><input type="number" id="par-limite" min="0" step="1" value="${f.limite}"><span>dias</span></label>
        <button type="button" class="btn" data-acao="par-todos" aria-pressed="${f.todos}">${f.todos ? 'Mostrar só os parados' : 'Mostrar todos'}</button>
        ${f.limite !== LIMITE_PADRAO ? `<button type="button" class="btn discreto" data-acao="par-limite-padrao">Voltar a ${LIMITE_PADRAO} dias</button>` : ''}
        <span class="direita"><span class="small muted mono">${totalLista(lista)}</span><button type="button" class="btn" data-acao="par-xlsx"${lista.length && !nenhumMag ? '' : ' disabled'} data-balao="${BALAO_XLSX}" data-balao-dir="dir" aria-description="${BALAO_XLSX}">Baixar planilha</button></span>
      </div>
      ${!nenhumMag && !so11 && SETORES_GRAFICO.includes(f.setor) ? graficoServidores(base.filter(l => passa(l, 'servidor') && naLista(l)), f) : ''}
      ${!nenhumMag && so11 && !f.setor ? graficoSetores(base.filter(l => passa(l, 'setor') && naLista(l))) : ''}
      ${corpo}`;
  }

  // A atualização automática do painel só redesenha se algo mudou: não tira o foco de quem está digitando o limite.
  let ultimoHtml = '';
  P.renderParados = function () {
    const tl = $('#v-parados');
    if (!podeVer()) { tl.innerHTML = '<div class="vazio"><h2>Processos Parados</h2><p>Esta área é restrita ao gestor, ao diretor e ao(à) magistrado(a).</p></div>'; ultimoHtml = ''; return; }
    const ext = extDe(), ultimaLista = eh11() ? 0 : dataLista();
    if (!ext.carregando && ext.lidoLista !== ultimaLista) carregarExtras(ultimaLista);
    const h = tela();
    if (h === ultimoHtml && tl.innerHTML) return;
    ultimoHtml = h; tl.innerHTML = h;
  };

  const v = $('#v-parados');
  v.addEventListener('click', async e => {
    const a = e.target.closest('[data-acao]'); if (!a) return;
    const f = st.fParados, acao = a.dataset.acao;
    if (acao === 'copiar') {
      const n = a.dataset.n;
      try { await navigator.clipboard.writeText(n); toast('Número copiado: ' + n); }
      catch (err) { const r = document.createRange(); r.selectNodeContents(a); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast('Número selecionado. Use Ctrl+C para copiar.'); }
    } else if (acao === 'par-mag') {
      const l = a.dataset.v; alternarMag(f, l); render();
      const b = v.querySelector(`[data-acao="par-mag"][data-v="${l}"]`); if (b) b.focus();
    } else if (acao === 'par-mag-padrao') { f.magOff = magPadrao(f); render(); }
    else if (acao === 'par-todos') { f.todos = !f.todos; render(); const b = v.querySelector('[data-acao="par-todos"]'); if (b) b.focus(); }
    else if (acao === 'par-xlsx') baixarPlanilha();
    else if (acao === 'par-limite-padrao') { f.limite = LIMITE_PADRAO; render(); }
    else if (acao === 'par-ordem') {
      const c = a.dataset.campo;
      if (f.ordem === c) f.dir = -f.dir; else { f.ordem = c; f.dir = c === 'dias' ? -1 : 1; }
      render();
      const b = v.querySelector(`[data-acao="par-ordem"][data-campo="${c}"]`); if (b) b.focus();
    }
  });
  v.addEventListener('change', e => {
    const f = st.fParados, id = e.target.id;
    if (id === 'par-setor') f.setor = e.target.value;
    else if (id === 'par-servidor') f.servidor = e.target.value;
    else if (id === 'par-limite') {
      const n = Math.floor(Number(e.target.value));
      f.limite = e.target.value !== '' && Number.isFinite(n) && n >= 0 ? n : LIMITE_PADRAO;
    } else return;
    render();
    const b = document.getElementById(id); if (b) b.focus();
  });
})();
