// Repete as adulterações do achado 1 numa ldp_vc com @context próprio (AlunoCtxPOC) e, para comparar, na AlunoLdpPOC (só VCDM 2.0).
// Pré-requisito: SEM_REVOGAR=1 node ../teste-revogacao/teste.mjs
import fs from 'node:fs';

const VERIFY = process.env.VERIFY_URL || 'http://localhost:8092/v1/verify';
const r = JSON.parse(fs.readFileSync(new URL('../teste-revogacao/resultado.json', import.meta.url)));
const out = {};

async function ok(vc, api) {
  if (api === 'v1') {
    const res = await fetch(VERIFY + '/vc-verification', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(JSON.stringify(vc)) });
    return (await res.json()).verificationStatus;
  }
  const res = await fetch(VERIFY + '/v2/vc-verification', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ verifiableCredential: JSON.stringify(vc) }) });
  const j = await res.json().catch(() => null);
  return res.status !== 200 ? `http ${res.status}` : (j.allChecksSuccessful ? 'VÁLIDA' : 'INVÁLIDA (' + (j.schemaAndSignatureCheck?.error?.errorCode ?? 'status/expiração') + ')');
}

for (const id of ['AlunoCtxPOC', 'AlunoLdpPOC']) {
  const e = r[id].emissao.credencial;
  const vc = e.credentials?.[0]?.credential ?? e.credential;
  const casos = {
    'original': vc,
    'nome trocado': { ...vc, credentialSubject: { ...vc.credentialSubject, nomeCompleto: 'Outra Pessoa' } },
    'situação trocada': { ...vc, credentialSubject: { ...vc.credentialSubject, situacaoMatricula: 'CONCLUIDA' } },
    'curso trocado': { ...vc, credentialSubject: { ...vc.credentialSubject, curso: 'Medicina' } },
    'tipo trocado': { ...vc, type: ['VerifiableCredential', 'OutroTipo'] },
    'campo extra': { ...vc, credentialSubject: { ...vc.credentialSubject, bolsista: 'SIM' } },
  };
  console.log(`\n=== ${id} (@context: ${vc['@context'].join(', ')}) ===`);
  out[id] = {};
  for (const [nome, c] of Object.entries(casos)) {
    out[id][nome] = { v2: await ok(c, 'v2'), v1: await ok(c, 'v1') };
    console.log(nome.padEnd(18), 'v2:', out[id][nome].v2.padEnd(45), 'v1:', out[id][nome].v1);
  }
}
fs.writeFileSync(new URL('./resultado-contexto.json', import.meta.url), JSON.stringify(out, null, 2));
