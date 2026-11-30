/* Fila de Trabalho da Vara: dica do dia.
   Para quem tem fila (Servidor, Estagiário, Residente, Diretor de Secretaria) e para o Servidor eventual. Abre a cada entrada,
   quando nem o tour "Como usar" (tour-ui.js) nem o quadro "Regras da fila" (quadro-ui.js) abriram (app.js, abrirAvisosEntrada).
   As dicas seguem em sequência: cada entrada mostra a seguinte à última que a pessoa viu e, no fim, recomeçam.
   O Gestor escreve as dicas em Painel do Gestor → Configurações → "Dicas do dia" (config, chave "dicas", valor
   { lista: [{ id, texto }] }; todos leem, só o Gestor grava). O que cada pessoa viu fica em preferencias.dica_ultima e
   dicas_ocultar (cada um só lê e grava a própria linha; sql/preferencias_dicas.sql). Botão "Dica do dia" na linha de
   atualização da Fila, ao lado de "Regras da fila" e "Como usar". */
(function () {
  'use strict';
  const P = window.PAINEL;
  if (!P || !P.render) return;
  const { st, esc, toast, falha, iso } = P;
  const $ = sel => document.querySelector(sel);
  const MAX = 400;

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
    el.innerHTML = `<div class="modal-fundo" data-dcacao="fechar-fundo"><div class="modal qd-modal dica-modal" role="dialog" aria-modal="true" aria-labelledby="dica-tit" aria-describedby="dica-txt">
      <h2 id="dica-tit"><span aria-hidden="true">💡</span> Dica do dia<span class="dica-num small muted">${n > 1 ? `Dica ${d.i + 1} de ${n}` : ''}</span><button type="button" class="qd-x" data-dcacao="fechar" aria-label="Fechar">×</button></h2>
      <div class="corpo"><p id="dica-txt" class="dica-txt">${esc(dica.texto)}</p></div>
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
  }

  // ---------- botão na Fila ----------
  P.botaoDica = function () {
    if (!podeVer() || !lista().length) return '';
    const balao = 'Dicas sobre o trabalho na vara';
    return ` <button type="button" class="btn discreto dica-botao" data-dcacao="abrir" data-balao="${esc(balao)}" aria-description="${esc(balao)}">Dica do dia</button>`;
  };

  // ---------- cadastro (Painel do Gestor → Configurações) ----------
  const copia = l => l.map(x => ({ id: x.id, texto: x.texto }));
  const rasc = () => st.dicasRasc || (st.dicasRasc = copia(lista()));
  const limpa = l => l.map(x => ({ id: x.id, texto: String(x.texto || '').trim() })).filter(x => x.texto);
  const alterado = () => JSON.stringify(limpa(rasc())) !== JSON.stringify(limpa(lista()));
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
      </li>`).join('');
    return `<section class="painel largo" id="painel-dicas">
      <h2>Dicas do dia</h2>
      <p>Uma dica abre ao entrar no painel para quem tem fila (Servidor, Estagiário, Residente e Diretor de Secretaria) e para o Servidor eventual, quando o tour “Como usar” e o quadro “Regras da fila” não abrem. As dicas seguem esta ordem: cada entrada mostra a seguinte à última que a pessoa viu e, no fim, recomeçam. Na janela, a pessoa passa para a próxima, volta à anterior ou desliga as dicas ao entrar; o botão “Dica do dia”, na Fila, abre as dicas quando ela quiser. Sem nenhuma dica, nada aparece. Para você, as dicas não abrem sozinhas: use “Ver as dicas” (mostra as dicas já salvas) ou o botão “Dica do dia” da Fila.</p>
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

  async function salvar() {
    if (st.gravando) return;
    const nova = limpa(rasc());
    st.gravando = true;
    try {
      const { error } = await st.sb.from('config').upsert({ chave: 'dicas', valor: { lista: nova }, atualizado_em: iso(Date.now()), atualizado_por: st.email }, { onConflict: 'chave' });
      if (error) throw error;
      st.dicas = nova; st.dicasRasc = null;
      toast(nova.length ? 'Dicas salvas.' : 'Dicas apagadas. Nenhuma dica vai aparecer.');
    } catch (e) { falha(e); }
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
    if (!E().aberto) return;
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
