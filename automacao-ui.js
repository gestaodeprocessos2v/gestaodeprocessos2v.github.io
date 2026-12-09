/* Fila de Trabalho da Vara — botões "Extrair agora" na aba Gestão.
   O botão abre o atalho painel:// do Windows, que inicia no computador do Gestor o script de extração (Edge do painel + Playwright).
   O script grava o arquivo numa pasta "entrada" do OneDrive; aqui o painel lê essa pasta (File System Access API, com a
   permissão dada pelo Gestor) e entrega o arquivo à prévia que já existe, como se ele o tivesse escolhido no campo de arquivo.
   Nada grava sozinho: o Gestor confere a prévia e grava. O painel não guarda senha nem chave, e não faz nenhuma chamada nova de rede. */
(function () {
  'use strict';
  const P = window.PAINEL;
  if (!P) return;

  // alvo -> campo de arquivo da Gestão que recebe o arquivo. Cada alvo só entra aqui quando o script dele existe.
  const ALVOS = {
    pjer: { rotulo: 'PJe+R', input: '#imp-arquivo', arquivo: /^[\w .+()-]{1,120}\.csv$/i, balao: 'Abre o Edge do painel e baixa o relatório do PJe+R sozinho (o login no PJe continua seu). Precisa do atalho instalado neste computador.' },
    jd: { rotulo: 'JD', input: '#jd-arquivo', arquivo: /^[\w .+()-]{1,120}\.xlsx$/i, balao: 'Lê no JD as RPV/PRC das 8 situações (só leitura, nada é alterado no JD) e monta a planilha sozinho; leva alguns minutos. O login no JD continua seu. Precisa do atalho instalado neste computador.' },
    pje1: { rotulo: 'PJE1', input: '#pje1-arquivo', arquivo: /^[\w .+()-]{1,120}\.xlsx$/i, balao: 'Consulta no portal RPV/Precatório do TRF5 (público, só leitura) os processos 08 e 00 até 2018 de Pagamentos e monta a planilha. Pagos, cancelados e arquivados já gravados não são consultados de novo. Precisa do painel aberto como gestor no Edge do painel e do atalho instalado neste computador.' },
    // BI: um botão para cada parte, no painel "Atualizar dados do BI" (a barra de cada uma fica nesse painel, não junto do campo de arquivo).
    'bi-produtividade': { painel: true, input: '#pr-arq', arquivo: /^[\w .+()-]{1,120}\.xlsx$/i, rotuloBotao: 'Extrair produtividade', semPasta: true, balao: 'Abre o Portal BI e extrai a Produtividade da 2ª e da 11ª Vara da equipe (Atividades por Usuário). O login no Portal BI continua seu. Precisa do atalho instalado neste computador.' },
    // Inspeção Integrada: as três listas vão juntas para o mesmo campo (ele aceita vários arquivos), com a carga e o trimestre lidos no BI.
    // A visão geral (.json) é opcional: o script a entrega quando ela fecha com os cartões do BI.
    'bi-inspecao': { rotulo: 'a Inspeção Integrada', input: '#ins-arquivos', varios: ['criticos', 'semmov', 'conclusao'], opcionais: ['visao'], carga: '#ins-carga', tri: '#ins-tri', arquivo: /^[\w .+()-]{1,120}\.(csv|json)$/i, rotuloBotao: 'Extrair inspeção', balao: 'Abre o painel de Inspeção Integrada do Portal BI (2ª e 11ª Vara, 3º trimestre) e extrai as três listas, conferidas com os contadores da tela, a visão geral (indicadores dos últimos 12 meses) e a data da carga. Nada é baixado em Downloads. O login no Portal BI continua seu. Precisa do atalho instalado neste computador.' },
    'bi-metas': { painel: true, input: '#metas-arq-resumo', campos: { resumo: '#metas-arq-resumo', pendentes: '#metas-arq-pend' }, carga: '#metas-carga', arquivo: /^[\w .+()-]{1,120}\.xlsx$/i, rotuloBotao: 'Extrair metas', balao: 'Abre o Portal BI e extrai, da 2ª e da 11ª Vara, as Metas CNJ (Resumo, Pendentes por Meta e as contagens da Meta 3). O login no Portal BI continua seu. Precisa do atalho instalado neste computador.' },
  };
  const SUPORTE = typeof window.showDirectoryPicker === 'function';
  const ESPERA_MAX = 12 * 60 * 1000, INTERVALO = 3000;

  const S = { pasta: null, permissao: 'desconhecida', aguardando: {}, status: {}, carregado: {}, msg: {}, timers: {}, erroPasta: '', erroLer: {} };

  // ---------- guarda do acesso à pasta (IndexedDB) ----------
  function bd() {
    return new Promise((ok, err) => {
      const r = indexedDB.open('painel-automacao', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => err(r.error);
    });
  }
  async function bdLer(chave) { try { const d = await bd(); return await new Promise((ok, err) => { const q = d.transaction('kv').objectStore('kv').get(chave); q.onsuccess = () => ok(q.result); q.onerror = () => err(q.error); }); } catch (e) { return null; } }
  // devolve '' se guardou, ou o motivo da falha (antes a falha ficava calada e a pasta sumia na visita seguinte)
  async function bdGravar(chave, valor) {
    try {
      try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* só um pedido de proteção */ }
      const d = await bd();
      await new Promise((ok, err) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(valor, chave); t.oncomplete = ok; t.onerror = () => err(t.error); t.onabort = () => err(t.error); });
      d.close();
      const volta = await bdLer(chave);   // confere se realmente ficou guardada
      return volta ? '' : 'o navegador não manteve a pasta guardada';
    } catch (e) { return (e && (e.message || e.name)) || 'erro desconhecido'; }
  }
  const avisoGuarda = motivo => 'A pasta foi aceita, mas o navegador não conseguiu guardá-la (' + motivo + '). Ela vale só até fechar esta aba; será preciso escolher de novo na próxima vez. Confira se o Edge não está apagando os dados do site ao fechar.';

  // O Edge às vezes não responde à consulta de permissão (fica esperando para sempre, visto em 24/11/2026): sem resposta em 3 s,
  // vale como "não liberada", e o botão "Liberar pasta" resolve pela janela de escolher pasta.
  const comLimite = (promessa, ms, valor) => Promise.race([promessa, new Promise(ok => setTimeout(() => ok(valor), ms))]);
  async function permissaoAtual() {
    if (!S.pasta) return 'sem';
    try { return await comLimite(S.pasta.queryPermission({ mode: 'read' }), 3000, 'sem resposta'); } catch (e) { return 'sem'; }
  }
  async function iniciar() {
    if (!SUPORTE) return;
    S.pasta = await bdLer('pasta');
    S.permissao = await permissaoAtual();
    await lerTodosStatus();
    montar();
  }

  // ---------- leitura da pasta ----------
  const liberada = () => S.pasta && S.permissao === 'granted';
  async function lerStatus(alvo) {
    if (!liberada()) return null;
    let passo = 'abrir a pasta “' + alvo + '”';
    try {
      const dir = await S.pasta.getDirectoryHandle(alvo);
      passo = 'abrir o status.json';
      const fh = await dir.getFileHandle('status.json');
      passo = 'ler o status.json';
      const f = await fh.getFile();
      const txt = await f.text();
      passo = 'interpretar o status.json';
      const st = JSON.parse(txt);
      delete S.erroLer[alvo];
      return st;
    } catch (e) {
      // "não encontrada": ou a extração ainda não existe (normal), ou a própria pasta guardada sumiu (pasta acima renomeada ou movida)
      if (e && e.name === 'NotFoundError') {
        let sumiu = false;
        try { await S.pasta.values().next(); } catch (e2) { sumiu = !!(e2 && e2.name === 'NotFoundError'); }
        if (sumiu) S.erroLer[alvo] = 'A pasta “' + S.pasta.name + '” guardada no navegador não existe mais nesse caminho (uma pasta acima dela foi renomeada ou movida?). Clique em “Trocar pasta” e escolha de novo a pasta “entrada” dentro de “extrator”.';
        else delete S.erroLer[alvo];
      }
      else { S.erroLer[alvo] = 'Não consegui ' + passo + ' (' + ((e && (e.name + ': ' + e.message)) || e) + ').'; console.error(e); }
      return null;
    }
  }
  async function lerTodosStatus() { for (const a of Object.keys(ALVOS)) S.status[a] = await lerStatus(a); }

  const pausa = ms => new Promise(r => setTimeout(r, ms));
  async function esperar(cond, ms = 20000) {
    const fim = Date.now() + ms;
    while (Date.now() < fim) { if (cond()) return true; await pausa(500); }
    return cond();
  }
  // 11ª Vara (dezembro de 2026): as extrações do BI trazem as duas varas numa passada só; os dados da 11ª vêm em
  // status.varas['11V'] (arquivos "11V_*" na mesma pasta). O PJe+R traz uma vara por vez, dita em status.vara.
  const varaAtual = () => (P.st && P.st.vara) || '2V';
  const chaveCarregado = alvo => alvo + '|' + varaAtual();
  function statusDaVara(alvo, status) {
    const v = varaAtual();
    if (alvo === 'pjer') {
      if ((status.vara || '2V') !== v) throw new Error(`A última extração do PJe+R é da ${v === '11V' ? '2ª' : '11ª'} Vara. Troque o perfil no PJe e extraia de novo com a ${v === '11V' ? '11ª' : '2ª'} Vara escolhida.`);
      return status;
    }
    if (v === '2V' || !alvo.startsWith('bi')) return status;
    const sv = status.varas && status.varas['11V'];
    if (!sv) throw new Error('A última extração do BI não trouxe a 11ª Vara.');
    if (sv.erro) throw new Error('11ª Vara: ' + sv.erro);
    return sv;
  }
  async function entregar(alvo, statusTodo) {
    const cfg = ALVOS[alvo];
    const status = statusDaVara(alvo, statusTodo);
    if (alvo === 'bi-metas' && P.metasDefinirM3) P.metasDefinirM3(status.meta3 || {});   // Meta 3 lida do BI (não há campos para digitar)
    // [seletor do campo, nome do arquivo]: um campo só, ou vários (Metas)
    // [seletor do campo, [nomes dos arquivos]]: um arquivo num campo, vários campos (Metas) ou vários arquivos num campo (Inspeção)
    const campos = cfg.campos ? Object.entries(cfg.campos).map(([k, sel]) => [sel, [(status.arquivos || {})[k]]])
      : cfg.varios ? [[cfg.input, cfg.varios.map(k => (status.arquivos || {})[k]).concat((cfg.opcionais || []).map(k => (status.arquivos || {})[k]).filter(Boolean))]]
      : [[cfg.input, [status.arquivo]]];
    for (const [sel, nomes] of campos) {   // confere tudo antes de mexer na tela
      if (!document.querySelector(sel)) throw new Error('O campo de arquivo não está na tela.');
      if (!nomes.every(nome => cfg.arquivo.test(nome || ''))) throw new Error('Nome de arquivo inesperado no status da extração.');
    }
    const dir = await S.pasta.getDirectoryHandle(alvo);
    const preencher = async (sel, valor) => {
      const c = document.querySelector(sel);
      if (c) { c.value = valor; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })); await pausa(300); }
    };
    if (cfg.carga && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(status.carga_bi || '')) await preencher(cfg.carga, status.carga_bi);   // carga do BI, lida pelo script
    if (cfg.tri && /^[1-4]º Trimestre$/.test(status.trimestre || '')) await preencher(cfg.tri, status.trimestre);
    for (const [sel, nomes] of campos) {
      const input = document.querySelector(sel);   // consulta de novo: a tela pode ter sido redesenhada
      if (!input) throw new Error('O campo de arquivo não está na tela.');
      const dt = new DataTransfer();
      for (const nome of nomes) dt.items.add(await (await dir.getFileHandle(nome)).getFile());
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));   // o painel trata como um arquivo escolhido à mão (prévia)
      await pausa(400);
    }
    S.carregado[chaveCarregado(alvo)] = statusTodo.gerado_em;
  }

  // ---------- acompanhamento da extração ----------
  function parar(alvo) { clearInterval(S.timers[alvo]); delete S.timers[alvo]; delete S.aguardando[alvo]; }
  function acompanhar(alvo) {
    S.aguardando[alvo] = Date.now();
    clearInterval(S.timers[alvo]);
    S.msg[alvo] = liberada() ? 'Aguardando a extração… (se o Edge perguntar, permita abrir o aplicativo do painel.)' : 'Extração pedida. Escolha a pasta de entrada para o painel receber o arquivo.';
    S.timers[alvo] = setInterval(async () => {
      if (Date.now() - S.aguardando[alvo] > ESPERA_MAX) { S.msg[alvo] = 'A extração demorou demais. Confira a janela do Edge do painel.'; parar(alvo); montar(); return; }
      if (!liberada()) return;
      const st = await lerStatus(alvo);
      if (!st) { if (S.erroLer[alvo]) { S.msg[alvo] = 'Aguardando a extração… ' + S.erroLer[alvo]; montar(); } return; }
      S.status[alvo] = st;
      const pedido = S.aguardando[alvo];
      const recente = st.gerado_em && Date.parse(st.gerado_em) >= pedido - 5000;
      try {
        if ((st.estado === 'concluido' || st.estado === 'parcial') && recente) { await entregar(alvo, st); S.msg[alvo] = st.estado === 'parcial' ? (st.mensagem || 'Parte da extração falhou.') : ''; parar(alvo); }
        else if (st.estado === 'erro' || st.estado === 'cancelado') { if (Date.parse(st.atualizado_em) >= pedido - 5000) { S.msg[alvo] = st.mensagem || 'A extração não terminou.'; parar(alvo); } }
        else if (st.estado === 'em_andamento') {
          S.msg[alvo] = (st.mensagem || 'Extraindo') + '…';
        }
      } catch (e) { S.msg[alvo] = e.message || 'Não consegui carregar o arquivo.'; parar(alvo); }
      montar();
    }, INTERVALO);
  }

  // ---------- barra de botões ----------
  const hora = iso => { const d = new Date(iso); return isNaN(d) ? '' : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  function resumo(alvo) {
    if (S.msg[alvo]) return S.msg[alvo];
    if (!SUPORTE) return 'Este navegador não deixa o painel ler a pasta de entrada; use o Edge ou o Chrome. O envio manual continua valendo.';
    if (S.erroPasta) return S.erroPasta;
    if (!S.pasta) return 'Escolha a pasta de entrada (a pasta “entrada” dentro da pasta “extrator”) para o painel receber o arquivo.';
    if (!liberada()) return 'Libere o acesso à pasta de entrada para o painel receber o arquivo.';
    if (S.erroLer[alvo]) return S.erroLer[alvo];
    const st = S.status[alvo];
    if (st && (st.estado === 'concluido' || st.estado === 'parcial')) return `Última extração: ${hora(st.gerado_em)}${st.mensagem ? ' — ' + st.mensagem : ''}`;
    return `Pasta “${S.pasta.name}” liberada. Ainda não há extração concluída nela para ${ALVOS[alvo].rotulo || 'este item'}.`;   // antes ficava em branco e parecia que nada tinha acontecido
  }
  function botao(texto, aut, balao, extra) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn' + (extra ? ' ' + extra : ''); b.textContent = texto; b.dataset.aut = aut;
    if (balao) b.dataset.balao = balao;
    return b;
  }
  function criarBarra(alvo) {
    const cfg = ALVOS[alvo], div = document.createElement('div');
    div.className = 'automacao'; div.dataset.alvo = alvo;
    const a = document.createElement('a');
    a.className = 'btn primario'; a.href = `painel://extrair?alvo=${alvo}${alvo === 'pjer' ? '&vara=' + varaAtual() : ''}`; a.textContent = cfg.rotuloBotao || 'Extrair agora'; a.dataset.aut = 'extrair';
    a.dataset.balao = cfg.balao;
    div.append(a);
    if (SUPORTE) {
      const rot = cfg.semPasta ? '' : !S.pasta ? 'Escolher pasta de entrada' : liberada() ? 'Trocar pasta' : 'Liberar pasta';
      if (rot) div.append(botao(rot, !S.pasta || liberada() ? 'pasta' : 'liberar', 'A pasta onde o script grava os arquivos extraídos (extrator/entrada, no OneDrive). O painel só lê essa pasta.'));
      const st = S.status[alvo];
      if (liberada() && st && (st.estado === 'concluido' || st.estado === 'parcial') && S.carregado[chaveCarregado(alvo)] !== st.gerado_em) div.append(botao('Carregar a última extração', 'carregar', 'Põe o último arquivo extraído na prévia abaixo.'));
    }
    const m = document.createElement('span');
    m.className = 'automacao-msg small muted'; m.setAttribute('role', 'status'); m.textContent = resumo(alvo);
    div.append(m);
    return div;
  }
  // ---------- painel "Atualizar dados do BI" (um botão para as Metas e outro para a Produtividade) ----------
  P.painelBIGestao = function () {
    return `<section class="painel" id="painel-bi">
      <h2>Atualizar dados do BI</h2>
      <p>Extraia do Portal BI, para a 2ª e a 11ª Vara numa passada só, as <b>Metas CNJ</b> (Resumo, Pendentes por Meta e as contagens da Meta 3) e a <b>Produtividade</b> da equipe, cada uma no seu botão (uma não depende da outra). Depois confira as prévias dos dois painéis abaixo e use <b>Gravar tudo</b>. Os campos de arquivo dos painéis continuam valendo para o envio manual. As prévias são da vara escolhida na barra verde; para gravar a outra, troque a vara e use <b>Carregar a última extração</b>.</p>
      <div class="automacao" data-alvo="bi-metas"></div>
      <div class="automacao" data-alvo="bi-produtividade"></div>
      <div class="automacao" id="bi-gravar"></div>
    </section>`;
  };
  function criarGravar() {
    const div = document.createElement('div');
    div.className = 'automacao'; div.id = 'bi-gravar';
    const pode = !!((P.prodPronto && P.prodPronto()) || (P.metasPronto && P.metasPronto()));
    const b = botao(S.gravando ? 'Gravando…' : 'Gravar tudo', 'gravar-tudo', 'Grava a Produtividade e as Metas que já estão nas prévias abaixo. O que não estiver pronto, ou já tiver sido enviado, é pulado e o motivo aparece aqui.', 'primario');
    b.disabled = !pode || S.gravando;
    const m = document.createElement('span');
    m.className = 'automacao-msg small muted'; m.setAttribute('role', 'status');
    m.textContent = S.msgGravar || (pode ? '' : 'As prévias ainda não estão prontas.');
    div.append(b, m);
    return div;
  }
  async function gravarTudo() {
    if (S.gravando) return;
    S.gravando = true; S.msgGravar = ''; montar();
    const linhas = [];
    try {
      if (P.prodGravar) {
        await esperar(() => !P.prodMotivo || !/conferindo/.test(P.prodMotivo()), 30000);   // a prévia ainda confere os registros já guardados
        if (P.prodPronto()) linhas.push((await P.prodGravar()) ? 'Produtividade gravada.' : 'Produtividade: não foi gravada (veja o aviso do painel).');
        else linhas.push('Produtividade: ' + (P.prodMotivo() || 'não está pronta') + '.');
      }
      if (P.metasGravar) {
        if (P.metasPronto()) linhas.push((await P.metasGravar()) ? 'Metas gravadas.' : 'Metas: não foram gravadas (veja o aviso do painel).');
        else linhas.push('Metas: ' + (P.metasMotivo() || 'não estão prontas') + '.');
      }
    } catch (e) { linhas.push('Erro ao gravar: ' + ((e && e.message) || e)); }
    S.msgGravar = linhas.join(' '); S.gravando = false; montar();
  }

  function montar() {
    for (const alvo of Object.keys(ALVOS)) {
      const cfg = ALVOS[alvo];
      if (cfg.painel) {   // o painel do BI traz os próprios contêineres; só preenche
        const barra = document.querySelector(`.automacao[data-alvo="${alvo}"]`);
        if (barra) { const nova = criarBarra(alvo); if (barra.innerHTML !== nova.innerHTML) barra.replaceChildren(...nova.childNodes); }
        const grav = document.getElementById('bi-gravar');
        if (grav) { const ng = criarGravar(); if (grav.innerHTML !== ng.innerHTML) grav.replaceChildren(...ng.childNodes); }
        continue;
      }
      const input = document.querySelector(cfg.input);
      const campo = input && input.closest('.campo');
      if (!campo) continue;
      const atual = campo.previousElementSibling && campo.previousElementSibling.classList.contains('automacao') ? campo.previousElementSibling : null;
      const nova = criarBarra(alvo);
      if (atual) { if (atual.innerHTML !== nova.innerHTML) atual.replaceWith(nova); }   // só troca se mudou (evita laço com o observador)
      else campo.before(nova);
    }
  }

  // ---------- eventos ----------
  document.addEventListener('click', async e => {
    const el = e.target.closest && e.target.closest('[data-aut]');
    if (!el) return;
    if (el.dataset.aut === 'gravar-tudo') { gravarTudo(); return; }
    const alvo = el.closest('.automacao') && el.closest('.automacao').dataset.alvo;
    if (!alvo) return;
    const aut = el.dataset.aut;
    if (aut === 'extrair') { acompanhar(alvo); montar(); return; }   // o link painel:// segue seu caminho normal
    try {
      if (aut === 'pasta') {
        S.erroPasta = '';
        const h = await window.showDirectoryPicker({ id: 'painel-entrada', mode: 'read' });
        S.pasta = h; S.permissao = 'granted';
        const falha = await bdGravar('pasta', h);
        if (h.name.toLowerCase() !== 'entrada') S.erroPasta = 'Você escolheu a pasta “' + h.name + '”. O esperado é a pasta “entrada” dentro de “extrator”.';
        else if (falha) S.erroPasta = avisoGuarda(falha);
        await lerTodosStatus();
      } else if (aut === 'liberar') {
        // Vai direto à janela de escolher pasta (abre na última pasta usada, a "entrada"): escolher a pasta já dá a permissão.
        // Antes pedia a permissão da pasta guardada (requestPermission); em 24/11/2026 o Edge deixou de responder a esse pedido e o botão
        // parecia não fazer nada. Pedir a permissão antes também gastaria o clique, e a janela de pasta não abriria mais depois dele.
        S.erroPasta = '';
        const h = await window.showDirectoryPicker({ id: 'painel-entrada', mode: 'read' });
        S.pasta = h; S.permissao = 'granted';
        const falha = await bdGravar('pasta', h);
        if (h.name.toLowerCase() !== 'entrada') S.erroPasta = 'Você escolheu a pasta “' + h.name + '”. O esperado é a pasta “entrada” dentro de “extrator”.';
        else if (falha) S.erroPasta = avisoGuarda(falha);
        await lerTodosStatus();
      } else if (aut === 'carregar') {
        const st = await lerStatus(alvo); S.status[alvo] = st;
        if (!st || (st.estado !== 'concluido' && st.estado !== 'parcial')) S.msg[alvo] = 'Ainda não há extração concluída.';
        else { await entregar(alvo, st); S.msg[alvo] = ''; }
      }
    } catch (err) {
      if (err && err.name !== 'AbortError') { S.msg[alvo] = (err && err.message) || 'Não consegui acessar a pasta.'; }
    }
    montar();
  });

  let adiar = 0;
  new MutationObserver(() => { clearTimeout(adiar); adiar = setTimeout(montar, 120); }).observe(document.body, { childList: true, subtree: true });
  iniciar();
})();
