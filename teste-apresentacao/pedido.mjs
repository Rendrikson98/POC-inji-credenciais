// Papel do verificador: cria um pedido OID4VP 1.0 (DCQL) no Inji Verify e imprime o link para a Inji Web.
// Uso: node pedido.mjs            -> cria pedido, imprime URL e aguarda o resultado
//      node pedido.mjs <requestId> <transactionId> -> só busca o resultado
import fs from 'node:fs';

const VERIFY = process.env.VERIFY_URL || 'http://localhost:8092/v1/verify';
const WALLET = process.env.WALLET_URL || 'http://localhost:3004';
// OID4VP 1.0: type_values são IRIs expandidos pelo @context (não o nome curto do tipo)
const TIPO = process.env.TIPO || 'https://emissor.poc.test/contexts/aluno#CredencialAcademicaCtxPOC';

async function resultado(transactionId) {
  const r = await fetch(`${VERIFY}/vp-result/${transactionId}`);
  return { http: r.status, corpo: await r.json().catch(() => null) };
}

let [requestId, transactionId] = process.argv.slice(2);
if (!requestId) {
  // FORMATO=sdjwt pede a SD-JWT; padrão é a ldp_vc com contexto próprio
  const consulta = process.env.FORMATO === 'sdjwt'
    ? { id: 'credencial_academica', format: 'dc+sd-jwt', meta: { vct_values: ['CredencialAcademicaPOC'] },
        claims: [{ path: ['nomeCompleto'] }, { path: ['situacaoMatricula'] }] }   // curso fica de fora: divulgação seletiva
    : { id: 'credencial_academica', format: 'ldp_vc',
        meta: { type_values: [['https://www.w3.org/2018/credentials#VerifiableCredential', TIPO]] },
        // CAMPOS=sem: sem lista de campos. Inji Verify lê path a partir do credentialSubject e a carteira a partir da raiz;
        // nenhum path agrada os dois (ver README).
        ...(process.env.CAMPOS === 'sem' ? {} : { claims: [{ path: ['credentialSubject', 'nomeCompleto'] }, { path: ['credentialSubject', 'situacaoMatricula'] }] }) };
  const dcql = { credentials: [consulta] };
  const res = await fetch(`${VERIFY}/v2/vp-request`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ clientId: 'poc-verificador', dcqlQuery: dcql }),
  });
  const pedido = await res.json();
  console.log('pedido', res.status, JSON.stringify(pedido).slice(0, 600));
  if (res.status >= 300) process.exit(1);
  ({ requestId, transactionId } = pedido);
  const a = pedido.authorizationDetails;
  // mesmo formato "embedded" que o SDK do Inji Verify monta para client_id pré-registrado
  const p = new URLSearchParams({
    client_id: a.clientId, state: requestId, response_type: a.responseType, response_mode: a.responseMode || 'direct_post',
    nonce: a.nonce, response_uri: a.responseUri, dcql_query: JSON.stringify(a.dcqlQuery),
  });
  fs.writeFileSync(new URL('./pedido.json', import.meta.url), JSON.stringify(pedido, null, 2));
  console.log('\nAbrir na Inji Web:\n' + `${WALLET}/authorize?${p}\n`);
}

console.log('aguardando apresentação', requestId, transactionId);
for (;;) {
  const st = await fetch(`${VERIFY}/vp-request/${requestId}/status`).then((r) => r.json()).catch(() => ({}));
  if (st.status === 'VP_SUBMITTED' || st.status === 'EXPIRED') { console.log('status', st.status); break; }
  if (typeof st.status !== 'string') { console.log('status inesperado', st); process.exit(1); }
}
const r = await resultado(transactionId);
fs.writeFileSync(new URL(`./resultado-${process.env.FORMATO || 'ldp'}.json`, import.meta.url), JSON.stringify(r, null, 2));
console.log(JSON.stringify(r, null, 2).slice(0, 3000));
