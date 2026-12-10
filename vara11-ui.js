/* 11ª Vara no Painel do Gestor (dezembro de 2026): envio da lista do PJe+R da 11ª (sem filas nem atribuição a servidores)
   e a tabela "Tarefas do PJe: 11ª Vara" (cada tarefa num dos 4 setores principais ou num dos demais setores). Aparecem quando o seletor de vara da
   barra verde está na 11ª. A lista vai para vara_lista (um registro por vara); a regra está em R.prepararLista11 (regras.js). */
(function () {
  'use strict';
  const P = window.PAINEL;
  if (!P || !P.render) return;
  const { st, R, esc, toast, falha, iso, dataHoraBR } = P;
  const $ = sel => document.querySelector(sel);
  const render = () => P.render();
  const nBR = n => Number(n || 0).toLocaleString('pt-BR');
  const clonar = o => JSON.parse(JSON.stringify(o));
  const SETORES_11 = R.SETORES_11;
  const TODOS_11 = [...SETORES_11, ...R.OUTROS_SETORES_11.map(n => [n, n])];
  const SEM_TAREFA = '(sem tarefa)';

  // ---------- envio da lista do PJe+R da 11ª ----------
  async function lerArquivo(arquivo) {
    const buf = await arquivo.arrayBuffer();
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder('windows-1252').decode(buf); }
  }

  // Números da lista mais recente da 2ª Vara (filas e processos de fora das filas), para conferir se o arquivo não é dela.
  async function numerosDa2V() {
    const nums = [];
    for (const r of st.filas || []) for (const it of r.itens || []) nums.push({ n: it.n });
    try {
      const { data, error } = await st.sb.from('fora_vara').select('itens').eq('id', 1).maybeSingle();
      if (error) throw error;
      for (const it of (data && data.itens) || []) nums.push({ n: it.n });
    } catch (e) { console.warn('Não consegui ler a lista da 2ª Vara para a conferência.', e); }
    return nums;
  }

  P.prepararImportacao11 = async function () {
    const input = $('#imp-arquivo');
    const arquivo = input && input.files && input.files[0];
    st.importacao = { vara: '11V' };
    if (!arquivo) { render(); return; }
    try {
      if (!st.tarefas11.length) throw new Error('A tabela “Tarefas do PJe: 11ª Vara” está vazia. Cadastre as tarefas em Configurações (com a 11ª Vara escolhida) antes de enviar a lista.');
      const lido = R.lerCsv(await lerArquivo(arquivo));
      const fr = R.fracaoDaOutraVara(lido.itens, await numerosDa2V());
      if (fr > 0.5) throw new Error(`${Math.round(fr * 100)}% dos processos deste arquivo estão na lista da 2ª Vara: parece ser a lista da 2ª. Troque o perfil no PJe para a 11ª Vara e extraia de novo.`);
      Object.assign(st.importacao, { arquivo: arquivo.name, lidos: lido.itens.length, semData: lido.semData, itens: lido.itens, resultado: R.prepararLista11(lido.itens, st.tarefas11) });
    } catch (e) { st.importacao.erro = e.message || 'Não consegui ler o arquivo.'; }
    render();
  };

  P.painelImportar11 = function () {
    const imp = st.importacao || {};
    let previa = '';
    if (imp.erro) previa = `<div class="aviso erro">${esc(imp.erro)}</div>`;
    else if (imp.resultado) {
      const r = imp.resultado;
      const setores = [...SETORES_11.map(x => x[0]), ...R.setoresExtras11(Object.keys(r.porSetor))].filter(id => r.porSetor[id]).map(id => `${esc(R.nomeSetor11(id))}: <b class="mono">${nBR(r.porSetor[id])}</b>`).join(' · ');
      const sc = r.semCadastro || [];
      const semCad = sc.length ? `<div class="aviso novo"><b>${sc.length} ${sc.length === 1 ? 'tarefa sem cadastro' : 'tarefas sem cadastro'}</b> na tabela da 11ª, com ${nBR(r.semCadastroProcessos)} ${r.semCadastroProcessos === 1 ? 'processo' : 'processos'}. Esses processos entram nos Parados como “Sem cadastro” até a tarefa ganhar um setor.
        <div class="tabela-wrap"><table><thead><tr><th>Tarefa</th><th>Processos</th><th></th></tr></thead><tbody>${sc.slice(0, 15).map(x => `<tr><td>${esc(x.t)}</td><td class="n">${x.n}</td><td>${x.t === SEM_TAREFA ? '' : `<button class="btn discreto" type="button" data-acao="v11-cadastrar" data-t="${esc(x.t)}">Cadastrar</button>`}</td></tr>`).join('')}${sc.length > 15 ? `<tr><td colspan="3" class="muted small">… e mais ${sc.length - 15}.</td></tr>` : ''}</tbody></table></div>
        <div class="linha-botoes"><button class="btn" type="button" data-acao="v11-cadastrar-todas">Cadastrar todas</button></div></div>` : '';
      const confirmar = imp.confirmando && sc.length, nSc = r.semCadastroProcessos;
      previa = `<div class="previa">
        <div><b>${nBR(imp.lidos)} linhas lidas</b> em “${esc(imp.arquivo)}”: <b class="mono">${nBR(r.processos)}</b> processos.</div>
        <div class="small">Por setor: ${setores || '—'}</div>
        <div class="small muted">${r.semSetor ? `${nBR(r.semSetor)} em tarefas cadastradas sem setor. ` : ''}${imp.semData ? `${nBR(imp.semData)} sem data de chegada.` : ''}</div>
        ${semCad}
        ${confirmar ? `<div class="aviso erro"><b>${sc.length} ${sc.length === 1 ? 'tarefa e' : 'tarefas e'} ${nBR(nSc)} ${nSc === 1 ? 'processo continuam' : 'processos continuam'} sem cadastro</b> e ficarão como “Sem cadastro”. Gravar mesmo assim?</div>` : ''}
        <div class="linha-botoes">
          <button class="btn ${confirmar ? 'perigo' : 'primario'}" type="button" data-acao="v11-gravar" ${st.gravando || !r.processos ? 'disabled' : ''}>${st.gravando ? 'Gravando…' : confirmar ? 'Gravar mesmo assim' : 'Gravar e substituir a lista da 11ª'}</button>
          ${confirmar ? '<button class="btn" type="button" data-acao="voltar-importacao">Voltar</button>' : ''}
          <button class="btn" type="button" data-acao="cancelar-importacao">Cancelar</button>
        </div>
      </div>`;
    }
    const semTabela = !st.tarefas11.length ? '<div class="aviso erro">Cadastre a tabela “Tarefas do PJe: 11ª Vara” (em Configurações, com a 11ª Vara escolhida) antes de enviar a lista: é ela que diz o setor de cada processo.</div>' : '';
    return `<section class="painel">
      <h2>Enviar relatório do PJe+R · 11ª Vara Federal</h2>
      <p><b>Antes de extrair, troque o perfil no PJe para a 11ª Vara.</b> O painel confere: se a maior parte dos processos estiver na lista da 2ª Vara, o arquivo é recusado. Na 11ª não há filas nem atribuição a servidores; o setor de cada processo vem da tarefa em que está: os 4 principais (Secretaria JEF, Secretaria Comum, Assessoria JEF e Assessoria Comum) ou um dos demais setores. A lista serve às Metas CNJ, aos Processos Parados e à Inspeção Integrada da 11ª, e cada envio substitui o anterior.</p>
      ${semTabela}
      <label class="campo"><span>Arquivo CSV</span><input type="file" id="imp-arquivo" accept=".csv,text/csv,text/plain"></label>
      ${previa}
    </section>`;
  };

  async function gravar11() {
    const imp = st.importacao; if (!imp || !imp.resultado || st.gravando || st.vara !== '11V') return;
    st.gravando = true; render();
    try {
      const r = imp.resultado;
      const { error } = await st.sb.from('vara_lista').upsert({ vara: '11V', itens: r.itens, parados: r.parados, importado_em: iso(Date.now()), atualizado_por: st.email }, { onConflict: 'vara' });
      if (error) throw error;
      // Lembrete em "Tarefas do PJe · 11ª Vara": o que ficou sem cadastro neste envio. A falha aqui não desfaz a lista gravada.
      const res = await st.sb.from('config').upsert({ chave: 'resumo_11v', valor: { semCadastro: (r.semCadastro || []).slice(0, 50), semCadastroEm: Date.now() }, atualizado_em: iso(Date.now()), atualizado_por: st.email }, { onConflict: 'chave' });
      if (res.error) console.warn('Não consegui guardar o lembrete das tarefas sem cadastro da 11ª.', res.error);
      st.importacao = null;
      if (P.varaListaMudou) P.varaListaMudou();
      toast(`Lista da 11ª Vara gravada: ${nBR(r.processos)} processos.`);
      st.gravando = false;
      await P.carregar();
    } catch (e) { falha(e); }
    st.gravando = false; render();
  }

  // ---------- tabela "Tarefas do PJe: 11ª Vara" ----------
  const ft = { busca: '', setor: '' };
  const valido = s => TODOS_11.some(([id]) => id === s);
  const rasc = () => st.rascTarefas11 || (st.rascTarefas11 = clonar(st.tarefas11 || []));
  function marcarAlterada() {
    st.tarefas11Alteradas = true;
    const e = $('#v11-estado'); if (e) { e.textContent = 'Alterações não salvas'; e.className = 'small alterado'; }
    for (const a of ['v11-salvar', 'v11-descartar']) { const b = document.querySelector(`[data-acao="${a}"]`); if (b) b.disabled = false; }
  }
  P.painelTarefas11 = function () {
    const lista = rasc();
    const busca = R.normTexto(ft.busca);
    const vis = lista.map((t, i) => [t, i]).filter(([t]) => (!busca || R.normTexto(t.tarefa).includes(busca)) && (!ft.setor || (ft.setor === '-' ? !valido(t.painel) : t.painel === ft.setor)));
    const op = sel => ([id, n]) => `<option value="${esc(id)}"${sel === id ? ' selected' : ''}>${esc(n)}</option>`;
    const opc = sel => `<option value=""${!valido(sel) ? ' selected' : ''}>Sem setor</option>` + SETORES_11.map(op(sel)).join('')
      + `<optgroup label="Demais setores">${TODOS_11.slice(SETORES_11.length).map(op(sel)).join('')}</optgroup>`;
    const linhas = vis.map(([t, i]) => `<tr>
      <td><input type="text" id="v11-tarefa-${i}" data-v11i="${i}" data-v11campo="tarefa" value="${esc(t.tarefa)}" aria-label="Tarefa"></td>
      <td><select id="v11-painel-${i}" data-v11i="${i}" data-v11campo="painel" aria-label="Setor na 11ª Vara">${opc(t.painel)}</select></td>
      <td><button class="btn discreto" type="button" data-acao="v11-excluir" data-i="${i}">Excluir</button></td></tr>`).join('');
    const nSet = lista.filter(t => valido(t.painel)).length;
    const contFiltro = id => lista.filter(t => (id === '-' ? !valido(t.painel) : t.painel === id)).length;
    const opFiltro = ids => ids.filter(([id]) => contFiltro(id) || ft.setor === id).map(([id, n]) => `<option value="${esc(id)}"${ft.setor === id ? ' selected' : ''}>${esc(n)} (${contFiltro(id)})</option>`).join('');
    const filtroExtras = opFiltro([...TODOS_11.slice(SETORES_11.length), ['-', 'Sem setor']]);
    // Lembrete: tarefas do último envio da lista que ainda não estão na tabela (o rascunho conta). Some sozinho quando forem cadastradas.
    const pend = pendentesDoEnvio();
    const lembrete = pend.length ? `<div class="aviso novo"><b>${pend.length} ${pend.length === 1 ? 'tarefa do último envio ainda sem cadastro' : 'tarefas do último envio ainda sem cadastro'}</b>${st.resumo11.semCadastroEm ? ` (${dataHoraBR(st.resumo11.semCadastroEm)})` : ''}: os processos delas aparecem como “Sem cadastro”. ${pend.slice(0, 8).map(x => `${esc(x.t)} (${nBR(x.n)}) <button class="btn discreto" type="button" data-acao="v11-lembrete" data-t="${esc(x.t)}">Cadastrar</button>`).join(' · ')}${pend.length > 8 ? ` … e mais ${pend.length - 8}.` : ''} <button class="btn" type="button" data-acao="v11-lembrete-todas">Cadastrar todas</button></div>` : '';
    return `<section class="painel largo" id="painel-tarefas-11">
      <h2>Tarefas do PJe · 11ª Vara Federal</h2>
      ${lembrete}
      <p>${lista.length} tarefas, ${nSet} com setor${st.tarefas11Em ? ` · atualizada em ${dataHoraBR(st.tarefas11Em)}` : ''}. O setor escolhido decide onde o processo aparece nas Metas CNJ, nos Processos Parados e na Inspeção da 11ª. A mudança vale a partir do próximo envio da lista da 11ª.</p>
      <div class="filtros dentro">
        <input type="search" id="v11-busca" placeholder="Buscar tarefa" value="${esc(ft.busca)}" aria-label="Buscar na tabela de tarefas da 11ª">
        <select id="v11-filtro" class="sel-linhas" aria-label="Filtrar por setor"><option value="">Todos os setores</option>${opFiltro(SETORES_11)}${filtroExtras ? '<hr>' + filtroExtras : ''}</select>
        <div class="direita">
          <span id="v11-estado" class="small ${st.tarefas11Alteradas ? 'alterado' : 'muted'}">${st.tarefas11Alteradas ? 'Alterações não salvas' : 'Tudo salvo'}</span>
          <button class="btn" type="button" data-acao="v11-incluir">Incluir tarefa</button>
        </div>
      </div>
      <div class="tabela-wrap tabela-tarefas"><table><thead><tr><th>Tarefa</th><th>Setor na 11ª Vara</th><th></th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="3" class="muted">Nenhuma tarefa com esse filtro.</td></tr>'}</tbody></table></div>
      <div class="linha-botoes">
        <button class="btn primario" type="button" data-acao="v11-salvar" ${st.tarefas11Alteradas ? '' : 'disabled'}>Salvar tabela</button>
        <button class="btn" type="button" data-acao="v11-descartar" ${st.tarefas11Alteradas ? '' : 'disabled'}>Descartar alterações</button>
      </div>
    </section>`;
  };

  function pendentesDoEnvio() {
    const ja = new Set([...(st.tarefas11 || []), ...rasc()].map(t => R.normTexto(t.tarefa)));
    return ((st.resumo11 && st.resumo11.semCadastro) || []).filter(x => x.t !== SEM_TAREFA && !ja.has(R.normTexto(x.t)));
  }

  function cadastrar(nomes) {
    const lista = rasc();
    const ja = new Set(lista.map(t => R.normTexto(t.tarefa)));
    const novas = [...new Set(nomes.filter(t => t && t !== SEM_TAREFA && !ja.has(R.normTexto(t))))];
    if (!novas.length) { toast('Essas tarefas já estão na tabela da 11ª.'); return; }
    lista.unshift(...novas.map(tarefa => ({ tarefa, painel: '' })));
    ft.busca = ''; ft.setor = '';
    marcarAlterada();
    toast(`${novas.length === 1 ? 'Tarefa incluída' : novas.length + ' tarefas incluídas'} na tabela da 11ª, sem setor. Em Configurações, escolha o setor e salve.`);
    render();
  }

  async function salvar() {
    const itens = rasc().map(t => ({ tarefa: String(t.tarefa || '').trim(), painel: valido(t.painel) ? t.painel : '' })).filter(t => t.tarefa);
    const vistos = new Set(), repetidas = [];
    for (const t of itens) { const k = R.normTexto(t.tarefa); if (vistos.has(k)) repetidas.push(t.tarefa); vistos.add(k); }
    if (repetidas.length) { toast('Tarefa repetida na tabela: ' + repetidas.slice(0, 3).join('; ') + '. Exclua uma das linhas antes de salvar.'); return; }
    const { error } = await st.sb.from('config').upsert({ chave: 'tarefas_11v', valor: { itens }, atualizado_em: iso(Date.now()), atualizado_por: st.email }, { onConflict: 'chave' });
    if (error) throw error;
    st.tarefas11Alteradas = false; st.rascTarefas11 = null;
    await P.carregar();
    // a prévia do envio acompanha a tabela nova, sem reler o arquivo
    const imp = st.importacao;
    if (imp && imp.vara === '11V' && imp.itens) imp.resultado = R.prepararLista11(imp.itens, st.tarefas11);
    render(); toast('Tabela de tarefas da 11ª salva.');
  }

  // ---------- eventos (Painel do Gestor) ----------
  const v = $('#v-gestao');
  v.addEventListener('click', async e => {
    const a = e.target.closest('[data-acao]'); if (!a || !a.dataset.acao.startsWith('v11-')) return;
    const acao = a.dataset.acao, lista = rasc();
    try {
      if (acao === 'v11-gravar') {
        // Com tarefas sem cadastro no relatório, o primeiro clique só pede confirmação; o segundo grava.
        const imp = st.importacao, sc = (imp && imp.resultado && imp.resultado.semCadastro) || [];
        if (sc.length && !imp.confirmando) { imp.confirmando = true; render(); } else await gravar11();
      }
      else if (acao === 'v11-lembrete') cadastrar([a.dataset.t]);
      else if (acao === 'v11-lembrete-todas') cadastrar(pendentesDoEnvio().map(x => x.t));
      else if (acao === 'v11-cadastrar') cadastrar([a.dataset.t]);
      else if (acao === 'v11-cadastrar-todas') cadastrar(((st.importacao && st.importacao.resultado && st.importacao.resultado.semCadastro) || []).map(x => x.t));
      else if (acao === 'v11-incluir') { lista.unshift({ tarefa: '', painel: '' }); ft.busca = ''; ft.setor = ''; marcarAlterada(); render(); const el = $('#v11-tarefa-0'); if (el) el.focus(); }
      else if (acao === 'v11-excluir') { lista.splice(Number(a.dataset.i), 1); marcarAlterada(); render(); }
      else if (acao === 'v11-descartar') { st.rascTarefas11 = null; st.tarefas11Alteradas = false; render(); toast('Alterações descartadas.'); }
      else if (acao === 'v11-salvar') await salvar();
    } catch (err) { falha(err); }
  });
  const editar = el => {
    const t = rasc()[Number(el.dataset.v11i)]; if (!t) return;
    t[el.dataset.v11campo] = el.value; marcarAlterada();
  };
  let tBusca = null;
  v.addEventListener('input', e => {
    if (e.target.id === 'v11-busca') { clearTimeout(tBusca); const val = e.target.value; tBusca = setTimeout(() => { ft.busca = val; render(); }, 200); }
    else if (e.target.dataset.v11campo === 'tarefa') editar(e.target);
  });
  v.addEventListener('change', e => {
    if (e.target.id === 'v11-filtro') { ft.setor = e.target.value; render(); }
    else if (e.target.dataset.v11campo === 'painel') editar(e.target);
  });
})();
