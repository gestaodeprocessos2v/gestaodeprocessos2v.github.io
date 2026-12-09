/* Metas CNJ: leitura das duas planilhas baixadas do Portal BI do TRF5 (Resumo e Pendentes por Meta). Sem DOM; testável em Node.
   Lê o .xlsx direto no navegador (zip + XML), sem biblioteca externa. */
(function (root) {
  const semAcento = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '');
  const chave = s => semAcento(s).toLowerCase().replace(/[^a-z0-9]/g, '');

  const VARA = 'PB - 2ª Vara Federal';
  const INSTANCIAS = ['1º Grau', 'JEF'];

  // Metas do painel, na ordem de exibição. "res" = colunas do Resumo; "pend" = colunas de Pendentes por Meta.
  const METAS = [
    { id: 'm1', meta: 1, nome: 'Meta 1', titulo: 'Julgar mais processos que os distribuídos', res: 'Meta 1', pend: 'Meta 1' },
    { id: 'm2_antigos', meta: 2, nome: 'Meta 2 — Antigos', titulo: 'Julgar processos mais antigos (distribuídos há 15 anos)', res: 'Meta 2 (Antigos)', pend: 'Meta 2 (Antigos)' },
    { id: 'm2_1g2g', meta: 2, nome: 'Meta 2 — 1º e 2º graus', titulo: 'Julgar processos mais antigos (1º e 2º graus)', res: 'Meta 2 (1º Grau e 2º Grau)', pend: 'Meta 2 (1G 2G)' },
    { id: 'm2_jef', meta: 2, nome: 'Meta 2 — Juizados e Turmas', titulo: 'Julgar processos mais antigos (Juizados e Turmas)', res: 'Meta 2 (Juizados e turmas)', pend: 'Meta 2 (JEF TR TRU)' },
    { id: 'm3', meta: 3, nome: 'Meta 3', titulo: 'Estimular a conciliação', res: 'Meta 3', pend: 'Meta 3' },
    { id: 'm4_crimes', meta: 4, nome: 'Meta 4 — Crimes contra a Administração Pública', titulo: 'Priorizar crimes contra a Administração Pública', res: 'Meta 4 (Crimes contra Adm. Pública)', pend: 'Meta 4 (Crimes contra Adm. Pública)' },
    { id: 'm4_improb', meta: 4, nome: 'Meta 4 — Improbidade administrativa', titulo: 'Priorizar ações de improbidade administrativa', res: 'Meta 4 (Improbidade Adm.)', pend: 'Meta 4 (Improbidade Adm.)' },
    { id: 'm5', meta: 5, nome: 'Meta 5', titulo: 'Reduzir a taxa de congestionamento', res: 'Meta 5', pend: null },
    { id: 'm6', meta: 6, nome: 'Meta 6', titulo: 'Priorizar ações ambientais', res: 'Meta 6', pend: 'Meta 6' },
    { id: 'm7_ind', meta: 7, nome: 'Meta 7 — Indígenas', titulo: 'Priorizar processos de comunidades indígenas', res: 'Meta 7 (Indígenas)', pend: 'Meta 7 (Indígenas)' },
    { id: 'm7_quil', meta: 7, nome: 'Meta 7 — Quilombolas', titulo: 'Priorizar processos de comunidades quilombolas', res: 'Meta 7 (Quilombolas)', pend: 'Meta 7 (Quilombolas)' },
    { id: 'm7_rac', meta: 7, nome: 'Meta 7 — Racismo e injúria racial', titulo: 'Priorizar processos de racismo e injúria racial', res: 'Meta 7 (Racismo)', pend: 'Meta 7 (Racismo)' },
    { id: 'm10', meta: 10, nome: 'Meta 10', titulo: 'Promover os direitos da criança e do adolescente', res: 'Meta 10', pend: 'Meta 10' },
  ];
  const porRes = new Map(METAS.map(m => [chave(m.res), m]));
  const porPend = new Map(METAS.filter(m => m.pend).map(m => [chave(m.pend), m]));

  // ---------- .xlsx (zip + XML) ----------
  const u16 = (b, o) => b[o] | (b[o + 1] << 8);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

  async function inflar(dados) {
    const fluxo = new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(fluxo).arrayBuffer());
  }

  // Lê o diretório central do zip e devolve {nome: () => Promise<Uint8Array>}.
  function abrirZip(buffer) {
    const b = new Uint8Array(buffer);
    let fim = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (u32(b, i) === 0x06054b50) { fim = i; break; }
    if (fim < 0) throw new Error('O arquivo não é uma planilha .xlsx válida.');
    const n = u16(b, fim + 10);
    let o = u32(b, fim + 16);
    const arq = {};
    for (let k = 0; k < n; k++) {
      if (u32(b, o) !== 0x02014b50) throw new Error('A planilha .xlsx está corrompida.');
      const metodo = u16(b, o + 10), tamC = u32(b, o + 20), nomeLen = u16(b, o + 28), extraLen = u16(b, o + 30), comLen = u16(b, o + 32), ini = u32(b, o + 42);
      const nome = new TextDecoder().decode(b.subarray(o + 46, o + 46 + nomeLen));
      arq[nome] = async () => {
        const dataIni = ini + 30 + u16(b, ini + 26) + u16(b, ini + 28);
        const dados = b.subarray(dataIni, dataIni + tamC);
        if (metodo === 0) return dados;
        if (metodo === 8) return inflar(dados);
        throw new Error('A planilha usa uma compressão que não consigo ler.');
      };
      o += 46 + nomeLen + extraLen + comLen;
    }
    return arq;
  }

  const texto = u8 => new TextDecoder('utf-8').decode(u8);
  const entidades = s => s.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[e];
  });
  const textoDe = xml => { let s = ''; const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g; let m; while ((m = re.exec(xml))) s += m[1]; return entidades(s); };

  function colunaDe(ref) { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }

  // Devolve as linhas da primeira planilha como arrays de células (texto ou número) e a data de criação do arquivo.
  async function lerXlsx(buffer) {
    const z = abrirZip(buffer);
    const nomes = Object.keys(z).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
    if (!nomes.length) throw new Error('Não encontrei nenhuma planilha dentro do arquivo.');
    const compartilhadas = [];
    if (z['xl/sharedStrings.xml']) {
      const xml = texto(await z['xl/sharedStrings.xml']());
      const re = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g; let m;
      while ((m = re.exec(xml))) compartilhadas.push(textoDe(m[1]));
    }
    const xml = texto(await z[nomes[0]]());
    const linhas = [];
    const reL = /<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g; let ml;
    while ((ml = reL.exec(xml))) {
      const cel = [];
      const reC = /<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let mc;
      while ((mc = reC.exec(ml[1]))) {
        const at = mc[1], corpo = mc[2] || '';
        const ref = (at.match(/\br="([A-Z]+\d+)"/) || [])[1];
        if (!ref) continue;
        const tipo = (at.match(/\bt="(\w+)"/) || [])[1];
        let v = null;
        if (tipo === 'inlineStr') v = textoDe(corpo);
        else {
          const mv = corpo.match(/<v>([\s\S]*?)<\/v>/);
          if (mv) v = tipo === 's' ? compartilhadas[parseInt(mv[1], 10)] : tipo === 'str' ? entidades(mv[1]) : tipo === 'b' ? mv[1] === '1' : Number(mv[1]);
        }
        cel[colunaDe(ref)] = v;
      }
      linhas.push(cel);
    }
    let criadoEm = null;
    if (z['docProps/core.xml']) {
      const m = texto(await z['docProps/core.xml']()).match(/<dcterms:created[^>]*>([^<]+)</);
      if (m) criadoEm = Date.parse(m[1]);
    }
    return { linhas, criadoEm: isNaN(criadoEm) ? null : criadoEm };
  }

  // ---------- cabeçalho ----------
  function colunas(cab) {
    const o = {};
    cab.forEach((h, i) => { if (h != null && String(h).trim()) o[chave(h)] = i; });
    return o;
  }
  const celula = (l, i) => (i == null || l[i] == null ? '' : l[i]);
  const txt = (l, i) => String(celula(l, i)).trim();

  // ---------- Resumo ----------
  // Linhas do Resumo: Totais | Instância | SJ | Serventia | Meta 1 | ... Valores são frações (1 = 100%); "-" = sem dados.
  // serventia: a da vara do envio (padrão: a 2ª Vara). Arquivo de outra serventia, ou com mais de uma, é recusado.
  function lerResumo(linhas, serventia) {
    const VARA_ = serventia || VARA;
    if (!linhas.length) throw new Error('A planilha do Resumo está vazia.');
    const c = colunas(linhas[0]);
    const iInst = c.instancia, iServ = c.serventia;
    if (c.numeroprocesso != null) throw new Error('Este é o relatório "Pendentes por Meta". Aqui é preciso enviar o relatório "Resumo".');
    if (iInst == null || iServ == null) throw new Error('Isto não parece o relatório "Resumo" do Portal BI (faltam as colunas Instância e Serventia).');
    const colMetas = METAS.map(m => ({ m, i: c[chave(m.res)] })).filter(x => x.i != null);
    if (!colMetas.length) throw new Error('Não encontrei as colunas das metas (Meta 1, Meta 2…) no relatório do Resumo.');
    const valor = (l, i) => { const v = celula(l, i); return typeof v === 'number' && isFinite(v) ? v : null; };
    const leitura = l => { const o = {}; for (const { m, i } of colMetas) o[m.id] = valor(l, i); return o; };
    const dados = linhas.slice(1).filter(l => l && l.length);
    const serventias = [...new Set(dados.map(l => txt(l, iServ)).filter(Boolean))];
    if (!serventias.length) throw new Error(`O relatório do Resumo não tem nenhuma linha por serventia. Filtre pela serventia “${VARA_}” no Portal BI antes de baixar.`);
    if (serventias.length > 1 || chave(serventias[0]) !== chave(VARA_)) {
      throw new Error(`O relatório do Resumo precisa estar filtrado só pela serventia “${VARA_}”. Encontrei: ${serventias.slice(0, 4).join('; ')}${serventias.length > 4 ? '…' : ''}.`);
    }
    const instancias = {};
    for (const inst of INSTANCIAS) {
      const l = dados.find(x => txt(x, iInst) === inst && txt(x, iServ));
      if (l) instancias[inst] = leitura(l);
    }
    if (!Object.keys(instancias).length) throw new Error(`Não encontrei as linhas de 1º Grau e JEF de “${VARA_}” no relatório do Resumo.`);
    const total = dados.find(x => !txt(x, iInst) && !txt(x, iServ));
    return { serventia: VARA_, vara: total ? leitura(total) : null, instancias, metasLidas: colMetas.map(x => x.m.id) };
  }

  // ---------- Pendentes por Meta ----------
  const serialParaData = n => {
    if (typeof n !== 'number' || !isFinite(n)) return null;
    const d = new Date(Math.round((n - 25569) * 86400000));
    return d.toISOString().slice(0, 10);
  };

  function lerPendentes(linhas, serventia) {
    const VARA_ = serventia || VARA;
    if (!linhas.length) throw new Error('A planilha de pendentes está vazia.');
    const c = colunas(linhas[0]);
    const iNum = c.numeroprocesso, iInst = c.instancia, iServ = c.serventia;
    if (iNum == null && c.totais != null) throw new Error('Este é o relatório "Resumo". Aqui é preciso enviar o relatório "Pendentes por Meta".');
    if (iNum == null || iInst == null) throw new Error('Isto não parece o relatório "Pendentes por Meta" do Portal BI (faltam as colunas Número Processo e Instância).');
    const colMetas = METAS.filter(m => m.pend).map(m => ({ m, i: c[chave(m.pend)] })).filter(x => x.i != null);
    if (!colMetas.length) throw new Error('Não encontrei as colunas das metas no relatório de pendentes.');
    const iClasse = c.classejudicialatual, iDist = c[chave('Data 1ª Distribuição')];
    const itens = [], porMeta = {}, porInstancia = {}, serventias = new Set();
    for (const { m } of colMetas) porMeta[m.id] = 0;
    for (const l of linhas.slice(1)) {
      if (!l || !txt(l, iNum)) continue;
      if (iServ != null && txt(l, iServ)) serventias.add(txt(l, iServ));
      const metas = colMetas.filter(({ i }) => String(celula(l, i)).trim().toUpperCase() === 'S').map(({ m }) => m.id);
      for (const id of metas) porMeta[id]++;
      const inst = txt(l, iInst);
      porInstancia[inst] = (porInstancia[inst] || 0) + 1;
      const it = { n: txt(l, iNum), i: inst, c: txt(l, iClasse), d: serialParaData(celula(l, iDist)), m: metas };
      itens.push(it);
    }
    if (!itens.length) throw new Error('O relatório de pendentes não tem nenhum processo.');
    const serv = [...serventias];
    if (serv.some(s => chave(s) !== chave(VARA_))) {
      throw new Error(`O relatório de pendentes precisa estar filtrado só pela serventia “${VARA_}”. Encontrei: ${serv.slice(0, 4).join('; ')}${serv.length > 4 ? '…' : ''}.`);
    }
    return { itens, total: itens.length, porMeta, porInstancia };
  }

  // ---------- conferência entre os arquivos e a carga do BI ----------
  const MIN = 60000;
  // cargaBi: instante (ms) da "Última Carga" mostrada no canto do Portal BI. Devolve avisos (não bloqueiam; o gestor decide).
  function conferir({ criadoResumo, criadoPendentes, cargaBi }) {
    const av = [];
    if (criadoResumo != null && criadoPendentes != null && Math.abs(criadoResumo - criadoPendentes) > 30 * MIN) {
      av.push('Os dois arquivos foram baixados com mais de 30 minutos de diferença. Se o Portal BI recarregou nesse intervalo, os números podem não bater; baixe os dois de novo.');
    }
    if (cargaBi != null) {
      for (const [nome, t] of [['Resumo', criadoResumo], ['Pendentes por Meta', criadoPendentes]]) {
        if (t != null && t < cargaBi) av.push(`O arquivo de ${nome} foi gerado antes da carga informada (${new Date(t).toLocaleString('pt-BR')}). Baixe de novo ou corrija a data da carga.`);
      }
    }
    return av;
  }

  // Situação visual de uma meta (fração do Resumo): cumprida a partir de 100%. Limite de "atenção" a confirmar com o gestor.
  const LIMITE_ATENCAO = 0.5;
  function situacao(v) {
    if (v == null) return 'sem';
    if (v >= 1) return 'ok';
    return v >= LIMITE_ATENCAO ? 'atencao' : 'baixo';
  }
  const pct = v => (v == null ? '—' : (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%');

  // ---------- estimativa da Meta 3 ----------
  // Cumprimento = IC / (ICa + 0,5 p.p.), IC = homologatórias / sentenças. Contagens vêm do Detalhamento do Portal BI (digitadas na Gestão);
  // o ICa sai do percentual do Resumo: ICa = IC / cumprimento − 0,005. A meta pede IC >= ICa + 0,005; cada homologatória nova também
  // é uma sentença nova, então x >= (alvo·S − H) / (1 − alvo). A projeção até 19/12 mantém o ritmo de sentenças do período 20/12–19/12.
  const SEM_NUM = v => (v == null || v === '' || !isFinite(Number(v)) ? null : Number(v));
  function contagensValidas(c) {
    const h = SEM_NUM(c && c.h), s = SEM_NUM(c && c.s);
    return h != null && s != null && Number.isInteger(h) && Number.isInteger(s) && h >= 0 && s > 0 && h <= s ? { h, s } : null;
  }
  function faltamHom(h, s, ic, ica) {
    const alvo = ica + 0.005; if (alvo >= 1) return null;
    return Math.max(0, Math.ceil((alvo * s - h) / (1 - alvo) - 1e-9));
  }
  // Ano judiciário da meta: 20/12 do ano anterior a 19/12 (recesso até 06/01). Devolve {dia, total} da data (ms) dentro desse período, ou null.
  function periodoJudiciario(ms) {
    const d = new Date(ms), dia0 = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const ano = d.getFullYear(), ini = new Date(ano - 1, 11, 20), fim = new Date(ano, 11, 19);
    const dias = (x, y) => Math.round((y - x) / 86400000);
    if (dia0 > fim) return null;
    return { dia: dias(ini, dia0) + 1, total: dias(ini, fim) + 1 };
  }
  // envio: registro de metas_envios (resumo com percentuais e contagens3). Devolve null sem contagens; senão {vara, porInstancia, projecao}.
  function estimativaMeta3(envio) {
    const r = envio && envio.resumo; const c3 = r && r.contagens3; if (!c3) return null;
    const calc = (cont, cump) => {
      const k = contagensValidas(cont); if (!k || cump == null || !(cump > 0)) return null;
      const ic = k.h / k.s, ica = ic / cump - 0.005;
      if (ic >= 0.08) return { h: k.h, s: k.s, ic, ica, cump, falta: 0, barreira: true };
      return { h: k.h, s: k.s, ic, ica, cump, falta: cump >= 1 ? 0 : faltamHom(k.h, k.s, ic, ica) };
    };
    const porInstancia = {};
    for (const inst of INSTANCIAS) { const cump = r.instancias && r.instancias[inst] ? r.instancias[inst].m3 : null; const e = calc(c3[inst], cump); if (e) porInstancia[inst] = e; }
    const ks = INSTANCIAS.map(i => contagensValidas(c3[i])), cumpVara = r.vara ? r.vara.m3 : null;
    const vara = ks.every(Boolean) && cumpVara != null ? calc({ h: ks[0].h + ks[1].h, s: ks[0].s + ks[1].s }, cumpVara) : null;
    if (!vara && !Object.keys(porInstancia).length) return null;
    // projeção até 19/12: só depois de 30 dias de dados. ritmo = homologatórias projetadas mantendo o IC; exigido = total que a meta pede
    // no fim do período; extra = exigido − ritmo.
    const t = envio.carga_bi ? Date.parse(envio.carga_bi) : NaN, per = isNaN(t) ? null : periodoJudiciario(t);
    const projetar = e => {
      if (!e || !per || per.dia < 30 || e.barreira || e.cump >= 1) return null;
      const alvo = e.ica + 0.005; if (alvo >= 1) return null;
      const sFim = e.s * per.total / per.dia, hTend = e.ic * sFim;
      const ritmo = Math.round(hTend), exigido = Math.max(ritmo, Math.ceil(hTend + (alvo * sFim - hTend) / (1 - alvo) - 1e-9));
      return { sFim: Math.round(sFim), ritmo, exigido, extra: exigido - ritmo };
    };
    const projecao = { vara: projetar(vara) };
    for (const inst of INSTANCIAS) projecao[inst] = projetar(porInstancia[inst]);
    return { vara, porInstancia, projecao };
  }

  // ---------- nome da classe processual ----------
  // "7 - PROCEDIMENTO COMUM CÍVEL" -> "7 - Procedimento Comum Cível". Preposições e artigos ficam em minúsculas (menos no começo do
  // nome); siglas conhecidas e algarismos romanos ficam em maiúsculas. O texto original não é alterado (busca e dados seguem iguais).
  const MINUSCULAS = new Set(['a', 'à', 'as', 'às', 'o', 'os', 'e', 'ou', 'de', 'da', 'das', 'do', 'dos', 'em', 'na', 'nas', 'no', 'nos', 'para', 'por', 'com', 'sem', 'ao', 'aos', 'sobre', 'contra']);
  const SIGLAS = new Set(['jef', 'inss', 'cpc', 'cnj', 'trf', 'trf5', 'rpv', 'cef', 'ibama', 'incra', 'funai', 'ii', 'iii', 'iv', 'vi', 'vii', 'viii', 'ix']);
  const cacheClasse = new Map();
  function formatarClasse(txt) {
    const s = String(txt == null ? '' : txt);
    if (cacheClasse.has(s)) return cacheClasse.get(s);
    let inicio = true;
    const out = s.toLocaleLowerCase('pt-BR').replace(/[\p{L}\p{N}]+|[^\p{L}\p{N}]+/gu, tok => {
      if (!/[\p{L}\p{N}]/u.test(tok)) { if (/[-–/]/.test(tok)) inicio = true; return tok; }
      const primeira = inicio; inicio = false;
      if (/\d/.test(tok)) return tok;
      if (SIGLAS.has(tok)) return tok.toLocaleUpperCase('pt-BR');
      if (!primeira && MINUSCULAS.has(tok)) return tok;
      return tok.charAt(0).toLocaleUpperCase('pt-BR') + tok.slice(1);
    });
    if (cacheClasse.size > 2000) cacheClasse.clear();
    cacheClasse.set(s, out);
    return out;
  }

  // ---------- cruzamento com as listas dos servidores ----------
  // filas: linhas {pessoa, itens:[{n, t, ch, fora}]} (lista do PJe); servidores: ids de quem conta (só perfil Servidor).
  // Devolve um Map: número só com dígitos -> {pessoa, tarefa, chegada (ms ou null)}. Mais de uma entrada: vale a de chegada mais antiga.
  const soDig = s => String(s == null ? '' : s).replace(/\D/g, '');
  function indexarListas(filas, servidores) {
    const ok = servidores instanceof Set ? servidores : new Set(servidores);
    const mapa = new Map();
    for (const r of filas || []) {
      if (!ok.has(r.pessoa)) continue;
      for (const it of r.itens || []) {
        if (it.fora) continue;
        const k = soDig(it.n); if (!k) continue;
        const ja = mapa.get(k), ch = it.ch == null ? null : it.ch;
        // cg: cargo judicial do PJe (a letra do magistrado é calculada na tela)
        if (!ja || (ch != null && (ja.chegada == null || ch < ja.chegada))) mapa.set(k, { pessoa: r.pessoa, tarefa: it.t || '', chegada: ch, cg: it.cg || '' });
      }
    }
    return mapa;
  }
  // Processos de tarefas sem fila de servidor (outros setores da vara): Map número -> {tarefa, chegada, mag}; vale a chegada mais antiga.
  // mag: letra do magistrado (T ou S) gravada na importação (os envios anteriores a ela não têm).
  function indexarOutros(outros) {
    const mapa = new Map();
    for (const it of outros || []) {
      const k = soDig(it.n); if (!k) continue;
      const ja = mapa.get(k), ch = it.ch == null ? null : it.ch;
      // st: setor da 11ª Vara (gravado na importação da lista da 11ª; na 2ª não existe)
      if (!ja || (ch != null && (ja.chegada == null || ch < ja.chegada))) mapa.set(k, { tarefa: it.t || '', chegada: ch, mag: it.m || null, st: it.st || '' });
    }
    return mapa;
  }
  // Acrescenta a cada pendente o campo `lista`: {pessoa, tarefa, chegada} (servidor), {pessoa: null, outro: true, tarefa, chegada}
  // (tarefa de outro setor da vara, sem servidor) ou null (não localizado). O servidor sempre vence. Não altera os itens recebidos.
  function cruzarPendentes(itens, filas, servidores, outros) {
    const idx = indexarListas(filas, servidores), fora = indexarOutros(outros);
    return (itens || []).map(it => {
      const k = soDig(it.n), s = idx.get(k), o = s ? null : fora.get(k);
      return Object.assign({}, it, { lista: s || (o ? { pessoa: null, outro: true, tarefa: o.tarefa, chegada: o.chegada, mag: o.mag, st: o.st } : null) });
    });
  }

  // ---------- gravação de .xlsx (zip sem compressão + XML), sem biblioteca externa ----------
  // colunas: [{ t: título, tipo: 'texto' | 'numero' | 'decimal' (uma casa) | 'data', largura }]; linhas: arrays de valores na ordem das colunas
  // (data = milissegundos; vale o dia local). Cabeçalho em negrito, congelado e com filtro.
  // topo (opcional): linhas de texto acima da lista (a primeira em negrito e maior), seguidas de uma linha em branco; as células
  // dessas linhas nas colunas da lista ficam com preenchimento branco (padrão do painel, pedido do Alberto em 18/11/2026).
  // tabela (opcional): { nome, estilo } formata a lista como tabela do Excel, com filtro próprio (sem estilo: 'PainelVerde', o do painel).
  // Identidade do painel (pedido do Alberto, 09/12/2026): havendo topo, a linha do título é uma faixa no verde da barra, com o ícone do
  // menu; o cabeçalho da tabela usa o mesmo verde. As cores acompanham --band, --band-ink, --sunken e --line do tema claro (estilo.css).
  // O mesmo visual está em ferramentas/planilha_padrao.py (relatórios fora do painel): mudar os dois juntos.
  // Ícone: o favicon.svg em PNG de 64 px (o Excel não lê SVG deste jeito em todas as versões).
  const ICONE_PNG = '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';
  const bytesDe = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));
  // Assinatura de origem (09/12/2026): na faixa do título, clicável, e no rodapé impresso. É sempre a da 2ª Vara, onde o sistema foi feito,
  // também nas planilhas da 11ª.
  const ASSINATURA = 'Sistema de Gestão de Processos · 2ª Vara JFPB · desenvolvido por Alberto Barbosa';
  const ENDERECO = 'https://gestaodeprocessos2v.github.io/';
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zipSemCompressao(arquivos) {
    const enc = new TextEncoder(), partes = [], central = [];
    let ofs = 0;
    const cab = (tam, campos) => { const b = new Uint8Array(tam), v = new DataView(b.buffer); for (const [o, n, x] of campos) (n === 2 ? v.setUint16(o, x, true) : v.setUint32(o, x, true)); return b; };
    for (const [nome, conteudo] of arquivos) {
      const n = enc.encode(nome), d = conteudo instanceof Uint8Array ? conteudo : enc.encode(conteudo), crc = crc32(d);
      const local = cab(30, [[0, 4, 0x04034b50], [4, 2, 20], [6, 2, 0x0800], [8, 2, 0], [10, 2, 0], [12, 2, 0x21], [14, 4, crc], [18, 4, d.length], [22, 4, d.length], [26, 2, n.length], [28, 2, 0]]);
      central.push([cab(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [8, 2, 0x0800], [10, 2, 0], [12, 2, 0], [14, 2, 0x21], [16, 4, crc], [20, 4, d.length], [24, 4, d.length], [28, 2, n.length], [30, 2, 0], [32, 2, 0], [34, 2, 0], [36, 2, 0], [38, 4, 0], [42, 4, ofs]]), n]);
      partes.push(local, n, d); ofs += 30 + n.length + d.length;
    }
    const iniCentral = ofs; let tamCentral = 0;
    for (const [c, n] of central) { partes.push(c, n); tamCentral += c.length + n.length; }
    partes.push(cab(22, [[0, 4, 0x06054b50], [4, 2, 0], [6, 2, 0], [8, 2, central.length], [10, 2, central.length], [12, 4, tamCentral], [16, 4, iniCentral], [20, 2, 0]]));
    const total = partes.reduce((s, p) => s + p.length, 0), out = new Uint8Array(total);
    let o = 0; for (const p of partes) { out.set(p, o); o += p.length; }
    return out;
  }
  const xmlEsc = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const letraCol = i => { let s = ''; i++; while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };
  const serialExcel = ms => { const d = new Date(ms); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000 + 25569; };
  function gerarXlsx(entrada) {
    const { colunas: colunasIn = [], linhas = [], topo = [], tabela = null } = entrada || {};
    const aba = (String((entrada && entrada.aba) || 'Planilha').replace(/[\\/?*[\]:]/g, ' ').trim() || 'Planilha').slice(0, 31);
    // A tabela do Excel exige títulos de coluna únicos e não vazios.
    const vistos = new Set();
    const colunas = colunasIn.map((c, i) => { let t = String(c.t == null ? '' : c.t).trim() || 'Coluna ' + (i + 1), k = 2; const base = t; while (vistos.has(t.toLowerCase())) t = base + ' ' + k++; vistos.add(t.toLowerCase()); return Object.assign({}, c, { t }); });
    const lTopo = topo.length ? topo.length + 1 : 0, h = lTopo + 1; // h: linha do cabeçalho
    const ultima = letraCol(Math.max(colunas.length, 1) - 1), nLin = h + Math.max(linhas.length, tabela ? 1 : 0);
    const celula = (v, tipo, ref, estilo) => {
      if (v == null || v === '' || (tipo !== 'texto' && !isFinite(Number(v)))) return estilo ? `<c r="${ref}" s="${estilo}"/>` : '';
      if (tipo === 'numero') return `<c r="${ref}"><v>${Number(v)}</v></c>`;
      if (tipo === 'decimal') return `<c r="${ref}" s="6"><v>${Number(v)}</v></c>`;
      if (tipo === 'data') return `<c r="${ref}" s="2"><v>${serialExcel(Number(v))}</v></c>`;
      return `<c r="${ref}"${estilo ? ` s="${estilo}"` : ''} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
    };
    // Linhas acima da lista (o topo e a linha em branco): preenchimento branco só nas colunas da lista (estilo 4; título em 5).
    // As células vazias com estilo não cortam o texto da coluna A, que continua aparecendo por cima delas.
    const brancas = r => colunas.slice(1).map((c, i) => `<c r="${letraCol(i + 1)}${r}" s="4"/>`).join('');
    // Título (linha 1): faixa verde, com a assinatura em células mescladas no fim dela (texto em duas linhas não transborda sozinho). Quando
    // as colunas da lista não bastam, a faixa avança para o título e a assinatura não se sobreporem (e o texto claro não sumir no branco).
    // Larguras em caracteres: título = recuo do ícone + 1,15 por letra em negrito 13; assinatura em fonte 8 = 64.
    let assinatura = null;
    const faixa = () => {
      const w = colunas.length ? colunas.map(c => Number(c.largura) || 14) : [14];
      const soma = (a, b) => w.slice(a, b).reduce((s, x) => s + x, 0);
      let m;
      for (;;) {
        for (m = w.length - 1; m > 0 && soma(m) < 64; m--);
        if (m > 0 && soma(m) >= 64 && soma(0, m) >= 8 + String(topo[0]).length * 1.15) break;
        w.push(9.140625);
      }
      assinatura = { ini: letraCol(m) + '1', area: `${letraCol(m)}1:${letraCol(w.length - 1)}1` };
      return w.slice(1).map((_, i) => (i + 1 === m ? celula(ASSINATURA + '\n' + ENDERECO, 'texto', letraCol(m) + '1', 9) : `<c r="${letraCol(i + 1)}1" s="7"/>`)).join('');
    };
    const linhasTopo = topo.map((t, i) => i === 0 ? `<row r="1" ht="26" customHeight="1">${celula(t, 'texto', 'A1', 8)}${faixa()}</row>`
      : `<row r="${i + 1}">${celula(t, 'texto', 'A' + (i + 1), 4)}${brancas(i + 1)}</row>`).join('')
      + (lTopo ? `<row r="${lTopo}" ht="5" customHeight="1"><c r="A${lTopo}" s="4"/>${brancas(lTopo)}</row>` : '');
    const cabecalho = `<row r="${h}">${colunas.map((c, i) => celula(c.t, 'texto', letraCol(i) + h, 1)).join('')}</row>`;
    const corpo = linhas.map((l, j) => `<row r="${j + h + 1}">${colunas.map((c, i) => celula(l[i], c.tipo || 'texto', letraCol(i) + (j + h + 1))).join('')}</row>`).join('');
    const area = `A${h}:${ultima}${nLin}`;
    const nomeTabela = tabela ? (String(tabela.nome || 'Tabela1').replace(/[^A-Za-z0-9_]/g, '_').replace(/^([^A-Za-z_])/, '_$1') || 'Tabela1') : '';
    const cols = colunas.length ? `<cols>${colunas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${Number(c.largura) || 14}" customWidth="1"/>`).join('')}</cols>` : '';
    const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', nsR = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', nsP = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const dec = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    // Sem tabela, o filtro fica na aba (com o nome oculto que o Excel usa); com tabela, o filtro é da própria tabela.
    const filtro = colunas.length && !tabela ? `$A$${h}:$${ultima}$${nLin}` : '';
    const marca = topo.length > 0;
    const abaRef = "'" + xmlEsc(aba.replace(/'/g, "''")) + "'!";
    const nomes = (filtro ? `<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">${abaRef}${filtro}</definedName>` : '')
      + (marca ? `<definedName name="_xlnm.Print_Titles" localSheetId="0">${abaRef}$${h}:$${h}</definedName>` : '');
    const arquivos = [
      ['[Content_Types].xml', dec + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${marca ? '<Default Extension="png" ContentType="image/png"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${tabela ? '<Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>' : ''}</Types>`],
      ['_rels/.rels', dec + `<Relationships xmlns="${nsP}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', dec + `<workbook xmlns="${ns}" xmlns:r="${nsR}"><sheets><sheet name="${xmlEsc(aba)}" sheetId="1" r:id="rId1"/></sheets>${nomes ? `<definedNames>${nomes}</definedNames>` : ''}</workbook>`],
      ['xl/_rels/workbook.xml.rels', dec + `<Relationships xmlns="${nsP}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', dec + `<styleSheet xmlns="${ns}"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="0.0"/></numFmts><fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="13"/><name val="Calibri"/></font><font><b/><sz val="13"/><color rgb="FFEAF3F1"/><name val="Calibri"/></font><font><sz val="8"/><color rgb="FFA3C6C0"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F3533"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="10"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="3" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="3" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" indent="4"/></xf><xf numFmtId="0" fontId="4" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="3"><dxf><border><left style="thin"><color rgb="FFD2DAD7"/></left><right style="thin"><color rgb="FFD2DAD7"/></right><top style="thin"><color rgb="FFD2DAD7"/></top><bottom style="thin"><color rgb="FFD2DAD7"/></bottom><horizontal style="thin"><color rgb="FFD2DAD7"/></horizontal></border></dxf><dxf><font><b/><color rgb="FFFFFFFF"/></font><fill><patternFill patternType="solid"><bgColor rgb="FF0F3533"/></patternFill></fill></dxf><dxf><fill><patternFill patternType="solid"><bgColor rgb="FFF1F4F3"/></patternFill></fill></dxf></dxfs><tableStyles count="1"><tableStyle name="PainelVerde" pivot="0" count="3"><tableStyleElement type="wholeTable" dxfId="0"/><tableStyleElement type="headerRow" dxfId="1"/><tableStyleElement type="firstRowStripe" dxfId="2"/></tableStyle></tableStyles></styleSheet>`],
      ['xl/worksheets/sheet1.xml', dec + `<worksheet xmlns="${ns}" xmlns:r="${nsR}">${marca ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : ''}<dimension ref="A1:${ultima}${nLin}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="${h}" topLeftCell="A${h + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${h + 1}" sqref="A${h + 1}"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${linhasTopo}${cabecalho}${corpo}</sheetData>${filtro ? `<autoFilter ref="${area}"/>` : ''}${marca ? `<mergeCells count="1"><mergeCell ref="${assinatura.area}"/></mergeCells><hyperlinks><hyperlink ref="${assinatura.ini}" r:id="rId3"/></hyperlinks><printOptions horizontalCentered="1"/><pageMargins left="0.3937" right="0.3937" top="0.7874" bottom="0.7874" header="0.315" footer="0.315"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>${xmlEsc('&C&8' + ASSINATURA + ' · ' + ENDERECO)}</oddFooter></headerFooter><drawing r:id="rId2"/>` : ''}${tabela ? '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>' : ''}</worksheet>`],
    ];
    if (tabela || marca) {
      arquivos.push(['xl/worksheets/_rels/sheet1.xml.rels', dec + `<Relationships xmlns="${nsP}">${tabela ? '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table1.xml"/>' : ''}${marca ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>' : ''}${marca ? `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${ENDERECO}" TargetMode="External"/>` : ''}</Relationships>`]);
    }
    if (marca) {
      // ícone de 26 px preso no canto da célula A1 (medidas em EMU: 9525 por pixel)
      arquivos.push(['xl/drawings/drawing1.xml', dec + `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${nsR}"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>57150</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>41275</xdr:rowOff></xdr:from><xdr:ext cx="247650" cy="247650"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="Ícone do painel" descr="Ícone do Painel de Gestão de Processos"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="247650" cy="247650"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`]);
      arquivos.push(['xl/drawings/_rels/drawing1.xml.rels', dec + `<Relationships xmlns="${nsP}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>`]);
      arquivos.push(['xl/media/image1.png', bytesDe(ICONE_PNG)]);
    }
    if (tabela) {
      arquivos.push(['xl/tables/table1.xml', dec + `<table xmlns="${ns}" id="1" name="${nomeTabela}" displayName="${nomeTabela}" ref="${area}" headerRowCount="1"><autoFilter ref="${area}"/><tableColumns count="${colunas.length}">${colunas.map((c, i) => `<tableColumn id="${i + 1}" name="${xmlEsc(c.t)}"/>`).join('')}</tableColumns><tableStyleInfo name="${xmlEsc(tabela.estilo || 'PainelVerde')}" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>`]);
    }
    return zipSemCompressao(arquivos);
  }

  root.Metas = { VARA, INSTANCIAS, METAS, lerXlsx, gerarXlsx, lerResumo, lerPendentes, conferir, situacao, pct, serialParaData, LIMITE_ATENCAO, indexarListas, indexarOutros, cruzarPendentes, formatarClasse, estimativaMeta3, contagensValidas };
})(typeof window !== 'undefined' ? window : globalThis);
