/* Fila de Trabalho da Vara: tour guiado ("Como usar").
   A página escurece e um recorte destaca um ponto de cada vez, com um balão que explica. A sombra é um SVG com máscara
   (um retângulo preto na máscara para cada ponto destacado, por isso um passo pode destacar mais de um ponto).
   Abre sozinho na primeira entrada (todos os perfis, menos o Gestor; nunca no "Ver a fila como…") e, ao terminar ou ao
   pular, abre o quadro "Regras da fila". Depois, só pelo botão "Como usar", ao lado de "Regras da fila".
   O que a pessoa já viu fica em preferencias.tour_visto (cada um só lê e grava a própria linha; RLS em sql/preferencias.sql).
   Cada passo procura o elemento na hora; o que não existe para o perfil, a aba ou os dados é pulado. */
(function () {
  'use strict';
  const P = window.PAINEL;
  if (!P || !P.render) return;
  const { st, esc, iso } = P;
  const NS = 'http://www.w3.org/2000/svg';
  const DUR = 350, FOLGA = 6;
  const semMovimento = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Roteiro. alvos: seletores (um recorte para cada); o passo só entra se o primeiro alvo existir e estiver visível.
  const PRIMEIRA = '.linhas li.linha:not(.cab)';
  const ROTEIRO = [
    { alvos: ['#btn-areas'], tit: 'Menu', txt: 'Aqui ficam as outras áreas do painel e a aparência (clara ou escura).' },
    { alvos: ['#quem'], tit: 'Você', txt: 'Nome e perfil de quem está usando o painel.' },
    { alvos: ['#abas'], tit: 'Abas', txt: 'A primeira aba é a sua lista de processos. “Geral” mostra a fila de todos.' },
    { alvos: ['.contagens'], tit: 'Resumo da fila', txt: 'Quantos processos há em cada grupo: urgentes, devolvidos, prioritários, os demais e os concluídos. Clique num card para ir direto a essa parte da fila.' },
    { alvos: ['p.atualizacao'], tit: 'Atualização das listas', txt: 'Data e hora do último envio da lista do PJe ao painel (e, quando houver, das listas do JD e do PJE1). A fila mostra o PJe daquele momento: o que mudar no PJe depois só aparece no próximo envio.' },
    { alvos: ['.filtros'], tit: 'Busca e filtros', txt: 'Procure pelo número do processo ou filtre por tarefa, etiqueta e outros critérios.' },
    { alvos: [PRIMEIRA], tit: 'Um processo', txt: 'Cada linha é um processo, já na ordem de trabalho. Clique no número para copiá-lo e colar no PJe.' },
    { alvos: [PRIMEIRA + ' [data-acao="concluir"]'], tit: 'Concluir', txt: 'Ao terminar o processo, clique aqui. Ele sai da lista; se marcar por engano, dá para desfazer.' },
    { alvos: [PRIMEIRA + ' [data-acao="enviar"]'], tit: 'Enviar', txt: 'Manda o processo para a fila de outra pessoa, com um motivo.' },
    { alvos: [PRIMEIRA + ' [data-acao="devolver"]'], tit: 'Devolver', txt: 'Devolve o processo a quem cuida dele, com um motivo.' },
    { alvos: ['.linha [data-macao="abrir"]'], tit: 'Minuta', txt: 'Quando há um texto preparado para o processo, este botão o abre, com opção de copiar.' },
    { alvos: ['.jz-etq'], tit: 'Recomendação JS ou JT', txt: 'JS é a recomendação da Substituta e JT, a do Titular. Clique na etiqueta para ler o texto.' },
    { alvos: ['.qd-botao'], tit: 'Rever as regras da fila', txt: 'O quadro “Regras da fila” explica como os processos chegam até você. Para lê-lo de novo quando quiser, clique aqui.' },
    { alvos: ['.tour-botao'], tit: 'Rever este passeio', txt: 'Para ver estas explicações de novo, clique em “Como usar”.' },
  ];

  const T = { ativo: false, passos: [], i: 0, depois: null, atual: [], quadro: 0, el: null, lido: false, visto: null };

  // ---------- conta ----------
  async function lerVisto() {
    if (T.lido) return T.visto;
    try {
      const { data, error } = await st.sb.from('preferencias').select('tour_visto').eq('email', st.email).maybeSingle();
      if (error) throw error;
      T.visto = (data && data.tour_visto) || null;
    } catch (e) { console.warn('Não consegui ler o tour da conta.', e); T.visto = 'erro'; }   // sem leitura: não incomoda com o tour
    T.lido = true;
    return T.visto;
  }
  async function gravarVisto() {
    if (st.verComo) return;   // só a visão da própria pessoa
    T.visto = iso(Date.now());
    try {
      const { error } = await st.sb.from('preferencias').upsert({ email: st.email, tour_visto: T.visto, atualizado_em: T.visto }, { onConflict: 'email' });
      if (error) throw error;
    } catch (e) { console.warn('Não consegui guardar o tour na conta.', e); }
  }

  // ---------- alvos ----------
  function visivel(el) {
    if (!el || el.hidden || el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  const achar = sel => [...document.querySelectorAll(sel)].find(visivel) || null;
  const elementos = p => p.alvos.map(achar).filter(Boolean);
  function caixa(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left - FOLGA, y: r.top - FOLGA, w: r.width + 2 * FOLGA, h: r.height + 2 * FOLGA };
  }

  // ---------- desenho ----------
  function montar() {
    const d = document.createElement('div');
    d.className = 'tour';
    d.innerHTML = `<svg class="tour-sombra" aria-hidden="true"><defs><mask id="tour-mascara" maskUnits="userSpaceOnUse"><rect class="tour-fundo" width="100%" height="100%" fill="white"/><g class="tour-furos"></g></mask></defs><rect class="tour-escuro" width="100%" height="100%" mask="url(#tour-mascara)"/></svg>
      <div class="tour-balao" role="dialog" aria-modal="true" aria-labelledby="tour-tit" aria-describedby="tour-txt">
        <div class="tour-cab"><h2 id="tour-tit"></h2><span class="tour-passo small muted"></span></div>
        <p id="tour-txt"></p>
        <div class="tour-botoes"><button type="button" class="btn discreto" data-tour="pular">Pular</button><span class="tour-espaco"></span><button type="button" class="btn" data-tour="voltar">Voltar</button><button type="button" class="btn primario" data-tour="proximo">Próximo</button></div>
      </div>`;
    document.body.append(d);
    T.el = d;
  }
  function furos(cx) {
    const g = T.el.querySelector('.tour-furos');
    g.replaceChildren(...cx.map(c => {
      const r = document.createElementNS(NS, 'rect');
      r.setAttribute('x', c.x); r.setAttribute('y', c.y); r.setAttribute('width', Math.max(0, c.w)); r.setAttribute('height', Math.max(0, c.h));
      r.setAttribute('rx', 8); r.setAttribute('fill', 'black');
      return r;
    }));
  }
  function animar(alvo) {
    cancelAnimationFrame(T.quadro);
    const ini = T.atual.length ? T.atual.slice() : alvo.map(c => ({ x: c.x + c.w / 2, y: c.y + c.h / 2, w: 0, h: 0 }));
    while (ini.length < alvo.length) ini.push({ ...ini[ini.length - 1] });
    if (semMovimento()) { furos(alvo); T.atual = alvo; return; }
    const t0 = performance.now();
    const passo = t => {
      const k = Math.min(1, (t - t0) / DUR), e = 1 - Math.pow(1 - k, 3);
      const cur = alvo.map((a, j) => ({ x: ini[j].x + (a.x - ini[j].x) * e, y: ini[j].y + (a.y - ini[j].y) * e, w: ini[j].w + (a.w - ini[j].w) * e, h: ini[j].h + (a.h - ini[j].h) * e }));
      furos(cur);
      if (k < 1) T.quadro = requestAnimationFrame(passo); else T.atual = alvo;
    };
    T.quadro = requestAnimationFrame(passo);
  }
  function posicionarBalao(cx) {
    const b = T.el.querySelector('.tour-balao');
    const W = window.innerWidth, H = window.innerHeight, bw = b.offsetWidth, bh = b.offsetHeight, m = 10;
    const topo = Math.min(...cx.map(c => c.y)), base = Math.max(...cx.map(c => c.y + c.h));
    let top = base + m;
    if (top + bh > H - m) top = topo - bh - m;
    if (top < m) top = Math.max(m, H - bh - m);   // alvo alto demais: balão no pé da tela
    let left = Math.min(Math.max(m, cx[0].x), W - bw - m);
    b.style.top = Math.round(top) + 'px'; b.style.left = Math.round(Math.max(m, left)) + 'px';
  }
  // Redesenha o passo atual (rolagem, janela, ou a tela do painel redesenhada); anima só ao trocar de passo.
  function atualizarPosicao(animado) {
    if (!T.ativo) return;
    const p = T.passos[T.i];
    const els = elementos(p);
    if (!els.length) { // o elemento sumiu (a tela mudou): vai para o próximo que existir
      T.passos = T.passos.filter(x => elementos(x).length);
      if (!T.passos.length) { terminar(); return; }
      T.i = Math.min(T.i, T.passos.length - 1);
      mostrar(); return;
    }
    const cx = els.map(caixa);
    if (animado) animar(cx); else { cancelAnimationFrame(T.quadro); furos(cx); T.atual = cx; }
    posicionarBalao(cx);
  }
  function mostrar() {
    const p = T.passos[T.i], n = T.passos.length, b = T.el.querySelector('.tour-balao');
    b.querySelector('#tour-tit').textContent = p.tit;
    b.querySelector('#tour-txt').textContent = p.txt;
    b.querySelector('.tour-passo').textContent = `Passo ${T.i + 1} de ${n}`;
    b.querySelector('[data-tour="voltar"]').hidden = T.i === 0;
    b.querySelector('[data-tour="proximo"]').textContent = T.i === n - 1 ? 'Concluir' : 'Próximo';
    const el = achar(p.alvos[0]);
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 90 || r.bottom > window.innerHeight - 160) el.scrollIntoView({ block: 'center', behavior: semMovimento() ? 'auto' : 'smooth' });
    }
    setTimeout(() => atualizarPosicao(true), semMovimento() ? 0 : 280);   // espera a rolagem suave antes de medir
    b.querySelector('[data-tour="proximo"]').focus({ preventScroll: true });
  }

  // ---------- abrir e fechar ----------
  function abrir(depois) {
    if (T.ativo) return;
    if (st.menuAreas) { st.menuAreas = false; P.render(); }
    T.passos = ROTEIRO.filter(p => elementos(p).length);
    if (!T.passos.length) { if (depois) depois(); return; }
    T.ativo = true; st.tour = true; T.i = 0; T.atual = []; T.depois = depois || null;
    montar();
    mostrar();
  }
  function terminar() {
    if (!T.ativo) return;
    T.ativo = false; st.tour = false;
    cancelAnimationFrame(T.quadro);
    if (T.el) { T.el.remove(); T.el = null; }
    gravarVisto();
    const d = T.depois; T.depois = null;
    if (d) d();
    const bt = document.querySelector('.tour-botao'); if (bt) bt.focus({ preventScroll: true });
  }
  function ir(delta) {
    const j = T.i + delta;
    if (j < 0) return;
    if (j >= T.passos.length) { terminar(); return; }
    T.i = j; mostrar();
  }

  // Chamado depois do login (auto = true; "depois" abre o quadro "Regras da fila") e pelo botão "Como usar".
  P.iniciarTour = async function (auto, depois) {
    if (auto) {
      const fora = st.perfil === 'gestor' || st.verComo || st.area !== 'fila';
      if (fora || await lerVisto()) { if (depois) depois(); return; }
    }
    abrir(depois);
  };

  // ---------- botão na Fila (ao lado de "Regras da fila") ----------
  P.botaoTour = function () {
    const balao = 'Mostra de novo, passo a passo, onde fica cada coisa na fila';
    return `<button type="button" class="btn discreto tour-botao" data-tour="abrir" data-balao="${esc(balao)}" aria-description="${esc(balao)}">Como usar</button>`;
  };

  // ---------- eventos ----------
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-tour]');
    if (T.ativo && T.el && T.el.contains(e.target)) {   // dentro do tour: só os botões do balão respondem
      e.stopPropagation();
      if (!b) return;
      if (b.dataset.tour === 'pular') terminar();
      else if (b.dataset.tour === 'voltar') ir(-1);
      else if (b.dataset.tour === 'proximo') ir(1);
      return;
    }
    if (b && b.dataset.tour === 'abrir') P.iniciarTour(false);
  }, true);
  document.addEventListener('keydown', e => {
    if (!T.ativo) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); terminar(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); ir(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); ir(-1); }
    else if (e.key === 'Tab') {   // o foco fica no balão
      const bts = [...T.el.querySelectorAll('.tour-balao button:not([hidden])')];
      const i = bts.indexOf(document.activeElement);
      e.preventDefault();
      bts[(i + (e.shiftKey ? -1 : 1) + bts.length) % bts.length].focus();
    }
  }, true);
  let adiar = 0;
  const reposicionar = () => { if (!T.ativo) return; clearTimeout(adiar); adiar = setTimeout(() => atualizarPosicao(false), 60); };
  window.addEventListener('resize', reposicionar);
  window.addEventListener('scroll', reposicionar, true);
  // A tela do painel é redesenhada a cada render(); o recorte acompanha (o próprio tour fica fora do que é observado).
  new MutationObserver(ms => { if (T.ativo && ms.some(m => !T.el || !T.el.contains(m.target))) reposicionar(); })
    .observe(document.body, { childList: true, subtree: true });
})();
