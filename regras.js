/* Lógica pura do painel: leitura do CSV do PJe+R, distribuição e ordenação. Sem DOM; testável em Node. */
(function (root) {
  const semAcento = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '');
  const chaveCab = s => semAcento(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const normTexto = s => semAcento(s).toLowerCase().replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim();
  const soDigitos = s => String(s == null ? '' : s).replace(/\D/g, '');

  // Cabeçalho do PJe+R (nome interno ou formatado) -> campo curto. Só o que o painel usa.
  const CABECALHOS = {
    numeroprocesso: 'n', numerodoprocesso: 'n',
    classejudicial: 'c', classe: 'c',
    datachegada: 'ch', datadechegada: 'ch',
    nometarefa: 't', tarefa: 't',
    tagsprocessolist: 'e', etiquetas: 'e',
    cargojudicial: 'cg',
    sigiloso: 'sg',
  };

  // Os seis setores da vara: texto da planilha de tarefas -> id usado no painel.
  const SETORES_VARA = {
    secretaria: 'secretaria', 'triagem inicial': 'triagem', triagem: 'triagem', comunicacao: 'comunicacao',
    pagamentos: 'pagamentos', audiencia: 'audiencia', pericia: 'pericia',
  };

  function detectarSeparador(texto) {
    const primeira = texto.split(/\r?\n/, 1)[0] || '';
    let melhor = ';', max = -1;
    for (const sep of [';', ',', '\t']) {
      let n = 0, aspas = false;
      for (const ch of primeira) { if (ch === '"') aspas = !aspas; else if (ch === sep && !aspas) n++; }
      if (n > max) { max = n; melhor = sep; }
    }
    return melhor;
  }

  function lerLinhasCsv(texto) {
    texto = String(texto).replace(/^﻿/, '');
    const sep = detectarSeparador(texto);
    const linhas = [];
    let campo = '', linha = [], aspas = false;
    for (let i = 0; i < texto.length; i++) {
      const ch = texto[i];
      if (aspas) {
        if (ch === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else aspas = false; }
        else campo += ch;
      } else if (ch === '"' && campo === '') aspas = true;
      else if (ch === sep) { linha.push(campo); campo = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && texto[i + 1] === '\n') i++;
        linha.push(campo); campo = '';
        if (linha.length > 1 || linha[0].trim() !== '') linhas.push(linha);
        linha = [];
      } else campo += ch;
    }
    if (campo !== '' || linha.length) { linha.push(campo); if (linha.length > 1 || linha[0].trim() !== '') linhas.push(linha); }
    return linhas;
  }

  function lerData(v) {
    if (v == null) return null;
    const s = String(v).trim();
    if (!s) return null;
    if (/^\d{10,13}$/.test(s)) return s.length <= 10 ? Number(s) * 1000 : Number(s);
    let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) {
      let ano = Number(m[3]); if (ano < 100) ano += 2000;
      return new Date(ano, Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)).getTime();
    }
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)).getTime();
    const t = Date.parse(s);
    return isNaN(t) ? null : t;
  }

  function lerBooleano(v) {
    const s = normTexto(v);
    return s === 'true' || s === 'sim' || s === 's' || s === '1' || s === 'verdadeiro';
  }

  function lerEtiquetas(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s || s === '[]') return '';
    if (s[0] === '[') {
      try {
        const lista = JSON.parse(s);
        if (Array.isArray(lista)) {
          return lista.map(x => typeof x === 'string' ? x : (x && (x.nomeTag || x.nomeTagCompleto || x.nome || x.tag || x.descricao)) || '')
            .filter(Boolean).join(', ');
        }
      } catch (e) { /* segue como texto */ }
    }
    return s;
  }

  function formatarCNJ(numero) {
    const d = soDigitos(numero);
    if (d.length !== 20) return String(numero == null ? '' : numero).trim();
    return `${d.slice(0, 7)}-${d.slice(7, 9)}.${d.slice(9, 13)}.${d.slice(13, 14)}.${d.slice(14, 16)}.${d.slice(16)}`;
  }

  // Jurisdição Delegada (JD): situações na ordem em que o servidor precisa agir (rejeitadas primeiro) e o plural de cada uma.
  const SITUACOES_JD = [
    ['Rejeitada pelo TRF', 'Rejeitadas pelo TRF'], ['Devolvida', 'Devolvidas'], ['Em Conferência', 'Em Conferência'],
    ['Em Elaboração', 'Em Elaboração'], ['Assinada', 'Assinadas'], ['Autuada no TRF', 'Autuadas no TRF'],
    ['Paga', 'Pagas'], ['Cancelada', 'Canceladas'],
  ];
  const JD_EM_ALERTA = new Set(['Rejeitada pelo TRF', 'Devolvida']);
  // Situações do JD que ainda vão gerar pagamento (filtro "Pago, nada pendente"). Rejeitada e Devolvida não entram:
  // costuma sair um requisitório novo, que é o que aparece pago (regra do Alberto, 01/12/2026).
  const JD_PENDENTE = ['Em Elaboração', 'Em Conferência', 'Assinada', 'Autuada no TRF'];

  // Linhas da planilha do JD (Nº do processo | Nº da requisição | Tipo | Valor | Situação) -> um item por processo:
  // { n: requisições, prc: quantas são PRC, s: { situação: quantidade }, tp: { PRC|RPV: { situação: quantidade } } }, chaveado pelos
  // 20 dígitos do processo. `tp` (por tipo) alimenta o balão do card; envios feitos antes dele não têm esse campo.
  function resumirJD(linhas) {
    const itens = {}; let requisicoes = 0, prc = 0; const vistas = new Set();
    for (const c of linhas) {
      const chave = soDigitos(c && c[0]);
      if (chave.length !== 20) continue;                    // cabeçalho e linhas em branco
      const req = String(c[1] == null ? '' : c[1]).trim(), tipo = String(c[2] == null ? '' : c[2]).trim().toUpperCase(), sit = String(c[4] == null ? '' : c[4]).trim();
      if (!req || !sit || vistas.has(req)) continue;
      vistas.add(req);
      const it = itens[chave] || (itens[chave] = { n: 0, prc: 0, s: {}, tp: {} });
      it.n++; it.s[sit] = (it.s[sit] || 0) + 1; requisicoes++;
      const porTipo = it.tp[tipo || 'RPV'] || (it.tp[tipo || 'RPV'] = {});
      porTipo[sit] = (porTipo[sit] || 0) + 1;
      if (tipo === 'PRC') { it.prc++; prc++; }
    }
    return { itens, processos: Object.keys(itens).length, requisicoes, prc };
  }

  // Partes do texto do card, na ordem de urgência: [{ n, rotulo, alerta }]. Situação desconhecida vai ao fim, com o nome original.
  function partesJD(it) {
    const s = it && it.s || {}, partes = [], usadas = new Set();
    for (const [sing, plural] of SITUACOES_JD) {
      if (s[sing]) { partes.push({ n: s[sing], rotulo: s[sing] > 1 ? plural : sing, alerta: JD_EM_ALERTA.has(sing) }); usadas.add(sing); }
    }
    for (const [sit, n] of Object.entries(s)) if (!usadas.has(sit) && n) partes.push({ n, rotulo: sit, alerta: false });
    return partes;
  }

  // Texto do balão do card, uma linha por tipo (PRC primeiro, porque leva mais de um ano):
  // "17 requisições no JD" / "PRC: 1 Autuada no TRF; 9 Pagas" / "RPV: 3 Canceladas; 4 Pagas".
  function balaoJD(it) {
    if (!it) return '';
    const n = it.n || 0;
    const linhas = [`${n} ${n === 1 ? 'requisição' : 'requisições'} no JD`];
    const tp = it.tp || null;
    if (!tp) { if (it.prc > 0) linhas.push(`PRC: ${it.prc}`); return linhas.join('\n'); }   // dados de um envio anterior ao balão
    const tipos = Object.keys(tp).sort((a, b) => (b === 'PRC') - (a === 'PRC') || (b === 'RPV') - (a === 'RPV') || a.localeCompare(b));
    for (const t of tipos) {
      const partes = partesJD({ s: tp[t] }).map(p => `${p.n} ${p.rotulo}`);
      if (partes.length) linhas.push(`${t}: ${partes.join('; ')}`);
    }
    return linhas.join('\n');
  }

  // ---------- Requisitórios expedidos fora do JD (PJE1), lidos do portal RPV/Precatório pelo extrator ----------
  // Só passaram pelo PJE1 os processos que começam com "08" e os "00" de 2018 para trás (o PJe 2.x recebe "00" novos desde 2019).
  function elegivelPJE1(numero) {
    const d = soDigitos(numero);
    if (d.length !== 20) return false;
    return d.startsWith('08') || (d.startsWith('00') && Number(d.slice(9, 13)) <= 2018);
  }
  // Ordem do card: o que ainda pede atenção primeiro. As três últimas são definitivas (o extrator não as consulta de novo).
  const SITUACOES_PJE1 = [['Em andamento', 'Em andamento'], ['Arquivada sem pagamento', 'Arquivadas sem pagamento'], ['Paga', 'Pagas'], ['Cancelada', 'Canceladas']];
  const CAB_PJE1 = ['Nº do processo', 'Nº do requisitório', 'Nº no TRF5', 'Tipo', 'Situação', 'Data da situação', 'Consulta', 'Consultado em'];

  // Planilha do extrator (1ª aba, colunas CAB_PJE1) -> { itens: { <20 dígitos>: { r: [{ num, trf, tp, sit, em }], cons } }, ... }.
  // Linha sem requisitório = processo consultado sem nada no PJE1 (r vazio). "não consultado" = o extrator manteve o que já estava gravado.
  function resumirPJE1(linhas) {
    const cab = (linhas[0] || []).map(c => String(c == null ? '' : c).trim());
    if (CAB_PJE1.some((c, i) => cab[i] !== c)) throw new Error('Esta não é a planilha do PJE1. Ela deve ter, na primeira aba, as colunas ' + CAB_PJE1.join(', ') + '.');
    const itens = {}, porSit = {}, naoConsultados = [], foraDoPadrao = [], doJD = [], vistas = new Set();
    const validas = new Set(SITUACOES_PJE1.map(s => s[0]));
    let requisicoes = 0, prc = 0, novos = 0, reaproveitados = 0;
    const txt = v => String(v == null ? '' : v).trim();
    for (const c of linhas.slice(1)) {
      const chave = soDigitos(c && c[0]);
      if (chave.length !== 20) continue;
      const consulta = txt(c[6]), num = txt(c[1]), trf = txt(c[2]);
      if (consulta === 'não consultado' && !naoConsultados.includes(txt(c[0]))) naoConsultados.push(txt(c[0]));
      // Não consultado e sem nada gravado antes: só avisa; não vira item (o card continua "ainda não consultado").
      if (consulta === 'não consultado' && !num && !trf && !txt(c[7])) continue;
      const it = itens[chave] || (itens[chave] = { r: [], cons: txt(c[7]) });
      if (!num && !trf) continue;
      if (soDigitos(num).length === 19) { doJD.push(num); continue; }   // formato do JD: já aparece no card do JD
      const id = num || trf;
      if (vistas.has(id)) continue;
      vistas.add(id);
      const reg = { num, trf, tp: txt(c[3]).toUpperCase() || 'RPV', sit: txt(c[4]), em: txt(c[5]) };
      if (!validas.has(reg.sit)) throw new Error(`Situação desconhecida na planilha do PJE1: "${reg.sit}" (processo ${txt(c[0])}). As válidas são: ${[...validas].join(', ')}.`);
      if (reg.tp !== 'RPV' && reg.tp !== 'PRC') throw new Error(`Tipo desconhecido na planilha do PJE1: "${reg.tp}" (processo ${txt(c[0])}). Os válidos são RPV e PRC.`);
      it.r.push(reg); requisicoes++;
      porSit[reg.sit] = (porSit[reg.sit] || 0) + 1;
      if (reg.tp === 'PRC') prc++;
      if (soDigitos(num).length !== 17) foraDoPadrao.push(num || trf);
      if (consulta === 'nova') novos++; else if (consulta === 'reaproveitada') reaproveitados++;
    }
    return { itens, processos: Object.keys(itens).length, requisicoes, prc, porSit, novos, reaproveitados, naoConsultados, foraDoPadrao, doJD };
  }

  function contarSit(rs) { const s = {}; for (const x of rs) s[x.sit] = (s[x.sit] || 0) + 1; return s; }
  function partesPJE1(item) {
    const s = contarSit((item && item.r) || []), partes = [], usadas = new Set();
    for (const [sing, plural] of SITUACOES_PJE1) if (s[sing]) { partes.push({ n: s[sing], rotulo: s[sing] > 1 ? plural : sing }); usadas.add(sing); }
    for (const [sit, n] of Object.entries(s)) if (!usadas.has(sit)) partes.push({ n, rotulo: sit });
    return partes;
  }
  function balaoPJE1(item) {
    const rs = (item && item.r) || [];
    if (!rs.length) return '';
    const linhas = [`${rs.length} ${rs.length === 1 ? 'requisição' : 'requisições'} no PJE1`];
    for (const t of ['PRC', 'RPV']) {
      const partes = partesPJE1({ r: rs.filter(x => x.tp === t) }).map(p => `${p.n} ${p.rotulo}`);
      if (partes.length) linhas.push(`PJE1 · ${t}: ${partes.join('; ')}`);
    }
    return linhas.join('\n');
  }
  const prcPJE1 = item => ((item && item.r) || []).filter(x => x.tp === 'PRC').length;

  // Filtro "JD" com as duas origens. itJD: item do JD (ou undefined); itP: item do PJE1 (undefined = não consultado);
  // elegivel: o processo pode ter PJE1 (senão itP é ignorado). Assinada e rejeitada só existem no JD.
  function casaJD(chave, itJD, itP, elegivel) {
    if (!chave) return true;
    const rs = elegivel && itP ? (itP.r || []) : [];
    const doTipoJD = (tipo, sit) => (itJD && itJD.tp && itJD.tp[tipo] && itJD.tp[tipo][sit]) || 0;
    const temP = (tipo, sit) => rs.some(x => x.tp === tipo && (!sit || x.sit === sit));
    if (chave === 'sem') return !itJD && !rs.length;
    if (chave === 'pje1') return rs.length > 0;
    if (chave === 'pje1-andamento') return rs.some(x => x.sit === 'Em andamento');
    if (chave === 'prc') return !!(itJD && itJD.prc > 0) || temP('PRC');
    if (chave === 'prc-pago') return doTipoJD('PRC', 'Paga') > 0 || temP('PRC', 'Paga');
    if (chave === 'rpv-paga') {
      if (itJD && !itJD.tp) return false;   // envio do JD anterior à contagem por tipo
      const prcJD = Object.entries((itJD && itJD.tp && itJD.tp.PRC) || {}).reduce((s, [sit, n]) => s + (sit === 'Cancelada' ? 0 : n), 0);
      const prcP = rs.filter(x => x.tp === 'PRC' && x.sit !== 'Cancelada').length;
      return (doTipoJD('RPV', 'Paga') > 0 || temP('RPV', 'Paga')) && prcJD === 0 && prcP === 0;
    }
    // Pelo menos 1 RPV ou PRC pago (JD ou PJE1) e nada pendente: candidato à extinção do cumprimento.
    // Usa a contagem por situação (s), que existe em todo envio do JD. Elegível ainda não consultado no PJE1 fica de fora.
    if (chave === 'pago-sem-pendencia') {
      if (elegivel && !itP) return false;
      const s = (itJD && itJD.s) || {};
      const pago = (s['Paga'] || 0) > 0 || rs.some(x => x.sit === 'Paga');
      const pendente = JD_PENDENTE.some(sit => (s[sit] || 0) > 0) || rs.some(x => x.sit === 'Em andamento');
      return pago && !pendente;
    }
    if (!itJD) return false;
    if (chave === 'prc-assinado') return doTipoJD('PRC', 'Assinada') > 0;
    if (chave === 'rpv-assinada') return doTipoJD('RPV', 'Assinada') > 0;
    if (chave === 'rejeitada') return !!(itJD.s && itJD.s['Rejeitada pelo TRF'] > 0);
    return false;
  }

  // 7º algarismo da esquerda para a direita, contando só os dígitos do número.
  function digito(numero) {
    const d = soDigitos(numero);
    return d.length >= 7 ? Number(d[6]) : null;
  }

  // As etiquetas (campo "e") ficam só em memória: servem às regras na importação e não são gravadas.
  function lerCsv(texto) {
    const linhas = lerLinhasCsv(texto);
    if (!linhas.length) throw new Error('O arquivo está vazio.');
    const cabecalho = linhas[0].map(h => h.trim());
    const campos = cabecalho.map(h => CABECALHOS[chaveCab(h)] || null);
    if (!campos.includes('n')) {
      throw new Error('Não encontrei a coluna do número do processo ("numeroProcesso" ou "Número do Processo"). Confira se é o CSV do PJe+R.');
    }
    if (!campos.includes('t')) throw new Error('Não encontrei a coluna da tarefa ("nomeTarefa" ou "Tarefa"). Sem ela não dá para saber o setor de cada processo.');
    const itens = [];
    for (const l of linhas.slice(1)) {
      const o = {};
      campos.forEach((k, i) => { if (k && !(k in o) && l[i] != null && l[i].trim() !== '') o[k] = l[i].trim(); });
      if (!o.n || !soDigitos(o.n)) continue;
      const it = { n: formatarCNJ(o.n) };
      for (const k of ['c', 't', 'cg']) if (o[k]) it[k] = o[k];
      const ch = lerData(o.ch); if (ch != null) it.ch = ch;
      const e = lerEtiquetas(o.e); if (e) it.e = e;
      if (o.sg && lerBooleano(o.sg)) it.sg = true;
      itens.push(it);
    }
    return {
      itens,
      reconhecidas: cabecalho.filter((_h, i) => campos[i]),
      ignoradas: cabecalho.filter((h, i) => !campos[i] && h),
      semData: itens.filter(i => i.ch == null).length,
    };
  }

  // Setor composto ("Controle de prazo / Secretaria") vira o setor da vara que aparecer nele; '' = fora da vara.
  function setorPainelDe(texto) {
    for (const parte of normTexto(texto).split('/')) {
      const id = SETORES_VARA[parte.trim()];
      if (id) return id;
    }
    return '';
  }

  // Etiquetas vêm separadas por ", " e algumas têm vírgula interna; compara a etiqueta inteira, com delimitadores.
  // Etiquetas para filtro (Gestão → Configuração): cada uma vale num setor. Formato antigo, só o texto,
  // é de Pagamentos (era o único setor até 03/11/2026).
  function etiquetasFiltro(cfg) {
    return ((cfg && cfg.etiquetasFiltro) || []).map(x => (typeof x === 'string' ? { e: x, s: 'pagamentos' } : { e: (x && x.e) || '', s: (x && x.s) || 'pagamentos' }));
  }

  function temEtiqueta(etiquetas, alvos) {
    if (!etiquetas || !alvos) return false;
    const lista = ', ' + normTexto(etiquetas) + ',';
    return String(alvos).split('|').map(normTexto).filter(Boolean).some(a => lista.includes(', ' + a + ','));
  }

  // Cargo judicial do PJe ("Juiz Federal Titular" / "Juiz Federal Substituto") -> 'T', 'S' ou null.
  function magistradoDeCargo(cg) {
    const t = normTexto(cg);
    return t.includes('titular') ? 'T' : t.includes('substitut') ? 'S' : null;
  }

  // Como temEtiqueta, mas devolve as alternativas de "alvos" que casaram, com o texto original (sem repetir).
  function etiquetasQueCasam(etiquetas, alvos) {
    if (!etiquetas || !alvos) return [];
    const lista = ', ' + normTexto(etiquetas) + ',';
    const achadas = [];
    for (const alt of String(alvos).split('|')) {
      const a = normTexto(alt), txt = alt.trim();
      if (a && txt && lista.includes(', ' + a + ',') && !achadas.includes(txt)) achadas.push(txt);
    }
    return achadas;
  }

  // Alternativas separadas por "|": sigla (sem espaço) casa por igualdade; nome por extenso casa por "contém".
  function casaPadrao(valor, padrao) {
    const v = normTexto(valor);
    if (!v) return false;
    return String(padrao || '').split('|').map(normTexto).filter(Boolean).some(p => (p.includes(' ') ? v.includes(p) : v === p));
  }

  function mapaTarefas(tabela) {
    if (tabela instanceof Map) return tabela;
    const lista = Array.isArray(tabela) ? tabela : ((tabela && tabela.itens) || []);
    const m = new Map();
    for (const t of lista) if (t && t.tarefa) m.set(normTexto(t.tarefa), t);
    return m;
  }

  function tipoTarefa(tarefa, tabela) {
    const linha = mapaTarefas(tabela).get(normTexto(tarefa));
    if (!linha) return 'normal';
    return linha.urgente ? 'urgente' : linha.zerar ? 'prioritaria' : 'normal';
  }

  // Urgente também quando a tarefa tem "Urgente se etiqueta" e o processo tem essa etiqueta.
  // Na importação usa as etiquetas (it.e); depois da gravação, a marca fica em it.u.
  // Prioritária também quando o processo tem uma etiqueta com prioridade (it.p, marcado na gravação), se nada o torna urgente.
  function tipoItem(it, tabela) {
    if (it.u) return 'urgente';
    const linha = mapaTarefas(tabela).get(normTexto(it.t));
    if (linha && linha.etiquetaUrgente && temEtiqueta(it.e, linha.etiquetaUrgente)) return 'urgente';
    const t = tipoTarefa(it.t, tabela);
    return t === 'normal' && it.p ? 'prioritaria' : t;
  }

  // Etiquetas com caráter de urgência ou prioridade (Gestão): as etiquetas do processo que casaram, por caráter.
  function causasDeEtiqueta(etiquetas, regras) {
    const r = { urgente: [], prioritaria: [] };
    if (!etiquetas || !regras || !regras.length) return r;
    for (const x of regras) {
      if (!x || !x.e || x.k === 'classe') continue;
      const k = x.t === 'urgente' ? 'urgente' : 'prioritaria';
      for (const e of etiquetasQueCasam(etiquetas, x.e)) if (!r[k].includes(e)) r[k].push(e);
    }
    return r;
  }

  // Classe digitada pelo Gestor em qualquer forma (sigla do PJe+R, código CNJ ou nome por extenso, sem diferenciar
  // maiúsculas e acentos) -> { cod, d (nome por extenso), s (sigla) }, ou null se a classe não está na tabela.
  // tabela: linhas de classe_processual { codigo, descricao, abreviacao }.
  function resolverClasse(texto, tabela) {
    const t = normTexto(texto);
    if (!t) return null;
    const c = (tabela || []).find(x => x && (String(x.codigo) === t || normTexto(x.abreviacao) === t || normTexto(x.descricao) === t));
    return c ? { cod: c.codigo, d: c.descricao, s: c.abreviacao } : null;
  }

  // Cadastro de classe já convertido (tem o código gravado): reconverte pelo código, assim nome e sigla acompanham a tabela de
  // classes quando ela muda. Sem código, ou com código que saiu da tabela, devolve null (quem chama converte pelo texto digitado).
  function reconverterClasse(item, tabela) {
    if (!item || item.k !== 'classe' || item.cod == null) return null;
    return resolverClasse(String(item.cod), tabela);
  }

  // Classes cadastradas com caráter de urgência ou prioridade (Gestão): o nome por extenso da classe do processo, por caráter.
  // A comparação é pela sigla do PJe+R guardada no cadastro (o CSV só traz a sigla).
  function causasDeClasse(classe, regras) {
    const r = { urgente: [], prioritaria: [] };
    if (!classe || !regras || !regras.length) return r;
    for (const x of regras) {
      if (!x || x.k !== 'classe' || !x.s || !casaPadrao(classe, x.s)) continue;
      const k = x.t === 'urgente' ? 'urgente' : 'prioritaria';
      const nome = x.d || x.s;
      if (!r[k].includes(nome)) r[k].push(nome);
    }
    return r;
  }

  // Cadastros de prioridade ou urgência que valem num setor: os sem setor (todos) e os "Só <setor>" (campo st).
  function regrasDoSetor(regras, setor) {
    return (regras || []).filter(x => x && (!x.st || x.st === setor));
  }

  // Urgente vence; devolve 'urgente', 'prioritaria' ou null.
  function prioridadeDaEtiqueta(etiquetas, regras) {
    const c = causasDeEtiqueta(etiquetas, regras);
    return c.urgente.length ? 'urgente' : c.prioritaria.length ? 'prioritaria' : null;
  }

  // Por que um processo da lista é urgente ou prioritário: [{ r: 'Urgência pela etiqueta', e: ['…'] }, { r: 'Prioridade pela tarefa' }].
  // Etiquetas vêm gravadas na importação (l.eu, l.ep); a causa por tarefa sai da tabela de tarefas. Urgências enviadas ou
  // incluídas à mão (origem diferente de 'lista') já têm o seu próprio aviso e ficam de fora.
  function criteriosItem(l, tabela) {
    const out = [];
    if (!l || l.origem !== 'lista') return out;
    const linha = mapaTarefas(tabela).get(normTexto(l.t));
    if (l.tipo === 'urgente') {
      if (linha && linha.urgente) out.push({ r: 'Urgência pela tarefa' });
      let e = l.eu || [];
      // Processos gravados antes de guardarmos as etiquetas: a urgência vinda de "Urgente se etiqueta" é explicada pela tarefa.
      // (o "u" que vem da Inspeção Integrada tem motivo próprio, em l.iu)
      if (!e.length && l.u && !(l.iu && l.iu.length) && linha && linha.etiquetaUrgente) e = String(linha.etiquetaUrgente).split('|').map(s => s.trim()).filter(Boolean);
      if (e.length) out.push({ r: 'Urgência pela etiqueta', e });
      if (l.ecu && l.ecu.length) out.push({ r: 'Urgência pela classe', e: l.ecu });
      if (l.iu && l.iu.length) out.push({ r: 'Urgência pela Inspeção Integrada (BI)', e: l.iu });
    } else if (l.tipo === 'prioritaria') {
      if (linha && linha.zerar) out.push({ r: 'Prioridade pela tarefa' });
      if (l.ep && l.ep.length) out.push({ r: 'Prioridade pela etiqueta', e: l.ep });
      if (l.ecp && l.ecp.length) out.push({ r: 'Prioridade pela classe', e: l.ecp });
    }
    // Motivo da exceção por classe ou etiqueta: vale em qualquer seção da lista.
    if (l.xe && l.xe.length) out.push({ r: 'Nesta fila pela etiqueta', e: l.xe });
    if (l.xc && l.xc.length) out.push({ r: 'Nesta fila pela classe', e: l.xc });
    if (l.ap) out.push({ r: 'Nesta fila por estar na tarefa há mais de ' + l.ap + (l.ap === 1 ? ' dia' : ' dias') });
    return out;
  }

  // A exceção vale para este processo? Confere "Vale para" (setor), "Só nas tarefas" (nome inteiro; vazio = todas) e a classe ou etiqueta.
  function casaExcecao(r, item, setor) {
    if (r.setores && r.setores.length && !r.setores.includes(setor)) return false;
    if (r.tarefas && !String(r.tarefas).split('|').map(normTexto).filter(Boolean).includes(normTexto(item && item.t))) return false;
    return r.campo === 'etiqueta' ? temEtiqueta(item && item.e, r.padrao) : casaPadrao(item && item.c, r.padrao);
  }

  // Exceção com destino "setor": o processo muda de setor e segue a divisão do novo setor. Mantém "a primeira que casar decide":
  // se antes dela casar uma exceção de pessoa, o processo fica no setor e vai para essa pessoa.
  function regraDeMudancaDeSetor(item, setor, config) {
    for (const r of (config && config.regrasClasse) || []) {
      if (!r || !r.padrao || !(r.responsavel || r.setorDestino)) continue;
      if (casaExcecao(r, item, setor)) return r.responsavel ? null : r;
    }
    return null;
  }
  function setorPorExcecao(item, setor, config) {
    const r = regraDeMudancaDeSetor(item, setor, config);
    return r ? r.setorDestino : null;
  }

  // O que fez a exceção valer para o processo: as etiquetas dele que estão na regra, ou a sua classe (o motivo mostrado na lista).
  function causaExcecao(regra, item) {
    if (!regra) return { xe: [], xc: [] };
    return regra.campo === 'etiqueta' ? { xe: etiquetasQueCasam(item && item.e, regra.padrao), xc: [] } : { xe: [], xc: item && item.c ? [item.c] : [] };
  }

  // Regras de exceção (classe ou etiqueta), na ordem da configuração, antes da divisão do setor.
  function atribuir(item, setor, config) {
    const cfg = config || {};
    for (const r of cfg.regrasClasse || []) {
      if (!r || !r.padrao || !r.responsavel) continue;
      if (casaExcecao(r, item, setor)) return { pessoa: r.responsavel, motivo: (r.campo === 'etiqueta' ? 'etiqueta' : 'classe') + ': ' + r.padrao, regra: r };
    }
    const s = (cfg.setores || {})[setor];
    if (!s) return { pessoa: null, motivo: 'setor sem regra' };
    // "Um responsável (compartilhado)" também põe o processo na fila do responsável; quem compartilha o vê pela fila dele.
    if (s.modo === 'fixo' || s.modo === 'compartilhado') return s.responsavel ? { pessoa: s.responsavel, motivo: 'responsável do setor' } : { pessoa: null, motivo: 'setor sem responsável' };
    const d = digito(item && item.n);
    if (d == null) return { pessoa: null, motivo: 'número inválido' };
    const p = (s.faixas || [])[d];
    return p ? { pessoa: p, motivo: 'dígito ' + d } : { pessoa: null, motivo: 'dígito ' + d + ' sem responsável' };
  }

  // ---------- setor "Um responsável (compartilhado)" (01/12/2026) ----------
  // O setor tem um servidor responsável (a lista fica na fila dele) e pessoas que compartilham os processos (servidores e
  // servidores eventuais): elas veem e trabalham a mesma lista, e as urgências de qualquer membro aparecem para todos.
  // Configuração: setores.<id> = { modo: 'compartilhado', responsavel, pessoas: [quem compartilha] }.
  // Grupo do setor: o responsável primeiro, depois quem compartilha, só os que ainda estão cadastrados.
  function grupoDoSetor(setor, config) {
    const cfg = config || {};
    const s = (cfg.setores || {})[setor];
    if (!s || s.modo !== 'compartilhado' || !s.responsavel) return [];
    const ids = new Set((cfg.pessoas || []).map(p => p && p.id));
    if (!ids.has(s.responsavel)) return [];
    return [s.responsavel, ...(s.pessoas || []).filter(p => p !== s.responsavel && ids.has(p))];
  }
  // Setores compartilhados em que a pessoa está (como responsável ou como quem compartilha), só os que têm alguém compartilhando.
  function gruposDe(pessoa, config) {
    const cfg = config || {};
    return Object.keys(cfg.setores || {}).filter(id => { const g = grupoDoSetor(id, cfg); return g.length > 1 && g.includes(pessoa); });
  }
  // Os outros membros dos grupos da pessoa.
  function colegasDe(pessoa, config) {
    const out = new Set();
    for (const id of gruposDe(pessoa, config)) for (const p of grupoDoSetor(id, config)) if (p !== pessoa) out.add(p);
    return [...out];
  }
  // Setores do servidor eventual: os marcados pelo Gestor; sem a marcação (cadastro anterior a 01/12/2026), Comunicação e Pagamentos.
  const SETORES_EVENTUAL_PADRAO = ['comunicacao', 'pagamentos'];
  // Mais os setores compartilhados em que ele está.
  function setoresDoEventual(pessoa, config) {
    const p = ((config && config.pessoas) || []).find(x => x && x.id === pessoa);
    if (!p || p.tipo !== 'eventual') return [];
    const proprios = Array.isArray(p.setores) ? p.setores : SETORES_EVENTUAL_PADRAO;
    return [...new Set([...proprios, ...gruposDe(pessoa, config)])];
  }

  // Quem atende o setor: faixas de dígito, responsável fixo (com quem compartilha, no setor compartilhado), mais exceções
  // exclusivas do setor e os servidores eventuais que têm o setor.
  function pessoasDoSetor(setor, config) {
    const cfg = config || {};
    const s = (cfg.setores || {})[setor];
    const ids = new Set();
    if (s && s.modo === 'digito') (s.faixas || []).forEach(p => p && ids.add(p));
    else if (s && s.modo === 'compartilhado') grupoDoSetor(setor, cfg).forEach(p => ids.add(p));
    else if (s && s.responsavel) ids.add(s.responsavel);
    for (const r of cfg.regrasClasse || []) {
      if (r && r.responsavel && r.setores && r.setores.length && r.setores.includes(setor)) ids.add(r.responsavel);
    }
    // Servidor eventual: pode receber urgência dos setores dele, sem ter dígito nem responsabilidade fixa.
    for (const p of cfg.pessoas || []) if (p && p.tipo === 'eventual' && setoresDoEventual(p.id, cfg).includes(setor)) ids.add(p.id);
    const ordem = (cfg.pessoas || []).map(p => p.id);
    return [...ids].sort((a, b) => (ordem.indexOf(a) + 1 || 999) - (ordem.indexOf(b) + 1 || 999));
  }

  // Processos de tarefas sem setor no painel (cadastradas sem setor ou sem cadastro na tabela) que entram numa fila
  // por exceção de classe ou etiqueta com destino a uma pessoa e "Vale para: Todos os setores".
  const SETOR_SEM_PAINEL = 'assessoria';
  function excecaoSemSetor(item, config) {
    for (const r of (config && config.regrasClasse) || []) {
      if (!r || !r.padrao || !r.responsavel || (r.setores && r.setores.length)) continue;
      if (casaExcecao(r, item, null)) return { pessoa: r.responsavel, motivo: (r.campo === 'etiqueta' ? 'etiqueta' : 'classe') + ': ' + r.padrao, regra: r };
    }
    return null;
  }

  // "Só após (dias)" da tabela de tarefas (aposDias): o processo só entra no setor da tarefa quando está nela há MAIS de X dias,
  // contados da data de chegada (ch). Antes disso (ou sem data) é tratado como tarefa sem setor no painel (só Metas CNJ,
  // salvo exceção "Todos os setores"). Ex.: controle de prazo esquecido vai para a Secretaria (decisão do Alberto, 17/11/2026).
  function antesDoPrazo(linha, ch, agora) {
    const x = Number(linha && linha.aposDias) || 0;
    if (x <= 0) return false;
    if (ch == null || !isFinite(ch)) return true;
    return Math.floor(((agora == null ? Date.now() : agora) - ch) / 86400000) <= x;
  }

  // Tarefa -> setor (tabela) -> pessoa (regras). pessoaFixa: lista inteira para um estagiário ou residente;
  // "resp" guarda o servidor que as regras indicariam, para a devolução.
  // etPrioridade: etiquetas com caráter de urgência ou prioridade, [{ e, t: 'urgente' | 'prioritaria' }] (Gestão).
  function prepararLista(itens, tabela, config, pessoaFixa, etPrioridade, agora) {
    const mapa = mapaTarefas(tabela);
    const porPessoa = {}, semResponsavel = [], porSetor = {};
    const porEtiqueta = { urgente: 0, prioritaria: 0 };
    const ignorados = { foraDaVara: 0, semEtiqueta: 0, antesDoPrazo: 0 };
    // Processos que não entram em fila de servidor (tarefas de outros setores da vara): guardados só para as Metas CNJ.
    const outros = new Map();
    // "m" = letra do magistrado (T ou S), para o filtro da aba Pendentes das Metas CNJ.
    const guardarOutro = it => {
      if (!it.n) return;
      const k = soDigitos(it.n), ja = outros.get(k), m = magistradoDeCargo(it.cg);
      if (!ja) { const o = { n: it.n }; if (it.t) o.t = it.t; if (it.ch != null) o.ch = it.ch; if (m) o.m = m; outros.set(k, o); return; }
      if (it.ch != null && (ja.ch == null || it.ch < ja.ch)) { ja.ch = it.ch; if (it.t) ja.t = it.t; if (m) ja.m = m; }
      else if (m && !ja.m) ja.m = m;
    };
    // Processos Parados: as mesmas entradas de fora das filas, mas uma por processo e tarefa (sem juntar), com classe e sigilo.
    // O setor e a coluna "Nos Parados" são lidos da tabela de tarefas na hora de mostrar, não aqui.
    const parados = new Map();
    const guardarParado = it => {
      if (!it.n) return;
      const k = soDigitos(it.n) + '|' + normTexto(it.t);
      if (parados.has(k)) return;
      const o = { n: it.n }, m = magistradoDeCargo(it.cg);
      for (const c of ['c', 't', 'ch']) if (it[c] != null && it[c] !== '') o[c] = it[c];
      if (it.sg) o.sg = 1;
      if (m) o.m = m;
      parados.set(k, o);
    };
    // Tarefas que não existem na tabela (diferente de "Setor no painel = Ignorar", que é decisão do gestor): processos por tarefa.
    const semCad = new Map(), numsSemCad = new Set();
    const contarSemCadastro = it => {
      const k = normTexto(it.t), nome = String(it.t == null ? '' : it.t).trim() || '(sem tarefa)';
      const g = semCad.get(k) || semCad.set(k, { t: nome, nums: new Set() }).get(k);
      const chave = it.n ? soDigitos(it.n) : 'linha' + numsSemCad.size;
      g.nums.add(chave); numsSemCad.add(chave);
    };
    for (const it of itens) {
      const linha = mapa.get(normTexto(it.t));
      if (!linha) contarSemCadastro(it);
      let s, r, regraSetor = null;
      const esperaPrazo = !!(linha && linha.painel) && antesDoPrazo(linha, it.ch, agora);
      if (!linha || !linha.painel || esperaPrazo) {
        // Tarefa sem setor no painel (ex.: Assessoria) ou sem cadastro na tabela: continua só nas Metas CNJ, salvo exceção
        // por classe ou etiqueta válida em todos os setores (ex.: minutas do residente, cartas precatórias); aí entra
        // também na fila de quem a regra indica.
        guardarOutro(it); guardarParado(it);
        const ex =!pessoaFixa ? excecaoSemSetor(it, config) : null;
        if (!ex) { if (esperaPrazo) ignorados.antesDoPrazo++; else ignorados.foraDaVara++; continue; }
        s = SETOR_SEM_PAINEL; r = ex;
      } else {
        if (linha.etiqueta && !temEtiqueta(it.e, linha.etiqueta)) { ignorados.semEtiqueta++; guardarOutro(it); guardarParado(it); continue; }
        regraSetor = regraDeMudancaDeSetor(it, linha.painel, config);
        s = (regraSetor && regraSetor.setorDestino) || linha.painel;
        r = atribuir(it, s, config);
      }
      const item = { n: it.n, s };
      for (const k of ['c', 't', 'cg', 'ch', 'sg']) if (it[k] != null) item[k] = it[k];
      if (r.pessoa && s !== SETOR_SEM_PAINEL) item.resp = r.pessoa;
      // "ap": entrou no setor por estar na tarefa há mais de X dias ("Só após (dias)").
      if (s !== SETOR_SEM_PAINEL && linha && Number(linha.aposDias) > 0) item.ap = Number(linha.aposDias);
      // "xe" e "xc": a etiqueta ou a classe que trouxe o processo para esta fila por exceção (mudança de setor, pessoa ou as duas).
      // Com pessoaFixa a lista inteira vai para a pessoa, e a exceção não decide nada.
      if (!pessoaFixa) {
        const cx = [regraSetor, r.regra].map(x => causaExcecao(x, it));
        const xe = [...new Set(cx.flatMap(x => x.xe))], xc = [...new Set(cx.flatMap(x => x.xc))];
        if (xe.length) item.xe = xe;
        if (xc.length) item.xc = xc;
      }
      // "eu" e "ep": as etiquetas do processo que causaram a urgência e a prioridade (as do CSV não ficam guardadas; estas sim).
      const cu = linha && linha.etiquetaUrgente ?etiquetasQueCasam(it.e, linha.etiquetaUrgente) : [];
      if (cu.length) { item.u = true; item.eu = cu; }
      // Etiqueta com prioridade ou urgência (qualquer tarefa que entra no painel). Urgente vence; prioritária só se nada o torna urgente.
      // porEtiqueta conta só os processos que mudaram de caráter por causa da etiqueta (não os que a tarefa já tornava urgentes/prioritários).
      // Classe cadastrada no mesmo lugar: "ecu" e "ecp" guardam o nome por extenso das classes que causaram urgência e prioridade.
      // Só os cadastros do setor do processo ("Vale para"); os sem setor valem em todos.
      const regrasSetor = regrasDoSetor(etPrioridade, s);
      const causas = causasDeEtiqueta(it.e, regrasSetor);
      const causasC = causasDeClasse(it.c, regrasSetor);
      const pri = (causas.urgente.length || causasC.urgente.length) ? 'urgente' : (causas.prioritaria.length || causasC.prioritaria.length) ? 'prioritaria' : null;
      if (pri) {
        const antes = tipoItem(item, mapa);
        if (pri === 'urgente') {
          item.u = true;
          if (causas.urgente.length) item.eu = [...new Set([...(item.eu || []), ...causas.urgente])];
          if (causasC.urgente.length) item.ecu = causasC.urgente;
        } else {
          item.p = true;
          if (causas.prioritaria.length) item.ep = causas.prioritaria;
          if (causasC.prioritaria.length) item.ecp = causasC.prioritaria;
        }
        const depois = tipoItem(item, mapa);
        if (depois !== antes) porEtiqueta[depois]++;
      }
      // Só as etiquetas escolhidas na configuração, e só nas tarefas do setor de cada uma, são gravadas (filtro "Etiqueta").
      if (it.e) {
        const et = [...new Set(etiquetasFiltro(config).filter(x => x.e && x.s === s && temEtiqueta(it.e, x.e)).map(x => x.e))];
        if (et.length) item.et = et;
      }
      porSetor[s] = (porSetor[s] || 0) + 1;
      const pessoa = pessoaFixa || r.pessoa;
      if (!pessoa) { semResponsavel.push(Object.assign(item, { motivo: r.motivo })); continue; }
      (porPessoa[pessoa] = porPessoa[pessoa] || []).push(item);
    }
    const semCadastro = [...semCad.values()].map(g => ({ t: g.t, n: g.nums.size })).sort((a, b) => b.n - a.n || a.t.localeCompare(b.t, 'pt-BR'));
    return { porPessoa, semResponsavel, ignorados, porSetor, porEtiqueta, outros: [...outros.values()], parados: [...parados.values()], semCadastro, semCadastroProcessos: numsSemCad.size };
  }

  // Filas do diretor e do gestor: escolhidas só por etiqueta, em qualquer tarefa ou setor (independem da tabela de tarefas).
  // Um item por processo (o de chegada mais antiga). Diretor: guarda só as etiquetas da lista dele ("ed") e "u" se alguma é urgente.
  // Gestor: guarda em "ed" a etiqueta que o colocou na fila, para aparecer no processo.
  const ETIQUETA_GESTOR_PADRAO = 'Alberto - Acompanhar';
  const GESTOR_ID = '__gestor';
  function prepararEspeciais(itens, config) {
    const cfg = config || {};
    const dirEt = (cfg.etiquetasDiretor || []).filter(x => x && x.e);
    const temDiretor = (cfg.pessoas || []).some(p => p.tipo === 'diretor');
    const etGestor = cfg.etiquetaGestor == null ? ETIQUETA_GESTOR_PADRAO : cfg.etiquetaGestor;
    const etsGestor = String(etGestor || '').split('|').map(s => s.trim()).filter(Boolean);   // várias, separadas por |
    const dir = new Map(), ges = new Map();
    const guardar = (m, it, ed, urg) => {
      const k = soDigitos(it.n);
      const ja = m.get(k);
      if (!ja) { const o = { n: it.n }; for (const c of ['c', 't', 'cg', 'ch', 'sg']) if (it[c] != null) o[c] = it[c]; if (ed) o.ed = [...ed]; if (urg) o.u = true; m.set(k, o); return; }
      if (ed) for (const e of ed) if (!ja.ed.includes(e)) ja.ed.push(e);
      if (urg) ja.u = true;
      const antes = it.ch != null && (ja.ch == null || it.ch < ja.ch);
      if (antes) { for (const c of ['c', 't', 'cg', 'ch']) if (it[c] != null) ja[c] = it[c]; if (it.sg) ja.sg = true; }
    };
    for (const it of itens) {
      if (!it.e) continue;
      if (temDiretor && dirEt.length) {
        const achadas = dirEt.filter(x => temEtiqueta(it.e, x.e));
        if (achadas.length) guardar(dir, it, achadas.map(x => x.e), achadas.some(x => x.u));
      }
      const doGestor = etsGestor.filter(x => temEtiqueta(it.e, x));
      if (doGestor.length) guardar(ges, it, doGestor, false);
    }
    return { diretor: [...dir.values()], gestor: [...ges.values()] };
  }

  const chaveItem = it => soDigitos(it.n) + '|' + (it.ch == null ? '' : it.ch);

  function bytes(obj) {
    const s = JSON.stringify(obj);
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : s.length * 2;
  }

  function fatiar(itens, limite) {
    const max = limite || 200000;
    const lotes = [];
    let atual = [], tam = 64;
    for (const it of itens) {
      const t = bytes(it) + 1;
      if (atual.length && tam + t > max) { lotes.push(atual); atual = []; tam = 64; }
      atual.push(it); tam += t;
    }
    if (atual.length) lotes.push(atual);
    return lotes;
  }

  function podarMarcas(marcas, agora, dias) {
    const limite = agora - (dias || 90) * 86400000;
    const out = {};
    for (const [k, v] of Object.entries(marcas || {})) if (v && v.em >= limite) out[k] = v;
    return out;
  }

  const GRUPOS = { urgente: 0, devolvido: 1, prioritaria: 2, normal: 3 };
  const LONGE = 8.64e15;
  // Antiguidade = data de chegada do processo; só sem ela (urgência/devolução de processo fora da lista) usa a data de criação.
  const referencia = x => x.ch != null ? x.ch : (x.origem === 'lista' || x.criadaEm == null ? LONGE : x.criadaEm);

  // Em cada seção, os processos com anotação (e ainda não concluídos) vêm primeiro, pela data da anotação (mais antiga primeiro).
  const comAnotacao = x => (x.anotEm != null && !x.concluido ? 0 : 1);

  function comparar(a, b) {
    const g = GRUPOS[a.tipo] - GRUPOS[b.tipo];
    if (g) return g;
    const an = comAnotacao(a) - comAnotacao(b);
    if (an) return an;
    if (comAnotacao(a) === 0) { const t = a.anotEm - b.anotEm; if (t) return t; }
    return (referencia(a) - referencia(b)) || String(a.n).localeCompare(String(b.n));
  }

  // Processos com anotação, ainda não concluídos, que não vieram na lista nova da mesma pessoa: continuam na fila dela
  // (com a data e a tarefa que tinham) até serem concluídos ou a anotação ser excluída. Marcados com fora:true ("Saiu da lista").
  // antigos: itens antes da importação; presentes: itens que ficam; notas: {número só com dígitos: {texto}}; marcas: {chave: {desfeito}}.
  function guardarAnotados(antigos, presentes, notas, marcas) {
    const nots = notas || {}, mars = marcas || {};
    const tem = new Set((presentes || []).map(it => soDigitos(it.n)));
    const por = new Map();
    for (const it of antigos || []) {
      const k = soDigitos(it.n);
      if (tem.has(k) || !(nots[k] && nots[k].texto)) continue;
      const m = mars[chaveItem(it)];
      if (m && !m.desfeito) continue;
      const ja = por.get(k);
      if (!ja || (it.ch == null ? -1 : it.ch) > (ja.ch == null ? -1 : ja.ch)) por.set(k, it);
    }
    return [...por.values()].map(it => Object.assign({}, it, { fora: true }));
  }

  // ---------- anotações (lista por painel e processo) ----------
  // Anotação: { autorPessoa, autorNome, texto, em, editadaEm, reabre }, com datas em milissegundos.
  // pessoa: dono do painel; dispensaEm: quando ele clicou em "Não priorizar" naquele processo (ou vazio).
  const anotDoDono = (pessoa, a) => !!a.autorPessoa && a.autorPessoa === pessoa;
  // A criação conta se a anotação é do dono, se não houve dispensa ou se veio depois dela.
  const valeCriacao = (pessoa, a, dispensaEm) => anotDoDono(pessoa, a) || dispensaEm == null || a.em > dispensaEm;
  const valeEdicao = (a, dispensaEm) => a.editadaEm != null && (dispensaEm == null || a.editadaEm > dispensaEm);

  // segura: mantém na fila o processo que saiu da lista. sobe: leva ao topo da seção. Edição depois da dispensa só sobe.
  // terceiros: há anotação de outra pessoa fazendo o processo subir (é o que o botão "Não priorizar" dispensa); terceirosSeguram: mantendo-o na fila.
  // chegada: data de chegada atual. Anotação anterior a ela continua visível e segurando o processo, mas não o faz subir (decisão do Alberto, 09/11/2026).
  function estadoAnotacoes(pessoa, anotacoes, dispensaEm, chegada) {
    let segura = false, terceiros = false, terceirosSeguram = false, dataOrdem = null;
    for (const a of anotacoes || []) {
      const criacao = valeCriacao(pessoa, a, dispensaEm), deTerceiro = !anotDoDono(pessoa, a);
      if (!criacao && !valeEdicao(a, dispensaEm)) continue;
      if (criacao) { segura = true; if (deTerceiro) terceirosSeguram = true; }
      const data = Math.max(a.em, a.editadaEm || 0);
      if (chegada != null && data < chegada) continue;
      if (deTerceiro) terceiros = true;
      if (dataOrdem == null || data > dataOrdem) dataOrdem = data;
    }
    return { segura, sobe: dataOrdem != null, dataOrdem, terceiros, terceirosSeguram };
  }

  // A conclusão deixa de valer se, depois dela, veio anotação que reabre (não automática nem migrada) ou alguma edição.
  function conclusaoReaberta(pessoa, marca, anotacoes, dispensaEm) {
    if (!marca || marca.desfeito) return false;
    return (anotacoes || []).some(a => {
      const criacao = valeCriacao(pessoa, a, dispensaEm);
      if (a.reabre && criacao && a.em > marca.em) return true;
      return a.editadaEm != null && a.editadaEm > marca.em && (criacao || valeEdicao(a, dispensaEm));
    });
  }

  // Marcas como devem ser lidas: a reaberta por anotação, se o processo está na lista atual, conta como desfeita ("Concluído antes em…").
  // É um cálculo: a marca gravada não muda; concluir de novo grava uma data nova, posterior à anotação.
  function marcasVigentes(pessoa, marcas, itens, anotacoes, dispensas) {
    const atuais = new Set((itens || []).filter(it => !it.fora).map(chaveItem));
    const an = anotacoes || {}, di = dispensas || {};
    const out = {};
    for (const [chave, m] of Object.entries(marcas || {})) {
      const num = chave.split('|')[0];
      out[chave] = atuais.has(chave) && conclusaoReaberta(pessoa, m, an[num], di[num]) ? Object.assign({}, m, { desfeito: true }) : m;
    }
    return out;
  }

  // Processo que saiu da lista: a anotação deixa de segurá-lo se ele já foi concluído (com qualquer data de chegada)
  // depois da última anotação, criada ou editada (decisão do Alberto, 17/11/2026). Ex.: concluído na tarefa de minuta,
  // voltou com chegada nova por causa da etiqueta e depois saiu da lista. Anotação posterior à conclusão continua segurando.
  // marcas: { "dígitos|chegada": { em, desfeito } } da pessoa; num: só dígitos.
  function concluidoAposAnotacao(marcas, num, anotacoes) {
    const ult = (anotacoes || []).reduce((mx, a) => Math.max(mx, a.em || 0, a.editadaEm || 0), 0);
    if (!ult) return false;
    const pre = num + '|';
    return Object.entries(marcas || {}).some(([chave, m]) => chave.startsWith(pre) && m && !m.desfeito && m.em >= ult);
  }

  // Selo "Nova anotação": de outra pessoa, criada ou editada desde a última visita e ainda valendo.
  function temAnotacaoNova(pessoa, anotacoes, dispensaEm, desde) {
    return (anotacoes || []).some(a => {
      if (anotDoDono(pessoa, a)) return false;
      const criacao = valeCriacao(pessoa, a, dispensaEm), edicao = valeEdicao(a, dispensaEm);
      return (criacao && a.em > desde) || (edicao && a.editadaEm > desde);
    });
  }

  const carimboAnotacao = (a, fmt) => `[${a.autorNome || '—'}, em ${fmt(a.em)}${a.editadaEm ? ', editada em ' + fmt(a.editadaEm) : ''}]`;
  const textoAnotacoes = (anotacoes, fmt) => (anotacoes || []).map(a => carimboAnotacao(a, fmt) + ' ' + a.texto).join('\n');

  // Conclusão com prazo: processo da lista concluído que continua na mesma tarefa, com a mesma chegada, volta à fila
  // depois de N dias corridos da conclusão (prazos.urgente para urgentes; prazos.demais para os outros). Não vence:
  // sem prazos (testes antigos), conclusão de quem devolveu o processo (env ou dev; o envio para outra pessoa vence normalmente) e prazo zerado.
  function marcaVencida(marca, tipo, prazos, agora) {
    if (!marca || !prazos || marca.dev || (marca.item && marca.item.env) || marca.em == null) return false;
    const dias = Number(tipo === 'urgente' ? prazos.urgente : prazos.demais);
    return dias > 0 && (agora == null ? Date.now() : agora) - marca.em >= dias * 86400000;
  }

  // Junta a lista do PJe + urgências manuais + devoluções numa fila única, sem repetir processo.
  // Urgente/prioritária vêm da tabela de tarefas (colunas "Urgente?" e "Zerar?").
  function montarFila(entrada) {
    const e = entrada || {};
    const mapa = mapaTarefas(e.tarefas);
    const marcas = e.marcas || {};
    const ultimaVisita = e.ultimaVisita || 0;
    // Marca que ainda vale (existe e não venceu o prazo do tipo do processo).
    const vale = (m, tipo) => !!m && !marcaVencida(m, tipo, e.prazos, e.agora);
    // Mesmo processo em mais de uma entrada: mostra a de chegada mais antiga; se alguma tarefa é de fluxo
    // paralelo, com o selo "Fluxo paralelo".
    const grupos = new Map();
    for (const it of e.itens || []) {
      const k = soDigitos(it.n);
      const g = grupos.get(k) || new Map();
      const c = chaveItem(it) + '|' + normTexto(it.t);
      const ja = g.get(c);
      if (!ja || (it.vistoEm && !ja.vistoEm)) g.set(c, it);
      grupos.set(k, g);
    }
    const porNumero = new Map();
    const ch = x => (x.ch == null ? LONGE : x.ch);
    for (const [k, g] of grupos) {
      const lista = [...g.values()];
      if (lista.length === 1) { porNumero.set(k, lista[0]); continue; }
      const tarefas = new Set(lista.map(x => normTexto(x.t)));
      const paralelo = tarefas.size > 1 && lista.some(x => (mapa.get(normTexto(x.t)) || {}).paralelo);
      // Fica a de chegada mais antiga. Se uma das entradas já foi concluída (a marca é pela chave número|chegada), fica ela,
      // para a conclusão feita quando a regra mostrava a mais recente (até 31/10/2026) continuar valendo.
      const concluidas = lista.filter(x => vale(marcas[chaveItem(x)], tipoItem(x, mapa)));
      let escolhido = (concluidas.length ? concluidas : lista).reduce((a, b) => (ch(b) < ch(a) ? b : a));
      // Nenhuma conclusão valendo, mas alguma venceu o prazo: o processo volta com o selo, mesmo pela outra entrada.
      const vencidas = concluidas.length ? [] : lista.map(x => marcas[chaveItem(x)]).filter(m => m && m.em != null);
      if (vencidas.length) escolhido = Object.assign({}, escolhido, { retornoGrupo: Math.max(...vencidas.map(m => m.em)) });
      const uniao = campo => [...new Set(lista.flatMap(x => x[campo] || []))];
      const eu = uniao('eu'), ep = uniao('ep'), ecu = uniao('ecu'), ecp = uniao('ecp'), xe = uniao('xe'), xc = uniao('xc'), iu = uniao('iu');
      porNumero.set(k, paralelo ? Object.assign({}, escolhido, { fp: true, u: lista.some(x => x.u) || escolhido.u, p: lista.some(x => x.p) || escolhido.p }, eu.length ? { eu } : {}, ep.length ? { ep } : {}, ecu.length ? { ecu } : {}, ecp.length ? { ecp } : {}, xe.length ? { xe } : {}, xc.length ? { xc } : {}, iu.length ? { iu } : {}) : escolhido);
    }
    const linhas = [];
    const especiais = [
      ...(e.urgencias || []).map(u => ({ fonte: u, origem: 'urgencia', tipo: 'urgente', em: u.criadaEm, numero: u.numero })),
      ...(e.devolucoes || []).map(d => ({ fonte: d, origem: 'devolucao', tipo: 'devolvido', em: d.em, numero: (d.item || {}).n })),
    ];
    const usados = new Set();
    for (const x of especiais) {
      const k = soDigitos(x.numero);
      const base = porNumero.get(k);
      if (base) usados.add(k);
      const f = x.fonte;
      // extra: dados do processo achados fora da lista desta pessoa (urgência incluída pelo número); valem menos que a lista e o item.
      linhas.push(Object.assign({}, f.extra || {}, base || {}, f.item || {}, {
        n: formatarCNJ(x.numero), origem: x.origem, via: f.via, tipo: x.tipo, id: f.id, motivo: f.motivo || '',
        de: f.de, por: f.criadaPor, criadaEm: x.em, chave: (x.origem === 'urgencia' ? 'u:' : 'd:') + f.id,
        concluido: !!f.concluidaEm, novo: (x.em || 0) > ultimaVisita,
      }));
    }
    for (const [k, it] of porNumero) {
      if (usados.has(k)) continue;
      const tipo = tipoItem(it, mapa);
      const chave = chaveItem(it);
      const m = marcas[chave], ok = vale(m, tipo);
      linhas.push(Object.assign({}, it, {
        origem: 'lista', tipo, chave,
        concluido: ok, devolvido: ok && !!m.dev,
        // concluído, mas o prazo venceu e o processo continua na tarefa: volta aberto, com o selo
        retornou: m && !ok ? m.em : (!m && it.retornoGrupo) || null,
        novo: tipo !== 'normal' && !!it.vistoEm && it.vistoEm > ultimaVisita,
      }));
    }
    linhas.sort(comparar);
    return linhas;
  }

  // Processos Parados (magistrado, gestor e diretor): cada entrada de tarefa dos setores pedidos, a partir das filas gravadas.
  // Mesmo processo em duas tarefas dá duas linhas; na mesma tarefa, em duas filas (lista fixa de estagiário), uma só.
  // Situação: a do painel do servidor (tipoItem, urgência incluída à mão ainda aberta e conclusão dentro do prazo).
  function linhasPorSetor(entrada) {
    const e = entrada || {};
    const mapa = mapaTarefas(e.tarefas), agora = e.agora == null ? Date.now() : e.agora, setores = new Set(e.setores || []);
    const urgentes = new Set((e.urgencias || []).filter(u => u.via !== 'lista' && !u.concluidaEm).map(u => soDigitos(u.numero)));
    const porEntrada = new Map();
    for (const r of e.filas || []) {
      for (const it of (r && r.itens) || []) {
        if (it.fora || !setores.has(it.s)) continue;
        const k = chaveItem(it) + '|' + normTexto(it.t);
        const tipoBase = tipoItem(it, mapa);
        const m = ((e.marcas || {})[r.pessoa] || {})[chaveItem(it)];
        const concluido = !!m && !m.desfeito && !marcaVencida(m, tipoBase, e.prazos, agora);
        const ja = porEntrada.get(k);
        if (ja) {
          if (concluido) ja.concluido = true;
          if (it.resp && r.pessoa === it.resp) ja.resp = it.resp;
          continue;
        }
        porEntrada.set(k, {
          n: it.n, c: it.c, t: it.t, s: it.s, ch: it.ch == null ? null : it.ch, cg: it.cg, sg: !!it.sg, mag: magistradoDeCargo(it.cg),
          resp: it.resp || r.pessoa, concluido,
          dias: it.ch == null ? null : Math.max(0, Math.floor((agora - it.ch) / 86400000)),
          tipo: tipoBase === 'urgente' || urgentes.has(soDigitos(it.n)) ? 'urgente' : tipoBase,
        });
      }
    }
    // Tarefas fora das filas (fora_vara.parados): entram todas, menos as desmarcadas em "Nos Parados" na tabela de tarefas.
    // Setor: o "Setor responsável" da tarefa até a "/" (s = 'x:' + nome); sem servidor responsável e sem conclusão.
    for (const it of e.extras || []) {
      const linha = mapa.get(normTexto(it.t));
      if (linha && linha.semParados) continue;
      const k = chaveItem(it) + '|' + normTexto(it.t);
      if (porEntrada.has(k)) continue;
      const nome = setorDosParados(linha), tipoBase = tipoItem(it, mapa);
      porEntrada.set(k, {
        n: it.n, c: it.c, t: it.t, s: 'x:' + normTexto(nome), rotSetor: nome, ch: it.ch == null ? null : it.ch, sg: !!it.sg, mag: it.m || null,
        resp: '', concluido: false, foraDasFilas: true,
        dias: it.ch == null ? null : Math.max(0, Math.floor((agora - it.ch) / 86400000)),
        tipo: tipoBase === 'urgente' || urgentes.has(soDigitos(it.n)) ? 'urgente' : tipoBase,
      });
    }
    return [...porEntrada.values()];
  }

  // Processos Parados: nome do setor de uma tarefa fora das filas, pelo "Setor responsável" da tabela de tarefas até a "/".
  const SETOR_SEM_CADASTRO = 'Sem cadastro';
  function setorDosParados(linha) {
    if (!linha) return SETOR_SEM_CADASTRO;
    const s = String(linha.setor || '').split('/')[0].trim();
    if (!s) return 'Sem setor responsável';
    return normTexto(s) === 'magistrado' ? 'Magistrado(a)' : s;
  }

  // Planilha da Fila (Fila, Geral e Eventual): colunas ({ t, tipo, largura }, como em Metas.gerarXlsx) e linhas, na ordem recebida.
  // comResp: com a coluna do servidor dono (Geral e Eventual). Data de chegada como data; dias na tarefa como número.
  function paraPlanilha(linhas, nomes, comResp, agora) {
    const hoje = agora == null ? Date.now() : agora;
    const cols = [
      [{ t: 'Número do processo', largura: 27 }, l => l.n],
      ...(comResp ? [[{ t: 'Responsável', largura: 26 }, l => (nomes && nomes[l.dono]) || l.dono || '']] : []),
      [{ t: 'Situação', largura: 18 }, l => ((({ urgente: 'Urgente', devolvido: 'Devolvido', prioritaria: 'Prioritária' })[l.tipo] || '') +(l.concluido ? ' (concluído)' : l.retornou ? ` (voltou: concluído em ${new Date(l.retornou).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })})` : '')).trim()],
      [{ t: 'Critério', largura: 30 }, l => (l.criterios || []).map(c => c.r + (c.e && c.e.length ? ': ' + c.e.join('; ') : '')).join(' | ')],
      [{ t: 'Classe', largura: 14 }, l => l.c], [{ t: 'Tarefa', largura: 44 }, l => l.t],
      [{ t: 'Magistrado(a)', largura: 13 }, l => ({ T: 'Titular', S: 'Substituta' })[magistradoDeCargo(l.cg)] || ''],
      [{ t: 'Data de chegada', tipo: 'data', largura: 15 }, l => l.ch || null],
      [{ t: 'Dias na tarefa', tipo: 'numero', largura: 13 }, l => (l.ch ? Math.max(0, Math.floor((hoje - l.ch) / 86400000)) : null)],
      [{ t: 'Anotação', largura: 36 }, l => l.anot],
      [{ t: 'Observação', largura: 36 }, l => l.motivo ? (l.origem === 'devolucao' ? 'Devolvido por ' + ((nomes && nomes[l.de]) || l.de || '') + ': ' : '') + l.motivo : ''],
    ];
    return { colunas: cols.map(c => c[0]), linhas: linhas.map(l => cols.map(c => c[1](l))) };
  }

  // Planilha da tabela de tarefas (Gestão). nomeSetor: id do setor no painel -> nome (vazio = "Ignorar").
  function tarefasParaPlanilha(itens, nomeSetor) {
    const nome = id => (id ? (nomeSetor && nomeSetor(id)) || id : 'Ignorar');
    const cols = [[{ t: 'Tarefa', largura: 48 }, t => t.tarefa], [{ t: 'Setor responsável', largura: 26 }, t => t.setor], [{ t: 'Setor no painel', largura: 16 }, t => nome(t.painel)],
      [{ t: 'Só após (dias)', tipo: 'numero', largura: 13 }, t => t.aposDias || null], [{ t: 'Etiqueta exigida', largura: 26 }, t => t.etiqueta],
      [{ t: 'Urgente?', largura: 10 }, t => (t.urgente ? 'Sim' : 'Não')], [{ t: 'Urgente se etiqueta', largura: 26 }, t => t.etiquetaUrgente], [{ t: 'Zerar?', largura: 9 }, t => (t.zerar ? 'Sim' : 'Não')],
      [{ t: 'Fluxo paralelo?', largura: 14 }, t => (t.paralelo ? 'Sim' : 'Não')], [{ t: 'Nos Parados?', largura: 13 }, t => (t.semParados ? 'Não' : 'Sim')]];
    return { colunas: cols.map(c => c[0]), linhas: itens.map(t => cols.map(c => c[1](t))) };
  }

  // ---------- e-mails: conclusão compartilhada ----------
  // Chave do card da área E-mails: a mesma do agrupamento da tela (um card por processo e por público; sem número, um por mensagem).
  // É também a chave das tabelas emails_conclusao e emails_notas, para os perfis verem o mesmo card.
  const chaveEmail = m => `${m.publico}|${m.numero ? m.numero : 'msg|' + m.msg_id}`;

  // Um card está concluído quando a rotina já o deu como solucionado, ou quando há linha de conclusão e NENHUMA mensagem dele chegou
  // depois dela (e-mail novo reabre o processo sozinho). Cada perfil avalia só as mensagens que enxerga.
  function emailConcluido(msgs, linha) {
    const lista = msgs || [];
    if (lista.length && lista.every(m => m.solucionado)) return true;
    const em = linha && linha.em ? Date.parse(linha.em) : NaN;
    if (isNaN(em)) return false;
    return !lista.some(m => Date.parse(m.recebido_em) > em);
  }

  // Pedido de "despacho com o juiz": o advogado quer tratar do processo diretamente com o(a) magistrado(a).
  // Não confundir com o despacho-documento ("conforme despacho", "cumprimento do despacho de id", "aguardando despacho do juiz").
  // "Solicito despacho" sozinho fica de fora de propósito: pode ser o pedido do documento.
  // Reserva do painel: a rotina das 7h30 lê o e-mail inteiro e grava emails_resumo.despacho_juiz; aqui só se olha assunto e pedido.
  const PADROES_DESPACHO = [
    /\bdespachar (com|pessoalmente|virtualmente|presencialmente)\b/,
    /\b(gostaria|desejo|quero|pretendo|possibilidade) de despachar\b/,
    /\b(agendar|agendamento|marcar|marcacao|designar|combinar)( (de|o|um|uma))* despacho\b/,
    /\bdespacho (virtual|presencial|telepresencial|por video|online|on-line)\b/,
    /\b(reuniao|conversa|despacho|atendimento)\b(?: [^ ]+){0,3}? com (?:(?:o|a|os|as)(?:\/(?:o|a))? )?(?:(?:senhor|senhora|sr|sra|mm|exmo|exma|douto|douta)\.? )?(juiz|juiza|magistrad|excelencia|dr\b|dra\b)/,
  ];
  const pedidoDespacho = texto => {
    const t = normTexto(texto).replace(/\bminutas? de despacho\b/g, 'minuta');   // a minuta é o documento
    return !!t && PADROES_DESPACHO.some(re => re.test(t));
  };

  // ---------- Análises da IA (<número>_Analise.md) ----------
  // Formato (skill acesso-pje2x): título "# Análise do processo <número>", cabeçalho com "- **Tarefa no PJe:** …" e
  // "- **Analisado em:** dd/mm/aaaa, …", e a seção "## Caminho sugerido", cujo primeiro parágrafo começa com o caminho em negrito.
  const LIMITE_ANALISE = 40000;
  function lerAnalise(texto, nomeArquivo) {
    const t = String(texto == null ? '' : texto).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const numero = (soDigitos(nomeArquivo).match(/^\d{20}/) || [''])[0];
    const r = { numero, arquivo: nomeArquivo || '', texto: t, caminho: '', motivo: '', tarefa: '', analisadoEm: '', erro: '' };
    if (!numero) { r.erro = 'nome sem o número do processo'; return r; }
    if (!t.trim()) { r.erro = 'arquivo vazio'; return r; }
    if (t.length > LIMITE_ANALISE) { r.erro = 'texto com mais de 40.000 caracteres'; return r; }
    const tit = t.match(/^#\s+An[áa]lise do processo\s+(.+)$/m);
    if (!tit || soDigitos(tit[1]).slice(0, 20) !== numero) { r.erro = 'o título não traz o mesmo número do nome do arquivo'; return r; }
    const tar = t.match(/^\s*[-*]\s*\*\*Tarefa no PJe:\*\*\s*(.+)$/mi);
    if (tar) r.tarefa = tar[1].trim();
    const dt = t.match(/^\s*[-*]\s*\*\*Analisado em:\*\*\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/mi);
    if (dt) r.analisadoEm = `${dt[3]}-${dt[2].padStart(2, '0')}-${dt[1].padStart(2, '0')}`;
    const sec = t.match(/^##\s+Caminho sugerido\s*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/m);
    const par = sec ? (sec[1].split(/\n\s*\n/).map(x => x.trim()).find(Boolean) || '') : '';
    const cam = par.match(/^\*\*(.+?)\*\*\s*([\s\S]*)$/);
    if (!cam) { r.erro = 'a seção “Caminho sugerido” não começa com o caminho em negrito'; return r; }
    r.caminho = cam[1].trim().replace(/[.:;,]$/, '').slice(0, 300);
    r.motivo = cam[2].replace(/\*\*/g, '').replace(/\s+/g, ' ').replace(/^[.,:;]\s*/, '').trim().slice(0, 1000);
    return r;
  }

  // ---------- Recomendações da juíza (<número>_Recomendacao.md, escritas pela rotina de IA em "Análise JS" ou "Análise JT") ----------
  // Formato: título "# Recomendação da juíza — <número>", "- **Magistrada:** JS|JT", "- **Arquivo de origem:** <nome> (dd/mm/aaaa)"
  // e, em "## Recomendações", um item por assunto: "- **<rótulo>** (lido|sem leitura dos autos): <texto>".
  const LIMITE_RECOMENDACAO = 4000;
  function lerRecomendacao(texto, nomeArquivo) {
    const t = String(texto == null ? '' : texto).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const numero = (soDigitos(nomeArquivo).match(/^\d{20}/) || [''])[0];
    const r = { numero, arquivo: nomeArquivo || '', texto: t, magistrada: '', origem: '', dataArquivo: '', rotulos: [], resumo: '', semLeitura: false, erro: '' };
    if (!numero) { r.erro = 'nome sem o número do processo'; return r; }
    if (!t.trim()) { r.erro = 'arquivo vazio'; return r; }
    if (t.length > LIMITE_RECOMENDACAO) { r.erro = 'texto com mais de 4.000 caracteres'; return r; }
    const tit = t.match(/^#\s+Recomenda[çc][ãa]o da ju[íi]za\s*[—–-]\s*(.+)$/mi);
    if (!tit || soDigitos(tit[1]).slice(0, 20) !== numero) { r.erro = 'o título não traz o mesmo número do nome do arquivo'; return r; }
    const mag = t.match(/^\s*[-*]\s*\*\*Magistrada:\*\*\s*(JS|JT)\b/mi);
    if (!mag) { r.erro = 'sem a magistrada (JS ou JT)'; return r; }
    r.magistrada = mag[1].toUpperCase();
    const org = t.match(/^\s*[-*]\s*\*\*Arquivo de origem:\*\*\s*(.+)$/mi);
    if (org) {
      r.origem = org[1].trim().slice(0, 200);
      const dt = r.origem.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (dt) r.dataArquivo = `${dt[3]}-${dt[2].padStart(2, '0')}-${dt[1].padStart(2, '0')}`;
    }
    const sec = t.match(/^##\s+Recomenda[çc][õo]es\s*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/mi);
    const itens = [];
    if (sec) for (const l of sec[1].split('\n')) {
      const m = l.match(/^\s*[-*]\s*\*\*(.+?)\*\*\s*(?:\(([^)]*)\))?\s*:?\s*(.*)$/);
      if (m && m[1].trim()) itens.push({ rotulo: m[1].trim().replace(/[.:;,]$/, ''), sem: /sem leitura/i.test(m[2] || '') });
    }
    if (!itens.length) { r.erro = 'a seção “Recomendações” não traz nenhum item em negrito'; return r; }
    r.rotulos = [...new Set(itens.map(i => i.rotulo))];
    r.semLeitura = itens.every(i => i.sem);
    r.resumo = r.rotulos.join('; ').slice(0, 600);
    return r;
  }

  // A recomendação vale para o dia do arquivo da juíza: fica desatualizada se o processo chegou à tarefa atual depois dele.
  function recomendacaoDesatualizada(rec, item) {
    const motivo = analiseDesatualizada({ tarefa: '', analisadoEm: rec && rec.dataArquivo }, item);
    return motivo ? 'O processo chegou à tarefa atual depois do arquivo do(a) magistrado(a).' : '';
  }

  // A análise vale para a tarefa em que o processo estava. Fica desatualizada se ele chegou à tarefa atual depois do dia
  // da análise ou se a tarefa mudou. Devolve o motivo (texto) ou '' quando está em dia.
  function analiseDesatualizada(a, item) {
    if (!a || !item) return '';
    const norm = s => normTexto(s || '');
    if (a.tarefa && item.t && norm(a.tarefa) !== norm(item.t)) return 'O processo mudou de tarefa depois da análise.';
    const m = String(a.analisadoEm || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m && item.ch != null) {
      const fimDoDia = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1).getTime();
      if (Number(item.ch) >= fimDoDia) return 'O processo chegou à tarefa atual depois da análise.';
    }
    return '';
  }

  // Envio avulso das análises (Gestão → "Enviar análises da IA"): cruza as lidas da pasta com os processos das filas
  // (Map número → item) e com as gravadas ({ número: { hash, analisadoEm } }). Situação: nova (processo sem análise no
  // painel), substitui (hash diferente), igual, fora (processo fora das filas: não grava). maisAntiga: o arquivo tem data
  // de análise anterior à gravada. velha: motivo de R.analiseDesatualizada com o item atual ('' = em dia).
  function classificarAnalises(lidas, nasFilas, atuais) {
    return (lidas || []).map(an => {
      const item = nasFilas.get(an.numero), atual = atuais[an.numero];
      const sit = !item ? 'fora' : !atual ? 'nova' : atual.hash === an.hash ? 'igual' : 'substitui';
      const maisAntiga = sit === 'substitui' && !!an.analisadoEm && !!atual.analisadoEm && an.analisadoEm < String(atual.analisadoEm).slice(0, 10);
      return { an, sit, maisAntiga, velha: item ? analiseDesatualizada(an, item) : '' };
    });
  }

  // Markdown mínimo e seguro: escapa tudo e só depois aplica títulos, listas, citação, negrito e parágrafos.
  function mdParaHtml(texto) {
    const e = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const inl = s => e(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    const out = []; let lista = null, par = [];
    const fecharPar = () => { if (par.length) { out.push(`<p>${par.map(inl).join(' ')}</p>`); par = []; } };
    const fecharLista = () => { if (lista) { out.push(`</${lista}>`); lista = null; } };
    for (const bruta of String(texto == null ? '' : texto).replace(/\r\n?/g, '\n').split('\n')) {
      const l = bruta.trim();
      let m;
      if (!l) { fecharPar(); fecharLista(); continue; }
      if ((m = l.match(/^(#{1,4})\s+(.*)$/))) { fecharPar(); fecharLista(); const n = Math.min(m[1].length + 2, 6); out.push(`<h${n}>${inl(m[2])}</h${n}>`); continue; }
      if ((m = l.match(/^[-*]\s+(.*)$/)) || (m = l.match(/^\d+[.)]\s+(.*)$/))) {
        const tipo = /^\d/.test(l) ? 'ol' : 'ul';
        fecharPar(); if (lista !== tipo) { fecharLista(); out.push(`<${tipo}>`); lista = tipo; }
        out.push(`<li>${inl(m[1])}</li>`); continue;
      }
      if ((m = l.match(/^>\s?(.*)$/))) { fecharPar(); fecharLista(); out.push(`<blockquote>${inl(m[1])}</blockquote>`); continue; }
      fecharLista(); par.push(l);
    }
    fecharPar(); fecharLista();
    return out.join('');
  }

  function slug(s) {
    return semAcento(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pessoa';
  }

  // Conclusões (tabela marcas) na forma da tela: { pessoa: { chave: { em, dev, item, desfeito, por } } }.
  // Funde as linhas lidas (todas, ou só as alteradas desde a última leitura) no que já existe, sem alterar o original, e tira
  // as anteriores a "desde" (ms; o painel guarda 95 dias). Devolve também a maior alteração lida (alterado_em, em ms), que
  // marca de onde começa a próxima leitura. Ler a mesma linha duas vezes não muda nada.
  function fundirMarcas(atual, linhas, desde) {
    const ms = v => (v ? Date.parse(v) : null);
    const marcas = {};
    for (const [p, m] of Object.entries(atual || {})) marcas[p] = Object.assign({}, m);
    let ate = null;
    for (const r of linhas || []) {
      (marcas[r.pessoa] = marcas[r.pessoa] || {})[r.chave] = { em: ms(r.em), dev: !!r.devolvido, item: r.item || null, desfeito: !!r.desfeito, por: r.concluida_por || null };
      const a = ms(r.alterado_em);
      if (a != null && (ate == null || a > ate)) ate = a;
    }
    if (desde != null) {
      for (const [p, m] of Object.entries(marcas)) {
        for (const [k, v] of Object.entries(m)) if (v.em != null && v.em < desde) delete m[k];
        if (!Object.keys(m).length) delete marcas[p];
      }
    }
    return { marcas, ate };
  }

  // ---------- 11ª Vara (dezembro de 2026) ----------
  // Lista do PJe+R da 11ª: sem filas nem atribuição a servidores. Cada tarefa cai num dos 4 setores pelo cadastro
  // "Tarefas do PJe: 11ª Vara" (config tarefas_11v: [{ tarefa, painel: id de um dos 4 setores principais, nome de outro setor
  // ou '' sem setor }]). Os demais setores aparecem nas telas depois de uma divisória.
  const SETORES_11 = [['sjef', 'Secretaria JEF'], ['scomum', 'Secretaria Comum'], ['ajef', 'Assessoria JEF'], ['acomum', 'Assessoria Comum']];
  const SEM_CADASTRO_11 = '__semcad';
  const OUTROS_SETORES_11 = ['Arquivo', 'Contadoria', 'Controle de prazo', 'Direção de Secretaria', 'Magistrado(a)', 'PREVJUD', 'Sobrestamento', 'TRF', 'Turma Recursal'];
  const SEM_SETOR_11 = 'Sem setor responsável';
  // Nome do setor na tela: s = id principal, nome de outro setor, '' ou SEM_CADASTRO_11 (tarefa fora da tabela).
  function nomeSetor11(s) {
    if (!s || s === SEM_CADASTRO_11) return 'Sem cadastro';
    const p = SETORES_11.find(x => x[0] === s);
    return p ? p[1] : s;
  }
  // Das chaves presentes, as que vêm depois da divisória: demais setores em ordem alfabética, "Sem setor responsável" e "Sem cadastro" no fim.
  function setoresExtras11(chaves) {
    const principais = new Set(SETORES_11.map(x => x[0]));
    const peso = s => (!s || s === SEM_CADASTRO_11 ? 2 : s === SEM_SETOR_11 ? 1 : 0);
    return [...new Set(chaves || [])].filter(s => !principais.has(s)).sort((a, b) => peso(a) - peso(b) || nomeSetor11(a).localeCompare(nomeSetor11(b), 'pt-BR'));
  }
  // itens: um por processo (chegada mais antiga), para as Metas CNJ e a Inspeção: { n, t, ch, m, st }.
  // parados: um por processo e tarefa, para os Processos Parados: { n, c, t, ch, sg, m, st }. st = setor ('' sem cadastro).
  function prepararLista11(itens, tabela) {
    const mapa = mapaTarefas(tabela), validos = new Set([...SETORES_11.map(s => s[0]), ...OUTROS_SETORES_11]);
    const porProc = new Map(), parados = new Map(), porSetor = {};
    const semCad = new Map(), numsSemCad = new Set(), numsSemSetor = new Set();
    for (const it of itens || []) {
      if (!it || !it.n) continue;
      const linha = mapa.get(normTexto(it.t));
      const dig = soDigitos(it.n), m = magistradoDeCargo(it.cg);
      let st = '';
      if (!linha) {
        const k = normTexto(it.t), nome = String(it.t == null ? '' : it.t).trim() || '(sem tarefa)';
        (semCad.get(k) || semCad.set(k, { t: nome, nums: new Set() }).get(k)).nums.add(dig); numsSemCad.add(dig);
      } else if (validos.has(linha.painel)) st = linha.painel;
      else { st = SEM_SETOR_11; numsSemSetor.add(dig); }
      const ja = porProc.get(dig);
      if (!ja || (it.ch != null && (ja.ch == null || it.ch < ja.ch))) {
        const o = { n: it.n }; if (it.t) o.t = it.t; if (it.ch != null) o.ch = it.ch; if (m) o.m = m; if (st) o.st = st;
        porProc.set(dig, o);
      } else if (m && !ja.m) ja.m = m;
      const k = dig + '|' + normTexto(it.t);
      if (parados.has(k)) continue;
      const p = { n: it.n, st };
      for (const c of ['c', 't', 'ch']) if (it[c] != null && it[c] !== '') p[c] = it[c];
      if (it.sg) p.sg = 1;
      if (m) p.m = m;
      parados.set(k, p);
      if (st) (porSetor[st] = porSetor[st] || new Set()).add(dig);
    }
    return {
      itens: [...porProc.values()], parados: [...parados.values()],
      porSetor: Object.fromEntries(Object.entries(porSetor).map(([k, v]) => [k, v.size])),
      semCadastro: [...semCad.values()].map(g => ({ t: g.t, n: g.nums.size })).sort((a, b) => b.n - a.n || a.t.localeCompare(b.t, 'pt-BR')),
      semCadastroProcessos: numsSemCad.size, semSetor: numsSemSetor.size, processos: porProc.size,
    };
  }
  // Processos Parados da 11ª: uma linha por processo e tarefa, no formato de linhasPorSetor (sem servidor, sem conclusão).
  function linhasDaVara(parados, agora) {
    const hoje = agora == null ? Date.now() : agora;
    return (parados || []).map(it => ({
      n: it.n, c: it.c, t: it.t, s: it.st || SEM_CADASTRO_11, ch: it.ch == null ? null : it.ch, sg: !!it.sg, mag: it.m || null,
      resp: '', concluido: false, tipo: 'normal', foraDasFilas: true,
      dias: it.ch == null ? null : Math.max(0, Math.floor((hoje - it.ch) / 86400000)),
    }));
  }
  // A lista enviada parece ser da outra vara? (o CSV do PJe+R não diz o órgão): fração dos processos da lista nova que estão
  // na lista mais recente da outra vara. Acima de 0,5 o painel recusa a gravação.
  function fracaoDaOutraVara(novos, daOutra) {
    const outra = new Set((daOutra || []).map(x => soDigitos(x && x.n)).filter(Boolean));
    const nums = [...new Set((novos || []).map(x => soDigitos(x && x.n)).filter(Boolean))];
    if (!nums.length || !outra.size) return 0;
    return nums.filter(d => outra.has(d)).length / nums.length;
  }

  // Tipos de minuta pelo aviso que separa o controle de leitura do texto ("INÍCIO DA SENTENÇA" etc.).
  // Certidão e ato ordinatório desde 14/12/2026 (assinados por servidor, com fecho próprio).
  const AVISOS_MINUTA = [
    ['sentenca', /IN[ÍI]CIO DA SENTEN[ÇC]A/i], ['despacho', /IN[ÍI]CIO DO DESPACHO/i], ['decisao', /IN[ÍI]CIO DA DECIS[ÃA]O/i],
    ['certidao', /IN[ÍI]CIO DA CERTID[ÃA]O/i], ['ato', /IN[ÍI]CIO DO ATO ORDINAT[ÓO]RIO/i],
  ];
  const linhaDoAviso = l => AVISOS_MINUTA.find(([, re]) => re.test(l));
  function tipoDaMinuta(texto) {
    for (const l of String(texto == null ? '' : texto).split(/\r?\n/)) { const a = linhaDoAviso(l); if (a) return a[0]; }
    return null;
  }
  // Nome do botão e da janela da minuta pelo tipo (Alberto, 17/12/2026); `curto` abrevia o ato ordinatório no botão.
  // O tipo da lista vem da coluna gerada minutas_residente.tipo (sql/minutas_tipo.sql), com a mesma regra de AVISOS_MINUTA.
  const NOMES_MINUTA = { sentenca: 'Sentença', decisao: 'Decisão', despacho: 'Despacho', certidao: 'Certidão', ato: 'Ato Ordinatório' };
  function nomeDaMinuta(tipo, curto) {
    const n = NOMES_MINUTA[tipo];
    if (!n) return 'Minuta';
    return 'Minuta de ' + (curto && tipo === 'ato' ? 'Ato Ord.' : n);
  }
  const ehLinhaDePontos = l => /^\s*[·.]{4,}\s*$/.test(l);
  // Título do ato ("DECISÃO", "SENTENÇA TIPO A"…): o PJe já põe a descrição do ato, então não vai na cópia (Alberto, 14/12/2026).
  const ehTituloDoAto = l => { const t = l.replace(/\*\*/g, '').trim(); return t.length <= 60 && t === t.toLocaleUpperCase('pt-BR') && /^(SENTEN[ÇC]A|DECIS[ÃA]O|DESPACHO|CERTID[ÃA]O|ATO ORDINAT[ÓO]RIO)\b/.test(t); };

  // Linha só com o número do processo ("PROCESSO Nº …"): a janela já mostra e o PJe já põe (Alberto, 17/12/2026).
  const ehLinhaDoProcesso = l => /^PROCESSO\s*(N[º°o.]{0,2})?\s*:?\s*\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}\.?$/i.test(l.replace(/\*\*/g, '').trim());

  // Texto a copiar como minuta: o que vem depois da linha de pontos que fecha o aviso "INÍCIO DA …",
  // sem linhas em branco (o PJe já separa os parágrafos ao colar; 25/11/2026) e sem o cabeçalho (número do processo e título do ato). Sem o aviso ou a linha de pontos, null.
  function textoDaMinuta(texto) {
    const linhas = String(texto == null ? '' : texto).split(/\r?\n/);
    const i = linhas.findIndex(l => linhaDoAviso(l));
    if (i < 0) return null;
    const j = linhas.findIndex((l, k) => k > i && ehLinhaDePontos(l));
    if (j < 0) return null;
    const corpo = linhas.slice(j + 1).filter(l => l.trim() !== '');
    while (corpo.length && (ehLinhaDoProcesso(corpo[0]) || ehTituloDoAto(corpo[0]))) corpo.shift();
    return corpo.join('\n');
  }

  // Confere o fecho da minuta; devolve o que está fora do padrão ('' se certo; orientação sem aviso não leva assinatura).
  // Magistrado: "João Pessoa, na data de validação no sistema."; servidor (certidão e ato ordinatório): "João Pessoa, na data da assinatura eletrônica.".
  function avisoFechoMinuta(texto) {
    const tipo = tipoDaMinuta(texto);
    if (!tipo) return '';
    const p = [];
    if (!texto.includes('[DOCUMENTO ASSINADO ELETRONICAMENTE]')) p.push('sem a linha [DOCUMENTO ASSINADO ELETRONICAMENTE]');
    if (tipo === 'certidao' || tipo === 'ato') {
      if (!/João Pessoa, na data da assinatura eletrônica\./.test(texto)) p.push('sem "João Pessoa, na data da assinatura eletrônica." (fecho de servidor)');
    } else if (/data da assinatura\.?\s*$/im.test(texto) || /data da assinatura eletr[ôo]nica/i.test(texto)) p.push('local e data fora do padrão (o certo é "João Pessoa, na data de validação no sistema.")');
    else if (!/João Pessoa, na data de validação no sistema\./.test(texto)) p.push('sem "João Pessoa, na data de validação no sistema."');
    return p.join('; ');
  }

  // Minuta para colar no PJe: um parágrafo por linha, na fonte dos modelos da vara (Tahoma, tamanho médio).
  // Sozinhos: título e assinatura centralizados, seções em maiúsculas (ou "II.1. …") em negrito, corpo justificado.
  // No .txt, **texto** vira negrito; a linha inteira entre ** é um subtítulo (à esquerda).
  // Cada assinatura ([DOCUMENTO ASSINADO…], nome e cargo) vai num parágrafo só, como nos modelos da vara,
  // para o PJe não abrir espaço entre as linhas.
  function minutaFormatada(minuta) {
    const linhas = String(minuta == null ? '' : minuta).split(/\r?\n/).filter(l => l.trim() !== '');
    // **negrito** e __sublinhado__ (Alberto, 17/12/2026); linhas de traços baixos ("____") ficam como estão.
    const SUBLINHADO = /__(?=[^\s_])([^_]*[^\s_])__/g;
    const limpa = l => l.replace(/\*\*(?=\S)(.*?\S)\*\*/g, '$1').replace(SUBLINHADO, '$1');
    const maiusculas = t => t.length < 90 && t === t.toLocaleUpperCase('pt-BR') && /[A-ZÀ-Ú]{3}/.test(t);
    const escHtml = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const paragrafos = [];
    linhas.forEach((l, i) => {
      const t = l.trim(), puro = limpa(t);
      const subtitulo = /^\*\*[^*]+\*\*$/.test(t);
      const nome = maiusculas(puro) && /^Ju[ií]z/i.test(limpa((linhas[i + 1] || '').trim()));
      const cargo = /^Ju[ií]z[a]? (Federal|de )/i.test(puro) && puro.length < 90 && !puro.endsWith('.');
      const aviso = /^\[DOCUMENTO ASSINADO/i.test(puro);
      const assinatura = nome ? 'nome' : cargo ? 'cargo' : aviso ? 'aviso' : '';
      let alinhar = 'justify', negrito = false;
      if (nome) { alinhar = 'center'; negrito = true; }
      else if (cargo || aviso) alinhar = 'center';
      else if (/^João Pessoa(\/PB)?, na data d/.test(puro)) alinhar = 'left';
      else if ((i === 0 && maiusculas(puro) && !/^[IVX]+\b/.test(puro)) || /^(DECISÃO|SENTENÇA|DESPACHO|ATO ORDINATÓRIO|CERTIDÃO)$/.test(puro)) { alinhar = 'center'; negrito = true; }
      else if (subtitulo || maiusculas(puro) || /^[IVX]+\.\d+\.? .{1,80}[^.;:,]$/.test(puro)) { alinhar = 'left'; negrito = true; }
      const recuo = '&nbsp;'.repeat(l.length - l.trimStart().length);
      let corpo = escHtml(negrito ? puro : t).replace(/\*\*(?=\S)(.*?\S)\*\*/g, '<strong>$1</strong>').replace(SUBLINHADO, '<u>$1</u>');
      if (negrito) corpo = `<strong>${corpo}</strong>`;
      const antes = paragrafos[paragrafos.length - 1];
      const junta = antes && ((assinatura === 'nome' && antes.assinatura === 'aviso') || (assinatura === 'cargo' && antes.assinatura === 'nome'));
      if (junta) { antes.corpo += '<br />' + corpo; antes.assinatura = assinatura; }
      else paragrafos.push({ alinhar, assinatura, corpo: recuo + corpo });
    });
    const html = paragrafos.map(p => `<p style="text-align: ${p.alinhar};"><span style="font-family: tahoma, arial, helvetica, sans-serif;"><span style="font-size: medium;">${p.corpo}</span></span></p>`).join('\n');
    return { html, texto: linhas.map(limpa).join('\n') };
  }

  // Controle de leitura da minuta (o que vem antes de "INÍCIO DA …"), para a janela do painel:
  // a 1ª linha é o aviso, ">>> TIPO: …" vira etiqueta e cada ">>> Título" vira uma seção. Sem nada disso, null.
  function controleDaMinuta(texto) {
    const linhas = String(texto == null ? '' : texto).replace(/^\uFEFF/, '').split(/\r?\n/);
    const inicio = linhas.findIndex(l => linhaDoAviso(l));
    const uteis = (inicio < 0 ? linhas : linhas.slice(0, inicio)).filter(l => !ehLinhaDePontos(l));
    if (inicio < 0 && !uteis.some(l => l.startsWith('>>>'))) return null;
    let aviso = '', tipo = '';
    const secoes = [{ titulo: '', linhas: [] }];
    for (const l of uteis) {
      let m;
      if (!aviso && /^(CONTROLE DE LEITURA|ORIENTAÇÃO)/.test(l)) aviso = l.trim();
      else if (!tipo && (m = l.match(/^>>>\s*TIPO:\s*(.*)$/))) { tipo = m[1].trim(); secoes.push({ titulo: '', linhas: [] }); }
      else if ((m = l.match(/^>>>\s*(.*)$/))) secoes.push({ titulo: m[1].trim(), linhas: [] });
      else secoes[secoes.length - 1].linhas.push(l);
    }
    // Linha recuada continua o item de cima. Item numerado fica como parágrafo, para o número não recomeçar do 1.
    const arrumar = ls => ls.reduce((saida, l) => {
      const antes = saida[saida.length - 1] || '';
      if (/^\s+\S/.test(l) && /^(\u200B?\d+[.)]|[-*])\s/.test(antes)) saida[saida.length - 1] = antes + ' ' + l.trim();
      else if (/^\d+[.)]\s/.test(l)) saida.push('', '\u200B' + l);
      else saida.push(l);
      return saida;
    }, []).join('\n');
    const html = secoes.map(s => {
      const corpo = mdParaHtml(arrumar(s.linhas));
      if (!s.titulo && !corpo) return '';
      const alerta = /^(CONFERIR|PARA QUEM CONFERE|NÃO PUDE LER)/.test(s.titulo) ? ' alerta' : '';
      return `<section class="min-sec${alerta}">${s.titulo ? `<h4>${s.titulo.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</h4>` : ''}${corpo}</section>`;
    }).join('');
    return { aviso, tipo, html };
  }

  root.Regras = {
    SETORES_11, SEM_CADASTRO_11, OUTROS_SETORES_11, SEM_SETOR_11, nomeSetor11, setoresExtras11, prepararLista11, linhasDaVara, fracaoDaOutraVara,
    fundirMarcas,
    lerCsv, lerLinhasCsv, lerData, digito, formatarCNJ, setorPainelDe, temEtiqueta, casaPadrao, mapaTarefas, tipoTarefa, tipoItem, prioridadeDaEtiqueta, regrasDoSetor, causasDeEtiqueta, causasDeClasse, resolverClasse, reconverterClasse, etiquetasQueCasam, criteriosItem, magistradoDeCargo,
    atribuir, setorPorExcecao, causaExcecao, pessoasDoSetor, excecaoSemSetor,
    grupoDoSetor, gruposDe, colegasDe, setoresDoEventual, SETORES_EVENTUAL_PADRAO, SETOR_SEM_PAINEL, prepararLista, prepararEspeciais, guardarAnotados, antesDoPrazo, estadoAnotacoes, conclusaoReaberta, marcasVigentes, concluidoAposAnotacao, temAnotacaoNova, carimboAnotacao, textoAnotacoes, ETIQUETA_GESTOR_PADRAO, GESTOR_ID, etiquetasFiltro, resumirJD, partesJD, balaoJD, elegivelPJE1, SITUACOES_PJE1, CAB_PJE1, resumirPJE1, partesPJE1, balaoPJE1, prcPJE1, casaJD, fatiar, podarMarcas, marcaVencida, montarFila, linhasPorSetor, setorDosParados, SETOR_SEM_CADASTRO, comparar, chaveItem,
    paraPlanilha, tarefasParaPlanilha, slug, normTexto, soDigitos, chaveEmail, emailConcluido, pedidoDespacho,
    lerAnalise, analiseDesatualizada, classificarAnalises, mdParaHtml, LIMITE_ANALISE,
    lerRecomendacao, recomendacaoDesatualizada, LIMITE_RECOMENDACAO,
    minutaFormatada, controleDaMinuta, tipoDaMinuta, nomeDaMinuta, textoDaMinuta, avisoFechoMinuta,
  };
})(typeof window !== 'undefined' ? window : globalThis);
