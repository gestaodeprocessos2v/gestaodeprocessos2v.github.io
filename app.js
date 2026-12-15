/* Fila de Trabalho da Vara: página estática (GitHub Pages) + Supabase (login Google e banco com RLS).
   Parte 1: início, login, dados, fila e painel geral. A Gestão está em gestao.js. */
(function () {
  'use strict';
  const R = window.Regras;
  const CFG = window.PAINEL_CONFIG;
  const SETORES = [
    ['secretaria', 'Secretaria'], ['triagem', 'Triagem inicial'], ['comunicacao', 'Comunicação'],
    ['pagamentos', 'Pagamentos'], ['pericia', 'Perícia'], ['audiencia', 'Audiência'],
  ];
  const NOME_SETOR = Object.fromEntries(SETORES);
  // Tipos de pessoa com fila própria. Estagiários e residentes podem devolver; servidores podem enviar.
  const TIPOS = [['servidor', 'Servidores', 'Servidor'], ['estagiario', 'Estagiários', 'Estagiário'], ['residente', 'Residentes', 'Residente'], ['diretor', 'Diretor de Secretaria', 'Diretor de Secretaria'], ['eventual', 'Servidores eventuais', 'Servidor eventual']];
  const GESTOR_ID = R.GESTOR_ID;
  const ROTULO_TIPO = Object.fromEntries(TIPOS.map(t => [t[0], t[2]]));
  const PERFIS = {
    gestor: 'Gestor', servidor: 'Servidor', estagiario: 'Estagiário', residente: 'Residente',
    magistrado: 'Magistrado(a)', diretor: 'Diretor de Secretaria', visitante: 'Visitante', eventual: 'Servidor eventual',
  };
  const COM_FILA = ['servidor', 'estagiario', 'residente', 'diretor'];
  // Servidor eventual: sem fila própria nem divisão por dígito; trabalha os processos dos setores marcados pelo Gestor em
  // "Pessoas com fila" (R.setoresDoEventual; sem marcação, Comunicação e Pagamentos), de todos os servidores.
  const DIA = 86400000;
  const LIMITE_NORMAL = 300;
  // Varas (dezembro de 2026): a 2ª tem todas as áreas; a 11ª, só Metas CNJ, Produtividade, Processos Parados e Inspeção Integrada,
  // com dados totalmente separados (coluna vara no banco). Quem vê cada vara: acesso.varas (Gestor: as duas).
  const VARAS = {
    '2V': { id: '2V', nome: '2ª Vara Federal', curto: '2ª Vara', serventia: 'PB - 2ª Vara Federal' },
    '11V': { id: '11V', nome: '11ª Vara Federal', curto: '11ª Vara', serventia: 'PB - 11ª Vara Federal' },
  };
  const ORDEM_VARAS = ['2V', '11V'];
  // Áreas que mudam com a vara escolhida (as demais são sempre da 2ª).
  const AREAS_VARA = ['metas', 'produtividade', 'parados', 'inspecao'];

  const st = {
    sb: null, estado: 'carregando', erro: '',
    email: '', perfil: '', nome: '', pessoa: '', magistrado: '', verProd: false,
    varas: ['2V'], vara: '2V', porVara: {}, tarefas11: [], rascTarefas11: null, tarefas11Alteradas: false,
    config: null, rascunho: null,
    tarefas: [], mapaTarefas: new Map(), tarefasEm: null, rascTarefas: null, tarefasAlteradas: false,
    filtroTabela: { busca: '', painel: '' },
    etiquetasPrioridade: [], rascEtPri: [], etPriAlteradas: false, classesProc: [],
    resumo: null, jd: null,
    filas: [], urgencias: [], devolucoes: [], marcas: {}, anotacoes: {}, dispensas: {}, acessos: [], negados: [],
    ver: 0, cache: { ver: -1, m: {} },
    versoes: null, marcasAte: null, urgRows: [], carregadoEm: 0, atualizacaoCfg: {},
    aba: 'fila', verComo: '', area: 'fila', menuAreas: false,
    abaMetas: 'visao', abaProd: 'resumo', prod: null, abaEmails: 'emsub', emails: null, ajuda: null, metas: { envios: [], pend: null, pendEnvio: null, carregando: false, erro: false }, fMetas: { meta: '', inst: '', busca: '', limite: 300 }, metasImp: null, fParados: { setor: 'secretaria', servidor: '', limite: 120, todos: false, ordem: 'dias', dir: -1, magOff: null }, fInspecao: { lista: '', prio: '', setor: '', ordem: 'prio', dir: 1, limite: 300, magOff: null }, inspecao: null, abaInspecao: 'inslista', inspUrg: new Map(), inspUrgDe: undefined,
    vis: {
      fila: { busca: '', tarefa: '', concl: false, limite: LIMITE_NORMAL, pessoa: '', visao: '', etiqueta: '', jd: '', magOff: null },
      geral: { busca: '', tarefa: '', concl: false, limite: LIMITE_NORMAL, pessoa: '', visao: '', etiqueta: '', jd: '', magOff: null },
      gestor: { busca: '', tarefa: '', concl: false, limite: LIMITE_NORMAL, pessoa: '', visao: '', etiqueta: '', jd: '', magOff: null },
      eventual: { busca: '', setor: '', tarefa: '', concl: false, limite: LIMITE_NORMAL, pessoa: '', visao: '', etiqueta: '', jd: '', magOff: null },
    },
    gOculta: false, gBase: 0, duAberta: false, novaUrgDir: { numero: '', setor: 'secretaria', responsavel: '', motivo: '' },
    anotando: null, notaRascunho: '', confirmaNota: null, devolvendo: null, devMotivo: '', modal: null,
    ultimaVisita: 0, importacao: null, gravando: false, confirmarRemocao: null,
    novaUrgencia: null, novaPessoa: '', rascOutros: null,
  };
  window.PAINEL = { st, R, SETORES, NOME_SETOR, TIPOS, ROTULO_TIPO, PERFIS, DIA, VARAS, ORDEM_VARAS, AREAS_VARA };

  const $ = sel => document.querySelector(sel);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ms = v => (v ? Date.parse(v) : null);
  const iso = t => new Date(t).toISOString();
  const dataBR = t => t ? new Date(t).toLocaleDateString('pt-BR') : '—';
  const dataHoraBR = t => t ? new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
  const dias = t => t ? Math.max(0, Math.floor((Date.now() - t) / DIA)) : null;
  function guardar(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sem armazenamento local */ } }
  function ler(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

  let toastTimer = null;
  // Linhas e filtros da última Fila/Geral/Eventual desenhada, para o botão "Baixar planilha" levar exatamente o que está na tela.
  let planilhaFila = null;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3800);
  }

  const pessoas = () => (st.config && st.config.pessoas) || [];
  // Nome do Gestor: vem da configuração (o repositório é público e não guarda nomes). Em branco, fica só "Gestor".
  const rotuloGestor = () => { const n = String((st.config && st.config.nomeGestor) || '').trim(); return n ? `Gestor (${n})` : 'Gestor'; };
  const nomes = () => Object.assign({ [GESTOR_ID]: rotuloGestor() }, Object.fromEntries(pessoas().map(p => [p.id, p.nome])));
  const nomeDe = id => nomes()[id] || id || '—';
  const tipoDe = id => id === GESTOR_ID ? 'gestor' : (pessoas().find(p => p.id === id) || {}).tipo;
  // Setor "Um responsável (compartilhado)" (01/12/2026): a lista fica na fila do responsável, e o grupo (responsável e quem
  // compartilha) vê os processos do setor e as urgências de todos. colegas(p): os outros membros dos grupos de p.
  const colegas = p => R.colegasDe(p, st.config || {});
  // A linha é da pessoa logada ou de um colega de grupo (o "Não priorizar" vale só para quem clicou).
  const ehMinha = dono => !!dono && (dono === st.pessoa || colegas(st.pessoa).includes(dono));
  const setoresEventual = () => R.setoresDoEventual(st.pessoa, st.config || {});
  // Diretor e gestor têm fila própria, escolhida só por etiquetas, em paralelo com a dos servidores.
  const ehEspecial = id => id === GESTOR_ID || tipoDe(id) === 'diretor';
  const temFila = () => COM_FILA.includes(st.perfil) && tem2V();
  // A pessoa vê a 2ª Vara (Fila, E-mails etc.)? Quem só tem a 11ª, não: o banco também fecha essas tabelas (sql/vara_11.sql).
  const tem2V = () => st.perfil === 'gestor' || st.varas.includes('2V');
  const eh11 = () => st.vara === '11V';
  const nomeVara = v => (VARAS[v || st.vara] || VARAS['2V']).nome;
  // "Ver como": o gestor abre, só para leitura, a fila de outra pessoa.
  const pessoaAtiva = () => st.verComo || st.pessoa;
  const tipoAtivo = () => st.verComo ? tipoDe(st.verComo) : st.perfil;
  const podeEnviar = modo => modo === 'gestor' || ['servidor', 'diretor', 'eventual'].includes(tipoAtivo());
  // Estagiário e residente devolvem processos da lista; o diretor devolve urgências recebidas.
  const podeDevolver = l => (['estagiario', 'residente'].includes(tipoAtivo()) && l.origem === 'lista') || (tipoAtivo() === 'diretor' && l.origem === 'urgencia');
  const donoDe = modo => (modo === 'gestor' ? st.pessoa : pessoaAtiva());
  const opcoesTipo = sel => TIPOS.map(([id, , rot]) => `<option value="${id}"${(sel || 'servidor') === id ? ' selected' : ''}>${rot}</option>`).join('');

  // O diretor só entra nas listas em que o chamador pede (inc.diretor); o gestor, só com inc.gestor. excluir: um id ou uma lista de ids.
  function opcoesPessoas(sel, vazio, excluir, inc) {
    inc = inc || {};
    const fora = new Set([].concat(excluir || []));
    let h = vazio != null ? `<option value="">${esc(vazio)}</option>` : '';
    if (inc.gestor && !fora.has(GESTOR_ID)) h += `<option value="${GESTOR_ID}"${sel === GESTOR_ID ? ' selected' : ''}>${esc(rotuloGestor())}</option>`;
    for (const [tipo, plural] of TIPOS) {
      if (tipo === 'diretor' && !inc.diretor) continue;
      const ps = pessoas().filter(p => (p.tipo || 'servidor') === tipo && !fora.has(p.id));
      if (!ps.length) continue;
      h += `<optgroup label="${plural}">` + ps.map(p => `<option value="${esc(p.id)}"${p.id === sel ? ' selected' : ''}>${esc(p.nome)}${inc.contar ? ` (${inc.contar(p.id)})` : ''}</option>`).join('') + '</optgroup>';
    }
    return h;
  }

  function baixar(nome, conteudo, tipo) {
    const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
    const a = document.createElement('a'); a.href = url; a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // Planilha (.xlsx) no padrão do painel (decisões do Alberto, 18/11/2026): a lista que está na tela, com os filtros escolhidos,
  // em tabela do Excel (visual do painel, padrão de Metas.gerarXlsx) e, acima dela, título, fonte dos dados, só os
  // filtros escolhidos ("nenhum" sem filtro) e o total, com fundo branco. colunas/linhas: como em Metas.gerarXlsx.
  const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const diaHoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  function baixarPlanilha({ arquivo, titulo, fonte, filtros, total, colunas, linhas, aba }) {
    if (!linhas || !linhas.length) { toast('Nada na tela para baixar.'); return; }
    const fs = (filtros || []).filter(Boolean);
    const topo = [titulo + ' · ' + (AREAS_VARA.includes(st.area) ? nomeVara() : VARAS['2V'].nome), ...[].concat(fonte || []).filter(Boolean), 'Filtros: ' + (fs.length ? fs.join(' · ') : 'nenhum'),
      `${total || (linhas.length === 1 ? '1 linha' : linhas.length.toLocaleString('pt-BR') + ' linhas')} · planilha baixada em ${dataHoraBR(Date.now())}`];
    const dados = window.Metas.gerarXlsx({ aba: aba || 'Lista', topo, colunas, linhas, tabela: { nome: 'Lista' } });
    baixar(`${R.slug(arquivo)}-${diaHoje()}.xlsx`, dados, TIPO_XLSX);
    toast(`Planilha com ${linhas.length === 1 ? '1 linha' : linhas.length.toLocaleString('pt-BR') + ' linhas'} baixada.`);
  }
  // Texto do filtro de magistrado(a) para o topo da planilha: sempre aparece.
  const textoMagistrados = f => { const todos = magistrados(), ligados = todos.filter(m => !magOffDe(f).includes(m[0])); return ligados.length === 1 ? ligados[0][2] : 'Titular e ' + todos[1][1]; };
  const BALAO_PLANILHA = o => `Baixa em .xlsx ${o} que estão na tela, com os filtros aplicados`;

  function falha(e) {
    console.error(e);
    const c = e && (e.code || e.status);
    if (c === '42501' || c === 403) toast('Você não tem permissão para essa ação.');
    else if (c === 'PGRST301' || c === 401 || /jwt/i.test((e && e.message) || '')) { toast('Sua sessão expirou. Entre de novo.'); sair(); }
    else if (c === '23505') toast('Esse registro já existe.');
    else toast('Não foi possível gravar agora. Tente de novo em instantes.');
  }

  // Lê todas as linhas de uma consulta, de mil em mil (limite da API).
  async function todas(fabrica) {
    const out = [], P = 1000;
    for (let i = 0; ; i += P) {
      const { data, error } = await fabrica(i, i + P - 1);
      if (error) throw error;
      out.push(...data);
      if (data.length < P) break;
    }
    return out;
  }

  // ---------- login ----------
  async function entrar() {
    const { error } = await st.sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } },
    });
    if (error) { toast('Não foi possível iniciar o login com o Google.'); console.error(error); }
  }

  // Botão "Sair" do topo: pede confirmação antes (pedido do Alberto, 23/11/2026, para todos os perfis).
  function pedirConfirmacaoSair() {
    let m = document.getElementById('modal-sair');
    if (!m) { m = document.createElement('div'); m.id = 'modal-sair'; document.body.appendChild(m); }
    const fechar = () => { m.innerHTML = ''; document.removeEventListener('keydown', esc_); $('#btn-sair').focus(); };
    const esc_ = e => { if (e.key === 'Escape') fechar(); };
    m.innerHTML = `<div class="modal-fundo" data-sair="fundo"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="sair-titulo">
      <h2 id="sair-titulo">Sair do painel?</h2>
      <div class="corpo">
        <p>Você precisará entrar de novo com a sua conta Google.</p>
        <div class="linha-botoes"><button class="btn primario" type="button" data-sair="sim">Sair</button><button class="btn" type="button" data-sair="nao">Cancelar</button></div>
      </div></div></div>`;
    m.onclick = e => {
      const a = e.target.closest('[data-sair]'); if (!a) return;
      if (a.dataset.sair === 'sim') { fechar(); sair(); }
      else if (a.dataset.sair === 'nao' || (a.dataset.sair === 'fundo' && e.target === a)) fechar();
    };
    document.addEventListener('keydown', esc_);
    m.querySelector('[data-sair="nao"]').focus();
  }

  async function sair() {
    try { await st.sb.auth.signOut(); } catch (e) { console.error(e); }
    if (window.TEMA) window.TEMA.desligar();
    reiniciarEstado();
    st.estado = 'login'; render();
  }

  function reiniciarEstado() {
    if (window.PAINEL.desligarAoVivo) window.PAINEL.desligarAoVivo();
    Object.assign(st, {
      versoes: null, marcasAte: null, urgRows: [], carregadoEm: 0, atualizacaoCfg: {},
      varas: ['2V'], vara: '2V', porVara: {}, tarefas11: [], rascTarefas11: null, tarefas11Alteradas: false, insImp: null, cacheCruz: null,
      email: '', perfil: '', nome: '', pessoa: '', magistrado: '', verProd: false, fMetas: { meta: '', inst: '', busca: '', limite: 300 }, config: null, rascunho: null, tarefas: [], mapaTarefas: new Map(), rascTarefas: null,
      tarefasAlteradas: false, resumo: null, filas: [], urgencias: [], devolucoes: [], marcas: {}, anotacoes: {}, dispensas: {}, acessos: [], negados: [],
      anotando: null, confirmaNota: null, devolvendo: null, modal: null, importacao: null,
      area: 'fila', menuAreas: false, abaGestor: 'ginicio', abaMetas: 'visao', metas: { envios: [], pend: null, pendEnvio: null, carregando: false, erro: false }, metasImp: null,
      abaProd: 'resumo', prod: null, abaEmails: 'emsub', emails: null, ajuda: null, fParados: { setor: 'secretaria', servidor: '', limite: 120, todos: false, ordem: 'dias', dir: -1, magOff: null }, fInspecao: { lista: '', prio: '', setor: '', ordem: 'prio', dir: 1, limite: 300, magOff: null }, inspecao: null, abaInspecao: 'inslista', inspUrg: new Map(), inspUrgDe: undefined,
      quadro: null, recadoQuadro: '', dicas: [], dica: null, dicasRasc: null, avisosEntrada: false,
    });
    const mq = document.getElementById('modal-quadro'); if (mq) mq.innerHTML = '';
    const md = document.getElementById('modal-dica'); if (md) md.innerHTML = '';
    // o padrão dos botões de magistrado depende de quem entra: quem entrar depois não herda o filtro do usuário anterior
    for (const k of Object.keys(st.vis)) st.vis[k].magOff = null;
    st.ver++;
  }

  // Quem entrou com o Google mas não está cadastrado vê só o aviso; a tentativa fica registrada (e-mail e hora, 90 dias).
  async function registrarNegado(email) {
    const { error } = await st.sb.from('acessos_negados').insert({ email });
    if (error && error.code !== '23505') console.error(error);
  }

  async function aposLogin(session) {
    reiniciarEstado();
    st.email = String(session.user.email || '').toLowerCase();
    st.estado = 'carregando'; render();
    try {
      const { data, error } = await st.sb.from('acesso').select('nome,perfil,pessoa_id,magistrado,ver_produtividade,varas').eq('email', st.email).maybeSingle();
      if (error) throw error;
      if (!data) { st.estado = 'negado'; render(); registrarNegado(st.email); return; }
      st.magistrado = data.magistrado || ''; // 'T' (titular) ou 'S' (substituta): só define o padrão do filtro das Metas
      st.verProd = !!data.ver_produtividade; // Visitante marcado pelo gestor: também vê a Produtividade da Vara (RLS confere)
      st.nome = data.nome; st.perfil = data.perfil; st.pessoa = data.perfil === 'gestor' ? GESTOR_ID : (data.pessoa_id || '');
      // Varas que a pessoa vê (o Gestor, as duas) e a última escolhida (preferencias.vara); sem escolha, a primeira.
      st.varas = data.perfil === 'gestor' ? ORDEM_VARAS.slice() : ORDEM_VARAS.filter(v => (data.varas || ['2V']).includes(v));
      if (!st.varas.length) st.varas = ['2V'];
      st.vara = st.varas[0];
      if (st.varas.length > 1) {
        try { const pv = await st.sb.from('preferencias').select('vara').eq('email', st.email).maybeSingle(); if (pv.data && st.varas.includes(pv.data.vara)) st.vara = pv.data.vara; }
        catch (e) { console.warn('Não consegui ler a última vara escolhida.', e); }
      }
      if (st.vara === '11V') st.fParados.setor = '';   // na 11ª, Processos Parados abre com todos os setores
      if (window.TEMA) window.TEMA.ligar(st.sb, st.email); // aparência guardada na conta (não bloqueia o carregamento)
      const visto = Number(ler('fila.visita.' + st.email));
      st.ultimaVisita = visto || Date.now() - DIA;
      guardar('fila.visita.' + st.email, String(Date.now()));
      await carregar();
      // Tempo real com o token de quem entrou (canais privados e RLS); a biblioteca renova sozinha quando o token muda.
      try { if (st.sb.realtime && session.access_token) st.sb.realtime.setAuth(session.access_token); } catch (e) { console.warn(e); }
      if (window.PAINEL.ligarComunicados) window.PAINEL.ligarComunicados();
      if (window.PAINEL.ligarAoVivo) window.PAINEL.ligarAoVivo();
      const abas = abasDisponiveis();
      const salva = ler('fila.aba.' + st.email);
      st.aba = abas.includes(salva) ? salva : abas[0];
      // o Gestor abre no Painel do Gestor (na última subseção usada); os demais, conforme areaInicial()
      st.area = areaInicial(); st.menuAreas = false;
      const salvaG = ler('fila.abaGestor.' + st.email);
      st.abaGestor = ABAS_AREA.gestor.includes(salvaG) ? salvaG : 'ginicio';
      // Fila do gestor oculta ou aberta: lembrada neste navegador, com a base do aviso "Novo processo enviado"
      st.gOculta = false; st.gBase = 0;
      try { const g = JSON.parse(ler('fila.gOculta.' + st.email) || 'null'); if (g) { st.gOculta = !!g.oculta; st.gBase = Number(g.base) || 0; } } catch (e) { /* sem registro: aberta */ }
      st.estado = 'ok'; render();
      abrirAvisosEntrada();
    } catch (e) {
      console.error(e);
      st.estado = 'erro'; st.erro = 'Não foi possível carregar o painel agora.'; render();
    }
  }

  // Dados do processo nas filas de todos (cargo judicial, classe, tarefa, chegada e sigilo), pelo número; a entrada de chegada
  // mais antiga, como na fila. Usado para completar as urgências incluídas pelo número.
  function mapaDadosFilas() {
    const m = new Map();
    for (const r of st.filas || []) for (const it of r.itens || []) {
      if (!it || !it.n) continue;
      const k = R.soDigitos(it.n), ja = m.get(k);
      if (ja && !(it.ch != null && (ja.ch == null || it.ch < ja.ch))) continue;
      const o = {};
      for (const c of ['c', 't', 'cg', 'ch']) if (it[c] != null && it[c] !== '') o[c] = it[c];
      if (it.sg) o.sg = true;
      m.set(k, o);
    }
    return m;
  }
  // Na inclusão de urgência pelo número: se o processo não está em nenhuma fila, procura nos processos de fora das filas
  // (fora_vara.parados, gravado no envio do PJe+R) e devolve { fv: {...} } para guardar no item; senão, {}.
  async function dadosForaDasFilas(numero) {
    const k = R.soDigitos(numero);
    if (mapaDadosFilas().has(k)) return {};
    try {
      const { data, error } = await st.sb.from('fora_vara').select('parados').eq('id', 1).maybeSingle();
      if (error) throw error;
      const achados = ((data && data.parados) || []).filter(x => x && R.soDigitos(x.n) === k);
      if (!achados.length) return {};
      const x = achados.reduce((a, b) => (b.ch != null && (a.ch == null || b.ch < a.ch) ? b : a));
      const fv = {};
      for (const c of ['c', 't', 'ch']) if (x[c] != null && x[c] !== '') fv[c] = x[c];
      if (x.sg) fv.sg = true;
      const mag = (x.m && MAGISTRADOS.find(z => z[0] === x.m)) || null;
      if (mag) fv.cg = x.m === 'T' ? 'Juiz Federal Titular' : 'Juiz Federal Substituto';
      return Object.keys(fv).length ? { fv } : {};
    } catch (e) { console.warn('Não consegui procurar o processo fora das filas.', e); return {}; }
  }

  // Avisos ao entrar, um de cada vez: o tour "Como usar" da área de entrada, se ainda não visto (tour-ui.js), depois o quadro
  // "Regras da fila" (quadro-ui.js) e, se nenhum dos dois abriu, a dica do dia (dicas-ui.js). Só roda uma vez por login.
  function abrirAvisosEntrada() {
    const P = window.PAINEL;
    if (st.avisosEntrada || !P.iniciarTour || !P.abrirQuadro || !P.abrirDica) return;   // os três arquivos ainda não carregaram: dicas-ui.js chama de novo
    st.avisosEntrada = true;
    P.iniciarTour(true, async abriuTour => {
      if (!tem2V()) return;   // quem só tem a 11ª Vara não tem Fila: sem quadro "Regras da fila" nem dica do dia
      const abriuQuadro = await P.abrirQuadro(true);
      if (!abriuTour && !abriuQuadro) P.abrirDica(true);
    });
  }

  // Atalhos "Regras da fila" e "Dica do dia", agrupados para quebrarem de linha juntos no celular.
  function atalhosFila() {
    const P = window.PAINEL;
    const bs = [P.botaoQuadro, P.botaoDica].map(f => (f ? f() : '').trim()).filter(Boolean);
    return bs.length ? ` <span class="atalhos">${bs.join('')}</span>` : '';
  }

  function abasDisponiveis() {
    if (temFila()) return ['fila', 'geral'];
    if (st.perfil === 'eventual') return ['eventual', 'geral'];
    if (st.perfil === 'gestor') return st.verComo ? ['fila', 'geral'] : ['geral'];   // a gestão fica no Painel do Gestor
    return ['geral'];
  }

  // Áreas do painel (menu do logo). Metas CNJ: gestor, servidores, magistrado(a), diretor de secretaria e servidor eventual.
  const HOJE = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const AREAS = {
    gestor: { rotulo: 'Painel do Gestor', titulo: 'Painel do Gestor', subtitulo: 'Gestão de Processos · 2ª Vara Federal · ' + HOJE, pagina: 'Painel do Gestor · Gestão de Processos' },
    fila: { rotulo: 'Fila de Trabalho', titulo: 'Fila de Trabalho', subtitulo: 'Gestão de Processos · 2ª Vara Federal · ' + HOJE, pagina: 'Fila de Trabalho · Gestão de Processos' },
    metas: { rotulo: 'Metas CNJ', titulo: 'Metas CNJ', subtitulo: 'Metas Nacionais 2026 · {vara}', pagina: 'Metas CNJ · Gestão de Processos' },
    produtividade: { rotulo: 'Produtividade da Vara', titulo: 'Produtividade da Vara', subtitulo: 'Atividades da equipe · {vara}', pagina: 'Produtividade da Vara · Gestão de Processos' },
    parados: { rotulo: 'Processos Parados', titulo: 'Processos Parados', subtitulo: 'Tempo na tarefa por setor · {vara}', pagina: 'Processos Parados · Gestão de Processos' },
    inspecao: { rotulo: 'Inspeção Integrada', titulo: 'Inspeção Integrada', subtitulo: 'Processos críticos, sem movimentação e com conclusão antiga · {vara}', pagina: 'Inspeção Integrada · Gestão de Processos' },
    emails: { rotulo: 'E-mails', titulo: 'E-mails', subtitulo: 'Resumo diário dos e-mails da vara · 2ª Vara Federal', pagina: 'E-mails · Gestão de Processos' },
    rotinas: { rotulo: 'Rotinas com IA', titulo: 'Rotinas com IA', subtitulo: 'Análises pelo Claude, a partir dos autos · 2ª Vara Federal', pagina: 'Rotinas com IA · Gestão de Processos' },
    ajuda: { rotulo: 'Ajuda', titulo: 'Ajuda', subtitulo: 'Guias passo a passo · {vara}', pagina: 'Ajuda · Gestão de Processos' },
  };
  const PERFIS_METAS = ['gestor', 'servidor', 'magistrado', 'diretor', 'eventual', 'visitante'];
  // Produtividade da Vara (dados por pessoa): só gestor, diretor e magistrado. O banco também confere (RLS).
  const PERFIS_PRODUTIVIDADE = ['gestor', 'diretor', 'magistrado'];
  // ...e o Visitante que o gestor marcar no cadastro de acesso ("Vê a Produtividade", coluna acesso.ver_produtividade).
  const podeVerProd = () => PERFIS_PRODUTIVIDADE.includes(st.perfil) || (st.perfil === 'visitante' && st.verProd);
  // E-mails (resumo diário da rotina): gestor, diretor e magistrado(a). O banco decide o que cada um vê (RLS).
  const PERFIS_EMAILS = ['gestor', 'diretor', 'magistrado'];
  // Processos Parados: gestor, diretor, magistrado(a) e visitante (só leitura). Os dados são os das filas e de fora_vara (RLS).
  const PERFIS_PARADOS = ['gestor', 'diretor', 'magistrado', 'visitante'];
  // Inspeção Integrada (listas do painel de inspeção do BI): todos os perfis, só leitura; quem grava é só o gestor (RLS).
  const PERFIS_INSPECAO = Object.keys(PERFIS);
  // Filtros "Só com minuta" e "Só com análise da IA" na Fila de Trabalho (15/12/2026, pedido do Alberto): gestor, diretor e magistrado(a).
  const PERFIS_FILTRO_IA = ['gestor', 'diretor', 'magistrado'];
  const temMinuta = l => !!(st.minutas && st.minutas.lista && st.minutas.lista[R.soDigitos(l.n)]);
  const temAnalise = l => !!(st.analises && st.analises.lista && st.analises.lista[R.soDigitos(l.n)]);
  // Itens do menu ☰. Painel do Gestor: só o gestor, sempre o primeiro.
  function areasDisponiveis() {
    // Quem só tem a 11ª Vara: sem Fila de Trabalho e sem E-mails (são da 2ª).
    const a = st.perfil === 'gestor' ? ['gestor', 'fila'] : tem2V() ? ['fila'] : [];
    if (PERFIS_METAS.includes(st.perfil)) a.push('metas');
    if (podeVerProd()) a.push('produtividade');
    if (PERFIS_PARADOS.includes(st.perfil)) a.push('parados');
    if (PERFIS_INSPECAO.includes(st.perfil)) a.push('inspecao');
    if (PERFIS_EMAILS.includes(st.perfil) && tem2V()) a.push('emails');
    a.push('ajuda'); // Ajuda (guias passo a passo): todos os perfis
    return a;
  }
  // Áreas que a pessoa pode abrir: o menu e, para o gestor, Rotinas com IA (rotinas-ui.js), que só abre pelo botão do topo do Painel do Gestor.
  // Onde a pessoa entra: Gestor no Painel do Gestor; Magistrado(a) nas Metas CNJ; quem tem a 2ª na Fila; quem só tem a 11ª na primeira área do menu (Metas CNJ).
  const areaInicial = () => st.perfil === 'gestor' ? 'gestor' : st.perfil === 'magistrado' ? 'metas' : tem2V() ? 'fila' : (areasDisponiveis()[0] || 'ajuda');
  const areasPermitidas = () => st.perfil === 'gestor' ? areasDisponiveis().concat('rotinas') : areasDisponiveis();
  // Abas de cada área que não é a Fila (a Fila usa abasDisponiveis(), que depende do perfil).
  const ABAS_AREA = { gestor: ['ginicio', 'gextracao', 'gconfig'], metas: ['visao', 'pendentes'], produtividade: ['resumo', 'pessoas'], get emails() { return window.PAINEL.abasEmails ? window.PAINEL.abasEmails() : ['emsub']; }, parados: [], inspecao: ['inslista', 'insvisao'], rotinas: [], ajuda: [] };
  function irParaArea(area) {
    st.menuAreas = false;
    if (!areasPermitidas().includes(area)) area = areaInicial();
    const mudouArea = st.area !== area;
    if (mudouArea) { st.area = area; st.anotando = null; st.confirmaNota = null; st.devolvendo = null; st.modal = null; window.scrollTo({ top: 0 }); }
    render();
    // 1ª visita à área: o passeio "Como usar" dela (tour-ui.js)
    if (mudouArea && st.avisosEntrada && window.PAINEL.iniciarTour) window.PAINEL.iniciarTour(true);
  }

  // ---------- dados ----------
  // Jurisdição Delegada: uma linha só (jd_requisicoes). Carrega o conteúdo apenas quando a data do JD muda; se a tabela
  // ainda não existe ou falhar, o painel segue sem o card.
  async function carregarJD() {
    try {
      const d = await st.sb.from('jd_requisicoes').select('importado_em').eq('id', 1).maybeSingle();
      if (d.error) throw d.error;
      if (!d.data) { st.jd = null; return; }
      const em = ms(d.data.importado_em);
      if (st.jd && st.jd.em === em) return;
      const r = await st.sb.from('jd_requisicoes').select('itens,importado_em').eq('id', 1).maybeSingle();
      if (r.error) throw r.error;
      st.jd = r.data ? { itens: r.data.itens || {}, em: ms(r.data.importado_em) } : null;
    } catch (e) { console.warn('JD indisponível', e); st.jd = null; }
  }
  // Requisitórios do PJE1 (pje1_requisicoes, uma linha): mesmo jeito do JD, mas independente dele.
  async function carregarPJE1() {
    try {
      const d = await st.sb.from('pje1_requisicoes').select('importado_em').eq('id', 1).maybeSingle();
      if (d.error) throw d.error;
      if (!d.data) { st.pje1 = null; return; }
      const em = ms(d.data.importado_em);
      if (st.pje1 && st.pje1.em === em) return;
      const r = await st.sb.from('pje1_requisicoes').select('itens,importado_em').eq('id', 1).maybeSingle();
      if (r.error) throw r.error;
      st.pje1 = r.data ? { itens: r.data.itens || {}, em: ms(r.data.importado_em) } : null;
    } catch (e) { console.warn('PJE1 indisponível', e); st.pje1 = null; }
  }

  const COL_ANOT = 'id,pessoa,numero,autor_email,autor_pessoa,autor_nome,texto,em,editada_em,reabre';
  const anotDe = r => ({ id: r.id, pessoa: r.pessoa, numero: r.numero, autorEmail: r.autor_email, autorPessoa: r.autor_pessoa, autorNome: r.autor_nome, texto: r.texto, em: ms(r.em), editadaEm: ms(r.editada_em), reabre: r.reabre });

  // ---------- carga por partes (dezembro de 2026, para reduzir o Egress do Supabase) ----------
  // carregar() lê tudo (ao entrar, no F5 e depois das gravações do Gestor). Depois disso, atualizacao.js recebe pelo tempo real
  // o aviso de qual grupo de dados mudou (placar painel_versoes, sql/painel_versoes.sql) e chama carregarParte(chave), que relê
  // só aquele grupo. As conclusões (marcas) são lidas aos pedaços: só as linhas alteradas desde a última leitura.
  const COL_MARCAS = 'pessoa,chave,em,devolvido,item,desfeito,concluida_por,alterado_em';
  const desdeConcl = () => iso(Date.now() - 35 * DIA);

  // Placar de versões. null = tabela indisponível (aí atualizacao.js volta ao jeito antigo, com recarga completa).
  async function lerVersoes() {
    const { data, error } = await st.sb.from('painel_versoes').select('chave,versao');
    if (error) { console.warn('Placar de versões indisponível', error); return null; }
    return Object.fromEntries((data || []).map(r => [r.chave, Number(r.versao)]));
  }

  async function lerConfig() {
    const cfg = await st.sb.from('config').select('chave,valor,atualizado_em');
    if (cfg.error) throw cfg.error;
    const porChave = Object.fromEntries((cfg.data || []).map(r => [r.chave, r]));
    st.config = porChave.geral ? porChave.geral.valor : null;
    if (!st.rascunho && st.config) st.rascunho = JSON.parse(JSON.stringify(st.config));
    st.tarefas = porChave.tarefas ? (porChave.tarefas.valor.itens || []) : [];
    st.tarefasEm = porChave.tarefas ? ms(porChave.tarefas.atualizado_em) : null;
    // Etiquetas e classes com caráter de urgência ou prioridade (Gestão): [{ k: 'etiqueta' | 'classe', e, t: 'urgente' | 'prioritaria', cod, d, s }]
    st.etiquetasPrioridade = porChave.etiquetas_prioridade ? (porChave.etiquetas_prioridade.valor.itens || []) : [];
    if (!st.etPriAlteradas) st.rascEtPri = JSON.parse(JSON.stringify(st.etiquetasPrioridade));
    aplicarClasses();
    st.mapaTarefas = R.mapaTarefas(st.tarefas);
    // Tarefas do PJe da 11ª Vara (só o setor): usadas no envio da lista da 11ª (Painel do Gestor).
    st.tarefas11 = porChave.tarefas_11v ? (porChave.tarefas_11v.valor.itens || []) : [];
    st.tarefas11Em = porChave.tarefas_11v ? ms(porChave.tarefas_11v.atualizado_em) : null;
    if (!st.tarefas11Alteradas) st.rascTarefas11 = JSON.parse(JSON.stringify(st.tarefas11));
    if (!st.tarefasAlteradas) st.rascTarefas = JSON.parse(JSON.stringify(st.tarefas));
    st.resumo = porChave.resumo ? porChave.resumo.valor : null;
    st.resumo11 = porChave.resumo_11v ? porChave.resumo_11v.valor : null;   // tarefas sem cadastro do último envio da 11ª
    // Prazos da "Situação dos dados" (Gestão), escolhidos pelo Gestor; sem escolha vale o padrão de gestao.js.
    st.prazosDados = porChave.prazos_dados && porChave.prazos_dados.valor ? porChave.prazos_dados.valor : {};
    // Recado do Gestor no quadro de avisos (vazio = o quadro não mostra recado).
    st.recadoQuadro = porChave.recado && porChave.recado.valor ? String(porChave.recado.valor.texto || '') : '';
    // Dica do dia (dicas-ui.js): lista escrita pelo Gestor, na ordem em que aparece.
    st.dicas = porChave.dicas && porChave.dicas.valor && Array.isArray(porChave.dicas.valor.lista) ? porChave.dicas.valor.lista.filter(d => d && d.id && String(d.texto || '').trim()) : [];
    // Interruptor do tempo real (Painel do Gestor → Situação dos dados): { tempoReal: false } desliga o canal (atualizacao.js).
    st.atualizacaoCfg = porChave.atualizacao && porChave.atualizacao.valor ? porChave.atualizacao.valor : {};
  }

  // Tabela de classes (só o Gestor lê): converte a classe digitada em nome por extenso e sigla. Se falhar, a tela segue sem ela.
  async function lerClasses() {
    if (st.perfil !== 'gestor') return;
    const cl = await st.sb.from('classe_processual').select('codigo,descricao,abreviacao,situacao').order('codigo');
    if (cl.error) { console.warn('Tabela de classes indisponível', cl.error); st.classesProc = []; } else st.classesProc = cl.data || [];
    aplicarClasses();
  }
  // Cadastros de classe: nome e sigla acompanham a tabela de classes (reconverte pelo código gravado).
  function aplicarClasses() {
    if (st.perfil !== 'gestor' || !st.classesProc.length) return;
    st.etiquetasPrioridade = st.etiquetasPrioridade.map(x => { const c = R.reconverterClasse(x, st.classesProc); return c ? Object.assign({}, x, { e: c.d, d: c.d, s: c.s }) : x; });
    if (!st.etPriAlteradas) st.rascEtPri = JSON.parse(JSON.stringify(st.etiquetasPrioridade));
  }

  async function lerFilas() {
    st.filas = await todas((a, b) => st.sb.from('filas').select('lista,pessoa,itens,importado_em').order('lista').order('pessoa').range(a, b));
    montarUrgencias();   // o "extra" das urgências vem das filas
  }

  async function lerUrgencias() {
    st.urgRows = await todas((a, b) => st.sb.from('urgencias').select('*').or(`concluida_em.is.null,concluida_em.gte.${desdeConcl()}`).order('id').range(a, b));
    montarUrgencias();
  }
  // extra: cargo judicial, classe e tarefa do processo, para a urgência incluída pelo número (que grava só número e setor)
  // mostrar a letra T/S mesmo quando o processo não está na lista de quem a recebe. Vem das filas de todos e, se não estiver
  // em nenhuma, do que foi guardado ao incluir (item.fv, tirado de fora_vara). Os dados da própria lista e do item valem mais.
  function montarUrgencias() {
    const dadosFilas = mapaDadosFilas();
    st.urgencias = (st.urgRows || []).map(r => {
      const item = r.item || {};
      return {
        id: r.id, numero: r.numero, responsavel: r.responsavel, via: r.origem, remetente: r.remetente, de: r.remetente, motivo: r.motivo || '',
        item, extra: dadosFilas.get(R.soDigitos(r.numero)) || item.fv || null,
        criadaEm: ms(r.criada_em), criadaPor: r.criada_por, concluidaEm: ms(r.concluida_em), concluidaPor: r.concluida_por,
      };
    });
  }

  async function lerDevolucoes() {
    const dev = await todas((a, b) => st.sb.from('devolucoes').select('*').or(`concluida_em.is.null,concluida_em.gte.${desdeConcl()}`).order('id').range(a, b));
    st.devolucoes = dev.map(r => ({ id: r.id, item: r.item, de: r.de, para: r.para, motivo: r.motivo || '', em: ms(r.em), concluidaEm: ms(r.concluida_em) }));
  }

  // Conclusões dos últimos 95 dias. Com st.marcasAte (a maior alteração já lida), lê só as linhas alteradas depois dela, com
  // 2 minutos de folga (a fusão é idempotente), e funde no que já está na tela (R.fundirMarcas).
  async function lerMarcas(soNovas) {
    const desde = Date.now() - 95 * DIA, ate = soNovas ? st.marcasAte : null;
    const linhas = ate
      ? await todas((a, b) => st.sb.from('marcas').select(COL_MARCAS).gt('alterado_em', iso(ate - 120000)).order('alterado_em').order('pessoa').order('chave').range(a, b))
      : await todas((a, b) => st.sb.from('marcas').select(COL_MARCAS).gte('em', iso(desde)).order('pessoa').order('chave').range(a, b));
    const r = R.fundirMarcas(ate ? st.marcas : {}, linhas, desde);
    st.marcas = r.marcas;
    st.marcasAte = Math.max(ate || 0, r.ate || 0) || null;
  }

  async function lerAnotacoes() {
    const [anotacoes, dispensas] = await Promise.all([
      todas((a, b) => st.sb.from('anotacoes').select(COL_ANOT).order('id').range(a, b)),
      todas((a, b) => st.sb.from('anotacoes_dispensa').select('pessoa,numero,em').order('pessoa').order('numero').range(a, b)),
    ]);
    st.anotacoes = {};
    for (const r of anotacoes) { const p = st.anotacoes[r.pessoa] = st.anotacoes[r.pessoa] || {}; (p[r.numero] = p[r.numero] || []).push(anotDe(r)); }
    for (const p of Object.values(st.anotacoes)) for (const lista of Object.values(p)) lista.sort((a, b) => a.em - b.em || a.id - b.id);
    st.dispensas = {};
    for (const d of dispensas) (st.dispensas[d.pessoa] = st.dispensas[d.pessoa] || {})[d.numero] = ms(d.em);
  }

  // Acessos e tentativas negadas: só o Gestor.
  async function lerAcessos() {
    if (st.perfil !== 'gestor') { st.acessos = []; st.negados = []; return; }
    const [acessos, negados] = await Promise.all([
      todas((a, b) => st.sb.from('acesso').select('email,nome,perfil,pessoa_id,magistrado,ver_produtividade,varas').order('email').range(a, b)),
      st.sb.from('acessos_negados').select('email,em').order('em', { ascending: false }).limit(200),
    ]);
    if (negados.error) throw negados.error;
    st.acessos = acessos;
    st.negados = (negados.data || []).map(r => ({ email: r.email, em: ms(r.em) }));
  }

  // Data da lista do PJe+R da 11ª Vara (só o Gestor; para a "Situação dos dados").
  async function lerVaraLista() {
    if (st.perfil !== 'gestor') return;
    const r = await st.sb.from('vara_lista').select('importado_em').eq('vara', '11V').maybeSingle();
    st.vara11Em = r.error || !r.data ? null : ms(r.data.importado_em);
  }

  // Metas CNJ: só o histórico dos envios (pequeno); a lista de pendentes é carregada quando a aba Pendentes é aberta.
  async function lerMetas() {
    if (!PERFIS_METAS.includes(st.perfil)) return;
    const m = await st.sb.from('metas_envios').select('id,enviado_em,enviado_por,carga_bi,resumo,n_pendentes,arquivos').eq('vara', st.vara).order('carga_bi', { ascending: false }).limit(120);
    if (m.error) { console.error(m.error); st.metas.erro = true; } else { st.metas.erro = false; st.metas.envios = m.data || []; }
  }

  const P_ = () => window.PAINEL;
  // O que reler quando o placar avisa que uma chave mudou (as chaves estão em sql/painel_versoes.sql).
  const PARTES = {
    config: lerConfig,
    classes: lerClasses,
    filas: lerFilas,
    // fora_vara muda junto com as filas (envio do PJe+R): as áreas que guardam esses dados releem quando forem abertas.
    fora_vara: async () => { if (P_().paradosRecarregar) P_().paradosRecarregar(); if (st.metas) st.metas.outrosLido = 0; },
    urgencias: lerUrgencias,
    devolucoes: lerDevolucoes,
    marcas: () => lerMarcas(true),
    anotacoes: lerAnotacoes,
    acesso: lerAcessos,
    metas: lerMetas,
    jd: () => carregarJD(),
    pje1: () => carregarPJE1(),
    inspecao: async () => { await carregarInspUrg(); if (P_().carregarInspecao && (st.perfil === 'gestor' || st.area === 'inspecao')) await P_().carregarInspecao({ itens: st.area === 'inspecao' }); },
    produtividade: async () => { if (podeVerProd() && P_().carregarProd) await P_().carregarProd(); },
    emails: async () => { if (PERFIS_EMAILS.includes(st.perfil) && P_().carregarEmails) await P_().carregarEmails(); },
    emails_acoes: async () => { if (PERFIS_EMAILS.includes(st.perfil) && P_().carregarEmails) await P_().carregarEmails(); },
    minutas: async () => { if (P_().carregarMinutas) await P_().carregarMinutas(); },
    analises: async () => { if (P_().carregarAnalises) await P_().carregarAnalises(); },
    recomendacoes: async () => { if (P_().carregarRecomendacoes) await P_().carregarRecomendacoes(); },
    comunicados: async () => { if (P_().carregarComunicados) await P_().carregarComunicados(); },
    // Lista do PJe+R da 11ª Vara: Parados, Metas (pendentes) e Inspeção releem quando forem abertos.
    vara_lista: async () => { await lerVaraLista(); if (P_().varaListaMudou) P_().varaListaMudou(); },
  };
  // Relê uma parte. Chave desconhecida (tabela nova no placar, código antigo na tela): recarrega tudo, por segurança.
  // Partes que existem só na 2ª Vara: quem só tem a 11ª não relê (o banco não entregaria nada).
  const SO_2V = ['config', 'classes', 'filas', 'urgencias', 'devolucoes', 'marcas', 'anotacoes', 'acesso', 'jd', 'pje1', 'emails', 'emails_acoes', 'minutas', 'analises', 'recomendacoes', 'comunicados', 'fora_vara'];
  async function carregarParte(chave) {
    const f = PARTES[chave];
    if (!f) { await carregar(); return; }
    if (!tem2V() && SO_2V.includes(chave)) return;
    await f();
    st.ver++;
  }

  async function carregar() {
    // O placar é lido antes dos dados: uma mudança gravada durante a leitura sobe a versão e é relida depois.
    const versoes = await lerVersoes();
    if (!tem2V()) {
      // Só a 11ª Vara: nada da 2ª é lido (o banco também não entregaria). As áreas leem o resto quando abertas.
      await lerMetas();
      if (podeVerProd() && window.PAINEL.carregarProd) await window.PAINEL.carregarProd();
      st.versoes = versoes; st.carregadoEm = Date.now(); st.ver++;
      if (window.PAINEL.ajustarAoVivo) window.PAINEL.ajustarAoVivo();
      return;
    }
    await Promise.all([lerConfig(), lerFilas(), lerUrgencias(), lerDevolucoes(), lerMarcas(false), lerAnotacoes(), lerAcessos(), lerMetas(), lerVaraLista()]);
    montarUrgencias();
    await lerClasses();
    await carregarJD();
    await carregarPJE1();
    await carregarInspUrg();
    if (podeVerProd() && window.PAINEL.carregarProd) await window.PAINEL.carregarProd();
    if (PERFIS_EMAILS.includes(st.perfil) && window.PAINEL.carregarEmails) await window.PAINEL.carregarEmails();
    if (st.perfil === 'gestor' && window.PAINEL.carregarInspecao) await window.PAINEL.carregarInspecao({ itens: false });
    if (window.PAINEL.carregarMinutas) await window.PAINEL.carregarMinutas();
    if (window.PAINEL.carregarAnalises) await window.PAINEL.carregarAnalises();
    if (window.PAINEL.carregarRecomendacoes) await window.PAINEL.carregarRecomendacoes();
    if (window.PAINEL.carregarComunicados) await window.PAINEL.carregarComunicados();
    if (!st.rascOutros) st.rascOutros = null;
    st.versoes = versoes;
    st.carregadoEm = Date.now();
    st.ver++;
    if (window.PAINEL.ajustarAoVivo) window.PAINEL.ajustarAoVivo();
  }

  // Urgência pela Inspeção Integrada (todos os perfis): processos que o BI aponta como prioridade na carga mais recente gravada
  // (regra em Inspecao.urgentesDaInspecao). Lê só o id do envio mais recente; os processos, só quando chega um envio novo.
  // Se falhar, a fila segue sem essa urgência.
  async function carregarInspUrg() {
    const I = window.Inspecao; if (!I) return;
    try {
      if (!tem2V()) return;   // a urgência pela Inspeção vale só nas filas da 2ª Vara
      const d = await st.sb.from('inspecao_envios').select('id').eq('vara', '2V').order('carga_bi', { ascending: false }).order('id', { ascending: false }).limit(1);
      if (d.error) throw d.error;
      const id = d.data && d.data[0] ? d.data[0].id : null;
      if (id === st.inspUrgDe) return;
      let itens = [];
      if (id != null) {
        const a = st.inspecao;   // a área Inspeção pode já ter os processos deste envio
        if (a && a.itensDe === id && st.vara === '2V') itens = a.itens;
        else { const r = await st.sb.from('inspecao_envios').select('itens').eq('id', id).single(); if (r.error) throw r.error; itens = (r.data && r.data.itens) || []; }
      }
      st.inspUrg = I.urgentesDaInspecao(itens); st.inspUrgDe = id;
    } catch (e) { console.error(e); }
  }

  // A tela está no meio de algo (janela, anotação, tour, gravação): a atualização espera, para não fechar nem apagar o que se digita.
  const ocupado = () => st.estado !== 'ok' || st.gravando || st.tour || st.modal || st.anotando || st.devolvendo || !!(st.emails && (st.emails.modal || st.emails.anotando));
  async function atualizar() {
    if (document.hidden || ocupado()) return;
    try { await carregar(); render(); } catch (e) { console.error(e); }
  }

  // ---------- troca de vara ----------
  // Os dados de cada vara ficam guardados à parte (st.porVara): trocar não mistura nem relê o que já foi lido, salvo as
  // listas pequenas de envios (para pegar um envio novo). Filtros e envios em andamento também são de cada vara.
  const ESTADO_VARA = () => ({
    metas: { envios: [], pend: null, pendEnvio: null, carregando: false, erro: false }, fMetas: { meta: '', inst: '', busca: '', limite: 300 }, metasImp: null, cacheCruz: null,
    prod: null, inspecao: null, insImp: null, importacao: null,
    fParados: { setor: '', servidor: '', limite: 120, todos: false, ordem: 'dias', dir: -1, magOff: null },
    fInspecao: { lista: '', prio: '', setor: '', ordem: 'prio', dir: 1, limite: 300, magOff: null },
  });
  async function trocarVara(v) {
    if (v === st.vara || !st.varas.includes(v) || st.gravando) return;
    const chaves = Object.keys(ESTADO_VARA());
    st.porVara[st.vara] = Object.fromEntries(chaves.map(k => [k, st[k]]));
    const nova = st.porVara[v] || ESTADO_VARA();
    if (!st.porVara[v] && v === '2V') nova.fParados.setor = 'secretaria';
    Object.assign(st, nova);
    st.vara = v; st.ver++;
    render();
    // lembra a escolha na conta (preferencias.vara); falha aqui não atrapalha a troca
    st.sb.from('preferencias').upsert({ email: st.email, vara: v, atualizado_em: iso(Date.now()) }, { onConflict: 'email' }).then(r => { if (r.error) console.warn(r.error); });
    try {
      await lerMetas();
      if (podeVerProd() && window.PAINEL.carregarProd) await window.PAINEL.carregarProd();
      if (window.PAINEL.carregarInspecao && (st.perfil === 'gestor' || st.area === 'inspecao')) await window.PAINEL.carregarInspecao({ itens: st.area === 'inspecao' });
    } catch (e) { console.error(e); }
    st.ver++; render();
  }

  // ---------- montagem da fila ----------
  // Conclusão com prazo (Gestão → Configuração): concluído que continua parado na tarefa volta depois desses dias corridos.
  const PRAZOS_RETORNO = { urgente: 15, demais: 30 };
  const prazosRetorno = () => {
    const c = st.config || {};
    return { urgente: c.retornoUrgente || PRAZOS_RETORNO.urgente, demais: c.retornoDemais || PRAZOS_RETORNO.demais };
  };
  // leitor: quem lê a fila de um colega de setor compartilhado. Para ele, a anotação "própria" e o "Não priorizar" são os
  // dele (sem leitor, os do dono, como sempre).
  function filaDe(p, leitor) {
    const c = st.cache;
    if (c.ver !== st.ver) { c.ver = st.ver; c.m = {}; }
    const quem = leitor || p;
    const ck = quem === p ? p : p + '|' + quem;
    if (c.m[ck]) return c.m[ck];
    const itens = [];
    const anotP = st.anotacoes[p] || {}, dispP = st.dispensas[quem] || {};
    const estadoDe = num => R.estadoAnotacoes(quem, anotP[num], dispP[num]);
    // Processo que saiu da lista mas segue na fila por causa da anotação: some assim que deixar de haver anotação que o segure.
    // Fila do gestor gravada antes de a etiqueta ir junto no processo: mostra a etiqueta configurada hoje,
    // mas só se for uma; com várias (separadas por |) não dá para saber qual o processo tem, até o próximo envio.
    const cfgG = st.config || {};
    const etGestor = p === GESTOR_ID ? (cfgG.etiquetaGestor == null ? R.ETIQUETA_GESTOR_PADRAO : cfgG.etiquetaGestor).trim() : '';
    const umaEt = etGestor && !etGestor.includes('|') ? etGestor : '';
    // Já concluído depois da última anotação (em outra data de chegada): a anotação não o segura mais.
    const seguraFora = num => estadoDe(num).segura && !R.concluidoAposAnotacao(st.marcas[p], num, anotP[num]);
    // Urgência pela Inspeção Integrada (carregarInspUrg): marca o item como urgente (u) e guarda o motivo (iu), como a urgência por etiqueta.
    const urgInsp = st.inspUrg || new Map();
    for (const r of st.filas) if (r.pessoa === p) for (const it of r.itens || []) if (!it.fora || seguraFora(R.soDigitos(it.n))) {
      let x = umaEt && !it.ed ? Object.assign({}, it, { ed: [umaEt] }) : it;
      const iu = urgInsp.get(R.soDigitos(it.n));
      if (iu) x = Object.assign({}, x, { u: true, iu });
      itens.push(x);
    }
    // Conclusão reaberta por anotação, com o processo na lista atual, conta como desfeita.
    const marcasV = R.marcasVigentes(quem, st.marcas[p], itens, anotP, dispP);
    const umMes = Date.now() - 30 * DIA;
    const fila = R.montarFila({
      itens,
      urgencias: st.urgencias.filter(u => u.via !== 'lista' && u.responsavel === p && (!u.concluidaEm || u.concluidaEm > umMes)),
      devolucoes: st.devolucoes.filter(d => d.para === p && (!d.concluidaEm || d.concluidaEm > umMes)),
      marcas: Object.fromEntries(Object.entries(marcasV).filter(([, m]) => !m.desfeito)), tarefas: ehEspecial(p) ? new Map() : st.mapaTarefas, ultimaVisita: st.ultimaVisita,
      prazos: prazosRetorno(), agora: Date.now(),
    });
    // Concluídos que já saíram da lista continuam aparecendo (só em "Mostrar concluídos"), pelas marcas guardadas.
    const marcasP = Object.fromEntries(Object.entries(marcasV).filter(([, m]) => !m.desfeito));
    // Todas as entradas da lista contam (processo em mais de uma tarefa mostra só uma, mas as outras continuam na lista).
    const presentes = new Set([...fila, ...itens].filter(l => l.ch != null).map(l => R.chaveItem({ n: l.n, ch: l.ch })));
    for (const chave of Object.keys(marcasP)) {
      const m = marcasP[chave];
      if (presentes.has(chave) || fila.some(l => l.chave === chave)) continue;
      let it = m.item;
      if (!it) { // marca antiga, sem dados guardados: só dá para recuperar número e chegada pela chave
        const [dig, ch] = chave.split('|');
        if (!dig || dig.length !== 20) continue;
        it = { n: R.formatarCNJ(dig) }; if (ch) it.ch = Number(ch);
      }
      fila.push(Object.assign({}, it, { origem: 'lista', tipo: it.tipo || 'normal', chave, concluido: true, devolvido: !!m.dev, novo: false, foraDaLista: true }));
    }
    for (const l of fila) {
      const num = R.soDigitos(l.n), lista = anotP[num];
      if (lista && lista.length) {
        const e = R.estadoAnotacoes(quem, lista, dispP[num], l.ch);
        l.anotacoes = lista;
        l.anot = R.textoAnotacoes(lista, dataHoraBR);   // texto corrido, para a busca e o CSV
        if (e.sobe) l.anotEm = e.dataOrdem;
        // O botão só aparece quando tem efeito: anotação de terceiro fazendo subir, ou segurando na fila processo que saiu da lista.
        l.anotTerceiros = e.terceiros || (!!l.fora && e.terceirosSeguram);
        l.anotDispensada = dispP[num] != null && !l.anotTerceiros && R.estadoAnotacoes(quem, lista, undefined, l.ch).terceiros;
        l.anotNova = R.temAnotacaoNova(quem, lista, dispP[num], st.ultimaVisita);
      }
      if (l.fora) l.foraDaLista = true;
      l.dono = p;
      // Por que é urgente ou prioritário (etiquetas gravadas na importação e tarefa); as filas do diretor e do gestor não usam a tabela de tarefas.
      if (l.tipo === 'urgente' || l.tipo === 'prioritaria' || l.xe || l.xc || l.ap) l.criterios = R.criteriosItem(l, ehEspecial(p) ? new Map() : st.mapaTarefas);
    }
    fila.sort(R.comparar);
    const todasMarcas = marcasV;
    for (const l of fila) {
      const m = l.ch != null ? todasMarcas[R.chaveItem({ n: l.n, ch: l.ch })] : null;
      const mm = todasMarcas[l.chave] || m;
      if (l.concluido) {
        const fonte = l.origem === 'urgencia' ? st.urgencias.find(x => x.id === l.id) : l.origem === 'devolucao' ? st.devolucoes.find(x => x.id === l.id) : null;
        l.concluidoEm = (fonte && fonte.concluidaEm) || (mm && !mm.desfeito ? mm.em : null) || null;
        // quem concluiu (só é mostrado quando não é o próprio dono; ver linhaHTML)
        l.concluidoPor = (fonte && fonte.concluidaPor) || (mm && !mm.desfeito ? mm.por : null) || null;
      } else if (mm && mm.desfeito) l.concluidoAntes = mm.em;
    }
    c.m[ck] = fila;
    return fila;
  }

  // Setor compartilhado: o que a pessoa vê das filas dos colegas de grupo (lida como leitor): os processos da lista dos
  // setores compartilhados dela e todas as urgências deles (decisão do Alberto, 01/12/2026: "todas de qualquer um").
  function linhasDoGrupo(p) {
    const grupos = R.gruposDe(p, st.config || {});
    const out = [];
    for (const q of colegas(p)) for (const l of filaDe(q, p)) {
      if (l.origem === 'urgencia' || (l.origem === 'lista' && grupos.includes(l.s) && (!l.foraDaLista || l.concluido))) out.push(l);
    }
    return out;
  }
  // Junta listas sem repetir a mesma linha (mesmo dono e chave); vale a primeira.
  function juntarLinhas(...listas) {
    const vistos = new Set(), out = [];
    for (const ls of listas) for (const l of ls) { const k = l.dono + '|' + l.chave; if (!vistos.has(k)) { vistos.add(k); out.push(l); } }
    out.sort(R.comparar);
    return out;
  }
  // Aba Fila: a fila da pessoa mais o que ela vê dos colegas dos setores compartilhados.
  function linhasFila(p) {
    const doGrupo = linhasDoGrupo(p);
    return doGrupo.length ? juntarLinhas(filaDe(p), doGrupo) : filaDe(p);
  }

  // Visões (filtros opcionais por pessoa, configurados na Gestão). O painel sempre abre sem filtro; nada é lembrado.
  const visoesDe = p => ((st.config && st.config.visoes) || []).filter(v => p && v.pessoa === p && v.nome && v.valor);
  const idVisao = v => v.pessoa + '|' + v.nome;
  const pessoaDaVisao = modo => (modo === 'geral' ? st.vis.geral.pessoa : pessoaAtiva()) || '';
  function visaoAtiva(modo) { const f = st.vis[modo]; return f.visao ? visoesDe(pessoaDaVisao(modo)).find(v => idVisao(v) === f.visao) || null : null; }
  function passaVisao(v, l) {
    if (v.tipo === 'setor') return l.s === v.valor;
    const casa = R.casaPadrao(l.c, v.valor);
    return v.tipo === 'classe' ? casa : !casa;
  }
  const aplicarVisao = (modo, ls) => { const v = visaoAtiva(modo); return v ? ls.filter(l => passaVisao(v, l)) : ls; };

  // Aba do servidor eventual: as urgências enviadas a ele mais os processos da lista dos setores dele que já estão na fila
  // dos servidores responsáveis (mesmas regras de distribuição; sem dono continuam de fora). Nos setores compartilhados em que
  // ele está, entram também as urgências dos colegas do grupo.
  function linhasEventual() {
    const meus = setoresEventual();
    const dosServidores = [];
    for (const p of pessoas()) {
      if (p.id === st.pessoa || (p.tipo || 'servidor') !== 'servidor') continue;
      for (const l of filaDe(p.id)) if (l.origem === 'lista' && meus.includes(l.s) && (!l.foraDaLista || l.concluido)) dosServidores.push(l);
    }
    return juntarLinhas(filaDe(st.pessoa), linhasDoGrupo(st.pessoa), dosServidores);
  }

  function linhasGeral(pessoa) {
    const ids = pessoa ? [pessoa] : pessoas().filter(p => p.tipo !== 'diretor').map(p => p.id);
    const out = [];
    for (const id of ids) for (const l of filaDe(id)) out.push(l);
    // Todos os servidores: ordem geral (grupo e antiguidade), independente do servidor.
    if (!pessoa) out.sort(R.comparar);
    return out;
  }

  // ---------- render ----------
  function render() {
    renderTopo();
    renderAvisos();
    const ok = st.estado === 'ok';
    const emMetas = ok && st.area === 'metas', emProd = ok && st.area === 'produtividade', emPar = ok && st.area === 'parados', emIns = ok && st.area === 'inspecao', emEml = ok && st.area === 'emails', emAju = ok && st.area === 'ajuda', emRot = ok && st.area === 'rotinas';
    const emGes = ok && st.area === 'gestor';
    $('#v-estado').hidden = ok;
    for (const a of ['fila', 'geral', 'eventual']) $('#v-' + a).hidden = !ok || emMetas || emProd || emPar || emIns || emEml || emAju || emRot || emGes || st.aba !== a;
    $('#v-gestao').hidden = !emGes;
    $('#v-metas').hidden = !emMetas;
    $('#v-prod').hidden = !emProd;
    $('#v-parados').hidden = !emPar;
    $('#v-inspecao').hidden = !emIns;
    $('#v-emails').hidden = !emEml;
    $('#v-ajuda').hidden = !emAju;
    $('#v-rotinas').hidden = !emRot;
    if (!ok) {
      for (const a of ['fila', 'geral', 'gestao', 'eventual', 'metas', 'prod', 'parados', 'inspecao', 'emails', 'ajuda', 'rotinas']) $('#v-' + a).innerHTML = '';
      renderEstado(); renderModal(); return;
    }
    $('#v-estado').innerHTML = '';
    if (!emAju) $('#v-ajuda').innerHTML = '';
    if (!emPar) $('#v-parados').innerHTML = '';
    if (!emIns) $('#v-inspecao').innerHTML = '';
    if (!emRot) $('#v-rotinas').innerHTML = '';
    if (!emGes) $('#v-gestao').innerHTML = '';
    if (emGes) {
      for (const a of ['fila', 'geral', 'eventual', 'metas', 'prod', 'emails']) $('#v-' + a).innerHTML = '';
      if (window.PAINEL.renderGestao) {
        const foco = document.activeElement && document.activeElement.id;
        const pos = foco === 'busca' ? document.activeElement.selectionStart : null;
        window.PAINEL.renderGestao();
        if (foco === 'busca') { const b = $('#busca'); if (b) { b.focus(); if (pos != null) b.setSelectionRange(pos, pos); } }
        if (foco === 'nota-texto' || foco === 'dev-motivo') { const m = document.getElementById(foco); if (m) { m.focus(); m.setSelectionRange(m.value.length, m.value.length); } }
      }
      renderModal(); return;
    }
    if (emRot) {
      for (const a of ['fila', 'geral', 'gestao', 'eventual', 'metas', 'prod', 'emails']) $('#v-' + a).innerHTML = '';
      if (window.PAINEL.renderRotinas) window.PAINEL.renderRotinas();
      renderModal(); return;
    }
    if (emMetas) {
      for (const a of ['fila', 'geral', 'gestao', 'eventual', 'prod', 'emails']) $('#v-' + a).innerHTML = '';
      renderMetas(); renderModal(); return;
    }
    if (emProd) {
      for (const a of ['fila', 'geral', 'gestao', 'eventual', 'metas', 'emails']) $('#v-' + a).innerHTML = '';
      renderProd(); renderModal(); return;
    }
    if (emPar) {
      for (const a of ['fila', 'geral', 'gestao', 'eventual', 'metas', 'prod', 'emails']) $('#v-' + a).innerHTML = '';
      if (window.PAINEL.renderParados) window.PAINEL.renderParados();
      renderModal(); return;
    }
    if (emIns) {
      for (const a of ['fila', 'geral', 'gestao', 'eventual', 'metas', 'prod', 'emails']) $('#v-' + a).innerHTML = '';
      if (window.PAINEL.renderInspecao) window.PAINEL.renderInspecao();
      renderModal(); return;
    }
    if (emEml) {
      for (const a of ['fila', 'geral', 'gestao', 'eventual', 'metas', 'prod']) $('#v-' + a).innerHTML = '';
      if (window.PAINEL.renderEmails) window.PAINEL.renderEmails();
      renderModal(); return;
    }
    if (emAju) {
      for (const a of ['fila', 'geral', 'gestao', 'eventual', 'metas', 'prod', 'emails']) $('#v-' + a).innerHTML = '';
      if (window.PAINEL.renderAjuda) window.PAINEL.renderAjuda();
      renderModal(); return;
    }
    $('#v-metas').innerHTML = ''; $('#v-prod').innerHTML = ''; $('#v-emails').innerHTML = '';
    for (const a of ['fila', 'geral', 'eventual']) if (a !== st.aba) $('#v-' + a).innerHTML = '';
    if (st.aba === 'fila') renderLista('fila');
    else if (st.aba === 'geral') renderLista('geral');
    else if (st.aba === 'eventual') renderLista('eventual');
    renderModal();
  }

  // Urgências abertas na fila do gestor (processos que servidores, diretor ou o próprio gestor enviaram a ele).
  const urgenciasDoGestor = () => st.perfil === 'gestor' ? filaDe(GESTOR_ID).filter(l => l.origem === 'urgencia' && !l.concluido).length : 0;

  // Área Metas CNJ: por enquanto só a estrutura; os dados virão da planilha do Portal BI enviada pelo gestor.
  function renderMetas() {
    if (window.PAINEL.renderMetas) window.PAINEL.renderMetas();
    else $('#v-metas').innerHTML = '<div class="vazio"><h2>Metas CNJ</h2><p>Carregando…</p></div>';
  }

  // Área Produtividade da Vara: telas em produtividade-ui.js.
  function renderProd() {
    if (window.PAINEL.renderProd) window.PAINEL.renderProd();
    else $('#v-prod').innerHTML = '<div class="vazio"><h2>Produtividade da Vara</h2><p>Carregando…</p></div>';
  }

  const naoLidosEmails = () => (window.PAINEL.emailsNaoLidos ? window.PAINEL.emailsNaoLidos() : 0);

  function renderMenuAreas(ok) {
    const lista = ok ? areasDisponiveis() : [];
    const btn = $('#btn-areas'), menu = $('#menu-areas');
    // O menu abre para qualquer pessoa logada: tem sempre o controle "Aparência"; as áreas (e a linha divisória) só aparecem com mais de uma.
    const multi = lista.length > 1;
    btn.disabled = !ok;
    if (!ok) st.menuAreas = false;
    btn.setAttribute('aria-expanded', String(st.menuAreas));
    menu.hidden = !st.menuAreas;
    const itens = $('#itens-areas');
    const h = multi ? lista.map(a => `<button class="item-area" type="button" role="menuitemradio" aria-checked="${a === st.area}" data-area="${a}">${AREAS[a].rotulo}${a === 'emails' && naoLidosEmails() ? ` <span class="contagem">${naoLidosEmails()}</span>` : ''}${a === 'gestor' && urgenciasDoGestor() ? ` <span class="contagem">${urgenciasDoGestor()}</span>` : ''}</button>`).join('') : '';
    if (itens.dataset.h !== h) { itens.innerHTML = h; itens.dataset.h = h; }
    itens.hidden = !multi; $('#menu-sep').hidden = !multi;
    for (const b of itens.querySelectorAll('.item-area')) b.setAttribute('aria-checked', String(b.dataset.area === st.area));
  }

  function renderTopo() {
    const ok = st.estado === 'ok';
    const area = AREAS[ok ? st.area : 'fila'];
    $('#sou').hidden = !ok;
    $('#btn-tour').hidden = !ok;
    document.title = ok ? area.pagina : 'Autenticação do usuário';
    $('#marca-nome').hidden = !ok; // título e subtítulo só aparecem depois de validado o acesso
    $('#marca-nome h1').textContent = area.titulo;
    $('#subtitulo').textContent = area.subtitulo.replace('{vara}', ok && (AREAS_VARA.includes(st.area) || !tem2V()) ? nomeVara() : VARAS['2V'].nome);
    renderMenuAreas(ok);
    // Seletor de vara: só para quem vê as duas, nas áreas que mudam com a vara e na Extração de dados e nas Configurações do Gestor.
    const selV = $('#sel-vara');
    const mostrarV = ok && st.varas.length > 1 && (AREAS_VARA.includes(st.area) || (st.area === 'gestor' && ['gextracao', 'gconfig'].includes(st.abaGestor)));
    selV.hidden = !mostrarV;
    if (mostrarV) {
      const hv = st.varas.map(v => `<option value="${v}">${esc(VARAS[v].nome)}</option>`).join('');
      if (selV.dataset.h !== hv) { selV.innerHTML = hv; selV.dataset.h = hv; }
      selV.value = st.vara;
    }
    // Fila de Trabalho, Metas CNJ e Produtividade: barra de uma linha só (abas à direita do título), como antes (pedido do Alberto, 23/11/2026)
    $('.topo').classList.toggle('compacto', !ok || ['fila', 'metas', 'produtividade'].includes(st.area));
    const sel = $('#ver-como');
    const mostrarSel = ok && st.area === 'fila' && st.perfil === 'gestor' && pessoas().length > 0;
    sel.hidden = !mostrarSel;
    if (mostrarSel) {
      const h = opcoesPessoas(st.verComo, 'Ver a fila como…', null, { diretor: true, contar: contarVerComo });
      if (sel.dataset.h !== h) { sel.innerHTML = h; sel.dataset.h = h; }
      sel.value = st.verComo;
    }
    if (ok) {
      // Gestor fora do Painel do Gestor: o cartão com o nome vira o botão de volta (sugestão do Alberto, 23/11/2026).
      const volta = st.perfil === 'gestor' && st.area !== 'gestor';
      const q = $('#quem'), hq = `${volta ? '<span aria-hidden="true">←</span> ' : ''}${esc(st.nome)} <small>${esc(PERFIS[st.perfil] || st.perfil)}</small>`;
      if (q.dataset.h !== hq) { q.innerHTML = hq; q.dataset.h = hq; }
      q.disabled = !volta;
      if (volta) { q.dataset.balao = 'Voltar ao Painel do Gestor'; q.setAttribute('aria-description', 'Voltar ao Painel do Gestor'); }
      else { delete q.dataset.balao; q.removeAttribute('aria-description'); }
    }
    const outraArea = ok && ABAS_AREA[st.area];
    const abas = !ok ? [] : outraArea || abasDisponiveis();
    const atual = st.area === 'gestor' ? st.abaGestor : st.area === 'metas' ? st.abaMetas : st.area === 'produtividade' ? st.abaProd : st.area === 'emails' ? st.abaEmails : st.area === 'inspecao' ? st.abaInspecao : st.aba;
    const nav = $('#abas');
    nav.hidden = abas.length < 2;
    const rot = { inslista: 'Processos', insvisao: 'Visão geral', ginicio: 'Início', gextracao: 'Extração de dados', gconfig: 'Configurações', fila: 'Fila', eventual: 'Eventual', geral: 'Geral', visao: 'Visão geral', pendentes: 'Pendentes', resumo: 'Visão geral', pessoas: 'Por pessoa', emsub: 'Juíza Substituta', emtit: 'Juiz Titular', emnl: 'Não localizado', emsec: 'Secretaria', emdem: 'Demais', emgest: 'Só gestor', emanexo: 'Anexos para juntar', emdesp: 'Despacho com o juiz' };
    const nAvisos = st.area === 'gestor' ? urgenciasDoGestor() : 0;
    // Painel do Gestor: depois das abas, uma divisória e os atalhos para as áreas que o gestor mais usa (levam a outra tela: ↗).
    const atalho = (area, txt, balao) => `<button class="aba aba-atalho" type="button" data-ir-area="${area}" data-balao="${esc(balao)}" aria-description="${esc(balao)}">${txt} <span aria-hidden="true">↗</span></button>`;
    const atalhos = st.area === 'gestor' ? '<span class="aba-sep" aria-hidden="true"></span>'
      + atalho('emails', 'E-mails', 'Abre o resumo diário dos e-mails da vara.')
      + atalho('fila', 'Fila de Trabalho', 'Abre a Fila de Trabalho, com a lista Geral e o “Ver a fila como…”.')
      + atalho('rotinas', 'Rotinas com IA', 'Abre os botões que rodam as análises do Claude neste computador.')
      // Inspeção Integrada: a aba "Metas" do painel de Inspeção do BI repete a área Metas CNJ; fica só o atalho (decisão do Alberto, 24/11/2026).
      : st.area === 'inspecao' ? (areasPermitidas().includes('metas') ? '<span class="aba-sep" aria-hidden="true"></span>'
      + atalho('metas', 'Metas CNJ', 'Abre a área Metas CNJ. A aba “Metas” do painel de Inspeção do BI mostra os mesmos dados.') : '')
      // Ressalva sobre a conclusão antiga do BI (decisão do Alberto, 25/11/2026): balão com o resumo; o clique abre a janela (inspecao-ui.js).
      + (window.PAINEL.RESSALVA_INSPECAO ? `<button class="aba aba-ressalva" type="button" data-ressalva="inspecao" aria-haspopup="dialog" data-balao="${esc(window.PAINEL.RESSALVA_INSPECAO.balao)}" data-balao-dir="dir" aria-description="${esc(window.PAINEL.RESSALVA_INSPECAO.balao)}"><span aria-hidden="true">⚠</span> ${esc(window.PAINEL.RESSALVA_INSPECAO.curta)}</button>` : '') : '';
    const h = abas.map(a => `<button class="aba" role="tab" id="aba-${a}" aria-selected="${a === atual}" data-aba="${a}">${rot[a]}${a === 'ginicio' && nAvisos ? ` <span class="contagem">${nAvisos}</span>` : ''}${st.area === 'emails' && window.PAINEL.emailsNaoLidos && window.PAINEL.emailsNaoLidos(a) ? ` <span class="contagem">${window.PAINEL.emailsNaoLidos(a)}</span>` : ''}</button>`).join('') + atalhos;
    if (nav.dataset.h !== h) { nav.innerHTML = h; nav.dataset.h = h; }
    for (const b of nav.querySelectorAll('.aba[data-aba]')) b.setAttribute('aria-selected', String(b.dataset.aba === atual));
  }

  // Processos enviados ao gestor não geram aviso aqui: o número vermelho na aba Gestão já mostra (pedido do gestor).
  function renderAvisos() {
    $('#avisos').innerHTML = st.estado === 'ok' && st.area !== 'fila' ? ''
      : st.estado === 'ok' && st.verComo
      ? `<div class="aviso novo"><b>Visualização somente leitura.</b> Você está vendo a fila de ${esc(nomeDe(st.verComo))} como ela vê. Nada é gravado. <button class="btn" type="button" data-acao="sair-ver-como">Voltar à minha visão</button></div>`
      : '';
  }

  function renderEstado() {
    const v = $('#v-estado');
    if (st.estado === 'carregando') {
      v.innerHTML = `<div class="vazio"><h2>Carregando o painel…</h2><p>Buscando a configuração e as filas.</p></div>`;
    } else if (st.estado === 'login') {
      v.innerHTML = `<div class="vazio"><p>Use a conta Google cadastrada pelo gestor.</p><button class="btn primario" type="button" data-acao="entrar">Entrar com Google</button></div>`;
    } else if (st.estado === 'negado') {
      v.innerHTML = `<div class="vazio"><h2>Acesso não autorizado</h2><p>O e-mail <b>${esc(st.email)}</b> não está cadastrado para acesso a essa página. Se você acredita que deve ter acesso, entre em contato com o gestor.</p><button class="btn primario" type="button" data-acao="sair">Sair</button></div>`;
    } else {
      v.innerHTML = `<div class="aviso erro">${esc(st.erro || 'Algo deu errado.')}</div><div class="vazio"><button class="btn primario" type="button" data-acao="tentar">Tentar de novo</button> <button class="btn" type="button" data-acao="sair">Sair</button></div>`;
    }
  }

  // ---------- magistrado (titular ou substituta) ----------
  // A letra vem do cargo judicial da lista do PJe. O titular é homem. Na 2ª Vara a substituta é mulher; na 11ª, o substituto é homem.
  // Letra, rótulo do botão, cargo por extenso (balão) e cor. Vale na Fila, no Geral, na aba Eventual, na fila do gestor e nas Metas (metas-ui.js).
  const MAGISTRADOS = [['T', 'Titular', 'Juiz Federal Titular', '--prod-1'], ['S', 'Substituta', 'Juíza Federal Substituta', '--prod-4']];
  const MAGISTRADOS_11 = [MAGISTRADOS[0], ['S', 'Substituto', 'Juiz Federal Substituto', '--prod-4']];
  // Textos da vara na tela. Fora das áreas por vara (Fila, E-mails, fila do gestor) vale sempre a 2ª, mesmo com a 11ª escolhida.
  const magistrados = () => (eh11() && AREAS_VARA.includes(st.area) ? MAGISTRADOS_11 : MAGISTRADOS);
  const nomeMag = letra => (magistrados().find(x => x[0] === letra) || [])[1] || '';
  const magDoCargo = cg => R.magistradoDeCargo(cg);
  // Padrão ao abrir: quem entra como magistrado (titular ou substituta, cadastrado na Gestão) vê só os seus processos, com o botão do outro
  // desligado; os demais perfis, e magistrado sem cadastro de titular/substituta, abrem com os dois ligados. Nada é lembrado entre acessos.
  // Divisão por dia da semana (Gestão → Configuração): servidor e servidor eventual abrem a Fila, o Geral e a Eventual só com o(a)
  // magistrado(a) do dia; as Metas e a fila do gestor não seguem. Vale também no "Ver a fila como…" de um servidor (tipoAtivo).
  // O dia é o da abertura da tela (magOff fica guardado até recarregar a página ou trocar a pessoa do "Ver a fila como…").
  const DIAS_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const magDoDia = f => {
    const tipo = tipoAtivo();
    if (!f || f === st.fMetas || f === st.fParados || f === st.fInspecao || f === st.vis.gestor || (tipo !== 'servidor' && tipo !== 'eventual')) return '';
    const l = ((st.config || {}).magPorDia || {})[new Date().getDay()];
    return l === 'T' || l === 'S' ? l : '';
  };
  const magPadrao = f => {
    // Quem tem as duas varas: o cadastro Titular/Substituta é da 2ª; nas telas da 11ª abre com os dois ligados.
    const daVara = st.varas.length === 1 || st.vara === '2V' || (f !== st.fMetas && f !== st.fParados && f !== st.fInspecao);
    const so = st.perfil === 'magistrado' && daVara && (st.magistrado === 'T' || st.magistrado === 'S') ? st.magistrado : magDoDia(f);
    return so ? MAGISTRADOS.map(x => x[0]).filter(l => l !== so) : [];
  };
  // f: o estado de filtros da tela (st.vis[modo] ou st.fMetas); magOff guarda o que está desligado e começa no padrão do perfil.
  const magOffDe = f => f.magOff || (f.magOff = magPadrao(f));
  const noPadraoMag = f => { const off = magOffDe(f), pad = magPadrao(f); return off.length === pad.length && off.every(l => pad.includes(l)); };
  // Sem informação de magistrado (letra vazia) só aparece com os dois botões ligados.
  // Processo sem cargo judicial no PJe (sem letra T/S): aparece sempre, salvo com os dois botões desligados. Até 30/11/2026 ele
  // sumia sempre que só um estava ligado, e o padrão do dia da semana liga só um.
  const magPassa = (f, letra) => { const off = magOffDe(f); return letra ? !off.includes(letra) : off.length < MAGISTRADOS.length; };
  const alternarMag = (f, letra) => { const off = magOffDe(f); f.magOff = off.includes(letra) ? off.filter(x => x !== letra) : [...off, letra]; };
  // Letra colada ao fim do número; o cargo por extenso só no balão. Fica fora do data-n: copiar leva só o número.
  const letraMagHTML = letra => { const m = magistrados().find(x => x[0] === letra); return m ? `<span class="mag" data-balao="${esc(m[2])}">${letra}</span>` : ''; };
  // Faixa de botões liga/desliga; contar(letra) devolve a quantidade de cada botão; pre é o prefixo das ações ('' ou 'metas-').
  function faixaMagHTML(f, contar, pre, idRot) {
    const off = magOffDe(f);
    const botoes = magistrados().map(([l, nome, cargo, cor]) => { const n = contar(l); return `<button type="button" class="prod-chip" aria-pressed="${!off.includes(l)}" data-acao="${pre}mag" data-v="${l}" style="--c:var(${cor})" data-balao="${esc(`${cargo}: ${n.toLocaleString('pt-BR')} ${n === 1 ? 'processo' : 'processos'} (letra ${l})`)}"><i></i>${esc(nome)}</button>`; }).join('');
    // Aviso do dia: só enquanto a tela está no padrão do dia, para ninguém achar que os processos sumiram.
    const dia = magDoDia(f), noPadrao = noPadraoMag(f);
    const md = dia && magistrados().find(x => x[0] === dia), outro = dia && magistrados().find(x => x[0] !== dia);
    const aviso = md && noPadrao ? `<p class="mag-dia small muted">Hoje (${DIAS_SEMANA[new Date().getDay()]}): processos ${dia === 'T' ? 'do' : 'da'} ${esc(md[2])}. Ligue ${esc(outro[1])} para ver todos.</p>` : '';
    return `<div class="prod-chips"><div class="prod-chips-bloco"><span class="prod-chips-rot" id="${idRot}">Magistrado(a)</span><div class="prod-chips-lista" role="group" aria-labelledby="${idRot}">${botoes}</div>${aviso}</div>${noPadrao ? '' : `<button class="btn discreto" type="button" data-acao="${pre}mag-padrao">Restaurar padrão</button>`}</div>`;
  }

  function numeroHTML(n) {
    let c = 0, out = '';
    for (const ch of String(n || '')) {
      if (/\d/.test(ch) && ++c === 7) { out += `<span class="dig" data-balao="7º algarismo: usado na distribuição">${ch}</span>`; continue; }
      out += esc(ch);
    }
    return out;
  }

  // Jurisdição Delegada: só para processos de tarefas de Pagamentos. Item do JD do processo (ou undefined).
  const ehPagamentos = l => l.s === 'pagamentos';
  const itemJD = l => (st.jd && st.jd.itens ? st.jd.itens[R.soDigitos(l.n)] : undefined);
  // Requisitórios do PJE1: só para processos "08" e "00" até 2018 (R.elegivelPJE1). undefined = ainda não consultado.
  const itemPJE1 = l => (st.pje1 && st.pje1.itens && R.elegivelPJE1(l.n) ? st.pje1.itens[R.soDigitos(l.n)] : undefined);
  // Filtro "JD" (regras em R.casaJD, com JD e PJE1): prc (tem precatório), prc-assinado (pelo menos 1 PRC assinado), prc-pago
  // (pelo menos 1 PRC pago), rpv-assinada, rpv-paga (pelo menos 1 RPV paga e nenhum PRC, sem contar PRC cancelado), rejeitada,
  // pago-sem-pendencia (pelo menos 1 pago e nada em elaboração, conferência, assinada, autuada no TRF nem PJE1 em andamento),
  // pje1 (tem requisitório do PJE1), pje1-andamento (algum do PJE1 em andamento), sem (nada no JD nem no PJE1).
  // Assinada e rejeitada só existem no JD. Os filtros por tipo usam a contagem por tipo (`tp`); um envio do JD anterior a ela não entra neles.
  const OPCOES_JD = [['prc', 'Com precatório (PRC)'], ['prc-assinado', 'Com precatório (PRC) assinado'], ['prc-pago', 'Com precatório pago'], ['rpv-assinada', 'Com RPV assinada'], ['rpv-paga', 'Com RPV paga, sem precatório'], ['pago-sem-pendencia', 'Pago, nada pendente (extinção)'],['rejeitada', 'Com rejeitada pelo TRF'], ['pje1', 'Com requisitório do PJE1'], ['pje1-andamento', 'PJE1 em andamento'], ['sem', 'Sem RPV/PRC (JD e PJE1)']];
  function casaJD(l, chave) {
    if (!chave) return true;
    if (!(st.jd || st.pje1) || !ehPagamentos(l)) return false;
    return R.casaJD(chave, itemJD(l), itemPJE1(l), R.elegivelPJE1(l.n));
  }
  function cardJD(l) {
    if (!(st.jd || st.pje1) || !ehPagamentos(l)) return '';
    const it = itemJD(l), itP = itemPJE1(l), temP = !!(itP && itP.r && itP.r.length);
    if (!it && !temP) {
      if (!st.jd) return '';   // sem os dados do JD não dá para dizer que não há RPV/PRC
      const txt = itP ? 'Sem RPV/PRC (JD e PJE1)' : 'Sem RPV/PRC no JD';
      return `<div class="jd-card jd-sem"><span class="jd-rot">JD</span><span>${txt}</span></div>`;
    }
    const segs = [], baloes = [];
    if (it) {
      segs.push(`<span class="jd-rot">JD</span><span>${R.partesJD(it).map(p => p.alerta ? `<b>${p.n} ${esc(p.rotulo)}</b>` : `${p.n} ${esc(p.rotulo)}`).join('; ')}</span>`);
      baloes.push(R.balaoJD(it));
    }
    if (temP) {
      segs.push(`<span class="jd-rot">PJE1</span><span>${R.partesPJE1(itP).map(p => `${p.n} ${esc(p.rotulo)}`).join('; ')}</span>`);
      baloes.push(R.balaoPJE1(itP));
    }
    const nPrc = (it ? it.prc : 0) + R.prcPJE1(itP);
    const prc = nPrc > 0 ? `<span class="selo prc">${nPrc > 1 ? nPrc + ' ' : ''}PRC</span>` : '';
    // Balão por origem e tipo de requisitório (PRC primeiro): total de requisições e a situação de cada tipo.
    const balao = baloes.join('\n');
    return `<div class="jd-card${nPrc > 0 ? ' com-prc' : ''}" tabindex="0" role="note" aria-label="${esc('Requisitórios. ' + balao.replace(/\n/g, '. '))}" data-balao="${esc(balao)}">${segs.join('<span aria-hidden="true">·</span>')}${prc}</div>`;
  }

  const ICONE_EDITAR = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 2.5l2.5 2.5L5.5 13H3v-2.5z"/></svg>';
  const ICONE_APAGAR = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5"/></svg>';
  const souAutor = a => (!!a.autorEmail && a.autorEmail === String(st.email || '').toLowerCase()) || (!!a.autorPessoa && a.autorPessoa === st.pessoa);
  const BALAO_ANOTAR = 'Esta anotação fica neste painel e não acompanha o processo se ele mudar de fila. Se quiser incluir uma informação que acompanhe o processo para os outros servidores, crie um lembrete no PJe.';
  // O navegador não desenha o balão dentro de textarea: ele fica na caixa em volta (e some quando há texto; ver .anot-campo em estilo.css).
  const formAnotacaoHTML = () => `<form class="anotar-form" data-form="anotar">
      <div class="anot-campo" data-balao="${esc(BALAO_ANOTAR)}"><textarea id="nota-texto" maxlength="2000" rows="3" aria-label="Anotação sobre o processo" aria-description="${esc(BALAO_ANOTAR)}" placeholder="Ex.: aguardando resposta do INSS ao ofício">${esc(st.notaRascunho)}</textarea></div>
      <div class="linha-botoes"><button class="btn primario" type="submit">Salvar</button><button class="btn" type="button" data-acao="cancelar-nota">Cancelar</button></div>
    </form>`;

  // Coluna Anotação: um bloco para cada anotação daquele painel, da mais antiga para a mais nova.
  function anotacoesHTML(l, dis) {
    const leitura = !!dis || st.perfil === 'visitante';
    const ed = st.anotando && st.anotando.chave === l.chave && st.anotando.dono === l.dono ? st.anotando : null;
    const conf = st.confirmaNota;
    const blocos = (l.anotacoes || []).map(a => {
      if (ed && ed.id === a.id) return formAnotacaoHTML();
      const autor = souAutor(a);
      let botoes = '';
      if (conf && conf.tipo === 'apagar' && conf.id === a.id) {
        botoes = `<span class="anot-confirma">Apagar? <button class="btn discreto perigo" type="button" data-acao="apagar-sim" data-id="${a.id}">Sim</button><button class="btn discreto" type="button" data-acao="confirma-nao">Não</button></span>`;
      } else if (!leitura) {
        if (autor) botoes += `<button class="anot-acao" type="button" data-acao="editar-nota" data-id="${a.id}" aria-label="Editar anotação" data-balao="Editar anotação">${ICONE_EDITAR}</button>`;
        if (autor || l.dono === st.pessoa) botoes += `<button class="anot-acao" type="button" data-acao="apagar-nota" data-id="${a.id}" aria-label="Apagar anotação" data-balao="Apagar anotação">${ICONE_APAGAR}</button>`;
      }
      return `<div class="anot-bloco"><div class="anot-cab"><span class="anot-carimbo">${esc(R.carimboAnotacao(a, dataHoraBR))}</span>${botoes}</div><div class="anot-texto">${esc(a.texto)}</div></div>`;
    }).join('');
    let prioridade = '';
    if (!leitura && ehMinha(l.dono) && !l.concluido) {
      if (conf && conf.tipo === 'dispensar' && conf.chave === l.chave && conf.dono === l.dono) {
        prioridade = `<div class="anot-confirma">Este processo já saiu da lista e vai sumir da fila. As anotações ficam guardadas. <button class="btn discreto perigo" type="button" data-acao="nao-priorizar-sim">Confirmar</button><button class="btn discreto" type="button" data-acao="confirma-nao">Cancelar</button></div>`;
      } else if (l.anotTerceiros) {
        prioridade = '<button class="btn discreto" type="button" data-acao="nao-priorizar" data-balao="O processo volta à posição por antiguidade. As anotações continuam guardadas." aria-description="O processo volta à posição por antiguidade. As anotações continuam guardadas.">Não priorizar</button>';
      } else if (l.anotDispensada) {
        prioridade = '<button class="btn discreto" type="button" data-acao="voltar-priorizar">Voltar a priorizar</button>';
      }
    }
    let novo = '';
    if (ed && ed.id == null) novo = formAnotacaoHTML();
    else if (dis || !leitura) novo = `<button class="btn discreto" type="button" data-acao="anotar"${dis || ` data-balao="${esc(BALAO_ANOTAR)}" aria-description="${esc(BALAO_ANOTAR)}"`}>+ Anotar</button>`;
    return (blocos + prioridade + novo) || '<span class="muted">—</span>';
  }

  function linhaHTML(l, modo) {
    const geral = modo === 'geral', eventual = modo === 'eventual';
    const selos = [];
    if (l.tipo === 'urgente') selos.push('<span class="selo urgente">Urgente</span>');
    if (l.tipo === 'devolvido') selos.push('<span class="selo devolvido">Devolvido</span>');
    if (l.tipo === 'prioritaria') selos.push('<span class="selo prioritaria">Prioritária</span>');
    if (l.novo && !l.concluido) selos.push('<span class="selo novo">Novo</span>');
    if (l.anotNova && !l.concluido && !geral && !eventual) selos.push('<span class="selo novo" tabindex="0" role="note" aria-label="Nova anotação de outra pessoa desde a sua última visita" data-balao="Outra pessoa anotou neste processo desde a sua última visita">Nova anotação</span>');
    if (l.sg) selos.push('<span class="selo sigilo">Sigiloso</span>');
    if (l.fp) {
      const balaoFp = 'O processo aparece em uma tarefa principal e em pelo menos um fluxo paralelo. Verificar a necessidade de encerrar o(s) fluxo(s) paralelo(s)';
      selos.push(`<span class="selo paralelo" tabindex="0" role="note" aria-label="Fluxo paralelo. ${esc(balaoFp)}" data-balao="${esc(balaoFp)}">Fluxo paralelo</span>`);
    }
    if (l.devolvido) selos.push('<span class="selo devolvido">Devolvido ao servidor</span>');
    // "por <nome>": no Geral, só quando quem concluiu não é o dono (o dono já aparece em "Responsável"). Na Fila e na Eventual,
    // sempre que quem concluiu (sem carimbo, o próprio dono) não é quem está vendo: o colega de setor compartilhado vê quem foi.
    const autor = l.concluidoPor || l.dono;
    const porQuem = geral ? (l.concluidoPor && l.concluidoPor !== l.dono ? ' por ' + esc(nomeDe(l.concluidoPor)) : '')
      : (autor && autor !== pessoaAtiva() && autor !== st.pessoa ? ' por ' + esc(nomeDe(autor)) : '');
    if (l.concluido) selos.push(`<span class="selo feito">Concluído${porQuem}${l.concluidoEm ? ' em ' + dataHoraBR(l.concluidoEm) : ''}</span>`);
    else if (l.retornou) {
      const balaoRet = `Esse processo foi concluído em ${dataHoraBR(l.retornou)}, mas continua na mesma tarefa do PJe, com a mesma data de chegada. Voltou para a fila depois de ${l.tipo === 'urgente' ? prazosRetorno().urgente : prazosRetorno().demais} dias.`;
      selos.push(`<span class="selo retornou" tabindex="0" role="note" aria-label="${esc('Voltou. ' + balaoRet)}" data-balao="${esc(balaoRet)}">Concluído em ${dataBR(l.retornou)} e ainda na tarefa</span>`);
    }
    else if (l.concluidoAntes) selos.push(`<span class="selo anterior" tabindex="0" role="note" data-balao="Esse processo foi concluído e a conclusão foi desfeita" aria-description="Esse processo foi concluído e a conclusão foi desfeita">Concluído antes em ${dataHoraBR(l.concluidoAntes)}</span>`);
    if (l.foraDaLista) {
      const balao = l.dono === st.pessoa ? 'Esse processo não apareceu mais na sua lista na última atualização.' : `Esse processo não apareceu mais na lista de ${nomeDe(l.dono)} na última atualização.`;
      selos.push(`<span class="selo fora" tabindex="0" role="note" aria-label="Saiu da lista. ${esc(balao)}" data-balao="${esc(balao)}">Saiu da lista</span>`);
    }
    // Critério da urgência ou da prioridade (etiquetas em quadrinhos), logo abaixo dos selos.
    const criteriosH = (l.criterios || []).length ? `<div class="criterios">${l.criterios.map(c => `<div class="criterio"><span class="criterio-rot">${esc(c.r)}${c.e && c.e.length ? ':' : ''}</span>${c.e && c.e.length ? ` <span class="etiquetas">${c.e.map(x => `<span class="chip">${esc(x)}</span>`).join('')}</span>` : ''}</div>`).join('')}</div>` : '';
    const d = dias(l.ch);
    let nota = '';
    if (l.origem === 'urgencia') {
      if (l.via === 'envio') nota = `<div class="nota"><b>Enviado por ${esc(nomeDe(l.de))}</b> em ${dataHoraBR(l.criadaEm)}${l.motivo ? ': ' + esc(l.motivo) : ''}</div>`;
      else if (l.via === 'gestor') nota = `<div class="nota"><b>Urgência</b> incluída em ${dataHoraBR(l.criadaEm)}${l.motivo ? ': ' + esc(l.motivo) : ''}</div>`;
      else if (l.motivo) nota = `<div class="nota"><b>Urgência</b>: ${esc(l.motivo)}</div>`;
    }
    if (l.origem === 'devolucao') nota = `<div class="nota"><b>Devolvido por ${esc(nomeDe(l.de))}</b> em ${dataHoraBR(l.criadaEm)}${l.motivo ? ': ' + esc(l.motivo) : ''}</div>`;
    // Na própria Fila, o processo que vem de um colega de setor compartilhado diz de quem é.
    const resp = geral || eventual || (modo === 'fila' && l.dono && l.dono !== pessoaAtiva()) ? `<div class="sub sub-resp">Responsável: ${esc(nomeDe(l.dono))}</div>` : '';
    // Fila do diretor: mostra só as etiquetas da lista dele que o processo tem. Fila do gestor: a etiqueta que o selecionou.
    const etqHTML = l.ed && l.ed.length ? `<div class="etiquetas" aria-label="Etiquetas do filtro">${l.ed.map(x => `<span class="chip">${esc(x)}</span>`).join('')}</div>` : '';
    let acoes = '', form = '';
    const dis = st.verComo && modo !== 'gestor' ? ' disabled data-balao="Visualização somente leitura" aria-description="Visualização somente leitura"' : '';
    const anot = anotacoesHTML(l, dis);
    if (geral) {
      // Minuta também na Geral (desde 15/12/2026, pedido do Alberto), para todo perfil que lê minutas (só leitura).
      if (window.PAINEL.botaoMinuta) acoes += window.PAINEL.botaoMinuta(l);
    } else if (eventual) {
      // Servidor eventual (desde 01/12/2026): conclui, desfaz e envia, como o servidor; anota pela coluna Anotação. Não devolve.
      acoes = l.concluido ? '<button class="btn" data-acao="desfazer">Desfazer</button>'
        : '<button class="btn feito" data-acao="concluir">Marcar como concluído</button><button class="btn" data-acao="enviar">Enviar para outra pessoa</button>';
    } else {
      if (l.concluido) {
        acoes = `<button class="btn" data-acao="desfazer"${dis}>Desfazer</button>`;
      } else {
        acoes = `<button class="btn feito" data-acao="concluir"${dis}>Marcar como concluído</button>`;
        if (podeEnviar(modo)) acoes += `<button class="btn" data-acao="enviar"${dis}>Enviar para outra pessoa</button>`;
        if (podeDevolver(l) && modo !== 'gestor') acoes += `<button class="btn" data-acao="devolver"${dis}>Devolver</button>`;
      }
      // Minuta feita por IA (residente; o gestor também vê em "ver como"). Só leitura: não depende do "ver como".
      if (window.PAINEL.botaoMinuta) acoes += window.PAINEL.botaoMinuta(l);
      if (st.devolvendo === l.chave) {
        const doDiretor = tipoAtivo() === 'diretor';
        const sugerido = doDiretor ? (l.via === 'envio' && l.de ? l.de : GESTOR_ID) : (l.resp || (l.s === R.SETOR_SEM_PAINEL ? '' : R.atribuir(l, l.s, st.config || {}).pessoa) || '');
        form = `<form class="devolver-form" data-form="devolver">
          <label class="small" for="dev-motivo">Motivo</label>
          <input type="text" id="dev-motivo" placeholder="Ex.: precisa de despacho, não sei elaborar o ofício" maxlength="300" value="${esc(st.devMotivo || '')}">
          <label class="small" for="dev-para">Para</label>
          <select id="dev-para">${opcoesPessoas(sugerido, 'Escolha quem recebe', null, { gestor: doDiretor })}</select>
          <button class="btn primario" type="submit">${doDiretor ? 'Devolver' : 'Devolver ao servidor'}</button>
          <button class="btn" type="button" data-acao="cancelar-devolucao">Cancelar</button>
        </form>`;
      }
    }
    return `<li class="linha t-${l.tipo}${l.concluido ? ' concluido' : ''}" data-chave="${esc(l.chave)}" data-dono="${esc(l.dono || '')}">
      <div class="faixa"></div>
      <div class="c-num">
        <button class="num" data-acao="copiar" data-n="${esc(l.n)}" data-balao="Copiar número" aria-description="Copiar número">${numeroHTML(l.n)}${letraMagHTML(magDoCargo(l.cg))}</button>
        ${selos.length ? `<div class="selos">${selos.join('')}</div>` : ''}
        ${criteriosH}
        ${cardJD(l)}
        ${window.PAINEL.etiquetaAnalise ? window.PAINEL.etiquetaAnalise(l) : ''}
        ${window.PAINEL.etiquetaRecomendacao ? window.PAINEL.etiquetaRecomendacao(l) : ''}
        ${nota}${resp}${etqHTML}
      </div>
      <div class="c-classe"><span class="rot-m">Classe</span>${esc(l.c || '—')}</div>
      <div class="c-tarefa"><span class="rot-m">Tarefa</span>${esc(l.t || '—')}</div>
      <div class="c-chegada"><span class="rot-m">Chegada</span>${l.ch ? `${dataBR(l.ch)}<span class="sub"> · <span class="mono">${d}</span> ${d === 1 ? 'dia' : 'dias'}</span>` : '—'}</div>
      <div class="c-anot"><span class="rot-m">Anotação</span>${anot}</div>
      <div class="acoes">${acoes}</div>
      ${form}
    </li>`;
  }

  const CABECALHO_LINHAS = `<li class="linha cab" aria-hidden="true"><div></div><div>Número do processo</div><div>Classe</div><div>Tarefa</div><div>Data de chegada</div><div>Anotação</div><div>Ações</div></li>`;

  // Seções da lista (Urgências, Devolvidos, Prioritárias, Fila). Concluídos, quando exibidos, ficam juntos no topo de cada seção.
  function htmlGrupos(modo, visiveis, f) {
    const geral = modo === 'geral' || modo === 'eventual';
    let h = '';
    const grupos = [
      ['urgente', 'Urgências', 'Por antiguidade na tarefa'],
      ['devolvido', 'Devolvidos', 'Processos devolvidos para você'],
      ['prioritaria', 'Tarefas prioritárias', 'Por antiguidade na tarefa'],
      ['normal', 'Fila por antiguidade', geral ? 'Por antiguidade na tarefa' : 'Do mais antigo para o mais recente na tarefa'],
    ];
    for (const [tipo, titulo, dica] of grupos) {
      let ls = visiveis.filter(l => l.tipo === tipo);
      ls = [...ls.filter(l => l.concluido), ...ls.filter(l => !l.concluido)];
      if (!ls.length) continue;
      const total = ls.length;
      if (tipo === 'normal' && ls.length > f.limite) ls = ls.slice(0, f.limite);
      h += `<section class="grupo g-${tipo}" id="grupo-${modo}-${tipo}" tabindex="-1"><div class="grupo-cab"><span class="ponto"></span><h2>${titulo}</h2><span class="contagem">${total}</span><p>${dica}</p><button type="button" class="btn discreto topo-link" data-acao="topo">↑ Voltar ao topo</button></div><ol class="linhas">${CABECALHO_LINHAS}${ls.map(l => linhaHTML(l, modo)).join('')}</ol>`;
      if (ls.length < total) h += `<button class="btn mais" data-acao="mais">Mostrar mais ${Math.min(LIMITE_NORMAL, total - ls.length)} de ${total - ls.length} restantes</button>`;
      h += '</section>';
    }
    return h;
  }

  // Filtro de etiqueta: fila do diretor usa as etiquetas dele ("ed"); as demais, as etiquetas para filtro de cada setor ("et").
  function etConfig(modo) {
    const alvo = modo === 'geral' ? st.vis.geral.pessoa : donoDe(modo);
    const dir = !!alvo && tipoDe(alvo) === 'diretor';
    const cfg = st.config || {};
    return { campo: dir ? 'ed' : 'et', lista: dir ? (cfg.etiquetasDiretor || []).map(x => x.e).filter(Boolean) : [...new Set(R.etiquetasFiltro(cfg).map(x => x.e).filter(Boolean))], especial: !!alvo && ehEspecial(alvo) };
  }

  // Filtros da tela da fila (f = st.vis[modo]). ign: filtro a ignorar ('tarefa', 'etiqueta' etc.), para contar cada opção
  // do filtro com os outros filtros aplicados. Usado na lista (renderLista) e na contagem do "Ver a fila como…" (contarVerComo).
  function filtroDaTela(f, modo, campoEt, verFiltrosIA) {
    const comDono = modo === 'geral' || modo === 'eventual';
    const busca = R.normTexto(f.busca);
    const buscaDig = R.soDigitos(f.busca);
    return (l, ign) => {
      if (l.concluido && !f.concl) return false;
      if (ign !== 'setor' && f.setor && l.s !== f.setor) return false;
      if (ign !== 'tarefa' && f.tarefa && l.t !== f.tarefa) return false;
      if (ign !== 'etiqueta' && f.etiqueta && !(l[campoEt] || []).includes(f.etiqueta)) return false;
      if (ign !== 'jd' && !casaJD(l, f.jd)) return false;
      if (ign !== 'mag' && !magPassa(f, magDoCargo(l.cg))) return false;
      if (verFiltrosIA && ign !== 'minuta' && f.soMinuta && !temMinuta(l)) return false;
      if (verFiltrosIA && ign !== 'analise' && f.soAnalise && !temAnalise(l)) return false;
      if (!busca) return true;
      if (buscaDig.length >= 4 && R.soDigitos(l.n).includes(buscaDig)) return true;
      return R.normTexto([l.n, l.c, l.t, l.cg, l.motivo, l.anot, comDono ? nomeDe(l.dono) : ''].join(' ')).includes(busca);
    };
  }

  // "Ver a fila como…" (15/12/2026, pedido do Alberto): quantos processos da fila da pessoa passam nos filtros da tela
  // (os da fila aberta no "ver como" ou os da Geral, sem o filtro de servidor). Pessoa com 0 continua na lista, com "(0)".
  function contarVerComo(id) {
    const f = st.verComo ? st.vis.fila : st.vis.geral;
    const casa = filtroDaTela(f, 'fila', tipoDe(id) === 'diretor' ? 'ed' : 'et', PERFIS_FILTRO_IA.includes(st.perfil));
    return linhasFila(id).filter(l => casa(l)).length;
  }

  function renderLista(modo) {
    const v = $('#v-' + modo);
    const f = st.vis[modo];
    const geral = modo === 'geral', eventual = modo === 'eventual';
    const verFiltrosIA = PERFIS_FILTRO_IA.includes(st.perfil) && !eventual;
    if (!st.config) {
      v.innerHTML = `<div class="vazio"><h2>O painel ainda não foi configurado</h2><p>${st.perfil === 'gestor' ? 'Abra Painel do Gestor → Configurações para cadastrar as pessoas e as regras de distribuição.' : 'Aguarde o gestor cadastrar as pessoas e as regras de distribuição.'}</p></div>`;
      return;
    }
    const todas = aplicarVisao(modo, geral ? linhasGeral(f.pessoa) : eventual ? linhasEventual() : linhasFila(pessoaAtiva()));
    const abertas = todas.filter(l => !l.concluido);
    // Cards de contagem: seguem os botões de magistrado (como seguem o filtro de servidor); os demais filtros não mudam os cards.
    const doMag = todas.filter(l => magPassa(f, magDoCargo(l.cg)));
    const abertasMag = doMag.filter(l => !l.concluido);
    const conta = t => abertasMag.filter(l => l.tipo === t).length;
    const novos = geral || eventual ? 0 : abertas.filter(l => l.novo).length;
    const { campo: campoEt, lista: listaEt, especial } = etConfig(modo);
    const etiquetas = listaEt.filter(x => todas.some(l => (l[campoEt] || []).includes(x)));
    if (f.etiqueta && !etiquetas.includes(f.etiqueta)) f.etiqueta = '';
    const casa = filtroDaTela(f, modo, campoEt, verFiltrosIA);
    const visiveis = todas.filter(l => casa(l));
    // Só com minuta / Só com análise da IA: contadas com os outros filtros; a caixa some sem processos (a marcada fica).
    const nMinuta = verFiltrosIA ? todas.filter(l => casa(l, 'minuta') && temMinuta(l)).length : 0;
    const nAnalise = verFiltrosIA ? todas.filter(l => casa(l, 'analise') && temAnalise(l)).length : 0;
    const caixaIA = (id, marcada, n, rot, balao) => verFiltrosIA && (n > 0 || marcada)
      ? `<label class="small" data-balao="${balao}" aria-description="${balao}"><input type="checkbox" id="${id}"${marcada ? ' checked' : ''}> ${rot} (${n})</label>` : '';
    // Filtro de setor (só na aba do servidor eventual): primeiro filtro, com a quantidade de cada setor.
    const paraSetor = eventual ? todas.filter(l => casa(l, 'setor')) : [];
    const opSetores = eventual ? SETORES.filter(([id]) => setoresEventual().includes(id))
      .map(([x, rot]) => ({ x, rot, n: paraSetor.filter(l => l.s === x).length })).filter(o => o.n > 0 || o.x === f.setor) : [];
    // Filtros de tarefa e de etiqueta: só opções com processos, com a quantidade, considerando os outros filtros; a opção escolhida fica mesmo sem processos.
    const paraTarefa = todas.filter(l => casa(l, 'tarefa')), paraEtiqueta = todas.filter(l => casa(l, 'etiqueta'));
    const opTarefas = [...new Set(todas.map(l => l.t).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
      .map(x => ({ x, n: paraTarefa.filter(l => l.t === x).length })).filter(o => o.n > 0 || o.x === f.tarefa);
    const opEtiquetas = etiquetas.map(x => ({ x, n: paraEtiqueta.filter(l => (l[campoEt] || []).includes(x)).length })).filter(o => o.n > 0 || o.x === f.etiqueta);
    // Filtro do JD: só aparece se há dados do JD e processos de Pagamentos na lista; mesma regra dos outros filtros (só opções com processos, com a quantidade).
    // Desde 15/12/2026 (pedido do Alberto), o menu fica na tela mesmo quando outro filtro zera todas as opções (ex.: "Só com análise da IA").
    const paraJD = todas.filter(l => casa(l, 'jd'));
    const temJD = !!(st.jd || st.pje1) && todas.some(ehPagamentos);
    const opJD = temJD
      ? OPCOES_JD.map(([x, rot]) => ({ x, rot, n: paraJD.filter(l => casaJD(l, x)).length })).filter(o => o.n > 0 || o.x === f.jd) : [];
    // Botões de magistrado: contados com os outros filtros aplicados, para o botão não sumir nem mudar ao ser desligado.
    const paraMag = todas.filter(l => casa(l, 'mag'));
    const faixaMag = faixaMagHTML(f, letra => paraMag.filter(l => magDoCargo(l.cg) === letra).length, '', 'rot-mag-' + modo);
    const nenhumMag = magOffDe(f).length >= MAGISTRADOS.length;
    const concluidos = doMag.length - abertasMag.length;
    const ultimaLista = st.filas.reduce((m, r) => Math.max(m, ms(r.importado_em) || 0), 0);
    // Planilha: as linhas que passam nos filtros da tela (inclusive busca e tarefa), na ordem das seções (htmlGrupos), sem o corte
    // do "Mostrar mais"; o topo lista só os filtros escolhidos.
    const ordemTela = nenhumMag ? [] : ['urgente', 'devolvido', 'prioritaria', 'normal'].flatMap(t => { const ls = visiveis.filter(l => l.tipo === t); return [...ls.filter(l => l.concluido), ...ls.filter(l => !l.concluido)]; });
    const nomeVisao = f.visao ? (visoesDe(pessoaDaVisao(modo)).find(x => idVisao(x) === f.visao) || {}).nome : '';
    const buscaTxt = String(f.busca || '').trim();
    planilhaFila = {
      modo, linhas: ordemTela,
      fonte: `Lista do PJe: ${ultimaLista ? dataHoraBR(ultimaLista) : 'ainda não enviada'}${st.jd && st.jd.em ? ` · JD: ${dataHoraBR(st.jd.em)}` : ''}${st.pje1 && st.pje1.em ? ` · PJE1: ${dataHoraBR(st.pje1.em)}` : ''}`,
      filtros: [textoMagistrados(f), buscaTxt && `Busca: “${buscaTxt}”`, geral && f.pessoa && 'Servidor(a): ' + nomeDe(f.pessoa), nomeVisao && 'Mostrar: ' + nomeVisao,
        eventual && f.setor && 'Setor: ' + (NOME_SETOR[f.setor] || f.setor), f.tarefa && 'Tarefa: ' + f.tarefa, f.etiqueta && 'Etiqueta: ' + f.etiqueta,
        f.jd && 'JD: ' + ((OPCOES_JD.find(o => o[0] === f.jd) || [])[1] || f.jd), f.concl && 'Com os concluídos', verFiltrosIA && f.soMinuta && 'Só com minuta', verFiltrosIA && f.soAnalise && 'Só com análise da IA'],
    };

    let h = '';
    if (novos) h += `<div class="aviso novo"><b>${novos} ${novos === 1 ? 'processo novo' : 'processos novos'}</b> em urgências ou tarefas prioritárias desde a sua última visita (${dataHoraBR(st.ultimaVisita)}).</div>`;
    if (modo === 'fila' && st.perfil === 'diretor' && !st.verComo) h += htmlUrgenciaDiretor();
    h += `<div class="contagens">
      <button type="button" class="tile urgente" data-acao="ir" data-tipo="urgente" data-balao="Ir para esta lista" aria-description="Ir para esta lista"><span>Urgentes</span><b>${conta('urgente')}</b></button>
      ${especial || eventual ? '' : `<button type="button" class="tile devolvido" data-acao="ir" data-tipo="devolvido" data-balao="Ir para esta lista" aria-description="Ir para esta lista"><span>Devolvidos</span><b>${conta('devolvido')}</b></button>
      <button type="button" class="tile prioritaria" data-acao="ir" data-tipo="prioritaria" data-balao="Ir para esta lista" aria-description="Ir para esta lista"><span>Prioritárias</span><b>${conta('prioritaria')}</b></button>`}
      <button type="button" class="tile" data-acao="ir" data-tipo="normal" data-balao="Ir para esta lista" aria-description="Ir para esta lista"><span>Na fila</span><b>${conta('normal')}</b></button>
      <div class="tile concluido"><span>Concluídos</span><b>${concluidos}</b></div>
    </div>
    <p class="atualizacao">Lista do PJe: ${ultimaLista ? dataHoraBR(ultimaLista) : 'ainda não enviada'}${st.jd && st.jd.em ? ` · JD: ${dataHoraBR(st.jd.em)}` : ''}${st.pje1 && st.pje1.em ? ` · PJE1: ${dataHoraBR(st.pje1.em)}` : ''} · Clique no número para copiar.${atalhosFila()}</p>
    ${faixaMag}
    <div class="filtros">
      <input type="search" id="busca" placeholder="Buscar por número, classe, tarefa ou anotação" value="${esc(f.busca)}" aria-label="Buscar">
      ${geral ? `<select id="filtro-pessoa" aria-label="Filtrar por servidor">${opcoesPessoas(f.pessoa, 'Todos os servidores', null, { diretor: true })}</select>` : ''}
      ${(() => { const vs = visoesDe(pessoaDaVisao(modo)); return vs.length ? `<select id="filtro-visao" aria-label="Mostrar"><option value="">Painel completo</option>${vs.map(v => `<option value="${esc(idVisao(v))}"${idVisao(v) === f.visao ? ' selected' : ''}>${esc(v.nome)}</option>`).join('')}</select>` : ''; })()}
      ${eventual ? `<select id="filtro-setor" aria-label="Filtrar por setor"><option value="">Todos os setores</option>${opSetores.map(o => `<option value="${o.x}"${o.x === f.setor ? ' selected' : ''}>${esc(o.rot)} (${o.n})</option>`).join('')}</select>` : ''}
      <select id="filtro-tarefa" aria-label="Filtrar por tarefa"><option value="">Todas as tarefas</option>${opTarefas.map(o => `<option value="${esc(o.x)}"${o.x === f.tarefa ? ' selected' : ''}>${esc(o.x)} (${o.n})</option>`).join('')}</select>
      ${etiquetas.length ? `<select id="filtro-etiqueta" aria-label="Filtrar por etiqueta"><option value="">Todas as etiquetas</option>${opEtiquetas.map(o => `<option value="${esc(o.x)}"${o.x === f.etiqueta ? ' selected' : ''}>${esc(o.x)} (${o.n})</option>`).join('')}</select>` : ''}
      ${temJD ? `<select id="filtro-jd" aria-label="Filtrar pela situação no JD"><option value="">Todos os processos</option>${opJD.map(o => `<option value="${o.x}"${o.x === f.jd ? ' selected' : ''}>${esc(o.rot)} (${o.n})</option>`).join('')}</select>` : ''}
      <label class="small"><input type="checkbox" id="mostrar-concluidos"${f.concl ? ' checked' : ''}> Mostrar concluídos</label>
      ${caixaIA('so-minuta', !!f.soMinuta, nMinuta, 'Só com minuta', 'Mostra só os processos que têm minuta gravada no painel')}
      ${caixaIA('so-analise', !!f.soAnalise, nAnalise, 'Só com análise da IA', 'Mostra só os processos que têm análise da IA')}
      <div class="direita"><button class="btn" type="button" data-acao="baixar"${ordemTela.length ? '' : ' disabled'} data-balao="${BALAO_PLANILHA('os processos')}" data-balao-dir="dir" aria-description="${BALAO_PLANILHA('os processos')}">Baixar planilha</button></div>
    </div>`;

    if (!todas.length) {
      h += `<div class="vazio"><h2>Nenhum processo ${geral ? 'no painel' : eventual ? 'dos seus setores' : 'na sua fila'}</h2><p>A fila é preenchida quando o gestor envia o relatório do PJe+R. Urgências e devoluções aparecem aqui assim que forem incluídas.</p></div>`;
      v.innerHTML = h; return;
    }
    h += htmlGrupos(modo, visiveis, f);
    if (!visiveis.length) h += nenhumMag ? `<div class="vazio"><p>Selecione ao menos um(a) magistrado(a).</p></div>` : `<div class="vazio"><h2>Nenhum processo com esse filtro</h2><p>Limpe a busca ou escolha outra tarefa.</p></div>`;
    const foco = document.activeElement && document.activeElement.id;
    const pos = foco === 'busca' ? document.activeElement.selectionStart : null;
    v.innerHTML = h;
    if (foco === 'busca') { const b = $('#busca'); b.focus(); if (pos != null) b.setSelectionRange(pos, pos); }
    if (['dev-motivo', 'nota-texto', 'du-numero', 'du-motivo'].includes(foco)) { const m = document.getElementById(foco); if (m) { m.focus(); m.setSelectionRange(m.value.length, m.value.length); } }
  }

  // ---------- diretor: incluir urgência para outra pessoa (mesmo formato do quadro do gestor) ----------
  function htmlUrgenciaDiretor() {
    const u = st.novaUrgDir, setor = u.setor || 'secretaria';
    const paraGestor = setor === GESTOR_ID;
    const doSetor = paraGestor ? [] : R.pessoasDoSetor(setor, st.config || {});
    const respOpc = doSetor.length
      ? `<option value="">Escolha</option>` + doSetor.map(id => `<option value="${esc(id)}"${id === u.responsavel ? ' selected' : ''}>${esc(nomeDe(id))}</option>`).join('')
      : `<option value="">Nenhuma pessoa atende este setor</option>`;
    const form = st.duAberta ? `<form class="campos" data-form="urgencia-diretor">
        <p class="small muted">A urgência vai para o topo da fila do responsável e fica lá até ele marcar como concluída.</p>
        <label class="campo"><span>Número do processo</span><input type="text" id="du-numero" class="mono" inputmode="numeric" placeholder="0000000-00.0000.0.00.0000" value="${esc(u.numero)}" required></label>
        <label class="campo"><span>Setor</span><select id="du-setor">${SETORES.map(([id, n]) => `<option value="${id}"${id === setor ? ' selected' : ''}>${n}</option>`).join('')}<option value="${GESTOR_ID}"${paraGestor ? ' selected' : ''}>${esc(rotuloGestor())}</option></select></label>
        ${paraGestor ? '' : `<label class="campo"><span>Responsável</span><select id="du-resp" required>${respOpc}</select></label>`}
        <label class="campo"><span>Motivo</span><input type="text" id="du-motivo" maxlength="300" placeholder="Ex.: pedido do juiz, assunto da sua área" value="${esc(u.motivo)}"></label>
        <div class="linha-botoes"><button class="btn primario" type="submit">Incluir urgência</button><button class="btn" type="button" data-acao="du-abrir">Fechar</button></div>
      </form>` : '';
    return `<section class="painel incluir-urg-dir"><div class="linha-botoes"><b>Incluir urgência para outra pessoa</b>${st.duAberta ? '' : '<button class="btn" type="button" data-acao="du-abrir">Incluir urgência</button>'}</div>${form}</section>`;
  }

  function sugerirDu() {
    const u = st.novaUrgDir;
    const doSetor = u.setor === GESTOR_ID ? [] : R.pessoasDoSetor(u.setor, st.config || {});
    if (!doSetor.includes(u.responsavel)) u.responsavel = doSetor.length === 1 ? doSetor[0] : '';
    if (R.soDigitos(u.numero).length >= 7 && doSetor.length) {
      const x = R.atribuir({ n: u.numero }, u.setor, st.config || {});
      if (x.pessoa && doSetor.includes(x.pessoa)) u.responsavel = x.pessoa;
    }
  }

  async function incluirUrgenciaDiretor() {
    const u = st.novaUrgDir, numero = R.soDigitos(u.numero), setor = u.setor || 'secretaria';
    const responsavel = setor === GESTOR_ID ? GESTOR_ID : u.responsavel;
    if (numero.length !== 20) { toast('O número do processo deve ter 20 dígitos (padrão CNJ).'); return; }
    if (!responsavel) { toast('Escolha o responsável.'); return; }
    if (setor !== GESTOR_ID && !R.pessoasDoSetor(setor, st.config || {}).includes(responsavel)) { toast('Esse responsável não atende o setor escolhido.'); return; }
    const { error } = await st.sb.from('urgencias').insert({
      numero, responsavel, origem: 'envio', remetente: st.pessoa, motivo: (u.motivo || '').trim() || null,
      item: Object.assign(await dadosForaDasFilas(numero), setor === GESTOR_ID ? {} : { s: setor }), criada_por: st.email,
    });
    if (error) { if (error.code === '23505') { toast('Esse processo já está como urgência aberta para essa pessoa.'); return; } throw error; }
    st.novaUrgDir = { numero: '', setor, responsavel: '', motivo: '' };
    toast('Urgência incluída para ' + nomeDe(responsavel) + '.');
    await carregar(); render();
  }

  // ---------- gestor: fila própria no topo da aba Gestão ----------
  function htmlGestorFila() {
    if (st.perfil !== 'gestor' || !st.config) return '';
    const f = st.vis.gestor;
    const todas = filaDe(GESTOR_ID);
    const abertas = todas.filter(l => !l.concluido);
    const nUrg = abertas.filter(l => l.tipo === 'urgente').length, nFila = abertas.length - nUrg;
    const etiqueta = st.config.etiquetaGestor == null ? R.ETIQUETA_GESTOR_PADRAO : st.config.etiquetaGestor;
    const novo = st.gOculta && nUrg > st.gBase;
    const cab = `<div class="gestor-cab"><h2>Fila do gestor</h2><span class="contagem">${nUrg} ${nUrg === 1 ? 'urgência' : 'urgências'} · ${nFila} na fila</span>${novo ? '<span class="selo urgente">Novo processo enviado</span>' : ''}<button class="btn" type="button" data-acao="gestor-ocultar">${st.gOculta ? 'Mostrar' : 'Ocultar'}</button></div>`;
    if (st.gOculta) return `<div class="gestor-fila oculta${nUrg ? ' alerta' : ''}" id="gestor-fila">${cab}</div>`;   // oculta com urgência: destacada
    const busca = R.normTexto(f.busca), buscaDig = R.soDigitos(f.busca);
    // casaBase: concluídos e busca; o magistrado entra por cima (e fica de fora ao contar cada botão).
    const casaBase = l => {
      if (l.concluido && !f.concl) return false;
      if (!busca) return true;
      if (buscaDig.length >= 4 && R.soDigitos(l.n).includes(buscaDig)) return true;
      return R.normTexto([l.n, l.c, l.t, l.cg, l.motivo, l.anot].join(' ')).includes(busca);
    };
    const visiveis = todas.filter(l => casaBase(l) && magPassa(f, magDoCargo(l.cg)));
    const baseMag = todas.filter(casaBase);
    const faixaMag = faixaMagHTML(f, letra => baseMag.filter(l => magDoCargo(l.cg) === letra).length, '', 'rot-mag-gestor');
    let h = `<div class="gestor-fila" id="gestor-fila">${cab}
      <p class="small muted">Processos com a etiqueta “${esc(etiqueta)}” e os que servidores, o diretor ou você enviaram para o gestor. Por antiguidade na tarefa.</p>
      ${faixaMag}
      <div class="filtros dentro"><input type="search" id="busca" placeholder="Buscar por número, classe, tarefa ou anotação" value="${esc(f.busca)}" aria-label="Buscar na fila do gestor">
      <label class="small"><input type="checkbox" id="mostrar-concluidos"${f.concl ? ' checked' : ''}> Mostrar concluídos</label></div>`;
    h += todas.length ? htmlGrupos('gestor', visiveis, f) : '<div class="vazio"><p>Nenhum processo na fila do gestor.</p></div>';
    if (todas.length && !visiveis.length) h += `<div class="vazio"><p>${magOffDe(f).length >= MAGISTRADOS.length ? 'Selecione ao menos um(a) magistrado(a).' : 'Nenhum processo com esse filtro.'}</p></div>`;
    return h + '</div>';
  }

  // ---------- gravações da fila ----------
  // Guarda junto os dados do processo: assim o concluído continua aparecendo (em "Mostrar concluídos") mesmo que saia da lista nova.
  const fotoDe = l => { const o = {}; for (const k of ['n', 'c', 't', 'cg', 'ch', 's', 'tipo', 'ed', 'eu', 'ep']) if (l[k] != null) o[k] = l[k]; return o; };
  // env: conclusão de quem devolveu o processo a outra pessoa (diretor); não volta pelo prazo (marcaVencida em regras.js).
  // O envio para outra pessoa não usa: quem envia também tem de movimentar no PJe (decisão do Alberto, 01/11/2026).
  async function gravarMarca(pessoa, chave, dev, agora, linha, env) {
    const item = linha ? fotoDe(linha) : null;
    if (item && env) item.env = true;
    const reg = { pessoa, chave, em: iso(agora), devolvido: !!dev, desfeito: false };
    if (item) reg.item = item;
    const { error } = await st.sb.from('marcas').upsert(reg, { onConflict: 'pessoa,chave' });
    if (error) throw error;
    // O banco carimba quem concluiu (gatilho em marcas); aqui só se espelha, para o selo "por <nome>" aparecer na hora.
    (st.marcas[pessoa] = st.marcas[pessoa] || {})[chave] = { em: agora, dev: !!dev, item: item || ((st.marcas[pessoa] || {})[chave] || {}).item || null, desfeito: false, por: pessoa !== st.pessoa ? st.pessoa : null };
    st.ver++;
  }

  // Desfazer: o processo volta para a fila, mas a marca fica (desfeita) para mostrar "Concluído antes em ..." até concluir de novo.
  async function desfazerMarca(pessoa, chave) {
    const { error } = await st.sb.from('marcas').update({ desfeito: true }).eq('pessoa', pessoa).eq('chave', chave);
    if (error) throw error;
    const m = (st.marcas[pessoa] || {})[chave]; if (m) m.desfeito = true;
    st.ver++;
  }

  // Conclui na fila do dono da linha (quem está logado, ou o servidor responsável quando o eventual conclui):
  // marca da lista (número + chegada) ou fecha a urgência/devolução.
  async function concluirLinha(l, env) {
    const agora = Date.now(), p = l.dono || st.pessoa;
    if (l.origem === 'lista') { await gravarMarca(p, l.chave, false, agora, l, env); return; }
    const urg = l.origem === 'urgencia';
    const campos = urg ? { concluida_em: iso(agora), concluida_por: st.pessoa } : { concluida_em: iso(agora) };
    const { error } = await st.sb.from(urg ? 'urgencias' : 'devolucoes').update(campos).eq('id', l.id);
    if (error) throw error;
    const lista = urg ? st.urgencias : st.devolucoes;
    const r = lista.find(x => x.id === l.id); if (r) { r.concluidaEm = agora; if (urg) r.concluidaPor = st.pessoa; }
    // evita que o mesmo processo volte como item comum da lista (mesmo número e mesma chegada)
    if (l.ch != null) await gravarMarca(p, R.chaveItem({ n: l.n, ch: l.ch }), false, agora, l, env);
    st.ver++;
  }

  // Desfaz a conclusão: apaga a marca da lista ou reabre a urgência/devolução.
  async function desfazerLinha(l) {
    const p = l.dono || st.pessoa;
    if (l.origem !== 'lista') {
      const urg = l.origem === 'urgencia';
      const campos = urg ? { concluida_em: null, concluida_por: null } : { concluida_em: null };
      const { error } = await st.sb.from(urg ? 'urgencias' : 'devolucoes').update(campos).eq('id', l.id);
      if (error) throw error;
      const r = (urg ? st.urgencias : st.devolucoes).find(x => x.id === l.id); if (r) { r.concluidaEm = null; if (urg) r.concluidaPor = null; }
      if (l.ch != null) await desfazerMarca(p, R.chaveItem({ n: l.n, ch: l.ch }));
    } else await desfazerMarca(p, l.chave);
    st.ver++;
  }

  // Autor, nome e datas vêm do banco (gatilho anotacoes_carimbar); a tela só espelha o que ele devolve.
  const listaAnot = (pessoa, num) => { const p = st.anotacoes[pessoa] = st.anotacoes[pessoa] || {}; return p[num] = p[num] || []; };

  async function inserirAnotacao(pessoa, numero, texto, reabre = true) {
    const num = R.soDigitos(numero);
    const { data, error } = await st.sb.from('anotacoes').insert({ pessoa, numero: num, texto, reabre }).select(COL_ANOT).single();
    if (error) throw error;
    listaAnot(pessoa, num).push(anotDe(data));
    st.ver++;
  }

  async function editarAnotacao(pessoa, numero, id, texto) {
    const num = R.soDigitos(numero);
    const { data, error } = await st.sb.from('anotacoes').update({ texto }).eq('id', id).select(COL_ANOT).single();
    if (error) throw error;
    const lista = listaAnot(pessoa, num), i = lista.findIndex(a => a.id === id);
    if (i >= 0) lista[i] = anotDe(data);
    st.ver++;
  }

  // Devolve false se nada foi apagado (sem permissão, ou outra pessoa já apagou).
  async function apagarAnotacao(pessoa, numero, id) {
    const num = R.soDigitos(numero);
    const { data, error } = await st.sb.from('anotacoes').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data || !data.length) return false;
    const lista = listaAnot(pessoa, num), i = lista.findIndex(a => a.id === id);
    if (i >= 0) lista.splice(i, 1);
    st.ver++;
    return true;
  }

  // "Não priorizar": anotações de terceiros já feitas deixam de subir e de segurar o processo no painel de quem clicou.
  async function dispensarAnotacoes(numero) {
    const num = R.soDigitos(numero);
    const { data, error } = await st.sb.from('anotacoes_dispensa').upsert({ pessoa: st.pessoa, numero: num }, { onConflict: 'pessoa,numero' }).select('em').single();
    if (error) throw error;
    (st.dispensas[st.pessoa] = st.dispensas[st.pessoa] || {})[num] = ms(data.em);
    st.ver++;
  }

  async function voltarAPriorizar(numero) {
    const num = R.soDigitos(numero);
    const { error } = await st.sb.from('anotacoes_dispensa').delete().eq('pessoa', st.pessoa).eq('numero', num);
    if (error) throw error;
    if (st.dispensas[st.pessoa]) delete st.dispensas[st.pessoa][num];
    st.ver++;
  }

  // Processo que só continua na fila por causa de anotações de terceiros: ao dispensá-las, ele some.
  const somemAoDispensar = l => l.foraDaLista && !(l.anotacoes || []).some(a => a.autorPessoa === st.pessoa);

  // Para a importação (gestao.js): o que segura cada processo do painel e as conclusões que continuam valendo.
  function anotadosDe(p, itensAtuais) {
    const anotP = st.anotacoes[p] || {}, dispP = st.dispensas[p] || {}, notas = {};
    for (const num of Object.keys(anotP)) if (R.estadoAnotacoes(p, anotP[num], dispP[num]).segura && !R.concluidoAposAnotacao(st.marcas[p], num, anotP[num])) notas[num] = { texto: 'anotado' };
    return { notas, marcas: R.marcasVigentes(p, st.marcas[p], itensAtuais, anotP, dispP) };
  }

  // Marcas de todas as pessoas, já sem as reabertas por anotação (Processos Parados).
  function marcasVigentesTodas() {
    const out = {};
    for (const p of Object.keys(st.marcas)) out[p] = R.marcasVigentes(p, st.marcas[p], st.filas.filter(r => r.pessoa === p).flatMap(r => r.itens || []), st.anotacoes[p], st.dispensas[p]);
    return out;
  }

  const itemDe = l => { const item = {}; for (const k of ['n', 'c', 't', 'cg', 'ch', 's', 'sg', 'u', 'p', 'et', 'resp']) if (l[k] != null) item[k] = l[k]; return item; };
  const acharLinha = (chave, pessoa) => filaDe(pessoa || pessoaAtiva()).find(l => l.chave === chave);

  async function enviarProcesso(l, para, motivo) {
    const agora = Date.now();
    const { error } = await st.sb.from('urgencias').insert({
      numero: R.soDigitos(l.n), responsavel: para, origem: 'envio', remetente: st.pessoa,
      motivo: motivo || null, item: itemDe(l), criada_por: st.email,
    });
    const jaTinha = !!error && error.code === '23505';   // reenvio: a urgência já está na fila dele, segue com o resto
    if (error && !jaTinha) throw error;
    try {
      await concluirLinha(l);   // quem enviou também precisa movimentar no PJe: a conclusão vence pelo prazo, como as outras
      // O registro fica no painel do processo (o do dono da linha: a própria fila ou a do colega/servidor de quem veio a linha).
      await inserirAnotacao(l.dono || st.pessoa, l.n, `Enviado para ${nomeDe(para)} em ${dataHoraBR(agora)}${motivo ? ' — ' + motivo : ''}`, false);
    } catch (e) {
      console.error(e);
      toast('O processo foi enviado, mas não consegui concluir na sua fila. Marque como concluído.');
      return false;
    }
    toast(jaTinha ? `Esse processo já estava como urgência para ${nomeDe(para)}.` : 'Enviado para ' + nomeDe(para) + '.');
    return true;
  }

  async function devolverProcesso(l, para, motivo) {
    const agora = Date.now();
    if (tipoAtivo() === 'diretor') {
      // O diretor devolve a urgência que recebeu: ao servidor (devolvido) ou ao gestor (urgência na fila do gestor).
      if (para === GESTOR_ID) {
        const { error } = await st.sb.from('urgencias').insert({ numero: R.soDigitos(l.n), responsavel: para, origem: 'envio', remetente: st.pessoa, motivo: motivo || null, item: itemDe(l), criada_por: st.email });
        if (error && error.code !== '23505') throw error;
      } else {
        const { error } = await st.sb.from('devolucoes').insert({ item: itemDe(l), de: st.pessoa, para, motivo: motivo || null });
        if (error) throw error;
      }
      await concluirLinha(l, true);
      await inserirAnotacao(l.dono || st.pessoa, l.n, `Devolvido para ${nomeDe(para)} em ${dataHoraBR(agora)}${motivo ? ' — ' + motivo : ''}`, false);
      return;
    }
    const { error } = await st.sb.from('devolucoes').insert({ item: itemDe(l), de: st.pessoa, para, motivo: motivo || null });
    if (error) throw error;
    await gravarMarca(st.pessoa, l.chave, true, agora, l);
  }

  // ---------- janela de envio ----------
  function renderModal() {
    const m = $('#modal'), s = st.modal;
    if (!s) { m.innerHTML = ''; return; }
    const l = acharLinha(s.chave, s.pessoa);
    if (!l) { st.modal = null; m.innerHTML = ''; return; }
    const antes = document.activeElement && document.activeElement.id;
    m.innerHTML = `<div class="modal-fundo" data-acao="fechar-modal-fundo"><form class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-titulo" data-form="enviar">
      <h2 id="modal-titulo">Enviar para outra pessoa</h2>
      <div class="corpo">
        <p>O processo <b class="mono">${esc(l.n)}</b> sairá da sua fila, como concluído, e entrará como <b>urgência</b> na fila da pessoa escolhida. Na sua anotação ficará registrado para quem foi enviado, com a data e a hora do envio. Se o processo veio errado para você, escolha <b>Gestor</b> e explique o que está errado.</p>
        <label class="campo"><span>Enviar para</span><select id="env-para" required>${opcoesPessoas(s.para, 'Escolha a pessoa', [st.pessoa, s.pessoa], { diretor: true, gestor: true })}</select></label>
        <label class="campo"><span>Motivo (opcional)</span><input type="text" id="env-motivo" maxlength="300" placeholder="Ex.: assunto da sua área, pedido do juiz; para o gestor, explique o que está errado" value="${esc(s.motivo)}"></label>
        <div class="linha-botoes"><button class="btn primario" type="submit" ${s.enviando ? 'disabled' : ''}>${s.enviando ? 'Enviando…' : 'Confirmar envio'}</button><button class="btn" type="button" data-acao="fechar-modal">Cancelar</button></div>
      </div></form></div>`;
    const alvo = antes && document.getElementById(antes);
    (alvo || $('#env-para')).focus();
  }

  // Ao trocar a pessoa do "Ver a fila como…" (ou sair), os botões Titular/Substituta voltam ao padrão de quem passa a ser vista.
  const zerarMagVis = () => { for (const k of ['fila', 'geral', 'eventual']) if (st.vis[k]) st.vis[k].magOff = null; };

  function sairVerComo() {
    st.verComo = ''; st.anotando = null; st.confirmaNota = null; st.devolvendo = null; st.modal = null; zerarMagVis();
    if (!abasDisponiveis().includes(st.aba)) st.aba = abasDisponiveis()[0];
    render();
  }

  // ---------- eventos ----------
  async function aoClicarFila(ev, modoEv) {
    const alvo = ev.target.closest('[data-acao]');
    if (!alvo) return;
    const acao = alvo.dataset.acao;
    if (acao === 'sair-ver-como') { sairVerComo(); return; }
    if (acao === 'topo') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (acao === 'ir') {
      const sec = document.getElementById('grupo-' + (modoEv || st.aba) + '-' + alvo.dataset.tipo);
      if (sec) { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); sec.focus({ preventScroll: true }); }
      else toast('Nenhum processo nessa lista.');
      return;
    }
    const modo = modoEv || st.aba;
    if (acao === 'mag' || acao === 'mag-padrao') {
      // botões Titular e Substituta: só mudam a tela (valem também em "Ver a fila como…")
      const fm = st.vis[modo], v = alvo.dataset.v;
      if (acao === 'mag') alternarMag(fm, v); else fm.magOff = magPadrao(fm);
      fm.limite = LIMITE_NORMAL; render();
      const b = v && document.querySelector((modo === 'gestor' ? '#gestor-fila' : '#v-' + modo) + ` [data-acao="mag"][data-v="${v}"]`); if (b) b.focus();
      return;
    }
    if (st.verComo && modo !== 'gestor' && ['concluir', 'desfazer', 'devolver', 'enviar', 'anotar', 'editar-nota', 'apagar-nota', 'apagar-sim', 'nao-priorizar', 'nao-priorizar-sim', 'voltar-priorizar', 'du-abrir'].includes(acao)) { toast('Visualização somente leitura.'); return; }
    const f = st.vis[modo];
    const li = alvo.closest('.linha');
    const chave = li && li.dataset.chave;
    // Cada linha guarda o seu dono: o servidor responsável (Geral e Eventual), a fila do setor compartilhado ou a própria fila.
    const linha = chave ? acharLinha(chave, (li && li.dataset.dono) || donoDe(modo)) : null;
    try {
      if (acao === 'du-abrir') {
        st.duAberta = !st.duAberta; render();
        if (st.duAberta) { const n = $('#du-numero'); if (n) n.focus(); }
      } else if (acao === 'gestor-ocultar') {
        st.gOculta = !st.gOculta;
        if (st.gOculta) st.gBase = filaDe(GESTOR_ID).filter(l => l.tipo === 'urgente' && !l.concluido).length;
        guardar('fila.gOculta.' + st.email, JSON.stringify({ oculta: st.gOculta, base: st.gBase }));
        render();
      } else if (acao === 'copiar') {
        const n = alvo.dataset.n;
        try { await navigator.clipboard.writeText(n); toast('Número copiado: ' + n); }
        catch (e) { const r = document.createRange(); r.selectNodeContents(alvo); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast('Número selecionado. Use Ctrl+C para copiar.'); }
      } else if (acao === 'concluir' && linha) {
        await concluirLinha(linha); toast('Marcado como concluído.'); render();
      } else if (acao === 'desfazer' && linha) {
        await desfazerLinha(linha); toast('Conclusão desfeita.'); render();
      } else if (acao === 'devolver' && linha) {
        st.devolvendo = linha.chave; st.devMotivo = ''; st.anotando = null; render();
        const m = $('#dev-motivo'); if (m) m.focus();
      } else if (acao === 'enviar' && linha) {
        st.modal = { chave: linha.chave, pessoa: linha.dono || donoDe(modo), para: '', motivo: '', enviando: false }; st.anotando = null; st.confirmaNota = null; st.devolvendo = null; render();
      } else if (acao === 'anotar' && linha) {
        st.anotando = { chave: linha.chave, dono: linha.dono, id: null }; st.notaRascunho = ''; st.confirmaNota = null; st.devolvendo = null; render();
        const t = $('#nota-texto'); if (t) t.focus();
      } else if (acao === 'editar-nota' && linha) {
        const a = (linha.anotacoes || []).find(x => x.id === Number(alvo.dataset.id)); if (!a) return;
        st.anotando = { chave: linha.chave, dono: linha.dono, id: a.id }; st.notaRascunho = a.texto; st.confirmaNota = null; st.devolvendo = null; render();
        const t = $('#nota-texto'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
      } else if (acao === 'cancelar-nota') {
        st.anotando = null; render();
      } else if (acao === 'apagar-nota') {
        st.confirmaNota = { tipo: 'apagar', id: Number(alvo.dataset.id) }; st.anotando = null; render();
      } else if (acao === 'confirma-nao') {
        st.confirmaNota = null; render();
      } else if (acao === 'apagar-sim' && linha) {
        const apagou = await apagarAnotacao(linha.dono, linha.n, Number(alvo.dataset.id));
        st.confirmaNota = null;
        if (apagou) toast('Anotação apagada.'); else { toast('Não foi possível apagar: a anotação já não existe ou você não tem permissão.'); await carregar(); }
        render();
      } else if (acao === 'nao-priorizar' && linha) {
        if (somemAoDispensar(linha)) { st.confirmaNota = { tipo: 'dispensar', chave: linha.chave, dono: linha.dono }; st.anotando = null; render(); }
        else { await dispensarAnotacoes(linha.n); toast('O processo voltou à posição por antiguidade.'); render(); }
      } else if (acao === 'nao-priorizar-sim' && linha) {
        await dispensarAnotacoes(linha.n); st.confirmaNota = null; toast('O processo saiu da fila. As anotações ficam guardadas.'); render();
      } else if (acao === 'voltar-priorizar' && linha) {
        await voltarAPriorizar(linha.n); toast('O processo voltou a ser priorizado.'); render();
      } else if (acao === 'cancelar-devolucao') {
        st.devolvendo = null; render();
      } else if (acao === 'mais') {
        f.limite += LIMITE_NORMAL; render();
      } else if (acao === 'baixar') {
        const pf = planilhaFila;
        if (!pf || pf.modo !== modo) return;
        const porDono = modo === 'geral' || modo === 'eventual';
        const { colunas, linhas } = R.paraPlanilha(pf.linhas, nomes(), porDono);
        const quem = porDono ? (modo === 'geral' ? 'Geral' : 'Eventual') : nomeDe(pessoaAtiva());
        baixarPlanilha({ arquivo: `fila-${quem}`, titulo: `Fila de Trabalho · ${quem}`, fonte: pf.fonte, filtros: pf.filtros,
          total: `${pf.linhas.length.toLocaleString('pt-BR')} ${pf.linhas.length === 1 ? 'processo' : 'processos'}`, colunas, linhas, aba: 'Fila' });
      }
    } catch (e) { falha(e); }
  }

  async function aoEnviarFormFila(ev, modo) {
    ev.preventDefault();
    if (st.verComo && modo !== 'gestor') return;
    if (ev.target.dataset.form === 'urgencia-diretor') { await incluirUrgenciaDiretor(); return; }
    const tipo = ev.target.dataset.form;
    try {
      if (tipo === 'anotar') {
        const ed = st.anotando; if (!ed) return;
        const linha = acharLinha(ed.chave, ed.dono); if (!linha) return;
        const texto = $('#nota-texto').value.trim();
        if (!texto) { toast('Escreva o texto da anotação.'); return; }
        if (ed.id != null) await editarAnotacao(ed.dono, linha.n, ed.id, texto); else await inserirAnotacao(ed.dono, linha.n, texto);
        st.anotando = null; st.notaRascunho = ''; toast('Anotação salva.'); render();
      } else if (tipo === 'devolver') {
        const linha = acharLinha(st.devolvendo, donoDe(modo)); if (!linha) return;
        const para = $('#dev-para').value, motivo = $('#dev-motivo').value.trim();
        if (!para) { toast('Escolha o servidor que vai receber o processo.'); return; }
        await devolverProcesso(linha, para, motivo);
        st.devolvendo = null; toast('Devolvido para ' + nomeDe(para) + '.'); render();
        atualizar();
      }
    } catch (e) { falha(e); }
  }

  async function aoEnviarModal(ev) {
    ev.preventDefault();
    const s = st.modal; if (!s || s.enviando) return;
    if (st.verComo && s.pessoa !== st.pessoa) return;
    const l = acharLinha(s.chave, s.pessoa); if (!l) { st.modal = null; render(); return; }
    const para = $('#env-para').value, motivo = $('#env-motivo').value.trim();
    if (!para) { toast('Escolha a pessoa que vai receber o processo.'); return; }
    s.para = para; s.motivo = motivo; s.enviando = true; renderModal();
    try {
      await enviarProcesso(l, para, motivo);
      st.modal = null; render();
    } catch (e) { s.enviando = false; renderModal(); falha(e); }
  }

  function ligarEventos() {
    $('#btn-sair').addEventListener('click', pedirConfirmacaoSair);
    // Menu de áreas (logo): abre e fecha com clique, Esc ou clique fora; setas movem o foco entre as opções.
    $('#btn-areas').addEventListener('click', () => {
      st.menuAreas = !st.menuAreas; renderMenuAreas(st.estado === 'ok');
      if (st.menuAreas) { const c = $('#menu-areas [aria-checked="true"]') || $('#menu-areas .item-area'); if (c) c.focus(); }
    });
    $('#menu-areas').addEventListener('click', e => {
      const b = e.target.closest('[data-area]'); if (b) { irParaArea(b.dataset.area); $('#btn-areas').focus(); }
    });
    $('#menu-areas').addEventListener('keydown', e => {
      const areas = [...document.querySelectorAll('#menu-areas .item-area')];
      const seg = [...document.querySelectorAll('#menu-areas .seg-tema button')];
      const ativo = document.activeElement;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        // ↑/↓ percorrem as áreas e, por último, o botão de aparência marcado
        const vertical = [...areas, seg.find(b => b.getAttribute('aria-checked') === 'true') || seg[0]];
        let i = vertical.indexOf(ativo); if (i < 0 && seg.includes(ativo)) i = vertical.length - 1;
        e.preventDefault(); vertical[(i + (e.key === 'ArrowDown' ? 1 : -1) + vertical.length) % vertical.length].focus();
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && seg.includes(ativo)) {
        e.preventDefault(); seg[(seg.indexOf(ativo) + (e.key === 'ArrowRight' ? 1 : -1) + seg.length) % seg.length].focus();
      }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && st.menuAreas) { st.menuAreas = false; renderMenuAreas(st.estado === 'ok'); $('#btn-areas').focus(); }
    });
    document.addEventListener('click', e => {
      if (st.menuAreas && !e.target.closest('.marca')) { st.menuAreas = false; renderMenuAreas(st.estado === 'ok'); }
    });
    $('#avisos').addEventListener('click', e => {
      if (e.target.closest('[data-acao="sair-ver-como"]')) sairVerComo();
    });
    $('#sel-vara').addEventListener('change', e => { trocarVara(e.target.value); });
    $('#ver-como').addEventListener('change', e => {
      st.anotando = null; st.confirmaNota = null; st.devolvendo = null; st.modal = null;
      if (e.target.value) { st.verComo = e.target.value; st.aba = 'fila'; zerarMagVis(); render(); } else sairVerComo();
    });
    $('#abas').addEventListener('click', e => {
      const ir = e.target.closest('[data-ir-area]'); if (ir) { irParaArea(ir.dataset.irArea); return; }
      if (e.target.closest('[data-ressalva="inspecao"]')) { if (window.PAINEL.abrirRessalvaInspecao) window.PAINEL.abrirRessalvaInspecao(); return; }
      const b = e.target.closest('.aba'); if (!b) return;
      if (st.area === 'gestor') { st.abaGestor = b.dataset.aba; guardar('fila.abaGestor.' + st.email, st.abaGestor); window.scrollTo({ top: 0 }); render(); return; }
      if (st.area === 'metas') { st.abaMetas = b.dataset.aba; render(); return; }
      if (st.area === 'produtividade') { st.abaProd = b.dataset.aba; render(); return; }
      if (st.area === 'emails') { st.abaEmails = b.dataset.aba; render(); return; }
      if (st.area === 'inspecao') { st.abaInspecao = b.dataset.aba; window.scrollTo({ top: 0 }); render(); return; }
      st.aba = b.dataset.aba; guardar('fila.aba.' + st.email, st.aba);
      st.anotando = null; st.confirmaNota = null; st.devolvendo = null; render();
    });
    $('#v-estado').addEventListener('click', e => {
      const a = e.target.closest('[data-acao]'); if (!a) return;
      if (a.dataset.acao === 'entrar') entrar();
      else if (a.dataset.acao === 'sair') sair();
      else if (a.dataset.acao === 'tentar') iniciarSessao();
    });
    // Cartão com o nome: para o gestor fora do Painel do Gestor, volta a ele (fica desativado nos outros casos).
    $('#quem').addEventListener('click', () => { if (st.perfil === 'gestor') irParaArea('gestor'); });
    // Painel do Gestor: os "Abrir" do quadro de Urgências levam à área E-mails (e à aba certa).
    $('#v-gestao').addEventListener('click', e => {
      const b = e.target.closest('[data-ir-area]'); if (!b) return;
      if (b.dataset.irAba && b.dataset.irArea === 'emails') st.abaEmails = b.dataset.irAba;
      irParaArea(b.dataset.irArea);
    });
    for (const [modo, raiz, dentro] of [['fila', '#v-fila', null], ['geral', '#v-geral', null], ['eventual', '#v-eventual', null], ['gestor', '#v-gestao', '#gestor-fila']]) {
      const v = $(raiz);
      const meu = e => !dentro || !!e.target.closest(dentro);
      v.addEventListener('click', e => { if (meu(e)) aoClicarFila(e, modo); });
      v.addEventListener('submit', e => { if (meu(e)) aoEnviarFormFila(e, modo); });
      let t = null;
      v.addEventListener('input', e => {
        if (!meu(e) && !(modo === 'fila')) return;
        if (e.target.id === 'dev-motivo') st.devMotivo = e.target.value;
        if (e.target.id === 'nota-texto') st.notaRascunho = e.target.value;
        if (e.target.id === 'du-numero') { st.novaUrgDir.numero = e.target.value; sugerirDu(); const r = $('#du-resp'); if (r) r.value = st.novaUrgDir.responsavel || ''; }
        if (e.target.id === 'du-motivo') st.novaUrgDir.motivo = e.target.value;
        if (e.target.id === 'busca' && meu(e)) { clearTimeout(t); t = setTimeout(() => { const f = st.vis[modo]; f.busca = e.target.value; f.limite = LIMITE_NORMAL; render(); }, 180); }
      });
      v.addEventListener('change', e => {
        if (modo === 'fila') {
          if (e.target.id === 'du-setor') { st.novaUrgDir.setor = e.target.value; st.novaUrgDir.responsavel = ''; sugerirDu(); render(); return; }
          if (e.target.id === 'du-resp') { st.novaUrgDir.responsavel = e.target.value; return; }
        }
        if (!meu(e)) return;
        const f = st.vis[modo];
        if (e.target.id === 'filtro-setor') { f.setor = e.target.value; f.tarefa = ''; f.etiqueta = ''; f.jd = ''; f.limite = LIMITE_NORMAL; render(); }
        if (e.target.id === 'filtro-tarefa') { f.tarefa = e.target.value; render(); }
        if (e.target.id === 'filtro-etiqueta') { f.etiqueta = e.target.value; f.limite = LIMITE_NORMAL; render(); }
        if (e.target.id === 'filtro-jd') { f.jd = e.target.value; f.limite = LIMITE_NORMAL; render(); }
        if (e.target.id === 'filtro-visao') { f.visao = e.target.value; f.tarefa = ''; f.etiqueta = ''; f.jd = ''; f.limite = LIMITE_NORMAL; render(); }
        if (e.target.id === 'filtro-pessoa') { f.pessoa = e.target.value; f.visao = ''; f.tarefa = ''; f.etiqueta = ''; f.jd = ''; f.limite = LIMITE_NORMAL; render(); }
        if (e.target.id === 'mostrar-concluidos') { f.concl = e.target.checked; render(); }
        if (e.target.id === 'so-minuta') { f.soMinuta = e.target.checked; f.limite = LIMITE_NORMAL; render(); }
        if (e.target.id === 'so-analise') { f.soAnalise = e.target.checked; f.limite = LIMITE_NORMAL; render(); }
      });
    }
    const modal = $('#modal');
    modal.addEventListener('submit', aoEnviarModal);
    modal.addEventListener('click', e => {
      const a = e.target.closest('[data-acao]'); if (!a) return;
      if (a.dataset.acao === 'fechar-modal' || (a.dataset.acao === 'fechar-modal-fundo' && e.target === a)) { st.modal = null; render(); }
    });
    modal.addEventListener('input', e => { if (st.modal) { if (e.target.id === 'env-motivo') st.modal.motivo = e.target.value; if (e.target.id === 'env-para') st.modal.para = e.target.value; } });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && st.modal && !st.modal.enviando) { st.modal = null; render(); } });
    // A atualização automática (tempo real, conferência do placar e volta à aba) fica em atualizacao.js.
  }

  // ---------- início ----------
  async function iniciarSessao() {
    st.estado = 'carregando'; render();
    try {
      const { data, error } = await st.sb.auth.getSession();
      if (error) throw error;
      if (location.search.includes('code=') || location.hash.includes('access_token')) history.replaceState(null, '', location.pathname);
      if (!data.session) { st.estado = 'login'; render(); return; }
      await aposLogin(data.session);
    } catch (e) {
      console.error(e); st.estado = 'erro'; st.erro = 'Não foi possível conectar. Verifique a internet e tente de novo.'; render();
    }
  }

  function iniciar() {
    ligarEventos();
    if (!window.supabase || !CFG) { st.estado = 'erro'; st.erro = 'Não foi possível carregar os componentes da página.'; render(); return; }
    st.sb = window.supabase.createClient(CFG.url, CFG.chave, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } });
    st.sb.auth.onAuthStateChange((evento) => {
      if (evento === 'SIGNED_OUT' && st.estado === 'ok') setTimeout(() => { reiniciarEstado(); st.estado = 'login'; render(); }, 0);
    });
    Object.assign(window.PAINEL, { tem2V, eh11, nomeVara, trocarVara, areaInicial, render, abrirAvisosEntrada, dadosForaDasFilas, COM_FILA, irParaArea, areasPermitidas, toast, esc, ms, iso, dataBR, dataHoraBR, falha, todas, carregar, carregarParte, lerVersoes, ocupado, carregarPJE1, atualizar, baixarPlanilha, textoMagistrados, nomeMag, BALAO_PLANILHA, pessoas, nomes, nomeDe, tipoDe, opcoesPessoas, opcoesTipo, filaDe, linhasFila, ehMinha, colegas, guardar, ler, htmlGestorFila, ehEspecial, PERFIS_METAS, PERFIS_PRODUTIVIDADE, podeVerProd, PERFIS_EMAILS, PERFIS_PARADOS, PERFIS_INSPECAO, prazosRetorno, anotadosDe, marcasVigentesTodas, numeroHTML, MAGISTRADOS, magDoCargo, magPadrao, magOffDe, noPadraoMag, magPassa, alternarMag, letraMagHTML, faixaMagHTML });
    iniciarSessao();
  }
  iniciar();
})();
