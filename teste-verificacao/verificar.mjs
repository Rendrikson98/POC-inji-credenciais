// Verifica no Inji Verify (verify-service, POST /v2/vc-verification) as credenciais emitidas pelo teste-revogacao:
// válida, adulterada e, para ldp_vc, revogada. Pré-requisito: SEM_REVOGAR=1 node ../teste-revogacao/teste.mjs
import fs from 'node:fs';

const VERIFY = process.env.VERIFY_URL || 'http://localhost:8092/v1/verify';
const CERTIFY = process.env.CERTIFY_URL || 'http://localhost:8090/v1/certify';
const r = JSON.parse(fs.readFileSync(new URL('../teste-revogacao/resultado.json', import.meta.url)));
const cred = (id) => { const e = r[id].emissao.credencial; return e.credentials?.[0]?.credential ?? e.credential; };
const out = {};

async function verificar(nome, vc) {
  const body = { verifiableCredential: typeof vc === 'string' ? vc : JSON.stringify(vc), includeClaims: true };
  const res = await fetch(VERIFY + '/v2/vc-verification', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  out[nome] = { http: res.status, resultado: json };
  const s = json?.schemaAndSignatureCheck, st = json?.statusChecks ?? json?.statusCheck;
  console.log(`${nome.padEnd(28)} http=${res.status} todos_ok=${json?.allChecksSuccessful} assinatura=${JSON.stringify(s?.valid ?? s)} expiracao=${JSON.stringify(json?.expiryCheck?.valid ?? json?.expiryCheck)} status=${JSON.stringify(st)}`);
}

const ldp = cred('AlunoLdpPOC');
const sd = cred('AlunoSdJwtPOC');

await verificar('ldp_vc válida', ldp);
await verificar('ldp_vc adulterada', { ...ldp, credentialSubject: { ...ldp.credentialSubject, situacaoMatricula: 'CONCLUIDA' } });
await verificar('sd-jwt válida', sd);
// adultera uma revelação: troca o valor de situacaoMatricula mantendo o mesmo salt
const partes = sd.split('~');
const adult = partes.map((d, i) => {
  if (i === 0 || !d) return d;
  const arr = JSON.parse(Buffer.from(d, 'base64url'));
  if (arr[1] === 'situacaoMatricula') arr[2] = 'CONCLUIDA';
  return Buffer.from(JSON.stringify(arr)).toString('base64url');
}).join('~');
await verificar('sd-jwt revelação adulterada', adult);
await verificar('sd-jwt sem revelações', partes[0] + '~');

// revoga a ldp_vc e verifica de novo
const cs = ldp.credentialStatus;
const rev = await fetch(CERTIFY + '/credentials/status', { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ credentialStatus: { statusPurpose: cs.statusPurpose, statusListIndex: Number(cs.statusListIndex), statusListCredential: cs.statusListCredential.split('/').pop() }, status: true }) });
console.log('revogação no Certify: http', rev.status, '- aguardando o job da status list (até 1 min)...');
const listaUrl = cs.statusListCredential.replace('http://certify-nginx:80', 'http://localhost:8091');
const zlib = await import('node:zlib');
for (let i = 0; i < 18; i++) {
  await new Promise(ok => setTimeout(ok, 10000));
  const l = await (await fetch(listaUrl)).json();
  const bytes = zlib.gunzipSync(Buffer.from(l.credentialSubject.encodedList.replace(/^u/, ''), 'base64url'));
  const idx = Number(cs.statusListIndex);
  if ((bytes[Math.floor(idx / 8)] >> (7 - (idx % 8))) & 1) break;
}
await verificar('ldp_vc revogada', ldp);

fs.writeFileSync(new URL('./resultado.json', import.meta.url), JSON.stringify(out, null, 2));
console.log('\nresultado completo em teste-verificacao/resultado.json');
