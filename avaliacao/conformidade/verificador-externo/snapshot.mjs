// Salva os snapshots usados pelo verificador externo, que não acessa a rede:
// - contextos JSON-LD: cópias locais (W3C e POC do gateway, suítes do classpath do Certify ou da web uma única vez);
// - DID document do emissor e status lists: buscados pelo gateway da POC (emissor.poc.test).
// Uso: node snapshot.mjs [--dir <pasta>] <credencial.json> ...   (--dir: pasta de destino de DIDs e listas; padrão o snapshot oficial)
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
export const DIR_CONTEXTOS = join(AQUI, 'contextos');
export const DIR_DIDS = join(AQUI, 'dids');
export const DIR_LISTAS = join(AQUI, 'listas');
export const nomeArquivo = (chave) => encodeURIComponent(chave) + '.json';

/** Status lists salvas: { [url]: credencialDaLista }. */
export function carregarListas(dir = DIR_LISTAS) {
  if (!existsSync(dir)) return {};
  return Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.json'))
    .map((f) => [decodeURIComponent(f.slice(0, -5)), JSON.parse(readFileSync(join(dir, f), 'utf8'))]));
}

// Contextos com cópia local no repositório (os mesmos que o gateway e o Certify servem).
const POC = fileURLToPath(new URL('../../../poc/infra/gateway/', import.meta.url));
const LOCAIS = {
  'https://www.w3.org/ns/credentials/v2': join(POC, 'w3/credentials-v2.json'),
  'https://emissor.poc.test/contexts/credencial-escolar.json': join(POC, 'contexts/credencial-escolar.json'),
  'https://emissor.poc.test/contexts/credencial-escolar-v2.json': join(POC, 'contexts/credencial-escolar-v2.json'),
  'https://emissor.poc.test/contexts/certificado-conclusao.json': join(POC, 'contexts/certificado-conclusao.json'),
};

const urlsDeContexto = (ctx, acc = new Set()) => {
  if (typeof ctx === 'string') acc.add(ctx);
  else if (Array.isArray(ctx)) ctx.forEach((c) => urlsDeContexto(c, acc));
  return acc; // objetos inline não precisam de cópia
};

async function salvarContexto(url) {
  const destino = join(DIR_CONTEXTOS, nomeArquivo(url));
  if (existsSync(destino)) return;
  let doc;
  if (LOCAIS[url]) doc = JSON.parse(readFileSync(LOCAIS[url], 'utf8'));
  else {
    const r = await fetch(url, { headers: { accept: 'application/ld+json, application/json' } });
    if (!r.ok) throw new Error(`${url} -> HTTP ${r.status}`);
    doc = await r.json();
  }
  writeFileSync(destino, JSON.stringify(doc, null, 2));
  console.log('contexto salvo:', url);
}

export async function salvar(creds, dir = AQUI) {
  const { gateway } = await import('../lib/rede.mjs');
  const dids = join(dir, 'dids'), listas = join(dir, 'listas');
  for (const d of [DIR_CONTEXTOS, dids, listas]) mkdirSync(d, { recursive: true });
  const docs = [...creds];
  for (const c of creds) {
    for (const st of [].concat(c.credentialStatus ?? [])) {
      const r = await gateway(st.statusListCredential);
      if (r.status !== 200) throw new Error(`status list ${st.statusListCredential} -> ${r.status || r.erro}`);
      writeFileSync(join(listas, nomeArquivo(st.statusListCredential)), JSON.stringify(r.corpo, null, 2));
      docs.push(r.corpo);
    }
  }
  for (const d of docs) {
    for (const u of urlsDeContexto(d['@context'])) await salvarContexto(u);
    for (const p of [].concat(d.proof ?? [])) for (const u of urlsDeContexto(p['@context'])) await salvarContexto(u);
  }
  for (const did of new Set(docs.map((d) => (typeof d.issuer === 'string' ? d.issuer : d.issuer?.id)).filter(Boolean))) {
    if (!did.startsWith('did:web:')) throw new Error('só did:web é resolvido: ' + did);
    const host = decodeURIComponent(did.slice(8).split(':')[0]);
    const r = await gateway(`https://${host}/.well-known/did.json`);
    if (r.status !== 200) throw new Error(`DID ${did} -> ${r.status || r.erro}`);
    writeFileSync(join(dids, nomeArquivo(did)), JSON.stringify(r.corpo, null, 2));
    for (const u of urlsDeContexto(r.corpo['@context'])) await salvarContexto(u);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), i = a.indexOf('--dir');
  const dir = i < 0 ? AQUI : a.splice(i, 2)[1];
  await salvar(a.map((f) => JSON.parse(readFileSync(f, 'utf8'))), dir);
}
