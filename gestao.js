/* Fila de Trabalho da Vara — Parte 2: área "Painel do Gestor" (antiga aba Gestão), com as subseções Início, Extração de dados e
   Configurações (somente o gestor; o banco também confere isso por RLS). */
(function () {
  'use strict';
  const P = window.PAINEL;
  if (!P || !P.render) return;
  const { st, R, SETORES, NOME_SETOR, TIPOS, ROTULO_TIPO, PERFIS, DIA, esc, dataBR, dataHoraBR, toast, falha, todas, iso, ms, pessoas, nomeDe, opcoesPessoas, opcoesTipo, guardar, ler } = P;
  const $ = sel => document.querySelector(sel);
  const render = () => P.render();
  // Diretor de Secretaria em "Outros acessos": só o da 11ª Vara (sem fila). O da 2ª fica em "Pessoas com fila".
  const PERFIS_OUTROS = ['gestor', 'magistrado', 'visitante', 'diretor'];
  // Varas que cada acesso vê (acesso.varas): Magistrado(a) e Visitante escolhem; Diretor da 2ª pode ver também a 11ª.
  const PERFIS_COM_VARA = ['magistrado', 'visitante', 'diretor'];
  const varasDe = (v2, v11) => [v2 && '2V', v11 && '11V'].filter(Boolean);
  const caixasVara = (pref, o, so11) => `<span class="varas-cfg" role="group" aria-label="Varas"><label class="small"><input type="checkbox" id="${pref}-v2"${(o.varas || ['2V']).includes('2V') && !so11 ? ' checked' : ''}${so11 ? ' disabled' : ''}> 2ª Vara</label><label class="small"><input type="checkbox" id="${pref}-v11"${(o.varas || []).includes('11V') || so11 ? ' checked' : ''}${so11 ? ' disabled' : ''}> 11ª Vara</label></span>`;
  const GESTOR_ID = R.GESTOR_ID;
  const DIRETORIA = 'diretoria';   // destino da urgência do gestor: o diretor de secretaria
  const clonar = o => JSON.parse(JSON.stringify(o));
  const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const SEM_TAREFA = '(sem tarefa)';   // nome que R.prepararLista dá às linhas do relatório sem tarefa

  // Rascunho da configuração: pessoas (com e-mail, vindo de `acesso`) e outros acessos (sem fila).
  function prepararRascunho() {
    if (!st.rascunho) st.rascunho = st.config ? clonar(st.config) : { pessoas: [], setores: {}, regrasClasse: [] };
    if (st.rascOutros) return;
    const porPessoa = Object.fromEntries(st.acessos.filter(a => a.pessoa_id).map(a => [a.pessoa_id, a.email]));
    for (const p of st.rascunho.pessoas || []) if (p.email == null) p.email = porPessoa[p.id] || '';
    st.rascunho.etiquetasFiltro = R.etiquetasFiltro(st.rascunho);   // formato antigo (só texto) vira { e, s: 'pagamentos' }
    const porPessoaV = Object.fromEntries(st.acessos.filter(a => a.pessoa_id).map(a => [a.pessoa_id, a.varas || ['2V']]));
    for (const p of st.rascunho.pessoas || []) if (p.varas == null) p.varas = porPessoaV[p.id] || ['2V'];
    st.rascOutros = st.acessos.filter(a => !a.pessoa_id).map(a => ({ nome: a.nome, email: a.email, perfil: a.perfil, magistrado: a.magistrado || '', verProd: !!a.ver_produtividade, varas: a.varas || ['2V'] }));
  }

  // Guarda o que o gestor digitou antes de redesenhar (os dados recarregam a qualquer momento).
  // A urgência (Início) e a configuração (Configurações) ficam em subseções diferentes: cada parte só é lida se estiver na tela.
  function capturarGestao() {
    if (document.getElementById('cfg-nova-pessoa')) { lerRascunho(); st.novaPessoa = $('#cfg-nova-pessoa').value; }
    if (!document.getElementById('urg-numero')) return;
    st.novaUrgencia = Object.assign({}, st.novaUrgencia, { numero: $('#urg-numero').value, setor: $('#urg-setor').value, motivo: $('#urg-motivo').value });
    if ($('#urg-setor').dataset.desenhado === $('#urg-setor').value) st.novaUrgencia.responsavel = $('#urg-resp').value;
  }

  // Seções da aba e subseções da Configuração que o gestor ocultou. Ficam lembradas neste navegador;
  // ocultar é só visual (CSS): os campos continuam na página, e o que foi digitado não se perde.
  const CHAVE_OCULTAS = 'painel.gestao.ocultas';
  const ocultas = new Set((() => { try { return JSON.parse(ler(CHAVE_OCULTAS) || '[]'); } catch (e) { return []; } })());
  ocultas.delete('painel-urgencias-resumo');   // o quadro "Urgências" sempre abre visível (pedido do Alberto); pode ser ocultado durante o uso
  const botaoOcultar = oculta => `<button class="btn" type="button" data-acao="sec-ocultar" aria-expanded="${!oculta}">${oculta ? 'Mostrar' : 'Ocultar'}</button>`;

  // Põe o botão Ocultar/Mostrar no título de cada painel (h2) e de cada subseção da Configuração (h3).
  function ligarRecolher(v) {
    const ligar = (el, cab, chave) => {
      el.dataset.sec = chave;
      el.classList.toggle('recolhido', ocultas.has(chave));
      cab.classList.add('sec-cab');
      cab.insertAdjacentHTML('beforeend', botaoOcultar(ocultas.has(chave)));
    };
    v.querySelectorAll('.paineis > section.painel').forEach(s => {
      const h = s.querySelector(':scope > h2:first-child');
      if (h) ligar(s, h, s.id || h.textContent.trim());
    });
    v.querySelectorAll('.cfg-sub').forEach(d => {
      const h = d.querySelector(':scope > h3:first-child');
      if (h) ligar(d, h, 'cfg:' + d.dataset.sub);
    });
  }

  // Painel com algo esperando gravação fica com o fundo vermelho suave dos urgentes: é o que tem o botão
  // de gravar ou salvar aceso (prévia de envio lida, tabela ou configuração alterada). Vale também oculto.
  const BOTOES_GRAVAR = ['gravar-importacao', 'v11-gravar', 'v11-salvar', 'jd-gravar', 'metas-gravar', 'pr-env-gravar', 'pr-eq-salvar', 'tf-salvar', 'ep-salvar', 'cfg-salvar']
    .map(a => `[data-acao="${a}"]:not(:disabled)`).concat('[data-macao="gravar"]:not(:disabled)', '[data-iaacao="gravar"]:not(:disabled)').join(', ');
  function marcarPendentes() {
    document.querySelectorAll('#v-gestao .paineis > section.painel').forEach(s => s.classList.toggle('pendente', !!s.querySelector(BOTOES_GRAVAR)));
  }

  // Painéis lado a lado (na mesma linha da grade) ocultam e aparecem juntos, qualquer que seja o botão clicado.
  // A linha é vista na hora do clique: em tela estreita, com um painel por linha, cada um vale sozinho.
  function mesmaLinha(el) {
    if (!el.matches('section.painel')) return [el];
    const topo = el.getBoundingClientRect().top;
    return [...el.parentElement.children].filter(x => x.matches('section.painel[data-sec]') && Math.abs(x.getBoundingClientRect().top - topo) < 2);
  }

  function alternarSecao(botao) {
    const el = botao.closest('[data-sec]');
    if (!el) return;
    const oculta = !el.classList.contains('recolhido');
    for (const x of mesmaLinha(el)) {
      x.classList.toggle('recolhido', oculta);
      if (oculta) ocultas.add(x.dataset.sec); else ocultas.delete(x.dataset.sec);
      const b = x.querySelector(':scope > .sec-cab > [data-acao="sec-ocultar"]');
      if (b) { b.textContent = oculta ? 'Mostrar' : 'Ocultar'; b.setAttribute('aria-expanded', String(!oculta)); }
    }
    guardar(CHAVE_OCULTAS, JSON.stringify([...ocultas]));
  }

  P.renderGestao = function () {
    const v = $('#v-gestao');
    if (st.perfil !== 'gestor') { v.innerHTML = ''; return; }
    capturarGestao();
    prepararRascunho();
    const foco = document.activeElement && document.activeElement.id;
    // Posição do cursor no campo em edição: o campo é recriado a cada desenho e, sem isso, o cursor volta ao início.
    let sel = null; try { const ae = document.activeElement; if (foco && ae.selectionStart != null) sel = [ae.selectionStart, ae.selectionEnd]; } catch (e) { /* campo sem cursor */ }
    // Os campos de arquivo são recriados vazios a cada desenho; os que ainda têm arquivo lido são mantidos.
    const mi = st.metasImp, imp = st.importacao, ji = st.jdImp, p1 = st.pje1Imp, pe = st.prod && st.prod.eq, pi = st.prod && st.prod.imp, ii = st.insImp;
    const manter = [['ins-arquivos', ii && (ii.lotes.length || ii.erro)], ['imp-arquivo', imp && (imp.resultado || imp.erro)], ['jd-arquivo', ji && (ji.resumo || ji.erro)], ['pje1-arquivo', p1 && (p1.resumo || p1.erro)],
      ['pr-lista-arq', pe && (pe.rasc || pe.erro)], ['pr-arq', pi && (pi.rel || pi.erro)], ['metas-arq-resumo', mi && (mi.resumo || mi.erroResumo)], ['metas-arq-pend', mi && (mi.pendentes || mi.erroPendentes)]]
      .map(([id, ativo]) => { const el = ativo && document.getElementById(id); return el && el.files && el.files.length ? el : null; }).filter(Boolean);
    const opc = f => (f ? f() : '');
    // Painel do Gestor: três subseções (botões no topo). Os painéis são os mesmos de antes, só divididos.
    // 11ª Vara escolhida no seletor da barra verde: Extração e Configurações mostram só o que existe na 11ª.
    const corpo11 = st.vara === '11V' && st.abaGestor === 'gextracao' ? `
      ${opc(P.painelImportar11)}
      ${opc(P.painelBIGestao)}
      ${opc(P.painelInspecaoGestao)}
      ${opc(P.painelProdGestao)}
      ${opc(P.painelMetasGestao)}`
      : st.vara === '11V' && st.abaGestor === 'gconfig' ? `
      ${opc(P.painelTarefas11)}
      ${opc(P.painelEquipeGestao)}` : '';
    const corpo = corpo11 || (st.abaGestor === 'gextracao' ? `
      ${painelImportar()}
      ${opc(P.painelAnalisesGestao)}
      ${opc(P.painelJDGestao)}
      ${opc(P.painelPJE1Gestao)}
      ${opc(P.painelBIGestao)}
      ${opc(P.painelInspecaoGestao)}
      ${opc(P.painelProdGestao)}
      ${opc(P.painelMetasGestao)}
      ${opc(P.painelMinutasGestao)}`
      : st.abaGestor === 'gconfig' ? `
      ${opc(P.painelEquipeGestao)}
      ${painelResumo()}
      ${painelAcessosNegados()}
      ${painelManutencao()}
      ${painelTarefas()}
      ${painelEtiquetasPrioridade()}
      ${opc(P.painelDicasGestao)}
      ${painelConfig()}`
      : `
      ${P.htmlGestorFila()}
      ${painelUrgenciasResumo()}
      ${opc(P.painelComunicadoGestao)}
      ${opc(P.painelQuadroGestao)}
      ${painelSituacaoDados()}
      ${painelUrgencia()}`);
    v.innerHTML = `<div class="paineis">${corpo}</div>`;
    ligarRecolher(v);
    marcarPendentes();
    manter.forEach(el => { const novo = document.getElementById(el.id); if (novo) novo.replaceWith(el); });
    if (foco) {
      const el = document.getElementById(foco);
      if (el && el.tagName !== 'BUTTON') { el.focus(); if (sel) try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* campo sem cursor */ } }
    }
  };

  // ---------- importação ----------
  function painelImportar() {
    const imp = st.importacao || {};
    const destinoOpc = `<option value="">Pelas regras (setor da tarefa + divisão da vara)</option>${opcoesPessoas(imp.pessoaFixa || '', null)}`;
    let previa = '';
    if (imp.erro) previa = `<div class="aviso erro">${esc(imp.erro)}</div>`;
    else if (imp.resultado) {
      const r = imp.resultado;
      const conta = (its, tipo) => its.filter(i => R.tipoItem(i, st.mapaTarefas) === tipo).length;
      const linhas = Object.entries(r.porPessoa).sort((a, b) => b[1].length - a[1].length)
        .map(([p, its]) => `<tr><td>${esc(nomeDe(p))}</td><td class="n">${its.length}</td><td class="n">${conta(its, 'urgente')}</td><td class="n">${conta(its, 'prioritaria')}</td></tr>`).join('');
      const setores = SETORES.concat([[R.SETOR_SEM_PAINEL, 'Fora dos setores do painel ou antes do prazo (por exceção)']]).filter(([id]) => r.porSetor[id]).map(([id, n]) => `${n}: <b class="mono">${r.porSetor[id]}</b>`).join(' · ');
      const sem = r.semResponsavel.length ? `<div class="aviso erro"><b>${r.semResponsavel.length} sem responsável</b> e não serão gravados: ${r.semResponsavel.slice(0, 6).map(i => `${esc(i.n)} (${esc(i.motivo)})`).join('; ')}${r.semResponsavel.length > 6 ? '…' : ''}. Ajuste a configuração e leia o arquivo de novo.</div>` : '';
      // Tarefas que não existem na tabela: os processos delas não entram na fila de ninguém. ("Ignorar" é decisão do gestor e não entra aqui.)
      const sc = r.semCadastro || [], nSc = r.semCadastroProcessos || 0;
      const cadastraveis = sc.filter(x => x.t !== SEM_TAREFA);
      const semCad = sc.length ? `<div class="aviso novo"><b>${sc.length} ${sc.length === 1 ? 'tarefa do PJe sem cadastro' : 'tarefas do PJe sem cadastro'}</b> na tabela de tarefas, com ${nSc} ${nSc === 1 ? 'processo' : 'processos'}. Esses processos não entram na fila de ninguém até as tarefas serem cadastradas, salvo os que casarem com uma exceção por classe ou etiqueta válida em todos os setores.
        <div class="tabela-wrap"><table><thead><tr><th>Tarefa</th><th>Processos</th><th></th></tr></thead><tbody>${sc.slice(0, 15).map(x => `<tr><td>${esc(x.t)}</td><td class="n">${x.n}</td><td>${x.t === SEM_TAREFA ? '<span class="muted small">sem nome de tarefa no arquivo</span>' : `<button class="btn discreto" type="button" data-acao="tf-cadastrar" data-origem="previa" data-t="${esc(x.t)}">Cadastrar</button>`}</td></tr>`).join('')}${sc.length > 15 ? `<tr><td colspan="3" class="muted small">… e mais ${sc.length - 15}.</td></tr>` : ''}</tbody></table></div>
        ${cadastraveis.length ? `<div class="linha-botoes"><button class="btn" type="button" data-acao="tf-cadastrar-todas" data-origem="previa">Cadastrar todas</button></div>` : ''}</div>` : '';
      const confirmar = imp.confirmando && sc.length;
      previa = `<div class="previa">
        <div><b>${imp.lidos} linhas lidas</b> em “${esc(imp.arquivo)}”.</div>
        <div class="small">Por setor: ${setores || '—'}</div>
        ${(r.porEtiqueta && (r.porEtiqueta.urgente || r.porEtiqueta.prioritaria)) ? `<div class="small">Por classe ou etiqueta com prioridade ou urgência: <b class="mono">${r.porEtiqueta.urgente}</b> ${r.porEtiqueta.urgente === 1 ? 'urgente' : 'urgentes'} e <b class="mono">${r.porEtiqueta.prioritaria}</b> ${r.porEtiqueta.prioritaria === 1 ? 'prioritário' : 'prioritários'}.</div>` : ''}
        ${!imp.pessoaFixa ? `<div class="small">Outros setores da vara (sem fila de servidor): <b class="mono">${(r.outros || []).length}</b> processos, guardados para as Metas CNJ e para os Processos Parados.</div>` : ''}
        <div class="small muted">Ignorados: ${r.ignorados.foraDaVara} em tarefas de outros setores${r.ignorados.semEtiqueta ? ` e ${r.ignorados.semEtiqueta} sem a etiqueta exigida pela tarefa` : ''}${r.ignorados.antesDoPrazo ? `; ${r.ignorados.antesDoPrazo} ainda não passaram dos dias de “Só após (dias)” da tarefa` : ''}.${imp.semData ? ` ${imp.semData} sem data de chegada vão para o fim da fila.` : ''}</div>
        <div class="tabela-wrap"><table><thead><tr><th>Pessoa</th><th>Processos</th><th>Urgentes</th><th>Prioritários</th></tr></thead><tbody>${linhas || '<tr><td colspan="4">Nenhum processo para gravar.</td></tr>'}</tbody></table></div>
        ${sem}
        ${semCad}
        ${especiaisPrevia(imp)}
        ${P.previaAnalises ? P.previaAnalises(imp) : ''}
        ${confirmar ? `<div class="aviso erro"><b>${sc.length} ${sc.length === 1 ? 'tarefa e' : 'tarefas e'} ${nSc} ${nSc === 1 ? 'processo continuam' : 'processos continuam'} sem cadastro</b> e não entrarão em nenhuma fila. Gravar mesmo assim?</div>` : ''}
        <div class="linha-botoes">
          <button class="btn ${confirmar ? 'perigo' : 'primario'}" data-acao="gravar-importacao" ${st.gravando || (!Object.keys(r.porPessoa).length && !temEspeciais(imp)) ? 'disabled' : ''}>${st.gravando ? 'Gravando…' : confirmar ? 'Gravar mesmo assim' : 'Gravar e substituir a lista'}</button>
          ${confirmar ? '<button class="btn" data-acao="voltar-importacao">Voltar</button>' : ''}
          <button class="btn" data-acao="cancelar-importacao">Cancelar</button>
        </div>
      </div>`;
    }
    const semTabela = !st.tarefas.length ? `<div class="aviso erro">Cadastre a tabela de tarefas (painel “Tarefas do PJe”) antes de enviar o relatório: é ela que diz o setor de cada processo.</div>` : '';
    return `<section class="painel">
      <h2>Enviar relatório do PJe+R</h2>
      <p>Envie a lista completa de processos. O setor de cada processo vem da tarefa em que ele está, pela tabela de tarefas; processos de outros setores são ignorados nas filas dos servidores. As urgências e as prioritárias seguem o relatório: quem não está na lista nova sai da fila. Só as urgências incluídas aqui na Gestão e as enviadas entre pessoas ficam até serem concluídas. As filas do diretor e do gestor são escolhidas só por etiqueta, em qualquer tarefa, e são refeitas a cada envio.</p>
      ${semTabela}
      <label class="campo"><span>Distribuir</span><select id="imp-destino">${destinoOpc}</select></label>
      <label class="campo"><span>Arquivo CSV</span><input type="file" id="imp-arquivo" accept=".csv,text/csv,text/plain"></label>
      ${previa}
    </section>`;
  }

  const temEspeciais = imp => !!imp.especiais && (imp.especiais.diretor.length > 0 || imp.especiais.gestor.length > 0);
  function especiaisPrevia(imp) {
    const e = imp.especiais; if (!e || imp.pessoaFixa) return '';
    const diretores = pessoas().filter(p => p.tipo === 'diretor');
    const linhas = [];
    if (diretores.length) linhas.push(`Diretor de Secretaria: <b class="mono">${e.diretor.length}</b> processos, ${e.diretor.filter(i => i.u).length} urgentes (por etiqueta)`);
    linhas.push(`Gestor: <b class="mono">${e.gestor.length}</b> processos (etiqueta “${esc(st.config.etiquetaGestor == null ? R.ETIQUETA_GESTOR_PADRAO : st.config.etiquetaGestor)}”)`);
    return `<div class="small">${linhas.join(' · ')}</div>`;
  }

  async function lerArquivo(arquivo) {
    const buf = await arquivo.arrayBuffer();
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder('windows-1252').decode(buf); }
  }

  async function prepararImportacao() {
    if (st.vara === '11V') { if (P.prepararImportacao11) await P.prepararImportacao11(); return; }   // lista da 11ª Vara (vara11-ui.js)
    const input = $('#imp-arquivo');
    const arquivo = input && input.files && input.files[0];
    const pessoaFixa = $('#imp-destino').value;
    st.importacao = { pessoaFixa };
    if (!arquivo) { render(); return; }
    try {
      if (!st.tarefas.length) throw new Error('A tabela de tarefas está vazia. Cadastre as tarefas antes de enviar o relatório.');
      const lido = R.lerCsv(await lerArquivo(arquivo));
      // O CSV não diz a vara: se a maior parte dos processos estiver na lista da 11ª, o arquivo é da 11ª (perfil errado no PJe).
      try {
        const v11 = await st.sb.from('vara_lista').select('itens').eq('vara', '11V').maybeSingle();
        const fr = R.fracaoDaOutraVara(lido.itens, (v11.data && v11.data.itens) || []);
        if (fr > 0.5) throw new Error(`${Math.round(fr * 100)}% dos processos deste arquivo estão na lista da 11ª Vara: parece ser a lista da 11ª. Troque o perfil no PJe para a 2ª Vara e extraia de novo.`);
      } catch (e) { if (/11ª Vara/.test(e.message || '')) throw e; console.warn('Não consegui conferir com a lista da 11ª.', e); }
      Object.assign(st.importacao, {
        arquivo: arquivo.name, lidos: lido.itens.length, semData: lido.semData, itens: lido.itens,
        resultado: R.prepararLista(lido.itens, st.mapaTarefas, st.config, pessoaFixa || null, st.etiquetasPrioridade),
        especiais: pessoaFixa ? null : R.prepararEspeciais(lido.itens, st.config),
      });
      if (P.prepararAnalises) await P.prepararAnalises(st.importacao);   // análises da IA dos processos da lista (pasta do Gestor)
    } catch (e) {
      st.importacao.erro = e.message || 'Não consegui ler o arquivo.';
    }
    render();
  }

  const itemMin = it => { const o = {}; for (const k of ['n', 'c', 't', 'cg', 'ch', 's', 'sg', 'u', 'p', 'eu', 'ep', 'ecu', 'ecp', 'xe', 'xc', 'ap', 'et']) if (it[k] != null) o[k] = it[k]; return o; };

  // As urgentes da lista seguem a lista: saem quando o processo sai do relatório novo. Só ficam até o servidor concluir
  // as urgências incluídas à mão (gestor) e as enviadas para outra pessoa. Aqui some o que antigas versões gravaram como "da lista".
  async function limparUrgenciasDaLista() {
    const { error } = await st.sb.from('urgencias').delete().eq('origem', 'lista');
    if (error) throw error;
  }

  async function gravarImportacao() {
    const imp = st.importacao; if (!imp || !imp.resultado || st.gravando) return;
    st.gravando = true; render();
    const sb = st.sb, agora = Date.now(), I = iso(agora);
    const fixa = imp.pessoaFixa || '';
    const porPessoa = imp.resultado.porPessoa;
    try {
      await P.carregar(); // anotações, conclusões e listas atuais: a regra dos processos anotados depende delas
      const resumo = clonar(st.resumo || {}); resumo.fixos = resumo.fixos || {};
      const fixos = resumo.fixos;
      const idsEspeciais = new Set([GESTOR_ID, ...pessoas().filter(p => p.tipo === 'diretor').map(p => p.id)]);
      const existentes = [...new Set(st.filas.map(r => r.pessoa))].filter(p => !idsEspeciais.has(p));
      // pessoas afetadas: na lista "para uma pessoa", só ela; nas demais, todas menos as que têm lista própria
      const alvo = new Set(fixa ? [fixa] : [...existentes, ...Object.keys(porPessoa)].filter(p => !fixos[p] && !idsEspeciais.has(p)));
      const gravar = Object.entries(porPessoa).filter(([p]) => (fixa || !fixos[p]) && !idsEspeciais.has(p));
      const doPessoa = (lista, p) => (st.filas.find(r => r.lista === lista && r.pessoa === p) || {}).itens || [];
      // Processo com anotação e não concluído não some quando sai do arquivo novo: fica (como "Saiu da lista") até ser concluído ou deixar de haver anotação que o segure.
      const anotados = (p, presentes) => {
        const antigos = [...doPessoa('semanal', p), ...doPessoa('diaria', p)], d = P.anotadosDe(p, antigos);
        return R.guardarAnotados(antigos, presentes, d.notas, d.marcas);
      };
      const rows = gravar.map(([p, itens]) => {
        const vistos = new Map([...doPessoa('semanal', p), ...doPessoa('diaria', p)].map(i => [R.chaveItem(i), i.vistoEm]));
        const marcados = itens.map(it => R.tipoItem(it, st.mapaTarefas) !== 'normal' ? Object.assign({}, it, { vistoEm: vistos.get(R.chaveItem(it)) || agora }) : it);
        return { lista: 'semanal', pessoa: p, itens: marcados.concat(anotados(p, itens)), importado_em: I };
      });
      // quem não recebeu nada no arquivo novo mas tem processo anotado ainda ativo mantém só esses
      for (const p of alvo) {
        if (rows.some(r => r.pessoa === p)) continue;
        const sobra = anotados(p, []);
        if (sobra.length) rows.push({ lista: 'semanal', pessoa: p, itens: sobra, importado_em: I });
      }
      for (const row of rows) {
        const { error } = await sb.from('filas').upsert(row, { onConflict: 'lista,pessoa' });
        if (error) throw error;
      }
      const gravadas = new Set(rows.map(r => r.pessoa));
      const semNovo = [...alvo].filter(p => !gravadas.has(p));
      // a lista completa substitui tudo: some o que saiu do PJe (exceto os processos anotados, que já foram para a lista) e qualquer resíduo da antiga atualização diária
      const semNovoSem = semNovo.filter(p => !rows.some(r => r.pessoa === p));
      if (semNovoSem.length) { const { error } = await sb.from('filas').delete().eq('lista', 'semanal').in('pessoa', semNovoSem); if (error) throw error; }
      if (alvo.size) { const { error } = await sb.from('filas').delete().eq('lista', 'diaria').in('pessoa', [...alvo]); if (error) throw error; }
      // Filas do diretor e do gestor (por etiqueta): cada envio refaz a lista inteira e descarta resíduo da antiga atualização diária.
      if (imp.especiais && !fixa) {
        const dest = [[GESTOR_ID, imp.especiais.gestor], ...pessoas().filter(p => p.tipo === 'diretor').map(p => [p.id, imp.especiais.diretor])];
        for (const [pessoa, itens] of dest) {
          const vistos = new Map([...doPessoa('semanal', pessoa), ...doPessoa('diaria', pessoa)].map(i => [R.chaveItem(i), i.vistoEm]));
          const marcados = itens.map(it => Object.assign({}, it, { vistoEm: vistos.get(R.chaveItem(it)) || agora })).concat(anotados(pessoa, itens));
          const { error: e1 } = await sb.from('filas').upsert({ lista: 'semanal', pessoa, itens: marcados, importado_em: I }, { onConflict: 'lista,pessoa' });
          if (e1) throw e1;
          const { error: e2 } = await sb.from('filas').delete().eq('lista', 'diaria').eq('pessoa', pessoa);
          if (e2) throw e2;
        }
      }
      // Lista completa para todos: guarda também os processos de tarefas sem fila de servidor, para a aba Pendentes das Metas CNJ
      // (itens, um por processo) e para os Processos Parados (parados, um por processo e tarefa).
      if (!fixa) {
        const { error: eo } = await sb.from('fora_vara').upsert({ id: 1, itens: imp.resultado.outros || [], parados: imp.resultado.parados || [], importado_em: I, atualizado_por: st.email }, { onConflict: 'id' });
        if (eo) { console.error(eo); toast('A lista foi gravada, mas não consegui guardar os processos de outros setores (Metas CNJ e Processos Parados).'); }
        else { st.metas.foraEm = 0; if (P.paradosRecarregar) P.paradosRecarregar(); }
      }
      await limparUrgenciasDaLista();
      const total =gravar.reduce((s, [, x]) => s + x.length, 0);
      const info = { em: agora, total, porPessoa: Object.fromEntries(gravar.map(([p, x]) => [p, x.length])) };
      if (fixa) fixos[fixa] = { em: agora, total };
      else resumo.semanal = info;
      delete resumo.diaria;
      // Tarefas do relatório sem cadastro na tabela (lembrete no painel "Tarefas do PJe"); a "lista para uma pessoa" não mexe nisso.
      if (!fixa) { resumo.semCadastro = (imp.resultado.semCadastro || []).slice(0, 50); resumo.semCadastroEm = agora; }
      const { error } = await sb.from('config').upsert({ chave: 'resumo', valor: resumo, atualizado_em: I, atualizado_por: st.email }, { onConflict: 'chave' });
      if (error) throw error;
      toast('Lista gravada.');
      st.importacao = { pessoaFixa: imp.pessoaFixa };
      await P.carregar();
      if (P.gravarAnalises) await P.gravarAnalises(imp);   // depois da lista: grava as dos processos nas filas e tira as dos que saíram
    } catch (e) { falha(e); }
    st.gravando = false; render();
  }

  // ---------- urgência manual ----------
  function painelUrgencia() {
    // só as incluídas à mão aqui; as que vêm das listas ficam nas filas, sem aparecer nesta seção
    const manuais = st.urgencias.filter(u => u.via === 'gestor');
    const abertas = manuais.filter(u => !u.concluidaEm).sort((a, b) => (a.criadaEm || 0) - (b.criadaEm || 0));
    const recentes = manuais.filter(u => u.concluidaEm).sort((a, b) => b.concluidaEm - a.concluidaEm).slice(0, 8);
    const origem = u => (u.via === 'envio' ? ` <span class="muted small">(enviada por ${esc(nomeDe(u.remetente))})</span>` : u.via === 'lista' ? ' <span class="muted small">(da lista)</span>' : '');
    const linha = u => `<tr><td class="mono">${esc(R.formatarCNJ(u.numero))}</td><td>${esc(nomeDe(u.responsavel))}${origem(u)}</td><td>${esc(u.motivo || '')}</td><td>${u.concluidaEm ? 'Concluída ' + dataBR(u.concluidaEm) : 'Aberta desde ' + dataBR(u.criadaEm)}</td>
      <td>${st.confirmarRemocao === u.id ? `<button class="btn perigo" data-acao="remover-urgencia" data-id="${esc(u.id)}">Confirmar</button>` : `<button class="btn" data-acao="pedir-remocao" data-id="${esc(u.id)}">Remover</button>`}</td></tr>`;
    const ur = st.novaUrgencia || {};
    const setorUrg = ur.setor || 'secretaria';
    const doSetor = pessoasDoDestino(setorUrg);
    const respOpc = doSetor.length
      ? `<option value="">Escolha</option>` + doSetor.map(id => `<option value="${esc(id)}"${id === ur.responsavel ? ' selected' : ''}>${esc(nomeDe(id))}</option>`).join('')
      : `<option value="">${setorUrg === DIRETORIA ? 'Cadastre o Diretor de Secretaria na configuração' : 'Nenhuma pessoa atende este setor — ajuste a configuração'}</option>`;
    return `<section class="painel largo" id="painel-urgencia">
      <h2>Incluir urgência</h2>
      <p>A urgência vai para o topo da fila do responsável (servidor ou Diretor de Secretaria) e fica lá até ele marcar como concluída. Em setor compartilhado, a urgência de qualquer pessoa do grupo aparece para todos do grupo, e sai para todos quando um concluir.</p>
      <form id="form-urgencia" class="campos">
        <label class="campo"><span>Número do processo</span><input type="text" id="urg-numero" class="mono" inputmode="numeric" placeholder="0000000-00.0000.0.00.0000" value="${esc(ur.numero || '')}" required></label>
        <label class="campo"><span>Setor</span><select id="urg-setor" data-desenhado="${esc(setorUrg)}">${SETORES.map(([id, n]) => `<option value="${id}"${id === setorUrg ? ' selected' : ''}>${n}</option>`).join('')}<option value="${DIRETORIA}"${setorUrg === DIRETORIA ? ' selected' : ''}>Diretor de Secretaria</option></select></label>
        <label class="campo"><span>Responsável</span><select id="urg-resp" required>${respOpc}</select></label>
        <label class="campo"><span>Motivo</span><input type="text" id="urg-motivo" maxlength="300" placeholder="Ex.: e-mail da procuradoria, pedido do juiz" value="${esc(ur.motivo || '')}"></label>
        <div class="linha-botoes"><button class="btn primario" type="submit">Incluir urgência</button></div>
      </form>
      <h3>Abertas <span class="muted mono">${abertas.length}</span></h3>
      <div class="tabela-wrap"><table><thead><tr><th>Processo</th><th>Responsável</th><th>Motivo</th><th>Situação</th><th></th></tr></thead>
      <tbody>${abertas.map(linha).join('') || '<tr><td colspan="5" class="muted">Nenhuma urgência aberta.</td></tr>'}</tbody></table></div>
      ${recentes.length ? `<h3>Concluídas recentemente</h3><div class="tabela-wrap"><table><tbody>${recentes.map(linha).join('')}</tbody></table></div>` : ''}
    </section>`;
  }

  // Quem pode receber urgência em cada destino: pessoas do setor (pelas regras; em setor compartilhado, o responsável e quem
  // compartilha) ou o diretor de secretaria.
  const pessoasDoDestino = setor => setor === DIRETORIA ? pessoas().filter(p => p.tipo === 'diretor').map(p => p.id) : R.pessoasDoSetor(setor, st.config || {});

  async function aoIncluirUrgencia(ev) {
    ev.preventDefault();
    const numero = R.soDigitos($('#urg-numero').value);
    const responsavel = $('#urg-resp').value, setor = $('#urg-setor').value;
    if (numero.length !== 20) { toast('O número do processo deve ter 20 dígitos (padrão CNJ).'); return; }
    if (!responsavel) { toast('Escolha o responsável.'); return; }
    if (!pessoasDoDestino(setor).includes(responsavel)) { toast('Esse responsável não atende o setor escolhido.'); return; }
    try {
      const { error } = await st.sb.from('urgencias').insert({
        numero, responsavel, origem: 'gestor', motivo: $('#urg-motivo').value.trim() || null, item: Object.assign(await P.dadosForaDasFilas(numero), setor === DIRETORIA ? {} : { s: setor }), criada_por: st.email,
      });
      if (error) { if (error.code === '23505') { toast('Esse processo já está como urgência aberta para essa pessoa.'); return; } throw error; }
      st.novaUrgencia = { setor }; toast('Urgência incluída para ' + nomeDe(responsavel) + '.');
      await P.carregar(); render();
    } catch (e) { falha(e); }
  }

  function sugerirResponsavel() {
    const numero = $('#urg-numero').value, setor = $('#urg-setor').value;
    const doSetor = pessoasDoDestino(setor);
    let responsavel = $('#urg-resp').value;
    if (!doSetor.includes(responsavel)) responsavel = doSetor.length === 1 ? doSetor[0] : '';
    st.novaUrgencia = { numero, setor, motivo: $('#urg-motivo').value, responsavel };
    if (R.soDigitos(numero).length >= 7 && setor !== DIRETORIA) {
      const r = R.atribuir({ n: numero }, setor, st.config || {});
      if (r.pessoa && doSetor.includes(r.pessoa)) st.novaUrgencia.responsavel = r.pessoa;
    }
    if ($('#urg-setor').dataset.desenhado !== setor) render();
    else $('#urg-resp').value = st.novaUrgencia.responsavel || '';
  }

  // ---------- situação dos dados ----------
  // Último envio de cada fonte e a idade. Passando do prazo (horas), a linha fica com o fundo dos urgentes.
  // Prazo null = só informa. O Gestor escolhe o prazo de cada fonte na coluna "Prazo" (config, chave 'prazos_dados',
  // valor { fonte: horas | null }); sem escolha, vale o padrão abaixo.
  const LIMITE_DADOS_H = { pjer11: 168, pjer: 24, jd: 7 * 24, pje1: 7 * 24, metas: 7 * 24, prod: 7 * 24, inspecao: 7 * 24, analises: null };
  const OPCOES_PRAZO_H = [24, 48, 72, 96, 120, 144, 168];
  const textoPrazo = h => (h == null ? 'Sem prazo' : h === 24 ? '24 horas' : `${h / 24} dias`);
  function prazoDados(id) {
    const p = st.prazosDados || {};
    if (Object.prototype.hasOwnProperty.call(p, id) && (p[id] === null || OPCOES_PRAZO_H.includes(p[id]))) return p[id];
    return LIMITE_DADOS_H[id];
  }
  async function gravarPrazoDados(id, valor) {
    const h = valor === '' ? null : Number(valor);
    const novo = Object.assign({}, st.prazosDados || {}, { [id]: h });
    const { error } = await st.sb.from('config').upsert({ chave: 'prazos_dados', valor: novo, atualizado_em: iso(Date.now()), atualizado_por: st.email }, { onConflict: 'chave' });
    if (error) { falha(error); render(); return; }
    st.prazosDados = novo;
    toast(`Prazo salvo: ${textoPrazo(h).toLowerCase()}.`);
    render();
  }
  const emMs = v => (v == null || v === '' ? null : typeof v === 'number' ? v : Date.parse(v) || null);
  function idade(t) {
    const h = Math.floor((Date.now() - t) / 3600000);
    if (h < 1) return 'menos de 1 hora';
    if (h < 48) return h === 1 ? '1 hora' : `${h} horas`;
    const d = Math.floor(h / 24);
    return `${d} dias`;
  }
  function painelSituacaoDados() {
    const ultimoEnvio = l => (l && l.length ? emMs(l[0].enviado_em) : null);
    // Metas, Produtividade e Inspeção mostram a vara escolhida por último no seletor (Extração de dados).
    const doVara = st.vara === '11V' ? ' (11ª Vara)' : '';
    const fontes = [
      ['pjer', 'Relatório do PJe+R (filas)', emMs(st.resumo && st.resumo.semanal && st.resumo.semanal.em)],
      ['pjer11', 'Relatório do PJe+R (11ª Vara)', st.vara11Em || null],
      ['jd', 'RPV/PRC do JD', st.jd && st.jd.em],
      ['pje1', 'Requisitórios do PJE1', st.pje1 && st.pje1.em],
      ['metas', 'Metas CNJ' + doVara, ultimoEnvio(st.metas && st.metas.envios)],
      ['prod', 'Produtividade' + doVara, ultimoEnvio(st.prod && st.prod.envios)],
      ['inspecao', 'Inspeção Integrada (BI)' + doVara, st.inspecao && st.inspecao.envio && st.inspecao.envio.enviadoEm],
      ['analises', 'Análises da IA (última gravação)', st.analises && st.analises.ultimaGravacao],
      ['juiza', 'Recomendações do(a) magistrado(a) (última gravação)', st.juiza && st.juiza.ultimaGravacao],
    ];
    let algumVelho = false;   // com dado desatualizado, o painel fica destacado quando oculto (classe "alerta")
    const linhas = fontes.map(([id, nome, t]) => {
      const lim = prazoDados(id), velho = !!t && lim != null && Date.now() - t > lim * 3600000;
      if (velho) algumVelho = true;
      const opcoes = [null, ...OPCOES_PRAZO_H].map(h => `<option value="${h == null ? '' : h}"${h === lim ? ' selected' : ''}>${textoPrazo(h)}</option>`).join('');
      const balaoPrazo = 'A linha fica destacada quando o último envio passa deste prazo. A escolha vale para todos os computadores.';
      return `<tr class="${velho ? 'dado-velho' : ''}"><td>${esc(nome)}</td><td><select class="sel-prazo" data-prazo="${id}" aria-label="Prazo de ${esc(nome)}" data-balao="${esc(balaoPrazo)}" aria-description="${esc(balaoPrazo)}">${opcoes}</select></td><td class="mono">${t ? esc(dataHoraBR(t)) : '—'}</td><td>${t ? esc(idade(t)) : 'ainda não enviado'}${velho ? ' · desatualizado' : ''}</td></tr>`;
    }).join('');
    return `<section class="painel largo${algumVelho ? ' alerta' : ''}" id="painel-situacao-dados">
      <h2>Situação dos dados</h2>
      <div class="tabela-wrap"><table><thead><tr><th>Fonte</th><th>Prazo</th><th>Último envio</th><th>Há</th></tr></thead><tbody>${linhas}</tbody></table></div>
      ${P.situacaoAoVivoHTML ? P.situacaoAoVivoHTML() : ''}
    </section>`;
  }

  // ---------- Painel do Gestor: quadro de urgências (Início). Os atalhos para outras áreas ficam na barra verde (app.js). ----------
  function painelUrgenciasResumo() {
    const doGestor = P.filaDe(GESTOR_ID).filter(l => l.tipo === 'urgente' && !l.concluido).length;
    const em = P.emailsResumoGestor ? P.emailsResumoGestor() : null;
    const linha = (rotulo, n, area, balao, aba) => `<tr${n ? ' class="dado-velho"' : ''}><td>${esc(rotulo)}</td><td class="n mono">${n == null ? '—' : n}</td><td>${!area ? '' : `<button class="btn discreto" type="button" data-ir-area="${area}"${aba ? ` data-ir-aba="${aba}"` : ''} data-balao="${esc(balao)}" data-balao-dir="dir" aria-description="${esc(balao)}">Abrir</button>`}</td></tr>`;
    const nEm = k => (em ? em[k] : null);
    const alerta = doGestor > 0 || ['urgentes', 'despacho', 'minutas'].some(k => nEm(k) > 0);   // destaca o painel quando oculto
    return `<section class="painel largo${alerta ? ' alerta' : ''}" id="painel-urgencias-resumo">
      <h2>Urgências</h2>
      <div class="tabela-wrap"><table class="urg-resumo"><thead><tr><th>Em aberto</th><th class="n">Quantidade</th><th></th></tr></thead><tbody>
        <tr><th colspan="3" class="small muted">Fila de processos</th></tr>
        ${linha('Urgências na minha fila (lista acima)', doGestor, '')}
        <tr><th class="small muted">E-mails não concluídos${em ? '' : ' (ainda carregando)'}</th><th class="n mono">${em ? em.total : ''}</th><th></th></tr>
        ${linha('Urgentes', nEm('urgentes'), 'emails', 'Abre a área E-mails.')}
        ${linha('Despacho com o juiz', nEm('despacho'), 'emails', 'Abre a aba “Despacho com o juiz” da área E-mails.', 'emdesp')}
        ${linha('Pedem despacho, decisão ou sentença', nEm('minutas'), 'emails', 'Abre a área E-mails (abas do Juiz Titular, da Juíza Substituta e Não localizado).')}
      </tbody></table></div>
    </section>`;
  }

  // ---------- resumo, acessos negados, limpeza ----------
  function painelResumo() {
    const resumo = st.resumo || {};
    const conta = (lista, p) => st.filas.filter(r => r.lista === lista && r.pessoa === p).reduce((s, r) => s + (r.itens || []).length, 0);
    const lista = [...pessoas(), { id: GESTOR_ID, nome: nomeDe(GESTOR_ID), tipo: 'gestor' }];
    const linhas = lista.map(p => `<tr><td>${esc(p.nome)}${p.tipo && p.tipo !== 'servidor' ? ` <span class="muted small">(${esc((ROTULO_TIPO[p.tipo] || (p.tipo === 'gestor' ? 'fila própria, por etiqueta' : p.tipo)).toLowerCase())})</span>` : ''}${(resumo.fixos || {})[p.id] ? ' <span class="muted small">(lista própria)</span>' : ''}</td>
      <td class="n">${conta('semanal', p.id)}</td>
      <td class="n">${P.filaDe(p.id).filter(l => l.tipo === 'urgente' && !l.concluido).length}</td>
      <td class="n">${st.devolucoes.filter(d => d.para === p.id && !d.concluidaEm).length}</td></tr>`).join('');
    const envios = [];
    if (resumo.semanal) envios.push(['Lista completa', resumo.semanal.em, resumo.semanal.total, '']);
    for (const [p, i] of Object.entries(resumo.fixos || {})) envios.push(['Para ' + nomeDe(p), i.em, i.total, p]);
    envios.sort((a, b) => (b[1] || 0) - (a[1] || 0));
    const trEnvio = e => `<tr><td>${esc(e[0])}</td><td>${dataHoraBR(e[1])}</td><td class="n">${e[2] || 0}</td><td>${e[3] ? `<button class="btn discreto" data-acao="liberar-fixo" data-p="${esc(e[3])}">Voltar às regras</button>` : ''}</td></tr>`;
    return `<section class="painel">
      <h2>Resumo por pessoa</h2>
      <div class="tabela-wrap"><table><thead><tr><th>Pessoa</th><th>Lista completa</th><th>Urgências abertas</th><th>Devoluções abertas</th></tr></thead><tbody>${linhas || '<tr><td colspan="4">Cadastre as pessoas na configuração.</td></tr>'}</tbody></table></div>
      <h3>Últimos envios</h3>
      <div class="tabela-wrap"><table><thead><tr><th>Lista</th><th>Enviada em</th><th>Processos</th><th></th></tr></thead><tbody>${envios.map(trEnvio).join('') || '<tr><td colspan="4" class="muted">Nenhum relatório enviado ainda.</td></tr>'}</tbody></table></div>
    </section>`;
  }

  function painelAcessosNegados() {
    const linhas = st.negados.slice(0, 50).map(n => `<tr><td>${esc(n.email)}</td><td class="mono">${dataHoraBR(n.em)}</td></tr>`).join('');
    return `<section class="painel">
      <h2>Tentativas de acesso não autorizado</h2>
      <p>E-mails que entraram com o Google sem estar cadastrados. Ficam guardados por 90 dias, com data e hora (sem IP). Para liberar alguém, cadastre o e-mail na Configuração.</p>
      <div class="tabela-wrap"><table><thead><tr><th>E-mail</th><th>Data e hora</th></tr></thead><tbody>${linhas || '<tr><td colspan="2" class="muted">Nenhuma tentativa registrada.</td></tr>'}</tbody></table></div>
      ${st.negados.length > 50 ? `<p class="small muted">Mostrando as 50 mais recentes de ${st.negados.length}.</p>` : ''}
    </section>`;
  }

  function painelManutencao() {
    return `<section class="painel">
      <h2>Limpeza</h2>
      <p>Urgências e devoluções concluídas há mais de 30 dias já não aparecem nas filas, e as marcas de concluído com mais de 90 dias não são mais usadas. Apague-as para manter o banco leve.</p>
      <div class="linha-botoes"><button class="btn" data-acao="limpar">Apagar registros antigos</button></div>
    </section>`;
  }

  async function limpar() {
    const sb = st.sb;
    const corte30 = iso(Date.now() - 30 * DIA), corte90 = iso(Date.now() - 90 * DIA);
    const a = await sb.from('urgencias').delete({ count: 'exact' }).lt('concluida_em', corte30);
    if (a.error) throw a.error;
    const b = await sb.from('devolucoes').delete({ count: 'exact' }).lt('concluida_em', corte30);
    if (b.error) throw b.error;
    const c = await sb.from('marcas').delete({ count: 'exact' }).lt('em', corte90);
    if (c.error) throw c.error;
    toast(`Apagados: ${(a.count || 0) + (b.count || 0)} urgências/devoluções e ${c.count || 0} marcas antigas.`);
    await P.carregar(); render();
  }

  // ---------- tarefas do PJe ----------
  const BALAO_NOS_PARADOS = 'Marcado: os processos desta tarefa entram na área Processos Parados, mesmo quando a tarefa não tem fila no painel. Desmarque para deixar a tarefa de fora. Vale assim que a tabela for salva.';
  // Linhas da tabela de tarefas com a busca e o filtro "Setor no painel" ([tarefa, índice no rascunho]); a planilha usa as mesmas.
  function tarefasVisiveis() {
    const f = st.filtroTabela, busca = R.normTexto(f.busca);
    return (st.rascTarefas || []).map((t, i) => [t, i]).filter(([t]) => {
      if (f.painel === '-' ? t.painel : f.painel && t.painel !== f.painel) return false;
      return !busca || R.normTexto(t.tarefa + ' ' + t.setor + ' ' + (t.etiqueta || '')).includes(busca);
    });
  }
  function baixarTarefas() {
    const f = st.filtroTabela, ts = tarefasVisiveis().map(([t]) => t), busca = String(f.busca || '').trim();
    const { colunas, linhas } = R.tarefasParaPlanilha(ts, id => NOME_SETOR[id]);
    P.baixarPlanilha({
      arquivo: 'tarefas-pje', titulo: 'Tabela de tarefas do PJe', aba: 'Tarefas', colunas, linhas,
      fonte: (st.tarefasEm ? 'Tabela atualizada em ' + dataHoraBR(st.tarefasEm) : 'Tabela ainda não salva') + (st.tarefasAlteradas ? ' · com alterações ainda não salvas' : ''),
      filtros: [busca && `Busca: “${busca}”`, f.painel && 'Setor no painel: ' + (f.painel === '-' ? 'só ignoradas' : NOME_SETOR[f.painel] || f.painel)],
      total: `${ts.length} ${ts.length === 1 ? 'tarefa' : 'tarefas'}`,
    });
  }
  function painelTarefas() {
    const lista = st.rascTarefas || [];
    const f = st.filtroTabela;
    const visiveis = tarefasVisiveis();
    const opcPainel = sel => `<option value=""${!sel ? ' selected' : ''}>Ignorar</option>` + SETORES.map(([id, n]) => `<option value="${id}"${sel === id ? ' selected' : ''}>${n}</option>`).join('');
    const ck = (campo, i, v, rot) => `<input type="checkbox" id="tf-${campo}-${i}" data-i="${i}" data-campo="${campo}"${v ? ' checked' : ''} aria-label="${rot}">`;
    const linhas = visiveis.map(([t, i]) => `<tr>
      <td><input type="text" id="tf-tarefa-${i}" data-i="${i}" data-campo="tarefa" value="${esc(t.tarefa)}" aria-label="Tarefa"></td>
      <td><input type="text" id="tf-setor-${i}" data-i="${i}" data-campo="setor" value="${esc(t.setor)}" aria-label="Setor responsável"></td>
      <td><select id="tf-painel-${i}" data-i="${i}" data-campo="painel" aria-label="Setor no painel">${opcPainel(t.painel)}</select></td>
      <td><input type="number" min="1" step="1" inputmode="numeric" id="tf-aposDias-${i}" data-i="${i}" data-campo="aposDias" value="${esc(t.aposDias || '')}" placeholder="—" aria-label="Só após (dias)"></td>
      <td><input type="text" id="tf-etiqueta-${i}" data-i="${i}" data-campo="etiqueta" value="${esc(t.etiqueta || '')}" placeholder="—" aria-label="Etiqueta exigida"></td>
      <td class="ck">${ck('urgente', i, t.urgente, 'Urgente')}</td>
      <td><input type="text" id="tf-etiquetaUrgente-${i}" data-i="${i}" data-campo="etiquetaUrgente" value="${esc(t.etiquetaUrgente || '')}" placeholder="—" aria-label="Urgente se tiver a etiqueta"></td>
      <td class="ck">${ck('zerar', i, t.zerar, 'Zerar (prioritária)')}</td>
      <td class="ck">${ck('paralelo', i, t.paralelo, 'Fluxo paralelo')}</td>
      <td class="ck">${ck('nosParados', i, !t.semParados, 'Nos Processos Parados')}</td>
      <td><button class="btn discreto" type="button" data-acao="tf-excluir" data-i="${i}" data-balao="Excluir tarefa" data-balao-dir="dir" aria-description="Excluir tarefa">Excluir</button></td>
    </tr>`).join('');
    const naVara = lista.filter(t => t.painel).length;
    // Lembrete: tarefas do último envio da lista que ainda não estão na tabela (nem no rascunho). Some sozinho quando forem cadastradas.
    const noRascunho = new Set(lista.map(t => R.normTexto(t.tarefa)));
    const pendentesCad = ((st.resumo && st.resumo.semCadastro) || []).filter(x => x.t !== SEM_TAREFA && !st.mapaTarefas.has(R.normTexto(x.t)) && !noRascunho.has(R.normTexto(x.t)));
    const lembrete = pendentesCad.length ? `<div class="aviso novo"><b>${pendentesCad.length} ${pendentesCad.length === 1 ? 'tarefa do último envio ainda sem cadastro' : 'tarefas do último envio ainda sem cadastro'}</b>${st.resumo.semCadastroEm ? ` (${dataHoraBR(st.resumo.semCadastroEm)})` : ''}: os processos delas não entram na fila de ninguém. ${pendentesCad.slice(0, 8).map(x => `${esc(x.t)} (${x.n}) <button class="btn discreto" type="button" data-acao="tf-cadastrar" data-origem="lembrete" data-t="${esc(x.t)}">Cadastrar</button>`).join(' · ')}${pendentesCad.length > 8 ? ` … e mais ${pendentesCad.length - 8}.` : ''} <button class="btn" type="button" data-acao="tf-cadastrar-todas" data-origem="lembrete">Cadastrar todas</button></div>` : '';
    return `<section class="painel largo" id="painel-tarefas">
      <h2>Tarefas do PJe</h2>
      ${lembrete}
      <p>${lista.length} tarefas, ${naVara} nos seis setores da vara${st.tarefasEm ? ` · atualizada em ${dataHoraBR(st.tarefasEm)}` : ''}. “Setor no painel” decide onde o processo entra; “Só após (dias)” faz o processo só entrar quando está na tarefa há mais daquele número de dias (ex.: controle de prazo esquecido); “Etiqueta exigida” faz a tarefa só valer para processos com aquela etiqueta. Urgente vai para o topo (também quando o processo tem a etiqueta de “Urgente se etiqueta”); Zerar entra como prioritária.</p>
      <div class="filtros dentro">
        <input type="search" id="tf-busca" placeholder="Buscar tarefa, setor ou etiqueta" value="${esc(f.busca)}" aria-label="Buscar na tabela de tarefas">
        <select id="tf-filtro-painel" aria-label="Filtrar por setor no painel"><option value="">Todos os setores</option><option value="-"${f.painel === '-' ? ' selected' : ''}>Só ignoradas</option>${SETORES.map(([id, n]) => `<option value="${id}"${f.painel === id ? ' selected' : ''}>${n}</option>`).join('')}</select>
        <div class="direita">
          <span id="tf-estado" class="small ${st.tarefasAlteradas ? 'alterado' : 'muted'}">${st.tarefasAlteradas ? 'Alterações não salvas' : 'Tudo salvo'}</span>
          <button class="btn" type="button" data-acao="tf-incluir">Incluir tarefa</button>
          <button class="btn" type="button" data-acao="tf-baixar"${visiveis.length ? '' : ' disabled'} data-balao="${P.BALAO_PLANILHA('as tarefas')}" data-balao-dir="dir" aria-description="${P.BALAO_PLANILHA('as tarefas')}">Baixar planilha</button>
        </div>
      </div>
      <div class="tabela-wrap tabela-tarefas"><table>
        <thead><tr><th>Tarefa</th><th>Setor responsável</th><th>Setor no painel</th><th><span tabindex="0" data-balao="Opcional. Com um número X, o processo só entra no setor do painel quando está na tarefa há mais de X dias (contados da chegada, no envio da lista). Antes disso fica como tarefa ignorada: só nas Metas CNJ." aria-description="Opcional. Com um número X, o processo só entra no setor do painel quando está na tarefa há mais de X dias (contados da chegada, no envio da lista). Antes disso fica como tarefa ignorada: só nas Metas CNJ.">Só após (dias)</span></th><th>Etiqueta exigida</th><th>Urgente</th><th>Urgente se etiqueta</th><th>Zerar</th><th>Fluxo paralelo</th><th><span tabindex="0" data-balao="${BALAO_NOS_PARADOS}" aria-description="${BALAO_NOS_PARADOS}">Nos Parados</span></th><th></th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="11"class="muted">Nenhuma tarefa com esse filtro.</td></tr>'}</tbody>
      </table></div>
      <div class="linha-botoes">
        <button class="btn primario" type="button" data-acao="tf-salvar" ${st.tarefasAlteradas ? '' : 'disabled'}>Salvar tabela</button>
        <button class="btn" type="button" data-acao="tf-descartar" ${st.tarefasAlteradas ? '' : 'disabled'}>Descartar alterações</button>
      </div>
    </section>`;
  }

  function editarTarefa(el) {
    const t = (st.rascTarefas || [])[Number(el.dataset.i)];
    if (!t) return;
    const campo = el.dataset.campo;
    // "Nos Parados" vem marcado: grava só a exceção (semParados), e as tarefas já cadastradas continuam incluídas.
    if (campo === 'nosParados') { t.semParados = !el.checked; marcarTarefasAlteradas(); return; }
    t[campo] = el.type === 'checkbox' ? el.checked : el.value;
    if (campo === 'setor' && !t.painelManual) t.painel = R.setorPainelDe(t.setor);
    if (campo === 'painel') t.painelManual = true;
    marcarTarefasAlteradas();
    if (campo === 'setor') { const sel = document.getElementById('tf-painel-' + el.dataset.i); if (sel) sel.value = t.painel || ''; }
  }

  function marcarTarefasAlteradas() {
    st.tarefasAlteradas = true;
    const e = $('#tf-estado'); if (e) { e.textContent = 'Alterações não salvas'; e.className = 'small alterado'; }
    for (const a of ['tf-salvar', 'tf-descartar']) { const b = document.querySelector(`[data-acao="${a}"]`); if (b) b.disabled = false; }
  }

  // Configuração: os botões Salvar e Descartar só acendem depois de alguma mudança (como na tabela de tarefas).
  // Os campos de "Adicionar pessoa" não contam: só viram mudança quando a pessoa é adicionada.
  function marcarCfgAlterada() {
    st.cfgAlterada = true;
    const e = $('#cfg-estado'); if (e) { e.textContent = 'Alterações não salvas'; e.className = 'small alterado'; }
    for (const a of ['cfg-salvar', 'cfg-descartar']) { const b = document.querySelector(`[data-acao="${a}"]`); if (b && !st.gravando) b.disabled = false; }
  }
  const campoCfg = el => /^cfg-/.test(el.id) && el.id !== 'cfg-nova-pessoa' && el.id !== 'cfg-nova-tipo';

  // Tarefas vistas no relatório que não estão na tabela: acrescenta ao rascunho (sem setor; o gestor escolhe e salva).
  function nomesSemCadastro(origem, um) {
    if (um) return [um];
    const base = origem === 'previa' ? ((st.importacao && st.importacao.resultado && st.importacao.resultado.semCadastro) || []) : ((st.resumo && st.resumo.semCadastro) || []);
    return base.map(x => x.t).filter(t => t !== SEM_TAREFA);
  }
  function cadastrarSemCadastro(nomes) {
    const lista = st.rascTarefas || (st.rascTarefas = []);
    const ja = new Set(lista.map(t => R.normTexto(t.tarefa)).concat([...st.mapaTarefas.keys()]));
    const novas = nomes.filter((t, i) => t && !ja.has(R.normTexto(t)) && nomes.findIndex(u => R.normTexto(u) === R.normTexto(t)) === i);
    if (!novas.length) { toast('Essas tarefas já estão na tabela.'); return; }
    lista.unshift(...novas.map(tarefa => ({ tarefa, setor: '', painel: '', etiqueta: '', etiquetaUrgente: '', urgente: false, zerar: false, paralelo: false })));
    st.filtroTabela = { busca: '', painel: '' };
    marcarTarefasAlteradas(); render();
    const painel = document.getElementById('painel-tarefas'); if (painel) painel.scrollIntoView({ block: 'start' });
    const el = document.getElementById('tf-setor-0'); if (el) el.focus({ preventScroll: true });
    toast(`${novas.length === 1 ? 'Tarefa incluída' : novas.length + ' tarefas incluídas'} no fim da tabela, sem setor. Escolha o setor no painel e clique em Salvar tabela.`);
  }

  // "Só após (dias)": inteiro positivo; vazio, zero ou inválido não grava o campo (a tarefa vale desde a chegada).
  const aposDiasDe = t => { const x = Math.floor(Number(t.aposDias)); return x > 0 ? { aposDias: x } : {}; };

  async function acaoTarefas(acao, alvo) {
    const lista = st.rascTarefas || (st.rascTarefas = []);
    if (acao === 'tf-cadastrar' || acao === 'tf-cadastrar-todas') {
      cadastrarSemCadastro(nomesSemCadastro(alvo.dataset.origem, acao === 'tf-cadastrar' ? alvo.dataset.t : null));
    } else if (acao === 'tf-incluir') {
      lista.unshift({ tarefa: '', setor: '', painel: '', etiqueta: '', etiquetaUrgente: '', urgente: false, zerar: false, paralelo: false });
      st.filtroTabela = { busca: '', painel: '' };
      marcarTarefasAlteradas(); render();
      const el = document.getElementById('tf-tarefa-0'); if (el) el.focus();
    } else if (acao === 'tf-excluir') {
      const t = lista[Number(alvo.dataset.i)];
      lista.splice(Number(alvo.dataset.i), 1);
      marcarTarefasAlteradas(); render();
      toast(`Tarefa “${(t && t.tarefa) || 'sem nome'}” excluída. Clique em Salvar tabela para confirmar ou em Descartar para desfazer.`);
    } else if (acao === 'tf-descartar') {
      st.rascTarefas = clonar(st.tarefas); st.tarefasAlteradas = false; render();
      toast('Alterações na tabela descartadas.');
    } else if (acao === 'tf-salvar') {
      const itens = lista.map(t => Object.assign({ tarefa: String(t.tarefa || '').trim(), setor: String(t.setor || '').trim(), painel: t.painel || '',
        etiqueta: String(t.etiqueta || '').trim(), etiquetaUrgente: String(t.etiquetaUrgente || '').trim(), urgente: !!t.urgente, zerar: !!t.zerar, paralelo: !!t.paralelo }, aposDiasDe(t), t.semParados ? { semParados: true } : {})).filter(t => t.tarefa);
      const vistos = new Set(), repetidas = [];
      for (const t of itens) { const k = R.normTexto(t.tarefa); if (vistos.has(k)) repetidas.push(t.tarefa); vistos.add(k); }
      if (repetidas.length) { toast('Tarefa repetida na tabela: ' + repetidas.slice(0, 3).join('; ') + '. Exclua uma das linhas antes de salvar.'); return; }
      const { error } = await st.sb.from('config').upsert({ chave: 'tarefas', valor: { itens }, atualizado_em: iso(Date.now()), atualizado_por: st.email }, { onConflict: 'chave' });
      if (error) throw error;
      st.tarefasAlteradas = false;
      await P.carregar();
      // A prévia do upload acompanha a tabela nova: as tarefas cadastradas saem do aviso e a distribuição é refeita sem reler o arquivo.
      const imp = st.importacao;
      if (imp && imp.itens && imp.resultado) { imp.resultado = R.prepararLista(imp.itens, st.mapaTarefas, st.config, imp.pessoaFixa || null, st.etiquetasPrioridade); imp.confirmando = false; }
      render();
      toast('Tabela de tarefas salva.');
    } else if (acao === 'tf-baixar') {
      baixarTarefas();
    }
  }

  // ---------- classes e etiquetas com caráter de prioridade ou de urgência ----------
  // Vale na próxima lista do PJe enviada: as etiquetas do relatório só existem na importação, não ficam guardadas no banco.
  // Cada cadastro é { k: 'etiqueta' | 'classe', e, t }. Na classe, o Gestor digita sigla, código CNJ ou nome por extenso e o
  // painel grava o nome por extenso (e), o código (cod), o nome (d) e a sigla do PJe+R (s), que é o que o relatório traz.
  const CARATERES_ET = [['urgente', 'Urgente'], ['prioritaria', 'Prioritária']];
  const TIPOS_PRI = [['classe', 'Classe processual'], ['etiqueta', 'Etiqueta']];

  function painelEtiquetasPrioridade() {
    const lista = st.rascEtPri || [];
    const linhas = lista.map((x, i) => {
      const classe = x.k === 'classe';
      return `<div class="regra pri-cad">
      <select id="ep-k-${i}" data-epi="${i}" data-epcampo="k" aria-label="Tipo de cadastro">${TIPOS_PRI.map(([v, rot]) => `<option value="${v}"${(classe ? 'classe' : 'etiqueta') === v ? ' selected' : ''}>${rot}</option>`).join('')}</select>
      <input type="text" id="ep-e-${i}" data-epi="${i}" data-epcampo="e" value="${esc(x.e || '')}" placeholder="${classe ? 'Sigla, código ou nome da classe' : 'Etiqueta, como aparece no PJe'}" aria-label="${classe ? 'Classe processual' : 'Etiqueta'}">
      <select id="ep-t-${i}" data-epi="${i}" data-epcampo="t" aria-label="Caráter">${CARATERES_ET.map(([v, rot]) => `<option value="${v}"${x.t === v ? ' selected' : ''}>${rot}</option>`).join('')}</select>
      <select id="ep-st-${i}" data-epi="${i}" data-epcampo="st" aria-label="Vale para"><option value="">Todos os setores</option>${SETORES.map(([id, n]) => `<option value="${id}"${x.st === id ? ' selected' : ''}>Só ${n}</option>`).join('')}</select>
      <button class="btn" type="button" data-acao="ep-remover" data-i="${i}">Remover</button></div>`;
    }).join('');
    return `<section class="painel largo" id="painel-etiquetas-prioridade">
      <h2>Cadastrar prioridade ou urgência</h2>
      <p>Todo processo que entra nas filas e é de uma destas classes ou tem uma destas etiquetas vira <b>urgente</b> (topo da fila) ou <b>prioritário</b> (seção Tarefas prioritárias), no setor escolhido em <b>Vale para</b> (ou em todos os setores). O setor é o “Setor no painel” da tarefa do processo. Se o processo casar com mais de um cadastro, urgente vale mais; prioritária só vale se nada mais o torna urgente. <b>Classe</b>: digite a sigla do PJe+R, o código do CNJ ou o nome por extenso; ao salvar, o painel mostra o nome por extenso. Só valem as classes já cadastradas na tabela de classes (as que apareceram nos relatórios do BI e do PJe+R). <b>Etiqueta</b>: é comparada inteira, sem diferenciar maiúsculas e acentos; use “|” para alternativas. <b>Vale a partir da próxima lista do PJe enviada</b>: depois de incluir ou mudar um cadastro, envie a lista de novo. A coluna “Urgente se etiqueta” da tabela de tarefas continua valendo, para uma tarefa específica.</p>
      ${linhas || '<p class="muted">Nada cadastrado.</p>'}
      <div class="linha-botoes"><button class="btn" type="button" data-acao="ep-incluir">Incluir</button>
        <span id="ep-estado" class="small ${st.etPriAlteradas ? 'alterado' : 'muted'}">${st.etPriAlteradas ? 'Alterações não salvas' : 'Tudo salvo'}</span></div>
      <div class="linha-botoes">
        <button class="btn primario" type="button" data-acao="ep-salvar" ${st.etPriAlteradas ? '' : 'disabled'}>Salvar</button>
        <button class="btn" type="button" data-acao="ep-descartar" ${st.etPriAlteradas ? '' : 'disabled'}>Descartar alterações</button>
      </div>
    </section>`;
  }

  function marcarEtPriAlteradas() {
    st.etPriAlteradas = true;
    const e = $('#ep-estado'); if (e) { e.textContent = 'Alterações não salvas'; e.className = 'small alterado'; }
    for (const a of ['ep-salvar', 'ep-descartar']) { const b = document.querySelector(`[data-acao="${a}"]`); if (b) b.disabled = false; }
  }

  function editarEtiquetaPrioridade(el) {
    const x = (st.rascEtPri || [])[Number(el.dataset.epi)];
    if (!x) return;
    x[el.dataset.epcampo] = el.value;
    marcarEtPriAlteradas();
    if (el.dataset.epcampo === 'k') render(); // troca o texto de ajuda do campo
  }

  async function acaoEtiquetasPrioridade(acao, alvo) {
    const lista = st.rascEtPri || (st.rascEtPri = []);
    if (acao === 'ep-incluir') {
      lista.push({ k: 'classe', e: '', t: 'urgente', st: '' }); marcarEtPriAlteradas(); render();
      const el = document.getElementById('ep-e-' + (lista.length - 1)); if (el) el.focus();
    } else if (acao === 'ep-remover') {
      lista.splice(Number(alvo.dataset.i), 1); marcarEtPriAlteradas(); render();
    } else if (acao === 'ep-descartar') {
      st.rascEtPri = clonar(st.etiquetasPrioridade); st.etPriAlteradas = false; render();
      toast('Alterações descartadas.');
    } else if (acao === 'ep-salvar') {
      const itens = [], vistos = new Set(), repetidas = [], naoAchadas = [];
      for (const x of lista) {
        const texto = String(x.e || '').trim();
        if (!texto) continue;
        const t = x.t === 'prioritaria' ? 'prioritaria' : 'urgente';
        let item, chave;
        if (x.k === 'classe') {
          // Texto não mexido: reconverte pelo código gravado (o nome acompanha a tabela). Texto mudado: converte pelo que foi digitado.
          const c = (x.cod != null && texto === String(x.d || '').trim() && R.reconverterClasse(x, st.classesProc)) || R.resolverClasse(texto, st.classesProc);
          if (!c) { naoAchadas.push(texto); continue; }
          item = { k: 'classe', e: c.d, cod: c.cod, d: c.d, s: c.s, t };
          chave = 'classe|' + c.cod;
        } else {
          item = { k: 'etiqueta', e: texto, t };
          chave = 'etiqueta|' + R.normTexto(texto);
        }
        // "Vale para": sem setor = todos. A mesma classe ou etiqueta pode ter uma linha por setor.
        if (x.st) item.st = x.st;
        chave += '|' + (x.st || '');
        if (vistos.has(chave)) repetidas.push(item.e);
        vistos.add(chave);
        itens.push(item);
      }
      if (naoAchadas.length) { toast('Classe não cadastrada: ' + naoAchadas.slice(0, 3).join('; ') + '. Só valem as classes da tabela de classes (as que já apareceram nos relatórios do BI e do PJe+R).'); return; }
      if (repetidas.length) { toast('Cadastro repetido: ' + repetidas.slice(0, 3).join('; ') + '. Deixe só uma linha para cada classe ou etiqueta em cada setor antes de salvar.'); return; }
      const { error } = await st.sb.from('config').upsert({ chave: 'etiquetas_prioridade', valor: { itens }, atualizado_em: iso(Date.now()), atualizado_por: st.email }, { onConflict: 'chave' });
      if (error) throw error;
      st.etPriAlteradas = false;
      await P.carregar();
      // A prévia do upload aberta acompanha a regra nova, sem reler o arquivo.
      const imp = st.importacao;
      if (imp && imp.itens && imp.resultado) { imp.resultado = R.prepararLista(imp.itens, st.mapaTarefas, st.config, imp.pessoaFixa || null, st.etiquetasPrioridade); imp.confirmando = false; }
      render();
      toast('Cadastro salvo. Vale a partir da próxima lista do PJe enviada.');
    }
  }

  // ---------- configuração: pessoas (com e-mail e perfil), outros acessos, exceções e divisão por setor ----------
  function painelConfig() {
    const c = st.rascunho;
    const sel = (id, valor, vazio) => `<select id="${id}">${opcoesPessoasDe(c.pessoas, valor, vazio)}</select>`;
    const pessoasH = (c.pessoas || []).map((p, i) => `<div class="pessoa-cfg">
      <input type="text" id="cfg-p-nome-${i}" value="${esc(p.nome)}" aria-label="Nome">
      <select id="cfg-p-tipo-${i}" aria-label="Perfil">${opcoesTipo(p.tipo)}</select>
      <input type="text" id="cfg-p-email-${i}" value="${esc(p.email || '')}" aria-label="E-mail Google" inputmode="email" autocomplete="off" placeholder="E-mail Google (Gmail)">
      <button class="btn" type="button" data-acao="cfg-remover-pessoa" data-i="${i}">Remover</button>
      ${p.tipo === 'diretor' ? `<label class="small ver-prod" data-balao="Também vê Metas CNJ, Produtividade, Processos Parados e Inspeção da 11ª Vara (seletor de vara)" aria-description="Também vê Metas CNJ, Produtividade, Processos Parados e Inspeção da 11ª Vara (seletor de vara)"><input type="checkbox" id="cfg-p-v11-${i}"${(p.varas || []).includes('11V') ? ' checked' : ''}> Vê também a 11ª Vara</label>` : ''}
      ${p.tipo === 'eventual' ? `<div class="marcar-cfg eventual-setores" role="group" aria-label="Setores de ${esc(p.nome)}"><span class="small muted">Setores em que trabalha (além dos compartilhados em que estiver marcado):</span>${SETORES.map(([id, n]) => `<label><input type="checkbox" id="cfg-p-set-${i}-${id}"${(Array.isArray(p.setores) ? p.setores : R.SETORES_EVENTUAL_PADRAO).includes(id) ? ' checked' : ''}> ${n}</label>`).join('')}</div>` : ''}</div>`).join('');
    const outros = st.rascOutros || [];
    const opcPerfil = sel => PERFIS_OUTROS.map(id => `<option value="${id}"${sel === id ? ' selected' : ''}>${PERFIS[id]}${id === 'diretor' ? ' (só 11ª Vara)' : ''}</option>`).join('');
    const outrosH = outros.map((o, i) => {
      const eu = o.email === st.email;
      return `<div class="acesso-cfg">
      <input type="text" id="cfg-o-nome-${i}" value="${esc(o.nome)}" aria-label="Nome">
      <span class="perfil-cel"><select id="cfg-o-perfil-${i}" aria-label="Perfil" ${eu ? 'disabled' : ''}>${opcPerfil(o.perfil)}</select>${o.perfil === 'magistrado' ? `<select id="cfg-o-mag-${i}" aria-label="Magistrado(a): titular ou substituta"><option value=""${!o.magistrado ? ' selected' : ''}>Não definido</option><option value="T"${o.magistrado === 'T' ? ' selected' : ''}>Titular</option><option value="S"${o.magistrado === 'S' ? ' selected' : ''}>Substituta</option></select>` : ''}${o.perfil === 'visitante' ? `<label class="small ver-prod" data-balao="Abre também a área Produtividade da Vara (dados por pessoa) para este Visitante" aria-description="Abre também a área Produtividade da Vara (dados por pessoa) para este Visitante"><input type="checkbox" id="cfg-o-prod-${i}"${o.verProd ? ' checked' : ''}> Vê a Produtividade</label>` : ''}${PERFIS_COM_VARA.includes(o.perfil) ? caixasVara('cfg-o-' + i, o, o.perfil === 'diretor') : ''}</span>
      <input type="text" id="cfg-o-email-${i}" value="${esc(o.email || '')}" aria-label="E-mail Google" inputmode="email" autocomplete="off" placeholder="E-mail Google (Gmail)" ${eu ? 'disabled' : ''}>
      <button class="btn" type="button" data-acao="cfg-remover-outro" data-i="${i}" ${eu ? 'disabled data-balao="Seu próprio acesso não pode ser removido" data-balao-dir="dir" aria-description="Seu próprio acesso não pode ser removido"' : ''}>Remover</button></div>`;
    }).join('');
    // "Um responsável (compartilhado)" (01/12/2026): a lista fica na fila do responsável; quem está marcado em "Compartilha com"
    // (servidores e servidores eventuais, menos o responsável) vê e trabalha os mesmos processos, e as urgências do grupo são de todos.
    const servidoresCfg = (c.pessoas || []).map((p, i) => [p, i]).filter(([p]) => ['servidor', 'eventual'].includes(p.tipo || 'servidor'));
    const setoresH = SETORES.map(([id, nome]) => {
      const s = (c.setores || {})[id] || { modo: 'fixo', responsavel: '' };
      const membrosS = new Set(s.pessoas || []);
      const corpo = s.modo === 'digito'
        ? `<div class="digitos">${Array.from({ length: 10 }, (_, d) => `<label><b>Dígito ${d}</b>${sel(`cfg-s-${id}-${d}`, (s.faixas || [])[d] || '', '—')}</label>`).join('')}</div>`
        : s.modo === 'compartilhado'
        ? `<label class="campo"><span>Responsável</span>${sel(`cfg-s-${id}-resp`, s.responsavel || '', 'Escolha')}</label>
          <p class="small muted">Os processos de ${esc(nome)} ficam na fila do responsável. Quem estiver marcado em “Compartilha com” vê e trabalha a mesma lista, e as urgências de qualquer pessoa do grupo aparecem para todos. Quem concluiu, anotou ou enviou fica registrado em cada processo; na aba Geral aparece só o responsável.</p>
          <div class="marcar-cfg" role="group" aria-label="Compartilha com"><span class="small muted">Compartilha com:</span>${servidoresCfg.filter(([p]) => p.id !== s.responsavel).map(([p, i]) => `<label><input type="checkbox" id="cfg-s-${id}-m-${i}"${membrosS.has(p.id) ? ' checked' : ''}> ${esc(p.nome)}${p.tipo === 'eventual' ? ' <span class="muted small">(eventual)</span>' : ''}</label>`).join('') || '<span class="small muted">Cadastre os servidores em “Pessoas com fila”.</span>'}</div>`
        : `<label class="campo"><span>Responsável</span>${sel(`cfg-s-${id}-resp`, s.responsavel || '', 'Escolha')}</label>`;
      return `<div class="setor-cfg"><div class="linha-botoes"><h3>${nome}</h3>
        <select id="cfg-s-${id}-modo" aria-label="Forma de divisão de ${nome}"><option value="digito"${s.modo === 'digito' ? ' selected' : ''}>Dividir por dígito</option><option value="fixo"${s.modo !== 'digito' && s.modo !== 'compartilhado' ? ' selected' : ''}>Um responsável</option><option value="compartilhado"${s.modo === 'compartilhado' ? ' selected' : ''}>Um responsável (compartilhado)</option></select></div>${corpo}</div>`;
    }).join('');
    const regrasH = (c.regrasClasse || []).map((r, i) => `<div class="regra">
      <select id="cfg-r-campo-${i}" aria-label="Verificar"><option value="classe"${r.campo !== 'etiqueta' ? ' selected' : ''}>Classe</option><option value="etiqueta"${r.campo === 'etiqueta' ? ' selected' : ''}>Etiqueta</option></select>
      <input type="text" id="cfg-r-padrao-${i}" value="${esc(r.padrao)}" aria-label="Siglas ou etiquetas" placeholder="Siglas ou nomes, separados por |">
      <select id="cfg-r-resp-${i}" aria-label="Destino">${opcoesPessoasDe(c.pessoas, r.setorDestino ? '' : r.responsavel || '', 'Destino')}<optgroup label="Mudar para o setor (segue a divisão dele)">${SETORES.map(([id, n]) => `<option value="setor:${id}"${r.setorDestino === id ? ' selected' : ''}>Setor: ${n}</option>`).join('')}</optgroup></select>
      <select id="cfg-r-setor-${i}" aria-label="Vale para"><option value="">Todos os setores</option>${SETORES.map(([id, n]) => `<option value="${id}"${(r.setores || [])[0] === id ? ' selected' : ''}>Só ${n}</option>`).join('')}</select>
      <button class="btn" type="button" data-acao="cfg-remover-regra" data-i="${i}">Remover</button>
      <input type="text" class="regra-tarefas" id="cfg-r-tarefas-${i}" value="${esc(r.tarefas || '')}" aria-label="Só nas tarefas" placeholder="Só nas tarefas (opcional): nomes como no PJe, separados por |"></div>`).join('');
    const visoesH = (c.visoes || []).map((v, i) => `<div class="regra">
      <select id="cfg-v-tipo-${i}" aria-label="Filtrar por"><option value="setor"${v.tipo === 'setor' ? ' selected' : ''}>Setor</option><option value="classe"${v.tipo === 'classe' ? ' selected' : ''}>Só as classes</option><option value="semclasse"${v.tipo === 'semclasse' ? ' selected' : ''}>Todas menos as classes</option></select>
      ${v.tipo === 'setor'
        ? `<select id="cfg-v-valor-${i}" aria-label="Setor">${SETORES.map(([id, n]) => `<option value="${id}"${v.valor === id ? ' selected' : ''}>${n}</option>`).join('')}</select>`
        : `<input type="text" id="cfg-v-valor-${i}" value="${esc(v.valor || '')}" aria-label="Siglas das classes" placeholder="Siglas separadas por |">`}
      ${sel(`cfg-v-pessoa-${i}`, v.pessoa || '', 'Pessoa')}
      <input type="text" id="cfg-v-nome-${i}" value="${esc(v.nome || '')}" aria-label="Nome da visão" placeholder="Nome que aparece no filtro" maxlength="40">
      <button class="btn" type="button" data-acao="cfg-remover-visao" data-i="${i}">Remover</button></div>`).join('');
    const etiquetasH = (c.etiquetasFiltro || []).map((x, i) => `<div class="regra et-setor">
      <input type="text" id="cfg-et-${i}" value="${esc(x.e)}" aria-label="Etiqueta" placeholder="# RPV - 01. Expedir">
      <select id="cfg-ets-${i}" aria-label="Setor em que a etiqueta vale">${SETORES.map(([id, n]) => `<option value="${id}"${x.s === id ? ' selected' : ''}>${n}</option>`).join('')}</select>
      <button class="btn" type="button" data-acao="cfg-remover-etiqueta" data-i="${i}">Remover</button></div>`).join('');
    const etDirH = (c.etiquetasDiretor || []).map((x, i) => `<div class="regra dir-etiqueta">
      <input type="text" id="cfg-ed-${i}" value="${esc(x.e)}" aria-label="Etiqueta" placeholder="Etiqueta exatamente como no PJe">
      <label class="small"><input type="checkbox" id="cfg-edu-${i}"${x.u ? ' checked' : ''}> Urgente</label>
      <button class="btn" type="button" data-acao="cfg-remover-etdir" data-i="${i}">Remover</button></div>`).join('');
    return `<section class="painel largo">
      <h2>Configuração</h2>
      <p>As mudanças valem para todos assim que você salvar. Urgência e prioridade de cada tarefa ficam na tabela “Tarefas do PJe”. Quem não tiver e-mail cadastrado recebe processos, mas não consegue entrar no painel.</p>
      <div class="cfg-sub" data-sub="pessoas">
        <h3>Pessoas com fila (servidores, estagiários, residentes e servidores eventuais) <span class="muted mono">${(c.pessoas || []).length}</span></h3>
        ${(c.pessoas || []).length ? '<div class="pessoa-cfg cab-cfg"><span>Nome</span><span>Perfil</span><span>E-mail Google</span><span></span></div>' : ''}
        ${pessoasH || '<p class="muted">Nenhuma pessoa cadastrada.</p>'}
        <div class="linha-botoes"><input type="text" id="cfg-nova-pessoa" placeholder="Nome da nova pessoa" aria-label="Nome da nova pessoa" value="${esc(st.novaPessoa || '')}">
          <select id="cfg-nova-tipo" aria-label="Perfil da nova pessoa">${opcoesTipo('servidor')}</select>
          <button class="btn" type="button" data-acao="cfg-add-pessoa">Adicionar pessoa</button></div>
      </div>
      <div class="cfg-sub" data-sub="outros">
        <h3>Outros acessos (sem fila própria) <span class="muted mono">${outros.length}</span></h3>
        <p class="small muted">Gestor, Magistrado(a) e Diretor de Secretaria veem todas as filas; Visitante vê o painel geral (com o filtro por servidor, RPV/precatório e minutas), as Metas CNJ, os Processos Parados, a Inspeção Integrada e a Ajuda, só para leitura (com "Vê a Produtividade" marcado, também a Produtividade da Vara). Só o Gestor acessa esta aba.</p>
        ${outros.length ? '<div class="acesso-cfg cab-cfg"><span>Nome</span><span>Perfil</span><span>E-mail Google</span><span></span></div>' : ''}
        ${outrosH}
        <div class="linha-botoes"><button class="btn" type="button" data-acao="cfg-add-outro">Adicionar acesso</button></div>
      </div>
      <div class="cfg-sub" data-sub="visoes">
        <h3>Visões por pessoa (filtros opcionais) <span class="muted mono">${(c.visoes || []).length}</span></h3>
        <p class="small muted">Para quem trabalha em mais de um setor ou tipo de processo: a pessoa ganha um filtro na própria fila, ao lado da busca. Ele só muda o que aparece na tela; a distribuição continua igual. O painel sempre abre completo, sem filtro. A opção “Painel completo” existe automaticamente.</p>
        ${visoesH}
        <div class="linha-botoes"><button class="btn" type="button" data-acao="cfg-add-visao">Adicionar visão</button></div>
      </div>
      <div class="cfg-sub" data-sub="etiquetas">
        <h3>Etiquetas para filtro (por setor) <span class="muted mono">${(c.etiquetasFiltro || []).length}</span></h3>
        <p class="small muted">Só as etiquetas listadas aqui são guardadas, e cada uma apenas nos processos de tarefas do setor escolhido ao lado (ex.: Pagamentos, Audiência, Perícia). Elas viram o filtro “Etiqueta” na fila e no painel geral. A mesma etiqueta pode ser cadastrada para mais de um setor. Escreva exatamente como no PJe (ex.: # RPV - 01. Expedir). Depois de incluir ou mudar uma etiqueta, envie o CSV completo de novo para ela passar a valer.</p>
        ${etiquetasH}
        <div class="linha-botoes"><button class="btn" type="button" data-acao="cfg-add-etiqueta">Adicionar etiqueta</button></div>
      </div>
      <div class="cfg-sub" data-sub="diretor">
        <h3>Fila do Diretor de Secretaria (por etiqueta) <span class="muted mono">${(c.etiquetasDiretor || []).length}</span></h3>
        <p class="small muted">Entra na fila do diretor todo processo que tiver pelo menos uma destas etiquetas, em qualquer tarefa ou setor, uma vez só, com a tarefa de chegada mais antiga. Cada processo mostra apenas as etiquetas desta lista que ele tem. As marcadas como “Urgente” colocam o processo em Urgências. Os processos saem da fila quando deixam de ter a etiqueta no CSV novo. Depois de mudar a lista, envie o CSV de novo. Cadastre o diretor em “Pessoas com fila”, com o perfil Diretor de Secretaria.</p>
        ${etDirH}
        <div class="linha-botoes"><button class="btn" type="button" data-acao="cfg-add-etdir">Adicionar etiqueta</button></div>
      </div>
      <div class="cfg-sub" data-sub="gestor">
        <h3>Gestor: nome e fila (por etiqueta)</h3>
        <p class="small muted">O nome aparece no painel como “Gestor (nome)”, por exemplo no menu “Enviar para” e em “Enviado por”. Em branco, aparece só “Gestor”.</p>
        <div class="linha-botoes"><label class="campo"><span>Nome do Gestor</span><input type="text" id="cfg-nome-gestor" maxlength="60" value="${esc(c.nomeGestor || '')}"></label></div>
        <p class="small muted">A fila do gestor, no topo desta aba, mostra os processos com esta etiqueta e os que servidores e o diretor enviarem para o gestor. Para mais de uma etiqueta, separe com | (ex.: Alberto - Acompanhar|# Secretaria - Cadastrar condenação de improbidade). Deixe em branco para usar só os envios.</p>
        <div class="regra so-etiqueta"><input type="text" id="cfg-etg" value="${esc(c.etiquetaGestor == null ? R.ETIQUETA_GESTOR_PADRAO : c.etiquetaGestor)}" aria-label="Etiqueta da fila do gestor" placeholder="${esc(R.ETIQUETA_GESTOR_PADRAO)}"></div>
      </div>
      <div class="cfg-sub" data-sub="retorno">
        <h3>Concluídos que continuam na tarefa</h3>
        <p class="small muted">Processo concluído que continua na mesma tarefa do PJe, com a mesma data de chegada, volta para a fila depois destes dias corridos, contados da conclusão, com o selo “Concluído em … e ainda na tarefa”. Vale também para quem enviou o processo a outra pessoa; não volta para quem o devolveu. Padrão: 15 e 30 dias.</p>
        <div class="linha-botoes retorno-cfg">
          <label class="campo"><span>Urgentes voltam após (dias)</span><input type="number" id="cfg-ret-urg" min="1" max="90" step="1" inputmode="numeric" value="${esc(String(c.retornoUrgente || 15))}"></label>
          <label class="campo"><span>Prioritários e demais voltam após (dias)</span><input type="number" id="cfg-ret-dem" min="1" max="90" step="1" inputmode="numeric" value="${esc(String(c.retornoDemais || 30))}"></label>
        </div>
      </div>
      <div class="cfg-sub" data-sub="magdia">
        <h3>Magistrado(a) por dia da semana</h3>
        <p class="small muted">Servidores e servidores eventuais abrem a Fila, o Geral e a Eventual só com os processos do(a) magistrado(a) escolhido(a) para o dia. É só o filtro de abertura: eles podem ligar o outro botão e ver todos. Não vale nas Metas CNJ nem nos outros perfis. Sábado e domingo abrem com os dois.</p>
        <div class="linha-botoes mag-dia-cfg">
          ${[1, 2, 3, 4, 5].map(d => { const v = (c.magPorDia || {})[d] || ''; return `<label class="campo"><span>${['', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'][d]}</span><select id="cfg-magdia-${d}">${[['', 'Os dois'], ['T', 'Só Titular'], ['S', 'Só Substituta']].map(([x, r]) => `<option value="${x}"${x === v ? ' selected' : ''}>${r}</option>`).join('')}</select></label>`; }).join('')}
        </div>
      </div>
      <div class="cfg-sub" data-sub="excecoes">
        <h3>Exceções por classe ou etiqueta <span class="muted mono">${(c.regrasClasse || []).length}</span></h3>
        <p class="small muted">Valem antes da divisão do setor, na ordem da lista (a primeira que casar decide). Classe: use a sigla do PJe+R (ex.: ACPCiv|ACIA); etiqueta: o texto completo (ex.: $ Ação civil pública). O destino pode ser uma pessoa ou um setor; no setor, o processo segue a divisão daquele setor. “Só nas tarefas” é opcional: em branco, a exceção vale para todas as tarefas. Com destino a uma pessoa e “Todos os setores”, a exceção também traz processos de tarefas fora dos setores do painel (sem setor ou sem cadastro na tabela).Depois de mudar uma exceção, envie a lista do PJe+R de novo para ela passar a valer.</p>
        ${regrasH}
        <div class="linha-botoes"><button class="btn" type="button" data-acao="cfg-add-regra">Adicionar exceção</button></div>
      </div>
      <div class="cfg-sub" data-sub="setores">
        <h3>Divisão por setor</h3>
        ${setoresH}
      </div>
      <div class="linha-botoes">
        <button class="btn primario" type="button" data-acao="cfg-salvar" ${st.gravando || !st.cfgAlterada ? 'disabled' : ''}>Salvar configuração</button>
        <button class="btn" type="button" data-acao="cfg-descartar" ${st.cfgAlterada ? '' : 'disabled'}>Descartar alterações</button>
        <span id="cfg-estado" class="small ${st.cfgAlterada ? 'alterado' : 'muted'}">${st.cfgAlterada ? 'Alterações não salvas' : 'Tudo salvo'}</span>
      </div>
    </section>`;
  }

  function opcoesPessoasDe(lista, selecionado, vazio) {
    const salvo = st.config; st.config = Object.assign({}, st.config || {}, { pessoas: lista || [] });
    const h = opcoesPessoas(selecionado, vazio);
    st.config = salvo;
    return h;
  }

  // Lê os campos do formulário de configuração para o rascunho (antes de redesenhar).
  function lerRascunho() {
    const c = st.rascunho; if (!c) return;
    const val = id => { const el = document.getElementById(id); return el ? el.value : null; };
    (c.pessoas || []).forEach((p, i) => {
      const nome = val(`cfg-p-nome-${i}`); if (nome != null && nome.trim()) p.nome = nome.trim();
      const tipo = val(`cfg-p-tipo-${i}`); if (tipo) p.tipo = tipo;
      const email = val(`cfg-p-email-${i}`); if (email != null) p.email = email.trim();
      const pv = document.getElementById(`cfg-p-v11-${i}`); if (pv) p.varas = varasDe(true, pv.checked);
      // Servidor eventual: setores marcados (as caixas só existem para quem já estava como eventual na tela).
      if (document.getElementById(`cfg-p-set-${i}-${SETORES[0][0]}`)) p.setores = SETORES.map(([id]) => id).filter(id => { const el = document.getElementById(`cfg-p-set-${i}-${id}`); return el && el.checked; });
    });
    (st.rascOutros || []).forEach((o, i) => {
      const nome = val(`cfg-o-nome-${i}`); if (nome != null) o.nome = nome.trim();
      const perfil = val(`cfg-o-perfil-${i}`); if (perfil) o.perfil = perfil;
      const mag = val(`cfg-o-mag-${i}`); if (mag != null) o.magistrado = mag;
      const pr = document.getElementById(`cfg-o-prod-${i}`); if (pr) o.verProd = pr.checked;
      const v2 = document.getElementById(`cfg-o-${i}-v2`), v11 = document.getElementById(`cfg-o-${i}-v11`);
      if (v2 && v11 && !v2.disabled) o.varas = varasDe(v2.checked, v11.checked);
      const email = val(`cfg-o-email-${i}`); if (email != null) o.email = email.trim();
    });
    (c.regrasClasse || []).forEach((r, i) => {
      const campo = val(`cfg-r-campo-${i}`); if (campo) r.campo = campo;
      const pad = val(`cfg-r-padrao-${i}`); if (pad != null) r.padrao = pad.trim();
      const resp = val(`cfg-r-resp-${i}`);
      if (resp != null) { const destino = resp.startsWith('setor:') ? resp.slice(6) : ''; r.setorDestino = destino; r.responsavel = destino ? '' : resp; }
      const s = val(`cfg-r-setor-${i}`); if (s != null) r.setores = s ? [s] : [];
      const tarefas = val(`cfg-r-tarefas-${i}`); if (tarefas != null) r.tarefas = tarefas.trim();
    });
    (c.etiquetasDiretor || []).forEach((x, i) => { const e = val(`cfg-ed-${i}`); if (e != null) x.e = e.trim(); const u = document.getElementById(`cfg-edu-${i}`); if (u) x.u = u.checked; });
    const etg = val('cfg-etg'); if (etg != null) c.etiquetaGestor = etg.trim();
    const ng = val('cfg-nome-gestor'); if (ng != null) c.nomeGestor = ng.trim();
    const ru = val('cfg-ret-urg'); if (ru != null) c.retornoUrgente = ru.trim() === '' ? null : Number(ru);
    const rd = val('cfg-ret-dem'); if (rd != null) c.retornoDemais = rd.trim() === '' ? null : Number(rd);
    // Magistrado(a) por dia: { 1..5: 'T' | 'S' } (dia de Date.getDay); "Os dois" não é gravado.
    if (document.getElementById('cfg-magdia-1')) {
      const md = {};
      for (const d of [1, 2, 3, 4, 5]) { const v = val(`cfg-magdia-${d}`); if (v === 'T' || v === 'S') md[d] = v; }
      c.magPorDia = md;
    }
    (c.etiquetasFiltro || []).forEach((x, i) => { const v = val(`cfg-et-${i}`), s = val(`cfg-ets-${i}`); if (v != null) x.e = v.trim(); if (s != null) x.s = s; });
    (c.visoes || []).forEach((v, i) => {
      const tipo = val(`cfg-v-tipo-${i}`); if (tipo) v.tipo = tipo;
      const valor = val(`cfg-v-valor-${i}`); if (valor != null) v.valor = valor.trim();
      const pessoa = val(`cfg-v-pessoa-${i}`); if (pessoa != null) v.pessoa = pessoa;
      const nome = val(`cfg-v-nome-${i}`); if (nome != null) v.nome = nome.trim();
    });
    c.setores = c.setores || {};
    for (const [id] of SETORES) {
      const modo = val(`cfg-s-${id}-modo`); if (!modo) continue;
      const atual = c.setores[id] || {};
      if (atual.modo === 'digito' && document.getElementById(`cfg-s-${id}-0`)) atual.faixas = Array.from({ length: 10 }, (_, d) => val(`cfg-s-${id}-${d}`) || '');
      if (atual.modo !== 'digito' && document.getElementById(`cfg-s-${id}-resp`)) atual.responsavel = val(`cfg-s-${id}-resp`) || '';
      // Quem compartilha: só lido se o setor já estava como compartilhado na tela (as caixas existem). O responsável não tem caixa.
      if (atual.modo === 'compartilhado' && document.getElementById(`cfg-s-${id}-resp`)) {
        atual.pessoas = (c.pessoas || []).filter((p, i) => { const el = document.getElementById(`cfg-s-${id}-m-${i}`); return el && el.checked; }).map(p => p.id);
      }
      atual.modo = modo;
      if (modo === 'digito' && !Array.isArray(atual.faixas)) atual.faixas = Array(10).fill('');
      c.setores[id] = atual;
    }
  }

  // Salva a configuração e sincroniza os e-mails (tabela `acesso`): quem sai da lista perde o acesso.
  async function salvarConfiguracao() {
    const c = st.rascunho, outros = st.rascOutros || [];
    c.regrasClasse = (c.regrasClasse || []).filter(r => r.padrao && (r.responsavel || r.setorDestino));
    c.visoes = (c.visoes || []).filter(v => v.pessoa && v.nome && v.valor);
    const vistosEt = new Set();   // a mesma etiqueta pode valer em mais de um setor; repetida no mesmo setor sai
    c.etiquetasFiltro = (c.etiquetasFiltro || []).filter(x => { const k = R.normTexto(x.e) + '|' + x.s; if (!x.e || vistosEt.has(k)) return false; vistosEt.add(k); return true; }).map(x => ({ e: x.e, s: x.s }));
    const vistosEd = new Set();
    c.etiquetasDiretor = (c.etiquetasDiretor || []).filter(x => { const k = R.normTexto(x.e); if (!k || vistosEd.has(k)) return false; vistosEd.add(k); return true; }).map(x => ({ e: x.e, u: !!x.u }));
    if (c.etiquetaGestor == null) c.etiquetaGestor = R.ETIQUETA_GESTOR_PADRAO;
    // Prazos de retorno dos concluídos: dias inteiros de 1 a 90 (vazio volta ao padrão de 15 e 30).
    for (const [k, padrao, rot] of [['retornoUrgente', 15, 'urgentes'], ['retornoDemais', 30, 'prioritários e demais']]) {
      if (c[k] == null) c[k] = padrao;
      if (!Number.isInteger(c[k]) || c[k] < 1 || c[k] > 90) { toast(`O prazo de retorno dos ${rot} deve ser um número inteiro de 1 a 90 dias.`); return; }
    }
    // "Um responsável (compartilhado)": responsável servidor; quem compartilha, servidores e eventuais cadastrados, sem o
    // responsável, e ao menos um (sem ninguém, use "Um responsável").
    const tipoCfg = id => ((c.pessoas || []).find(p => p.id === id) || {}).tipo || '';
    const podeCompartilhar = new Set((c.pessoas || []).filter(p => ['servidor', 'eventual'].includes(p.tipo || 'servidor')).map(p => p.id));
    for (const [id, nome] of SETORES) {
      const s = (c.setores || {})[id];
      if (!s || s.modo !== 'compartilhado') continue;
      if (!s.responsavel || (tipoCfg(s.responsavel) || 'servidor') !== 'servidor') { toast(`Escolha um servidor como responsável do setor ${nome}.`); return; }
      s.pessoas = (s.pessoas || []).filter(p => p !== s.responsavel && podeCompartilhar.has(p));
      if (!s.pessoas.length) { toast(`Marque ao menos uma pessoa em “Compartilha com” no setor ${nome}, ou escolha “Um responsável”.`); return; }
    }
    // Servidor eventual sem setor marcado não veria nada na aba Eventual.
    for (const p of c.pessoas || []) {
      if (p.tipo !== 'eventual') { delete p.setores; continue; }
      const membroDeAlgum = SETORES.some(([id]) => { const s = (c.setores || {})[id]; return s && s.modo === 'compartilhado' && (s.pessoas || []).includes(p.id); });   // compartilha um setor
      if (Array.isArray(p.setores) && !p.setores.length && !membroDeAlgum) { toast(`Marque ao menos um setor para ${p.nome}, que é servidor eventual.`); return; }
    }
    const desejados = [];
    const vistos = new Set();
    const checa = (nome, email, rotulo) => {
      if (!email) return null;
      const e = email.toLowerCase();
      if (!EMAIL_OK.test(e)) throw new Error(`E-mail inválido para ${rotulo || 'uma pessoa'}: ${email}`);
      if (vistos.has(e)) throw new Error(`O e-mail ${e} está repetido.`);
      vistos.add(e);
      return e;
    };
    try {
      for (const p of c.pessoas || []) {
        if (!p.nome) throw new Error('Há uma pessoa sem nome.');
        const e = checa(p.nome, p.email, p.nome);
        if (e) desejados.push({ email: e, nome: p.nome, perfil: p.tipo || 'servidor', pessoa_id: p.id, magistrado: null, ver_produtividade: false, varas: p.tipo === 'diretor' ? varasDe(true, (p.varas || []).includes('11V')) : ['2V'] });
      }
      for (const o of outros) {
        if (!o.email && !o.nome) continue;
        if (!o.nome) throw new Error('Há um acesso sem nome.');
        if (!o.email) throw new Error(`Informe o e-mail de ${o.nome}.`);
        // magistrado: 'T' (titular) ou 'S' (substituta), só para o perfil Magistrado(a); define o padrão do filtro das Metas
        // varas: Magistrado(a) e Visitante, as marcadas (ao menos uma); Diretor sem fila, só a 11ª; Gestor, as duas (o banco trata como as duas).
        const varas = o.perfil === 'diretor' ? ['11V'] : o.perfil === 'gestor' ? ['2V'] : (o.varas && o.varas.length ? o.varas : null);
        if (!varas) throw new Error(`Marque ao menos uma vara para ${o.nome}.`);
        desejados.push({ email: checa(o.nome, o.email, o.nome), nome: o.nome, perfil: o.perfil, pessoa_id: null, magistrado: o.perfil === 'magistrado' && (o.magistrado === 'T' || o.magistrado === 'S') ? o.magistrado : null, ver_produtividade: o.perfil === 'visitante' && !!o.verProd, varas });
      }
    } catch (e) { toast(e.message); return; }
    const eu = desejados.find(d => d.email === st.email);
    if (!eu || eu.perfil !== 'gestor') { toast('Mantenha o seu próprio e-mail cadastrado como Gestor, senão você perde o acesso a esta aba.'); return; }
    const sb = st.sb;
    st.gravando = true; render();
    try {
      const emails = new Set(desejados.map(d => d.email));
      const sair = st.acessos.filter(a => !emails.has(a.email)).map(a => a.email);
      if (sair.length) { const { error } = await sb.from('acesso').delete().in('email', sair); if (error) throw error; }
      if (desejados.length) { const { error } = await sb.from('acesso').upsert(desejados, { onConflict: 'email' }); if (error) throw error; }
      const valor = clonar(c);
      for (const p of valor.pessoas || []) { delete p.email; delete p.varas; }   // e-mail e varas ficam só na tabela de acessos   // e-mails ficam só na tabela de acessos, visível ao gestor
      const { error } = await sb.from('config').upsert({ chave: 'geral', valor, atualizado_em: iso(Date.now()), atualizado_por: st.email }, { onConflict: 'chave' });
      if (error) throw error;
      st.rascunho = null; st.rascOutros = null; st.cfgAlterada = false;
      await P.carregar();
      toast('Configuração salva.');
    } catch (e) { falha(e); }
    st.gravando = false; render();
  }

  // ---------- eventos ----------
  async function aoClicarGestao(ev) {
    const alvo = ev.target.closest('[data-acao]');
    if (!alvo) return;
    const acao = alvo.dataset.acao;
    if (acao === 'sec-ocultar') { alternarSecao(alvo); return; }
    if (acao.startsWith('cfg-')) lerRascunho();
    if (/^cfg-(add-(?!pessoa)|remover-)/.test(acao)) st.cfgAlterada = true;
    const c = st.rascunho;
    try {
      if (acao.startsWith('tf-')) await acaoTarefas(acao, alvo);
      else if (acao.startsWith('ep-')) await acaoEtiquetasPrioridade(acao, alvo);
      else if (acao === 'gravar-importacao') {
        // Com tarefas sem cadastro no relatório, o primeiro clique só pede confirmação; o segundo grava.
        const imp = st.importacao, sc = (imp && imp.resultado && imp.resultado.semCadastro) || [];
        if (sc.length && !imp.confirmando) { imp.confirmando = true; render(); }
        else await gravarImportacao();
      }
      else if (acao === 'voltar-importacao') { if (st.importacao) st.importacao.confirmando = false; render(); }
      else if (acao === 'cancelar-importacao') { st.importacao = null; render(); }
      else if (acao === 'pedir-remocao') { st.confirmarRemocao = Number(alvo.dataset.id); render(); }
      else if (acao === 'remover-urgencia') {
        const { error } = await st.sb.from('urgencias').delete().eq('id', Number(alvo.dataset.id));
        if (error) throw error;
        st.confirmarRemocao = null; toast('Urgência removida.'); await P.carregar(); render();
      }
      else if (acao === 'liberar-fixo') {
        const resumo = clonar(st.resumo || {}); if (resumo.fixos) delete resumo.fixos[alvo.dataset.p];
        const { error } = await st.sb.from('config').upsert({ chave: 'resumo', valor: resumo, atualizado_em: iso(Date.now()), atualizado_por: st.email }, { onConflict: 'chave' });
        if (error) throw error;
        toast('Na próxima lista completa, essa pessoa volta a receber pelas regras.'); await P.carregar(); render();
      }
      else if (acao === 'limpar') await limpar();
      else if (acao === 'cfg-add-pessoa') {
        const nome = $('#cfg-nova-pessoa').value.trim();
        if (!nome) { toast('Digite o nome da pessoa.'); return; }
        let id = R.slug(nome), n = 2;
        while ((c.pessoas || []).some(p => p.id === id)) id = R.slug(nome) + '-' + n++;
        c.pessoas = (c.pessoas || []).concat({ id, nome, tipo: $('#cfg-nova-tipo').value, email: '' });
        st.novaPessoa = ''; st.cfgAlterada = true; render();
      }
      else if (acao === 'cfg-remover-pessoa') { c.pessoas.splice(Number(alvo.dataset.i), 1); render(); }
      else if (acao === 'cfg-add-outro') { st.rascOutros = (st.rascOutros || []).concat({ nome: '', email: '', perfil: 'magistrado' }); render(); }
      else if (acao === 'cfg-remover-outro') { st.rascOutros.splice(Number(alvo.dataset.i), 1); render(); }
      else if (acao === 'cfg-add-regra') { c.regrasClasse = (c.regrasClasse || []).concat({ campo: 'classe', padrao: '', responsavel: '', setorDestino: '', setores: [], tarefas: '' }); render(); }
      else if (acao === 'cfg-add-visao') { c.visoes = (c.visoes || []).concat({ pessoa: '', nome: '', tipo: 'setor', valor: 'triagem' }); render(); }
      else if (acao === 'cfg-add-etdir') { c.etiquetasDiretor = (c.etiquetasDiretor || []).concat({ e: '', u: false }); render(); }
      else if (acao === 'cfg-remover-etdir') { c.etiquetasDiretor.splice(Number(alvo.dataset.i), 1); render(); }
      else if (acao === 'cfg-add-etiqueta') { c.etiquetasFiltro = (c.etiquetasFiltro || []).concat({ e: '', s: 'pagamentos' }); render(); }
      else if (acao === 'cfg-remover-etiqueta') { c.etiquetasFiltro.splice(Number(alvo.dataset.i), 1); render(); }
      else if (acao === 'cfg-remover-visao') { c.visoes.splice(Number(alvo.dataset.i), 1); render(); }
      else if (acao === 'cfg-remover-regra') { c.regrasClasse.splice(Number(alvo.dataset.i), 1); render(); }
      else if (acao === 'cfg-descartar') { st.rascunho = null; st.rascOutros = null; st.cfgAlterada = false; render(); toast('Alterações descartadas.'); }
      else if (acao === 'cfg-salvar') await salvarConfiguracao();
    } catch (e) { falha(e); }
  }

  const v = $('#v-gestao');
  v.addEventListener('click', aoClicarGestao);
  v.addEventListener('submit', e => { if (e.target.id === 'form-urgencia') aoIncluirUrgencia(e); else e.preventDefault(); });
  // Depois de qualquer digitação ou mudança, confere de novo quais painéis têm algo para gravar
  // (os outros arquivos acendem os próprios botões no mesmo evento, por isso o setTimeout).
  for (const tipo of ['input', 'change']) v.addEventListener(tipo, () => setTimeout(marcarPendentes, 0));
  v.addEventListener('change', e => {
    const id = e.target.id;
    if (campoCfg(e.target)) marcarCfgAlterada();
    if (id === 'imp-arquivo' || id === 'imp-destino') prepararImportacao();
    else if (e.target.dataset.prazo) gravarPrazoDados(e.target.dataset.prazo, e.target.value);
    else if (e.target.dataset.epcampo) editarEtiquetaPrioridade(e.target);
    else if (e.target.dataset.campo && e.target.dataset.i != null) editarTarefa(e.target);
    else if (id === 'tf-filtro-painel') { st.filtroTabela.painel = e.target.value; render(); }
    else if (id === 'urg-setor') sugerirResponsavel();
    else if (id === 'urg-resp' || id === 'urg-motivo') st.novaUrgencia = Object.assign(st.novaUrgencia || {}, { responsavel: $('#urg-resp').value, motivo: $('#urg-motivo').value });
    else if (/^cfg-s-.*-modo$/.test(id) || /^cfg-o-perfil-\d+$/.test(id) || /^cfg-p-tipo-\d+$/.test(id) || (/^cfg-s-.*-resp$/.test(id) && document.querySelector(`[id^="${id.slice(0, -4)}m-"]`))) { lerRascunho(); render(); }   // o perfil Magistrado(a) mostra o seletor titular/substituta; o Visitante, a caixa "Vê a Produtividade"; o Servidor eventual, as caixas de setores
    else if (/^cfg-v-tipo-\d+$/.test(id)) {
      lerRascunho();
      const v = st.rascunho.visoes[Number(id.split('-').pop())];
      if (v.tipo === 'setor' && !SETORES.some(([s]) => s === v.valor)) v.valor = 'triagem';
      else if (v.tipo !== 'setor' && SETORES.some(([s]) => s === v.valor)) v.valor = '';
      render();
    }
  });
  let tfBuscaTimer = null;
  v.addEventListener('input', e => {
    if (campoCfg(e.target)) marcarCfgAlterada();
    if (e.target.id === 'urg-numero') sugerirResponsavel();
    else if (e.target.id === 'tf-busca') { clearTimeout(tfBuscaTimer); tfBuscaTimer = setTimeout(() => { st.filtroTabela.busca = e.target.value; render(); }, 200); }
    else if (e.target.dataset.epcampo && e.target.type === 'text') editarEtiquetaPrioridade(e.target);
    else if (e.target.dataset.campo && (e.target.type === 'text' || e.target.type === 'number')) editarTarefa(e.target);
  });
})();
