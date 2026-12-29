/* Fila de Trabalho da Vara: dica do dia.
   Para quem tem fila (Servidor, Estagiário, Residente, Diretor de Secretaria) e para o Servidor eventual. Abre a cada entrada,
   quando nem o tour "Como usar" (tour-ui.js) nem o quadro "Regras da fila" (quadro-ui.js) abriram (app.js, abrirAvisosEntrada).
   As dicas seguem em sequência: cada entrada mostra a seguinte à última que a pessoa viu e, no fim, recomeçam.
   O Gestor escreve as dicas em Painel do Gestor → Configurações → "Dicas do dia" (config, chave "dicas", valor
   { lista: [{ id, texto, video }] }; todos leem, só o Gestor grava). "video" é opcional: nome de um MP4 curto e sem som na área privada
   "dicas" do Storage (sql/dicas_animacoes.sql), baixado só quando a dica aparece. O que cada pessoa viu fica em preferencias.dica_ultima e
   dicas_ocultar (cada um só lê e grava a própria linha; sql/preferencias_dicas.sql). Botão "Dica do dia" na linha de
   atualização da Fila, ao lado de "Regras da fila" e "Como usar". */
(function () {
  'use strict';
  const P = window.PAINEL;
  if (!P || !P.render) return;
  const { st, esc, toast, falha, iso } = P;
  const $ = sel => document.querySelector(sel);
  const MAX = 400, AREA = 'dicas', MAX_VIDEO = 3 * 1024 * 1024;
  const semMovimento = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Estado da janela: ultima/ocultar vêm do banco; aberto/i são da tela.
  const E = () => st.dica || (st.dica = { lido: false, ultima: null, ocultar: false, aberto: false, i: 0, inicio: 0, avanco: 0 });
  const lista = () => st.dicas || [];
  // Abre sozinha só para quem tem fila e para o Servidor eventual (nunca no "Ver a fila como…"). O Gestor não recebe a dica
  // ao entrar, mas abre as dicas pelo botão, para conferir o que a equipe vê (grava só na linha dele em preferencias).
  const recebe = () => !st.verComo && (P.COM_FILA || []).concat('eventual').includes(st.perfil);
  const ehGestor = () => st.perfil === 'gestor';
  const podeVer = () => recebe() || ehGestor();

  async function lerPreferencias() {
    const d = E();
    try {
      const { data, error } = await st.sb.from('preferencias').select('dica_ultima,dicas_ocultar').eq('email', st.email).maybeSingle();
      if (error) throw error;
      d.ultima = (data && data.dica_ultima) || null; d.ocultar = !!(data && data.dicas_ocultar);
    } catch (e) { console.warn('Não consegui ler as dicas da conta.', e); d.ocultar = true; }   // sem leitura: não incomoda com a dica
    d.lido = true;
  }

  async function gravar() {
    const d = E();
    if (!podeVer()) return;
    try {
      const { error } = await st.sb.from('preferencias').upsert({ email: st.email, dica_ultima: d.ultima, dicas_ocultar: d.ocultar, atualizado_em: iso(Date.now()) }, { onConflict: 'email' });
      if (error) throw error;
    } catch (e) { console.warn('Não consegui guardar as dicas na conta.', e); }
  }

  // A seguinte à última vista (pela posição na lista atual); id que sumiu ou nenhum visto: a primeira.
  function proximaPosicao() {
    const l = lista(), j = l.findIndex(x => x.id === E().ultima);
    return j < 0 ? 0 : (j + 1) % l.length;
  }

  // Chamado pelos avisos de entrada (auto = true) e pelo botão. Devolve true se abriu.
  P.abrirDica = async function (auto) {
    if (!(auto ? recebe() : podeVer()) || !lista().length) return false;
    const d = E();
    if (!d.lido) await lerPreferencias();
    if (auto && d.ocultar) return false;
    d.aberto = true; d.i = d.inicio = proximaPosicao(); d.avanco = 0;
    marcarVista();
    desenhar();
    return true;
  };

  // A última dica vista é a mais adiante que a pessoa chegou nesta abertura, contada a partir da primeira mostrada
  // (voltar com "Anterior" não faz a sequência andar para trás).
  function marcarVista() {
    const d = E(), l = lista(), n = l.length;
    d.avanco = Math.max(d.avanco, (d.i - d.inicio + n) % n);
    const x = l[(d.inicio + d.avanco) % n]; if (x) d.ultima = x.id;
  }

  function fechar() {
    const d = E();
    if (!d.aberto) return;
    d.aberto = false;
    desenhar();
    gravar();
    const bt = $('.dica-botao'); if (bt) bt.focus({ preventScroll: true });
  }

  function mover(delta) {
    const d = E(), n = lista().length;
    if (!d.aberto || n < 2) return;
    if (delta < 0 && d.i === d.inicio) return;
    d.i = (d.i + delta + n) % n;
    marcarVista();
    desenhar();
  }

  // ---------- janela ----------
  function desenhar() {
    const el = $('#modal-dica'); if (!el) return;
    const d = E(), l = lista();
    if (!d.aberto || !l.length) { el.innerHTML = ''; return; }
    if (d.i >= l.length) d.i = 0;
    const dica = l[d.i], n = l.length;
    el.innerHTML = `<div class="modal-fundo" data-dcacao="fechar-fundo"><div class="modal qd-modal dica-modal${dica.video ? ' com-video' : ''}" role="dialog" aria-modal="true" aria-labelledby="dica-tit" aria-describedby="dica-txt">
      <h2 id="dica-tit"><span aria-hidden="true">💡</span> Dica do dia<span class="dica-num small muted">${n > 1 ? `Dica ${d.i + 1} de ${n}` : ''}</span><button type="button" class="qd-x" data-dcacao="fechar" aria-label="Fechar">×</button></h2>
      <div class="corpo"><p id="dica-txt" class="dica-txt">${esc(dica.texto)}</p>${dica.video ? htmlVideo() : ''}</div>
      <div class="qd-rodape">
        ${ehGestor() ? '<span></span>' : `<label class="qd-ocultar"><input type="checkbox" id="dica-ocultar"${d.ocultar ? ' checked' : ''}> Não mostrar dicas ao entrar</label>`}
        <div class="qd-rodape-dir">
          ${n > 1 ? `<button type="button" class="btn" data-dcacao="anterior"${d.i === d.inicio ? ' hidden' : ''}>Anterior</button><button type="button" class="btn" data-dcacao="proxima">Próxima dica</button>` : ''}
          <button type="button" class="btn primario" data-dcacao="fechar">Fechar</button>
        </div>
      </div>
    </div></div>`;
    const foco = el.querySelector('[data-dcacao="proxima"]') || el.querySelector('.qd-rodape .btn.primario');
    if (foco && !el.contains(document.activeElement)) foco.focus();
    if (dica.video) mostrarVideo(dica.video);
  }

  // ---------- animação da dica ----------
  // Endereço local (blob:) de cada vídeo já baixado nesta visita, para não baixar de novo ao voltar à dica.
  const baixados = new Map();
  function enderecoVideo(nome) {
    if (!baixados.has(nome)) {
      const p = st.sb.storage.from(AREA).download(nome).then(({ data, error }) => { if (error) throw error; return URL.createObjectURL(data); });
      baixados.set(nome, p);
      p.catch(() => baixados.delete(nome));   // falhou: tenta de novo na próxima vez
    }
    return baixados.get(nome);
  }
  const htmlVideo = () => `<figure class="dica-video"><div class="dica-video-tela"><video muted loop playsinline data-dcacao="video" aria-label="Animação da dica, sem som"></video></div>
      <figcaption class="dica-video-pe"><span class="small muted" role="status">Carregando a animação…</span><button type="button" class="btn discreto" data-dcacao="recomecar" hidden>Recomeçar</button><button type="button" class="btn discreto" data-dcacao="voltar5" aria-label="Voltar 5 segundos" hidden>Voltar 5s</button><button type="button" class="btn discreto" data-dcacao="pausar" hidden>Pausar</button><button type="button" class="btn discreto" data-dcacao="ampliar" hidden>Ampliar</button></figcaption></figure>`;
  async function mostrarVideo(nome) {
    const fig = $('#modal-dica .dica-video'), v = fig.querySelector('video'), aviso = fig.querySelector('[role="status"]');
    try {
      const url = await enderecoVideo(nome);
      if (!fig.isConnected) return;   // a pessoa já passou para outra dica
      v.src = url; aviso.textContent = '';
      const bt = fig.querySelector('[data-dcacao="pausar"]'), tela = fig.querySelector('.dica-video-tela');
      bt.textContent = 'Iniciar'; fig.querySelectorAll('.btn').forEach(b => { b.hidden = false; });
      tela.classList.add('parado');   // símbolo ▶ no centro enquanto o vídeo está parado
      v.addEventListener('play', () => { bt.textContent = 'Pausar'; tela.classList.remove('parado'); });
      v.addEventListener('pause', () => { bt.textContent = 'Continuar'; tela.classList.add('parado'); });
      if (!semMovimento()) v.play().catch(() => {});   // o navegador não deixou iniciar sozinho: fica o botão "Iniciar"
    } catch (e) {
      console.warn('Não consegui carregar a animação da dica.', e);
      if (fig.isConnected) { v.hidden = true; aviso.textContent = 'Não consegui carregar a animação.'; }
    }
  }
  const videoDaDica = () => $('#modal-dica .dica-video video');
  const tocar = v => v.play().catch(() => {});
  // Botão "Pausar" e clique no vídeo. Em tela cheia (com os controles do navegador), o próprio navegador já trata o clique.
  function alternarVideo(clique) {
    const v = videoDaDica(); if (!v || !v.src || (clique && v.controls)) return;
    if (v.paused) tocar(v); else v.pause();
  }
  function ampliar() {
    const v = $('#modal-dica .dica-video video'); if (!v) return;
    if (v.requestFullscreen) v.requestFullscreen().catch(() => {}); else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();   // iPhone
  }
  document.addEventListener('fullscreenchange', () => { const v = $('#modal-dica .dica-video video'); if (v) v.controls = document.fullscreenElement === v; });

  // ---------- botão na Fila ----------
  P.botaoDica = function () {
    if (!podeVer() || !lista().length) return '';
    const balao = 'Dicas sobre o trabalho na vara';
    return ` <button type="button" class="btn discreto dica-botao" data-dcacao="abrir" data-balao="${esc(balao)}" aria-description="${esc(balao)}">Dica do dia</button>`;
  };

  // ---------- cadastro (Painel do Gestor → Configurações) ----------
  // No rascunho, "arquivo" é o vídeo escolhido e ainda não enviado (só sobe em "Salvar dicas").
  const item = x => Object.assign({ id: x.id, texto: x.texto }, x.video ? { video: x.video } : {});
  const copia = l => l.map(item);
  const rasc = () => st.dicasRasc || (st.dicasRasc = copia(lista()));
  const limpa = l => l.map(x => Object.assign(item(x), { texto: String(x.texto || '').trim() })).filter(x => x.texto);
  const alterado = () => rasc().some(x => x.arquivo) || JSON.stringify(limpa(rasc())) !== JSON.stringify(limpa(lista()));
  const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  P.painelDicasGestao = function () {
    const r = rasc(), mud = alterado();
    const linhas = r.map((x, i) => `<li class="dica-item">
        <span class="dica-ordem mono small muted">${i + 1}</span>
        <textarea id="dica-campo-${esc(x.id)}" rows="2" maxlength="${MAX}" data-dica-i="${i}" aria-label="Dica ${i + 1}" placeholder="Texto da dica">${esc(x.texto)}</textarea>
        <span class="dica-acoes">
          <button type="button" class="btn discreto" data-dcacao="subir" data-i="${i}"${i === 0 ? ' disabled' : ''} aria-label="Subir a dica ${i + 1}">↑</button>
          <button type="button" class="btn discreto" data-dcacao="descer" data-i="${i}"${i === r.length - 1 ? ' disabled' : ''} aria-label="Descer a dica ${i + 1}">↓</button>
          <button type="button" class="btn discreto" data-dcacao="excluir" data-i="${i}">Excluir</button>
        </span>
        <span class="dica-anim small">
          ${x.arquivo ? `<span>Animação nova: ${esc(x.arquivo.name)} (${tamanho(x.arquivo.size)})</span>` : x.video ? '<span>Com animação</span>' : ''}
          ${x.arquivo || x.video ? `<button type="button" class="btn discreto" data-dcacao="ver-video" data-i="${i}" aria-label="Ver a animação da dica ${i + 1}">Ver</button>` : ''}
          <button type="button" class="btn discreto" data-dcacao="por-video" data-i="${i}" aria-label="${x.arquivo || x.video ? 'Trocar' : 'Incluir'} animação da dica ${i + 1}">${x.arquivo || x.video ? 'Trocar' : 'Incluir'} animação</button>
          ${x.arquivo || x.video ? `<button type="button" class="btn discreto" data-dcacao="tirar-video" data-i="${i}" aria-label="Retirar a animação da dica ${i + 1}">Retirar</button>` : ''}
        </span>
      </li>`).join('');
    return `<section class="painel largo" id="painel-dicas">
      <h2>Dicas do dia</h2>
      <p>Uma dica abre ao entrar no painel para quem tem fila (Servidor, Estagiário, Residente e Diretor de Secretaria) e para o Servidor eventual, quando o tour “Como usar” e o quadro “Regras da fila” não abrem. As dicas seguem esta ordem: cada entrada mostra a seguinte à última que a pessoa viu e, no fim, recomeçam. Na janela, a pessoa passa para a próxima, volta à anterior ou desliga as dicas ao entrar; o botão “Dica do dia”, na Fila, abre as dicas quando ela quiser. Sem nenhuma dica, nada aparece. Para você, as dicas não abrem sozinhas: use “Ver as dicas” (mostra as dicas já salvas) ou o botão “Dica do dia” da Fila. A dica pode ter uma animação: vídeo MP4 curto, sem som, de até 3 MB, que só quem entra no painel consegue ver. Ela é enviada em “Salvar dicas”.</p>
      ${r.length ? `<ol class="dica-lista">${linhas}</ol>` : '<p class="small muted">Nenhuma dica cadastrada.</p>'}
      <div class="linha-botoes">
        <button class="btn" type="button" data-dcacao="incluir">Incluir dica</button>
        <button class="btn" type="button" data-dcacao="abrir"${lista().length ? '' : ' disabled'}>Ver as dicas</button>
        <button class="btn primario" type="button" data-dcacao="salvar"${mud && !st.gravando ? '' : ' disabled'}>Salvar dicas</button>
        ${mud ? '<button class="btn discreto" type="button" data-dcacao="descartar">Descartar alterações</button>' : ''}
        <span id="dica-estado" class="small ${mud ? 'alterado' : 'muted'}">${mud ? 'Alterações não salvas' : 'Tudo salvo'}</span>
      </div>
    </section>`;
  };

  const tamanho = b => b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';
  function escolherVideo(i) {
    const x = rasc()[i]; if (!x) return;
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'video/mp4,.mp4';
    inp.addEventListener('change', () => {
      const f = inp.files[0]; if (!f) return;
      if (f.type !== 'video/mp4') return toast('A animação precisa ser um vídeo MP4.');
      if (f.size > MAX_VIDEO) return toast(`O vídeo tem ${tamanho(f.size)}. O limite é 3 MB.`);
      x.arquivo = f; P.render();
    });
    inp.click();
  }
  async function verVideo(i) {
    const x = rasc()[i], el = $('#modal-dica'); if (!x) return;
    let url;
    try { url = x.arquivo ? URL.createObjectURL(x.arquivo) : await enderecoVideo(x.video); } catch (e) { return falha(e); }
    el.innerHTML = `<dialog class="dica-previa" aria-label="Animação da dica ${i + 1}"><video src="${esc(url)}" muted loop playsinline controls></video><button type="button" class="btn primario">Fechar</button></dialog>`;
    const d = el.querySelector('dialog');
    d.addEventListener('close', () => { if (x.arquivo) URL.revokeObjectURL(url); d.remove(); });
    d.querySelector('button').addEventListener('click', () => d.close());
    d.showModal(); if (!semMovimento()) d.querySelector('video').play().catch(() => {});
  }

  async function salvar() {
    if (st.gravando) return;
    const r = rasc(), area = st.sb.storage.from(AREA), enviados = [];
    const semTexto = r.findIndex(x => x.arquivo && !String(x.texto || '').trim());
    if (semTexto >= 0) return toast(`Escreva o texto da dica ${semTexto + 1}, que tem animação.`);
    const antes = lista().map(x => x.video).filter(Boolean);
    st.gravando = true; estadoCadastro();
    try {
      // Primeiro os vídeos, depois a lista: se algo falhar, a lista gravada nunca aponta para um vídeo que não existe.
      const novos = {};
      for (const x of r) if (x.arquivo) {
        const nome = `${x.id}-${Date.now().toString(36)}.mp4`;
        const { error } = await area.upload(nome, x.arquivo, { contentType: 'video/mp4', cacheControl: '31536000' });
        if (error) throw error;
        enviados.push(nome); novos[x.id] = nome;
      }
      const nova = limpa(r.map(x => novos[x.id] ? { id: x.id, texto: x.texto, video: novos[x.id] } : x));
      const { error } = await st.sb.from('config').upsert({ chave: 'dicas', valor: { lista: nova }, atualizado_em: iso(Date.now()), atualizado_por: st.email }, { onConflict: 'chave' });
      if (error) throw error;
      enviados.length = 0;
      st.dicas = nova; st.dicasRasc = null;
      const sobra = antes.filter(n => !nova.some(x => x.video === n));
      if (sobra.length) area.remove(sobra).then(({ error: e }) => { if (e) console.warn('Não consegui apagar animações antigas.', e); });
      toast(nova.length ? 'Dicas salvas.' : 'Dicas apagadas. Nenhuma dica vai aparecer.');
    } catch (e) {
      if (enviados.length) area.remove(enviados).catch(() => {});
      falha(e);
    }
    st.gravando = false; P.render();
  }

  function estadoCadastro() {
    const mud = alterado();
    const s = $('#dica-estado'); if (s) { s.textContent = mud ? 'Alterações não salvas' : 'Tudo salvo'; s.className = 'small ' + (mud ? 'alterado' : 'muted'); }
    const bt = document.querySelector('[data-dcacao="salvar"]'); if (bt) bt.disabled = !mud || !!st.gravando;
  }

  // ---------- eventos ----------
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-dcacao]'); if (!b) return;
    const acao = b.dataset.dcacao, i = Number(b.dataset.i);
    if (acao === 'abrir') P.abrirDica(false);
    else if (acao === 'fechar') fechar();
    else if (acao === 'fechar-fundo' && e.target === b) fechar();
    else if (acao === 'pausar') alternarVideo();
    else if (acao === 'video') alternarVideo(true);
    else if (acao === 'recomecar') { const v = videoDaDica(); v.currentTime = 0; tocar(v); }
    else if (acao === 'voltar5') { const v = videoDaDica(); v.currentTime = Math.max(0, v.currentTime - 5); }
    else if (acao === 'ampliar') ampliar();
    else if (acao === 'por-video') escolherVideo(i);
    else if (acao === 'ver-video') verVideo(i);
    else if (acao === 'tirar-video') { const x = rasc()[i]; delete x.arquivo; delete x.video; P.render(); }
    else if (acao === 'proxima') mover(1);
    else if (acao === 'anterior') mover(-1);
    else if (acao === 'incluir') {
      rasc().push({ id: novoId(), texto: '' }); P.render();
      const ts = document.querySelectorAll('#painel-dicas textarea'); if (ts.length) ts[ts.length - 1].focus();
    } else if (acao === 'excluir') { rasc().splice(i, 1); P.render(); }
    else if (acao === 'subir' || acao === 'descer') {
      const r = rasc(), j = acao === 'subir' ? i - 1 : i + 1;
      if (j < 0 || j >= r.length) return;
      [r[i], r[j]] = [r[j], r[i]]; P.render();
    } else if (acao === 'salvar') salvar();
    else if (acao === 'descartar') { st.dicasRasc = null; P.render(); }
  });
  document.addEventListener('change', e => { if (e.target.id === 'dica-ocultar') E().ocultar = e.target.checked; });
  document.addEventListener('input', e => {
    const t = e.target; if (!t.dataset || t.dataset.dicaI == null) return;
    const x = rasc()[Number(t.dataset.dicaI)]; if (x) x.texto = t.value;
    estadoCadastro();
  });
  document.addEventListener('keydown', e => {
    if (!E().aberto || document.fullscreenElement) return;
    const campo = e.target && e.target.matches && e.target.matches('input, textarea, select');
    if (e.key === 'Escape') { e.preventDefault(); fechar(); }
    else if (e.key === 'ArrowRight' && !campo) { e.preventDefault(); mover(1); }
    else if (e.key === 'ArrowLeft' && !campo) { e.preventDefault(); mover(-1); }
  });

  // O login pode terminar antes de os arquivos dos avisos carregarem (sessão já guardada e dados rápidos). Este é o último dos
  // três (tour-ui.js, quadro-ui.js, dicas-ui.js): abre aqui os avisos de entrada e redesenha a Fila com os botões.
  if (st.estado === 'ok' && P.abrirAvisosEntrada) {
    P.abrirAvisosEntrada();
    P.render();
  }
})();
