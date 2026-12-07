// Consolida saídas do cloc/lizard/git em CSVs. Chamado por medir.sh.
// Adaptado de poc-sunbird-rc/avaliacao/repositorio/consolidar.mjs: conjunto INJI no lugar de SUNBIRD,
// Java/TSX/CSS/SQL nos tipos e o modo "infra" (configuração do Inji) no lugar do diff do backend.
// Uso: node consolidar.mjs sloc <cloc-poc.csv> <cloc-inji.csv>
//      node consolidar.mjs complexidade <lizard-poc.csv> <lizard-inji.csv>
//      node consolidar.mjs infra <raiz-do-repo> | historico
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const R = 'resultados/';
const norm = (p) => p.replaceAll('\\', '/').replace(/^\.\//, '');
const q = (s) => (/[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);
const gravar = (nome, linhas) => writeFileSync(R + nome, linhas.join('\n') + '\n');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).trim();
function csv(linha) {
  const o = []; let c = '', asp = false;
  for (let i = 0; i < linha.length; i++) {
    const ch = linha[i];
    if (asp) { if (ch === '"') { if (linha[i + 1] === '"') { c += '"'; i++; } else asp = false; } else c += ch; }
    else if (ch === '"') asp = true; else if (ch === ',') { o.push(c); c = ''; } else c += ch;
  }
  return [...o, c];
}
const ler = (f) => readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean).map(csv);
// Serviço do Inji = módulo Maven (certify-core, verify-service...), primeiro segmento do caminho relativo.
const servicoInji = (arq) => arq.split('/')[1];

const [modo, a, b] = process.argv.slice(2);

if (modo === 'sloc') {
  const tipoDe = (arq, ling) => {
    if (/\.(js|mjs|ts|tsx|java)$/.test(arq)) return 'imperativo';
    if (/\.(json|ya?ml|html|css|sql|properties)$/.test(arq)) return 'declarativo';
    throw new Error(`tipo indefinido para ${arq} (${ling})`);
  };
  const mapa = new Map(ler('componentes.csv').slice(1).map(([f, k]) => [f, k]));
  const itens = [], clocTot = {};
  for (const [conjunto, f] of [['POC', a], ['INJI', b]]) {
    clocTot[conjunto] = { n: 0, code: 0, comment: 0, blank: 0 };
    for (const [ling, arq0, br, cm, cd] of ler(f).slice(1)) {
      if (ling === 'SUM') { Object.assign(clocTot[conjunto], { code: +cd, comment: +cm, blank: +br }); continue; }
      const arq = norm(arq0);
      const comp = conjunto === 'POC' ? mapa.get(arq) : servicoInji(arq);
      itens.push({ conjunto, comp, arq, ling, cd: +cd, cm: +cm, br: +br, tipo: tipoDe(arq, ling) });
      clocTot[conjunto].n++;
    }
  }
  // falha se algum arquivo contado do POC não estiver mapeado (nunca descartar em silêncio)
  const semMapa = itens.filter((i) => !i.comp).map((i) => i.arq);
  if (semMapa.length) { console.error('FALHA: arquivos sem componente em componentes.csv:\n  ' + semMapa.join('\n  ')); process.exit(1); }
  const vistos = new Set(itens.map((i) => i.arq));
  const sobra = [...mapa.keys()].filter((k) => !vistos.has(k));
  if (sobra.length) { console.error('FALHA: entradas de componentes.csv que não foram medidas:\n  ' + sobra.join('\n  ')); process.exit(1); }

  gravar('sloc-por-arquivo.csv', ['conjunto,componente,arquivo,linguagem,codigo,comentarios,brancos,tipo',
    ...itens.map((i) => [i.conjunto, i.comp, q(i.arq), i.ling, i.cd, i.cm, i.br, i.tipo].join(','))]);

  const porComp = ['conjunto,componente,sloc_declarativo,sloc_imperativo,sloc_total,pct_declarativo,pct_imperativo'];
  let ok = true;
  for (const conj of ['POC', 'INJI']) {
    const g = new Map();
    for (const i of itens.filter((x) => x.conjunto === conj)) {
      const r = g.get(i.comp) ?? g.set(i.comp, { d: 0, i: 0, code: 0, cm: 0, br: 0 }).get(i.comp);
      r[i.tipo === 'declarativo' ? 'd' : 'i'] += i.cd; r.code += i.cd; r.cm += i.cm; r.br += i.br;
    }
    const tot = { d: 0, i: 0, code: 0, cm: 0, br: 0 };
    const lin = (nome, r) => { const t = r.d + r.i; return [conj, nome, r.d, r.i, t, (100 * r.d / t).toFixed(1), (100 * r.i / t).toFixed(1)].join(','); };
    for (const k of [...g.keys()].sort()) { porComp.push(lin(k, g.get(k))); for (const x in tot) tot[x] += g.get(k)[x]; }
    porComp.push(lin('TOTAL', tot));
    const t = clocTot[conj];
    const igual = tot.code === t.code && tot.cm === t.comment && tot.br === t.blank;
    ok &&= igual;
    console.log(`autoverificacao ${conj}: componentes=${tot.code}/${tot.cm}/${tot.br} cloc=${t.code}/${t.comment}/${t.blank} (codigo/comentarios/brancos, ${t.n} arquivos) -> ${igual ? 'OK' : 'FALHA'}`);
  }
  gravar('sloc-por-componente.csv', porComp);
  if (!ok) process.exit(1);
} else if (modo === 'complexidade') {
  const por = new Map(ler(R + 'sloc-por-arquivo.csv').slice(1).map(([cj, cp, ar]) => [cj + '|' + ar, cp]));
  const out = ['conjunto,componente,arquivo,funcao,ccn,nloc'];
  for (const [conj, f] of [['POC', a], ['INJI', b]]) {
    for (const l of ler(f)) { // lizard: nloc,ccn,token,param,length,location,file,function,long_name,start,end
      const arq = norm(l[6]), comp = por.get(conj + '|' + arq);
      if (!comp) throw new Error('arquivo do lizard fora da medição: ' + arq);
      out.push([conj, comp, q(arq), q(l[7]), l[1], l[0]].join(','));
    }
  }
  gravar('complexidade-funcoes.csv', out);
} else if (modo === 'infra') {
  // Configuração do Inji usada pela POC: cópia de um original do Inji (diff contra ele) ou arquivo novo da POC.
  const raiz = a, out = ['arquivo,origem,situacao,adicionadas,removidas,linhas,motivo'];
  const listados = new Set();
  for (const [arq, origem, motivo] of ler('infra-origem.csv').slice(1)) {
    listados.add(arq);
    const linhas = readFileSync(`${raiz}/${arq}`, 'utf8').split(/\r?\n/).filter((l) => l.trim()).length;
    let sit = 'novo', ad = linhas, rm = 0;
    if (origem) {
      let ns = '';
      try { ns = git('-C', raiz, 'diff', '--no-index', '--numstat', '--ignore-cr-at-eol', origem, arq); }
      catch (e) { ns = String(e.stdout ?? '').trim(); } // diff --no-index sai com 1 quando há diferença
      [ad, rm] = ns ? ns.split('\t').map(Number) : [0, 0];
      sit = ns ? 'modificado' : 'identico';
    }
    out.push([q(arq), q(origem), sit, ad, rm, linhas, q(motivo)].join(','));
  }
  // falha se um arquivo de poc/infra não estiver classificado
  const faltam = git('-C', raiz, 'ls-files', 'poc/infra').split('\n').filter((f) => !f.endsWith('.gitkeep') && !listados.has(f));
  if (faltam.length) { console.error('FALHA: arquivos de poc/infra sem origem em infra-origem.csv:\n  ' + faltam.join('\n  ')); process.exit(1); }
  gravar('inji-configuracao.csv', out);
  const codigoInji = git('-C', `${raiz}/inji-certify`, 'status', '--porcelain', '--', '*.java').split('\n').filter(Boolean).length
    + git('-C', `${raiz}/inji-verify`, 'status', '--porcelain', '--', '*.java').split('\n').filter(Boolean).length;
  writeFileSync(R + 'inji-versoes.txt', [
    `inji_certify=${git('-C', `${raiz}/inji-certify`, 'describe', '--tags')} ${git('-C', `${raiz}/inji-certify`, 'rev-parse', 'HEAD')}`,
    `inji_verify=${git('-C', `${raiz}/inji-verify`, 'describe', '--tags')} ${git('-C', `${raiz}/inji-verify`, 'rev-parse', 'HEAD')}`,
    `arquivos_java_do_inji_alterados=${codigoInji}`, ''].join('\n'));
  console.log(readFileSync(R + 'inji-versoes.txt', 'utf8') + out.join('\n'));
} else if (modo === 'historico') {
  const l = git('log', '--format=%aI|%ae').split('\n').map((x) => x.split('|'));
  const datas = l.map((x) => x[0].slice(0, 10)).sort(); // data de autoria no fuso do próprio commit
  const dia = (d) => Date.parse(d + 'T00:00:00Z') / 864e5;
  const iso = l.map((x) => x[0]).sort((x, y) => Date.parse(x) - Date.parse(y));
  gravar('historico.csv', ['metrica,valor',
    `primeiro_commit,${iso[0]}`, `ultimo_commit,${iso.at(-1)}`,
    `dias_corridos,${dia(datas.at(-1)) - dia(datas[0])}`, `dias_ativos,${new Set(datas).size}`,
    `commits,${l.length}`, `autores_distintos,${new Set(l.map((x) => x[1])).size}`]);
  console.log(readFileSync(R + 'historico.csv', 'utf8'));
}
