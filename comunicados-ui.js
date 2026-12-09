/* Fila de Trabalho da Vara: comunicado instantâneo do Gestor a pessoas escolhidas.
   O Gestor escreve o comunicado no Painel do Gestor → Início e marca as pessoas. Cada destinatário recebe o INSERT pelo
   Supabase Realtime (canal "comunicados", respeitando a RLS de sql/comunicados.sql) e vê o aviso na hora. Quem não estava com o
   painel aberto vê os pendentes ao entrar (carregarComunicados, chamado por carregar()). "Ciente" grava a leitura em
   comunicados_leituras. O aviso é um overlay próprio (não usa #modal), para o atualizar de 60 s não o fechar. */
(function () {
  'use strict';
  const P = window.PAINEL;
  if (!P || !P.render) return;
  const { st, esc, toast, falha, iso } = P;
  const $ = sel => document.querySelector(sel);
  const LIMITE = 20;

  // Estado próprio do comunicado; zera quando entra outra conta nesta página.
  const C = () => {
    if (!st.com || st.com.de !== st.email) st.com = { de: st.email, envios: [], lidos: new Map(), pendentes: [], vistos: new Set(), canal: null, aberto: false, rascTexto: '', rascPara: new Set(), gravando: false };
    return st.com;
  };

  // ---------- leitura de dados ----------
  P.carregarComunicados = async function () {
    if (P.tem2V && !P.tem2V()) return;   // só da 2ª Vara: quem só tem a 11ª não lê
    if (!st.sb || !st.email || !st.pessoa) return;
    const c = C();
    try {
      if (st.perfil === 'gestor') {
        const r = await st.sb.from('comunicados').select('id,criado_em,criado_por,para,texto').order('id', { ascending: false }).limit(LIMITE);
        if (r.error) throw r.error;
        c.envios = r.data || [];
        c.lidos = new Map();
        if (c.envios.length) {
          const l = await st.sb.from('comunicados_leituras').select('comunicado_id,pessoa,lido_em').in('comunicado_id', c.envios.map(x => x.id));
          if (l.error) throw l.error;
          for (const x of l.data || []) { if (!c.lidos.has(x.comunicado_id)) c.lidos.set(x.comunicado_id, new Map()); c.lidos.get(x.comunicado_id).set(x.pessoa, ms(x.lido_em)); }
        }
        return;
      }
      // Destinatário: a RLS já devolve só os comunicados em que a pessoa está na lista.
      const r = await st.sb.from('comunicados').select('id,criado_em,criado_por,para,texto').order('id', { ascending: false }).limit(LIMITE);
      if (r.error) throw r.error;
      const recebidos = r.data || [];
      const l = await st.sb.from('comunicados_leituras').select('comunicado_id').eq('pessoa', st.pessoa);
      if (l.error) throw l.error;
      const jaLidos = new Set((l.data || []).map(x => x.comunicado_id));
      c.pendentes = recebidos.filter(x => !jaLidos.has(x.id) && !c.vistos.has(x.id)).reverse(); // mais antigo primeiro
      if (c.pendentes.length) abrirProximo();
    } catch (e) { console.warn('Comunicados indisponíveis', e); }
  };

  // Canal de tempo real: uma assinatura por login. O evento chega a todos que a RLS deixa ler; a tela confere a lista.
  P.ligarComunicados = function () {
    if (P.tem2V && !P.tem2V()) return;
    if (!st.sb || !st.pessoa || st.perfil === 'gestor') return;
    const c = C();
    try {
      if (c.canal) { try { st.sb.removeChannel(c.canal); } catch (e) { /* canal já fechado */ } c.canal = null; }
      c.canal = st.sb.channel('comunicados-' + st.pessoa)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'comunicados' }, p => receber(p.new))
        .subscribe();
    } catch (e) { console.warn('Comunicados em tempo real indisponíveis', e); }   // sem tempo real, o aviso aparece ao entrar ou na próxima atualização
  };

  function receber(row) {
    if (!row || !Array.isArray(row.para) || !row.para.includes(st.pessoa)) return;
    const c = C();
    if (c.vistos.has(row.id) || c.pendentes.some(x => x.id === row.id)) return;
    c.pendentes.push(row);
    abrirProximo();
  }

  // ---------- aviso para o destinatário ----------
  const ms = v => (v ? new Date(v).getTime() : 0);

  function abrirProximo() {
    const c = C();
    if (c.aberto || !c.pendentes.length || st.perfil === 'gestor') return;
    c.aberto = true;
    desenharAviso();
  }

  function desenharAviso() {
    let el = $('#modal-comunicado');
    if (!el) { el = document.createElement('div'); el.id = 'modal-comunicado'; document.body.appendChild(el); }
    const c = C();
    const atual = c.pendentes[0];
    if (!atual) { el.innerHTML = ''; c.aberto = false; return; }
    const total = c.pendentes.length;
    el.innerHTML = `<div class="modal-fundo"><div class="modal com-modal" role="alertdialog" aria-modal="true" aria-labelledby="com-tit" aria-describedby="com-texto">
      <h2 id="com-tit"><span aria-hidden="true">📢</span> Comunicado da Gestão</h2>
      <div class="corpo">
        <p class="small muted">Enviado em ${esc(P.dataHoraBR(ms(atual.criado_em)))}${total > 1 ? ' · ' + total + ' comunicados na fila' : ''}</p>
        <p id="com-texto" class="com-texto">${esc(atual.texto)}</p>
      </div>
      <div class="com-rodape"><button type="button" class="btn primario" data-comacao="entendi">Ciente</button></div>
    </div></div>`;
    const b = el.querySelector('[data-comacao="entendi"]'); if (b) b.focus();
  }

  async function entendi() {
    const c = C();
    const atual = c.pendentes[0]; if (!atual || c.gravando) return;
    c.gravando = true;
    try {
      const { error } = await st.sb.from('comunicados_leituras').insert({ comunicado_id: atual.id, pessoa: st.pessoa });
      if (error && error.code !== '23505') throw error; // 23505: já registrado (duplicado); segue
      c.vistos.add(atual.id);
      c.pendentes.shift();
      c.aberto = false;
      desenharAviso();
      abrirProximo();
    } catch (e) { falha(e); }
    c.gravando = false;
  }

  // ---------- envio (Gestor, Painel do Gestor → Início) ----------
  P.painelComunicadoGestao = function () {
    const c = C();
    const pessoas = P.pessoas().slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    const alterado = c.rascTexto.trim() !== '' || c.rascPara.size > 0;
    const lista = pessoas.length
      ? pessoas.map(p => `<label class="com-pessoa"><input type="checkbox" name="com-para" value="${esc(p.id)}"${c.rascPara.has(p.id) ? ' checked' : ''}> ${esc(p.nome)}</label>`).join('')
      : '<p class="small muted">Nenhuma pessoa cadastrada.</p>';
    const historico = c.envios.length ? c.envios.map(x => {
      const destinos = Array.isArray(x.para) ? x.para : [];
      const lidos = c.lidos.get(x.id) || new Map();
      const linhas = destinos.map(p => `<li>${esc(P.nomeDe(p))}: ${lidos.has(p) ? 'leu em ' + esc(P.dataHoraBR(lidos.get(p))) : '<span class="muted">ainda não leu</span>'}</li>`).join('');
      return `<details class="com-envio"><summary>${esc(P.dataHoraBR(ms(x.criado_em)))} · ${destinos.length === 1 ? '1 pessoa' : destinos.length + ' pessoas'} · ${esc(String(x.texto).slice(0, 80))}${String(x.texto).length > 80 ? '…' : ''}</summary><p class="com-texto">${esc(x.texto)}</p><ul class="qd-lista">${linhas}</ul></details>`;
    }).join('') : '<p class="small muted">Nenhum comunicado enviado ainda.</p>';
    return `<section class="painel largo" id="painel-comunicado">
      <h2>Comunicado instantâneo</h2>
      <p>Escolha as pessoas e escreva o comunicado. Ele aparece na hora na tela de quem estiver com o painel aberto; quem não estiver vê ao entrar. Cada pessoa confirma com “Ciente”, e a confirmação aparece aqui.</p>
      <div class="com-escolha" role="group" aria-label="Pessoas que recebem">${lista}</div>
      <div class="linha-botoes">
        <button class="btn discreto" type="button" data-comacao="marcar-todos">Marcar todos</button>
        <button class="btn discreto" type="button" data-comacao="limpar-todos">Desmarcar todos</button>
      </div>
      <textarea id="com-texto-rasc" rows="3" maxlength="600" placeholder="Ex.: reunião da equipe amanhã, às 9h, na sala de audiências" aria-label="Texto do comunicado">${esc(c.rascTexto)}</textarea>
      <div class="linha-botoes">
        <button class="btn primario" type="button" data-comacao="enviar"${alterado && !st.gravando ? '' : ' disabled'}>Enviar agora</button>
        <span class="small muted" id="com-estado">${c.rascPara.size ? c.rascPara.size + (c.rascPara.size === 1 ? ' pessoa marcada' : ' pessoas marcadas') : 'Nenhuma pessoa marcada'}</span>
      </div>
      <h3>Últimos comunicados</h3>
      ${historico}
    </section>`;
  };

  async function enviar() {
    const c = C();
    const texto = c.rascTexto.trim();
    const para = [...c.rascPara];
    if (!para.length) return toast('Marque pelo menos uma pessoa.');
    if (!texto) return toast('Escreva o comunicado.');
    if (st.gravando) return;
    st.gravando = true; c.gravando = true;
    try {
      const { error } = await st.sb.from('comunicados').insert({ criado_por: st.email, para, texto });
      if (error) throw error;
      c.rascTexto = ''; c.rascPara = new Set();
      toast(para.length === 1 ? 'Comunicado enviado a 1 pessoa.' : 'Comunicado enviado a ' + para.length + ' pessoas.');
      await P.carregarComunicados();
    } catch (e) { falha(e); }
    st.gravando = false; c.gravando = false;
    P.render();
  }

  // ---------- eventos ----------
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-comacao]'); if (!b) return;
    const acao = b.dataset.comacao, c = C();
    if (acao === 'entendi') entendi();
    else if (acao === 'enviar') enviar();
    else if (acao === 'marcar-todos') { c.rascPara = new Set(P.pessoas().map(p => p.id)); P.render(); }
    else if (acao === 'limpar-todos') { c.rascPara = new Set(); P.render(); }
  });
  document.addEventListener('change', e => {
    if (e.target.name !== 'com-para') return;
    const c = C();
    if (e.target.checked) c.rascPara.add(e.target.value); else c.rascPara.delete(e.target.value);
    const s = $('#com-estado'); if (s) s.textContent = c.rascPara.size ? c.rascPara.size + (c.rascPara.size === 1 ? ' pessoa marcada' : ' pessoas marcadas') : 'Nenhuma pessoa marcada';
    const bt = document.querySelector('[data-comacao="enviar"]'); if (bt) bt.disabled = !(c.rascTexto.trim() && c.rascPara.size);
  });
  document.addEventListener('input', e => {
    if (e.target.id !== 'com-texto-rasc') return;
    const c = C(); c.rascTexto = e.target.value;
    const bt = document.querySelector('[data-comacao="enviar"]'); if (bt) bt.disabled = !(c.rascTexto.trim() && c.rascPara.size);
  });
})();
