/* Fila de Trabalho da Vara: atualização automática "ao vivo" (dezembro de 2026, para reduzir o Egress do Supabase).
   Antes, cada aba aberta relia quase tudo a cada 60 s e a cada volta à aba (cerca de 2,3 MB por vez). Agora:
   - o banco mantém um placar (painel_versoes: uma versão por grupo de dados; sql/painel_versoes.sql) e, a cada gravação,
     avisa pelo canal privado "painel-versoes" do Supabase Realtime qual grupo mudou ({ chave, versao }, sem dados);
   - a tela relê só aquele grupo (P.carregarParte, em app.js), em segundos.
   Redes de segurança:
   - conferência do placar (menos de 2 KB): a cada 5 min com o canal no ar; a cada 1 min sem ele (modo de reserva:
     rede que bloqueia WebSocket, conexão caída ou tempo real desligado pelo Gestor); na hora ao reconectar, ao voltar
     à aba, quando a internet volta e quando o computador acorda;
   - aba escondida não consulta nada: só anota o que mudou e aplica ao voltar;
   - tela ocupada (janela, anotação, tour, gravação): as mudanças esperam e entram quando ela fica livre;
   - recarga completa uma vez por dia (primeira volta à aba depois das 6h) e ao reconectar depois de 30 min sem canal;
   - sem o placar (tabela indisponível), volta ao jeito antigo, mas a cada 5 min;
   - sinal no topo (verde, âmbar ou vermelho, com balão) e, para o Gestor, a situação e o interruptor em "Situação dos dados".
*/
(function () {
  'use strict';
  const P = window.PAINEL;
  if (!P || !P.render) return;
  const { st, esc, dataHoraBR, toast, falha, iso } = P;
  const MIN = 60000;
  const CONF_AO_VIVO = 5 * MIN, CONF_RESERVA = MIN, CONF_LEGADO = 5 * MIN;
  const ESPERA_CANAL = 30000, AGRUPAR = 2000, TICK = 15000, SALTO_RELOGIO = 2 * MIN, QUEDA_LONGA = 30 * MIN;
  const RECONEXAO = [5000, 15000, MIN, 5 * MIN];
  const TOPICO = 'painel-versoes';

  // estado: 'conectando' | 'aovivo' | 'reserva' (sem canal, conferindo a cada minuto) | 'desligado' (Gestor desligou o
  // tempo real) | 'legado' (sem placar) | 'parado' (sem login)
  const A = {
    estado: 'parado', canal: null, canalId: 0, abertoEm: 0, caiuEm: 0, tentativa: 0, reconTimer: 0,
    pend: new Map(), agrupaTimer: 0, tick: 0, relogio: 0, ultimaConf: 0, ultimoOk: 0, semBanco: 0,
    conferindo: false, aplicando: false, diaCompleto: '', completoPendente: false, eventos: false,
  };
  P.aoVivo = A;   // para diagnóstico no console

  const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  const tempoRealLigado = () => !(st.atualizacaoCfg && st.atualizacaoCfg.tempoReal === false);

  // ---------- sinal no topo ----------
  const SINAL = {
    aovivo: ['verde', 'Atualização ao vivo', 'As mudanças feitas por outras pessoas aparecem em segundos.'],
    conectando: ['neutro', 'Conectando a atualização ao vivo…', 'Enquanto isso, o painel confere as mudanças a cada minuto.'],
    reserva: ['ambar', 'Reconectando: conferindo a cada minuto', 'A atualização ao vivo caiu ou não está disponível nesta rede. O painel confere as mudanças a cada minuto e tenta reconectar sozinho.'],
    desligado: ['ambar', 'Atualização a cada minuto', 'O Gestor desligou a atualização ao vivo. O painel confere as mudanças a cada minuto.'],
    legado: ['ambar', 'Atualização a cada 5 minutos', 'O placar de mudanças não está disponível. O painel recarrega tudo a cada 5 minutos.'],
  };
  function estadoTela() {
    if (A.estado === 'parado') return null;
    if (A.semBanco) return ['vermelho', 'Sem conexão com o banco desde ' + dataHoraBR(A.semBanco), 'O painel não consegue falar com o banco. Os dados na tela podem estar desatualizados. Confira a internet; o painel tenta de novo sozinho.'];
    return SINAL[A.estado] || null;
  }
  function desenharSinal() {
    let el = document.getElementById('ao-vivo');
    if (!el) {
      const sou = document.getElementById('sou'); if (!sou) return;
      el = document.createElement('span'); el.id = 'ao-vivo'; el.className = 'ao-vivo'; el.setAttribute('role', 'status');
      sou.insertBefore(el, document.getElementById('btn-sair'));   // ao lado do Sair
    }
    const e = estadoTela();
    el.hidden = !e;
    if (!e) return;
    const h = `<i class="ao-vivo-ponto ${e[0]}" aria-hidden="true"></i>`;
    if (el.dataset.h !== h + e[1]) {
      el.innerHTML = h; el.dataset.h = h + e[1];
      el.dataset.balao = `${e[1]}. ${e[2]}`; el.dataset.balaoDir = 'dir'; el.tabIndex = 0;
      el.setAttribute('aria-label', e[1]); el.setAttribute('aria-description', e[2]);
    }
    // O Gestor vê o estado também em "Situação dos dados" (gestao.js chama P.situacaoAoVivoHTML).
    if (st.perfil === 'gestor' && st.area === 'gestor' && !P.ocupado()) { const s = document.getElementById('ao-vivo-situacao'); if (s && s.dataset.h !== situacaoTexto()) P.render(); }
  }
  function mudarEstado(novo) {
    if (A.estado === novo) return;
    A.estado = novo;
    desenharSinal();
  }

  // ---------- aplicar mudanças ----------
  // pend: chave → versão a alcançar (ou 0 quando só se sabe que mudou).
  function anotar(chave, versao) {
    const atual = A.pend.get(chave) || 0;
    A.pend.set(chave, Math.max(atual, Number(versao) || 0));
  }
  function agendarAplicar(ms) {
    clearTimeout(A.agrupaTimer);
    A.agrupaTimer = setTimeout(aplicar, ms == null ? AGRUPAR : ms);
  }
  async function aplicar() {
    if (A.aplicando || !A.pend.size || document.hidden || P.ocupado()) return;   // o tick tenta de novo
    A.aplicando = true;
    const lote = [...A.pend.entries()]; A.pend.clear();
    let ok = 0;
    for (const [chave, alvo] of lote) {
      try {
        await P.carregarParte(chave);
        if (st.versoes) st.versoes[chave] = Math.max(st.versoes[chave] || 0, alvo);
        if (chave === 'config') P.ajustarAoVivo();   // o Gestor pode ter ligado ou desligado o tempo real
        ok++;
      } catch (e) {
        console.error('Atualização de ' + chave + ' falhou', e);
        anotar(chave, alvo);   // tenta de novo no próximo tick
      }
    }
    A.aplicando = false;
    if (ok && st.estado === 'ok' && !P.ocupado()) P.render();
  }

  // Aviso do canal: { chave, versao }.
  function receber(msg) {
    const p = msg && (msg.payload || msg);
    if (!p || !p.chave || !st.versoes) return;
    if (Number(p.versao) <= (st.versoes[p.chave] || 0)) return;   // já lido (ex.: a própria gravação, relida pelo placar)
    anotar(p.chave, p.versao);
    if (!document.hidden) agendarAplicar();
  }

  // ---------- conferência do placar ----------
  async function conferir() {
    if (A.conferindo || st.estado !== 'ok' || !st.sb) return;
    if (A.estado === 'legado') { await completo(); return; }
    A.conferindo = true; A.ultimaConf = Date.now();
    try {
      const v = await P.lerVersoes();
      if (!v) throw new Error('placar indisponível');
      A.ultimoOk = Date.now();
      if (A.semBanco) { A.semBanco = 0; desenharSinal(); }
      if (!st.versoes) st.versoes = {};
      for (const [chave, versao] of Object.entries(v)) if (versao !== st.versoes[chave]) anotar(chave, versao);
    } catch (e) {
      console.warn('Conferência do placar falhou', e);
      if (!A.semBanco) { A.semBanco = A.ultimoOk || Date.now(); desenharSinal(); }
    }
    A.conferindo = false;
    if (A.pend.size) agendarAplicar(0);
  }

  // Recarga completa (rede de segurança): uma vez por dia e depois de muito tempo sem canal.
  async function completo() {
    if (document.hidden || P.ocupado()) { A.completoPendente = true; return; }
    A.completoPendente = false; A.ultimaConf = Date.now();
    try {
      await P.carregar();
      A.pend.clear();
      A.ultimoOk = Date.now(); if (A.semBanco) A.semBanco = 0;
      P.render();
    } catch (e) {
      console.error('Recarga completa falhou', e);
      A.completoPendente = true;
      if (!A.semBanco) A.semBanco = A.ultimoOk || Date.now();
    }
    if (!st.versoes && A.estado !== 'legado') mudarEstado('legado');
    desenharSinal();
  }
  function completoDoDia() {
    if (new Date().getHours() < 6 || A.diaCompleto === hoje()) return false;
    A.diaCompleto = hoje();
    completo();
    return true;
  }

  // ---------- canal de tempo real ----------
  function fecharCanal() {
    clearTimeout(A.reconTimer); A.reconTimer = 0;
    const c = A.canal;
    A.canal = null; A.canalId++;   // antes de remover: o "CLOSED" do canal velho é ignorado
    if (c) { try { st.sb.removeChannel(c); } catch (e) { /* já fechado */ } }
  }
  function abrirCanal() {
    fecharCanal();
    if (!st.sb || !tempoRealLigado() || !st.versoes) return;
    const id = A.canalId;
    A.abertoEm = Date.now();
    if (A.estado !== 'reserva') mudarEstado('conectando');
    try {
      A.canal = st.sb.channel(TOPICO, { config: { private: true } })
        .on('broadcast', { event: 'versao' }, m => { if (id === A.canalId) receber(m); })
        .subscribe(status => { if (id === A.canalId) aoStatus(status); });
    } catch (e) {
      console.warn('Tempo real indisponível', e);
      caiu();
    }
  }
  function aoStatus(status) {
    if (status === 'SUBSCRIBED') {
      const fora = A.caiuEm ? Date.now() - A.caiuEm : 0;
      A.caiuEm = 0; A.tentativa = 0;
      mudarEstado('aovivo');
      // de volta ao ar: confere o que pode ter mudado enquanto o canal estava caído (ou recarrega tudo, se foi muito tempo)
      if (fora > QUEDA_LONGA) completo(); else conferir();
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      caiu();
    }
  }
  function caiu() {
    if (!tempoRealLigado()) return;
    if (!A.caiuEm) A.caiuEm = Date.now();
    mudarEstado('reserva');
    // A própria biblioteca tenta reconectar; se não voltar, o painel reabre o canal com espera crescente.
    if (A.reconTimer) return;
    const espera = RECONEXAO[Math.min(A.tentativa, RECONEXAO.length - 1)];
    A.tentativa++;
    A.reconTimer = setTimeout(() => { A.reconTimer = 0; if (A.estado !== 'aovivo' && st.estado === 'ok' && tempoRealLigado()) abrirCanal(); }, espera);
  }

  // ---------- relógio ----------
  function tick() {
    const agora = Date.now();
    const acordou = A.relogio && agora - A.relogio > SALTO_RELOGIO;   // computador hibernou (o tick parou)
    A.relogio = agora;
    if (st.estado !== 'ok' || A.estado === 'parado') return;
    if (document.hidden) return;   // aba escondida: nada de consulta (o canal continua anotando)
    if (A.estado === 'conectando' && agora - A.abertoEm > ESPERA_CANAL) mudarEstado('reserva');
    if (acordou) { if (A.estado !== 'aovivo' && tempoRealLigado() && st.versoes) abrirCanal(); conferir(); return; }
    if (A.completoPendente) { completo(); return; }
    if (completoDoDia()) return;
    const intervalo = A.estado === 'aovivo' ? CONF_AO_VIVO : A.estado === 'legado' ? CONF_LEGADO : CONF_RESERVA;
    if (agora - A.ultimaConf >= intervalo) { conferir(); return; }
    if (A.pend.size) aplicar();
  }
  function aoVoltar() {
    if (document.hidden || A.estado === 'parado' || st.estado !== 'ok') return;
    A.relogio = Date.now();
    if (completoDoDia()) return;
    if (A.estado === 'legado') { if (Date.now() - A.ultimaConf >= CONF_LEGADO) completo(); return; }
    conferir();   // placar: poucos bytes; relê só o que mudou enquanto a aba estava escondida
  }
  function ligarEventos() {
    if (A.eventos) return;
    A.eventos = true;
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('online', () => {
      if (A.estado === 'parado') return;
      if (A.estado !== 'aovivo' && tempoRealLigado() && st.versoes) { A.tentativa = 0; abrirCanal(); }
      conferir();
    });
    // Interruptor do Gestor (em "Situação dos dados").
    const vg = document.getElementById('v-gestao');
    if (vg) vg.addEventListener('change', e => { if (e.target && e.target.id === 'av-tempo-real') gravarInterruptor(e.target.checked); });
  }

  // ---------- ligar e desligar (login e saída) ----------
  P.ligarAoVivo = function () {
    ligarEventos();
    clearInterval(A.tick);
    A.pend.clear(); A.semBanco = 0; A.caiuEm = 0; A.tentativa = 0;
    A.relogio = A.ultimaConf = A.ultimoOk = Date.now();
    A.diaCompleto = new Date().getHours() >= 6 ? hoje() : '';   // acabou de carregar tudo
    A.tick = setInterval(tick, TICK);
    A.estado = 'conectando';
    P.ajustarAoVivo();
  };
  P.desligarAoVivo = function () {
    clearInterval(A.tick); A.tick = 0;
    clearTimeout(A.agrupaTimer);
    fecharCanal();
    A.pend.clear(); A.semBanco = 0;
    mudarEstado('parado');
  };
  // Depois de cada carga completa (app.js) ou mudança de configuração: escolhe o modo pelo placar e pelo interruptor.
  P.ajustarAoVivo = function () {
    if (A.estado === 'parado') return;
    if (!st.versoes) { fecharCanal(); mudarEstado('legado'); return; }
    if (!tempoRealLigado()) { fecharCanal(); A.caiuEm = 0; mudarEstado('desligado'); return; }
    if (!A.canal) abrirCanal();
    desenharSinal();
  };

  // ---------- Painel do Gestor: situação e interruptor ----------
  function situacaoTexto() { const e = estadoTela(); return e ? e[1] : 'Atualização automática parada'; }
  P.situacaoAoVivoHTML = function () {
    const e = estadoTela() || ['neutro', 'Atualização automática parada', ''];
    const ligado = tempoRealLigado();
    const balao = 'Desligada, ninguém recebe as mudanças em segundos: o painel de cada pessoa confere a cada minuto. Use se a atualização ao vivo der problema. Vale para todos os computadores.';
    return `<div class="ao-vivo-situacao" id="ao-vivo-situacao" data-h="${esc(e[1])}">
      <p><i class="ao-vivo-ponto ${e[0]}" aria-hidden="true"></i> <strong>Atualização automática neste computador:</strong> ${esc(e[1])}.${A.ultimoOk ? ` Última conferência: ${esc(dataHoraBR(A.ultimoOk))}.` : ''}</p>
      <div class="marcar-cfg"><label data-balao="${esc(balao)}" aria-description="${esc(balao)}"><input type="checkbox" id="av-tempo-real"${ligado ? ' checked' : ''}> Atualização ao vivo (tempo real) para todos</label></div>
    </div>`;
  };
  async function gravarInterruptor(ligar) {
    const valor = Object.assign({}, st.atualizacaoCfg || {}, { tempoReal: !!ligar });
    const { error } = await st.sb.from('config').upsert({ chave: 'atualizacao', valor, atualizado_em: iso(Date.now()), atualizado_por: st.email }, { onConflict: 'chave' });
    if (error) { falha(error); P.render(); return; }
    st.atualizacaoCfg = valor;
    P.ajustarAoVivo();
    toast(ligar ? 'Atualização ao vivo ligada para todos.' : 'Atualização ao vivo desligada: os painéis conferem a cada minuto.');
    P.render();
  }

  // Se o login terminou antes deste arquivo carregar (rede muito rápida), liga agora.
  if (st.estado === 'ok' && st.email) P.ligarAoVivo();
})();
