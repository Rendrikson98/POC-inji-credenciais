// Verificador externo e independente de credenciais do Inji Certify (ldp_vc VCDM 2.0, DataIntegrityProof eddsa-rdfc-2022,
// revogação por BitstringStatusList assinada com Ed25519Signature2020).
// Adaptado de poc-sunbird-rc/avaliacao/conformidade/verificador-externo/verificar.mjs (mesmas bibliotecas e o mesmo patch do n3).
// Sem rede: contextos JSON-LD e DID documents vêm de snapshots locais (ver snapshot.mjs).
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { base58, base64urlnopad } from '@scure/base';
import { JsonLdParser } from 'jsonld-streaming-parser';
import { RDFC10 } from 'rdfjs-c14n';
import N3 from 'n3';
import { DIR_CONTEXTOS, DIR_DIDS, nomeArquivo } from './snapshot.mjs';

const enc = new TextEncoder();
const concat = (a, b) => Uint8Array.from([...a, ...b]);

// ---------- snapshots locais ----------
const lerSnapshot = (dir, chave, o) => {
  const f = join(dir, nomeArquivo(chave));
  if (!existsSync(f)) throw new Error(`snapshot ausente (${o}): ${chave}`);
  return JSON.parse(readFileSync(f, 'utf8'));
};
/** Contextos buscados durante a canonicalização (o teste confere que todos vieram do disco). */
export const contextosLidos = [];
const carregadorLocal = { load: async (url) => { contextosLidos.push(url); return lerSnapshot(DIR_CONTEXTOS, url, 'contexto'); } };
export const carregarDid = (did, dir = DIR_DIDS) => lerSnapshot(dir, did, 'DID');

// ---------- JSON-LD -> RDF -> RDFC-1.0 ----------
export async function canonicalizar(doc) {
  const quads = await new Promise((ok, falha) => {
    const q = [];
    const p = new JsonLdParser({ documentLoader: carregadorLocal });
    p.on('data', (x) => q.push(x)).on('error', falha).on('end', () => ok(q));
    p.write(JSON.stringify(doc));
    p.end();
  });
  // Documento que expande para 0 quads assina "vazio": qualquer adulteração passaria. Recusar.
  if (!quads.length) throw new Error('documento expande para zero quads (termos descartados)');
  return new RDFC10().canonicalize(quads);
}

const ESC = { '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r' };
const escLit = (v) => v.replace(/[\\"\n\r]/g, (c) => ESC[c]);
const XSD_STRING = 'http://www.w3.org/2001/XMLSchema#string';
const termo = (t) => t.termType === 'NamedNode' ? `<${t.value}>` : t.termType === 'BlankNode' ? `_:${t.value}`
  : `"${escLit(t.value)}"` + (t.language ? `@${t.language}` : t.datatype.value === XSD_STRING ? '' : `^^<${t.datatype.value}>`);
// shortcut: monkey-patch global do n3 (usado pelo rdfjs-c14n), que abrevia literais tipados e quebra o N-Quads canônico
// (A29 da POC Sunbird); remover se o rdfjs-c14n passar a emitir N-Quads estrito.
N3.Writer.prototype.quadToString = (s, p, o, g) => nquad({ subject: s, predicate: p, object: o, graph: g ?? { termType: 'DefaultGraph' } });
const nquad = (q) => `${termo(q.subject)} ${termo(q.predicate)} ${termo(q.object)}` + (q.graph.termType === 'DefaultGraph' ? '' : ` ${termo(q.graph)}`) + ' .\n';

// ---------- chaves ----------
// publicKeyMultibase: 'z' + base58btc; com ou sem prefixo multicodec ed25519-pub (0xed 0x01).
export function chavePublicaEd25519(vm) {
  if (!vm.publicKeyMultibase?.startsWith('z')) throw new Error('verificationMethod sem publicKeyMultibase base58btc');
  let b = base58.decode(vm.publicKeyMultibase.slice(1));
  if (b.length === 34 && b[0] === 0xed && b[1] === 0x01) b = b.slice(2);
  if (b.length !== 32) throw new Error(`chave ed25519 com ${b.length} bytes`);
  return b;
}
const achaVm = (did, id, dir) => carregarDid(did, dir).verificationMethod?.find((v) => v.id === id);

// ---------- provas Ed25519 sobre RDFC ----------
// Data Integrity (eddsa-rdfc-2022) e Ed25519Signature2020: hashData = sha256(c14n(proofConfig)) || sha256(c14n(doc)),
// com proofConfig = proof sem proofValue e com o @context do documento.
const SUITES = { DataIntegrityProof: 'eddsa-rdfc-2022', Ed25519Signature2020: null };
const CTX_ED25519_2020 = 'https://w3id.org/security/suites/ed25519-2020/v1';

/** Devolve { ok, ressalva }. A ressalva diz quando a prova só confere com um contexto que o documento não declara. */

export async function verificarProvaDetalhada(cred, dirDids) {
  const { proof: provas, ...doc } = cred;
  const proof = [].concat(provas ?? []).find((x) => x && x.type in SUITES);
  if (!proof) throw new Error(`proof ausente ou tipo não suportado: ${[].concat(provas ?? []).map((x) => x?.type)}`);
  if (proof.type === 'DataIntegrityProof' && proof.cryptosuite !== SUITES.DataIntegrityProof) throw new Error(`cryptosuite não suportada: ${proof.cryptosuite}`);
  const { proofValue, ...config } = proof;
  if (!proofValue?.startsWith('z')) throw new Error('proofValue não é multibase base58btc');
  const sig = base58.decode(proofValue.slice(1));
  const did = proof.verificationMethod.split('#')[0];
  if (did !== (typeof cred.issuer === 'string' ? cred.issuer : cred.issuer?.id)) throw new Error('verificationMethod não é do emissor');
  const vm = achaVm(did, proof.verificationMethod, dirDids);
  if (!vm) throw new Error(`verificationMethod não encontrado no DID snapshot: ${proof.verificationMethod}`);
  const hashDoc = sha256(enc.encode(await canonicalizar(doc)));
  const confere = async (ctx) => ed25519.verify(sig, concat(sha256(enc.encode(await canonicalizar({ ...config, '@context': ctx }))), hashDoc), chavePublicaEd25519(vm));
  const ctxDoc = [].concat(doc['@context']);
  // Sem o contexto da suíte, a configuração da prova pode expandir para zero quads (canonicalizar recusa): conta como não confere.
  if (await confere(ctxDoc).catch(() => false)) return { ok: true, ressalva: null };
  // O Certify assina a status list (Ed25519Signature2020) com o contexto da suíte na configuração da prova, mas publica
  // a lista só com credentials/v2 (B07). Aceita-se, com ressalva, só esse caso e só com esse contexto acrescentado.
  if (proof.type === 'Ed25519Signature2020' && !ctxDoc.includes(CTX_ED25519_2020) && await confere([...ctxDoc, CTX_ED25519_2020]))
    return { ok: true, ressalva: 'prova Ed25519Signature2020 só confere com o contexto da suíte, que o documento não declara' };
  return { ok: false, ressalva: null };
}
export const verificarProva = async (cred, dirDids) => (await verificarProvaDetalhada(cred, dirDids)).ok;

// ---------- revogação (W3C Bitstring Status List) ----------
// encodedList: multibase base64url ('u') de GZIP; bit 0 é o bit mais à esquerda do primeiro byte.
export function bitDaLista(encodedList, indice) {
  if (!encodedList?.startsWith('u')) throw new Error('encodedList não é multibase base64url');
  const bytes = gunzipSync(Buffer.from(base64urlnopad.decode(encodedList.slice(1).replace(/=+$/, ''))));
  if (indice < 0 || indice >> 3 >= bytes.length) throw new Error('índice fora da lista');
  return (bytes[indice >> 3] & (0x80 >> (indice & 7))) !== 0;
}

/** listas: { [statusListCredential]: credencialDaLista }; sem lista disponível => indisponivel. */
export function verificarRevogacao(credencial, listas = {}) {
  const st = [].concat(credencial.credentialStatus ?? []).find((s) => s.statusPurpose === 'revocation');
  if (!st) return 'sem_status';
  const lista = listas[st.statusListCredential]?.credentialSubject?.encodedList;
  const idx = Number(st.statusListIndex);
  if (!lista || !Number.isInteger(idx)) return 'indisponivel';
  try { return bitDaLista(lista, idx) ? 'revogada' : 'nao_revogada'; } catch { return 'indisponivel'; }
}

// A lista é uma VC do emissor: o bit só vale se a assinatura dela conferir. Devolve { ok, ressalva }.
async function listaValida(cred, listas, dirDids) {
  const st = [].concat(cred.credentialStatus ?? []).find((s) => s.statusPurpose === 'revocation');
  const lista = st && listas[st.statusListCredential];
  if (!lista) return { ok: true, ressalva: null }; // sem lista, verificarRevogacao responde indisponivel
  try { return await verificarProvaDetalhada(lista, dirDids); } catch { return { ok: false, ressalva: null }; }
}

// ---------- API pública ----------
/** Devolve { id, assinatura: valida|invalida|indisponivel, motivo, revogacao, ressalvaLista }. DID ausente no snapshot = indisponivel. */
export async function verificar(cred, listas = {}, dirDids = DIR_DIDS) {
  const r = { id: cred?.id ?? null, assinatura: 'invalida', motivo: '', revogacao: 'indisponivel', ressalvaLista: null };
  try {
    const ok = await verificarProva(cred, dirDids);
    r.assinatura = ok ? 'valida' : 'invalida';
    r.motivo = ok ? 'ok' : 'assinatura Ed25519 não confere';
    const l = await listaValida(cred, listas, dirDids);
    r.revogacao = l.ok ? verificarRevogacao(cred, listas) : 'lista_invalida';
    r.ressalvaLista = l.ressalva;
  } catch (e) {
    r.motivo = e.message;
    if (/snapshot ausente \(DID\)/.test(e.message)) r.assinatura = 'indisponivel';
  }
  return r;
}

// CLI: node verificar.mjs <credencial.json> ...  (listas e DIDs dos snapshots locais)
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { carregarListas } = await import('./snapshot.mjs');
  for (const f of process.argv.slice(2)) console.log(JSON.stringify(await verificar(JSON.parse(readFileSync(f, 'utf8')), carregarListas())));
}
