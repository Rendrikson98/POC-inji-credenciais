// Teste: emissão OID4VCI (pre-authorized code) e revogação no Inji Certify, em ldp_vc (VCDM 2.0) e dc+sd-jwt.
// Uso: node teste.mjs   (Certify em http://localhost:8090, stack docker-compose-injistack)
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import fs from 'node:fs';

const API = process.env.CERTIFY_URL || 'http://localhost:8090/v1/certify';
const b64u = (b) => Buffer.from(b).toString('base64url');
const log = (...a) => console.log(...a);
const out = {};

async function http(method, path, body, headers = {}) {
  // o Certify anuncia o host interno do Docker (certify-nginx); fora do Docker usamos a porta publicada
  const url = path.startsWith('http') ? path.replace('http://certify-nginx:80', 'http://localhost:8091') : API + path;
  const r = await fetch(url, {
    method, headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json };
}

const display = (name) => ({ display: [{ name, locale: 'pt' }] });
const campos = { nomeCompleto: 'Nome completo', curso: 'Curso', situacaoMatricula: 'Situação da matrícula' };
const meta = (name) => [{ name, locale: 'pt', background_color: '#12107c', text_color: '#FFFFFF',
  logo: { uri: 'https://inji.github.io/inji-config/logos/mosipid-logo.png', alt_text: 'logo' } }];
const proof = { jwt: { proof_signing_alg_values_supported: ['ES256'] } };

const configs = {
  AlunoLdpPOC: {
    credentialConfigKeyId: 'AlunoLdpPOC', credentialFormat: 'ldp_vc',
    contextURLs: ['https://www.w3.org/ns/credentials/v2'],
    credentialTypes: ['VerifiableCredential', 'CredencialAcademicaPOC'],
    vcTemplate: Buffer.from(JSON.stringify({
      '@context': ['https://www.w3.org/ns/credentials/v2'],
      issuer: '${_issuer}', type: ['VerifiableCredential', 'CredencialAcademicaPOC'],
      validFrom: '${validFrom}', validUntil: '${validUntil}',
      credentialSubject: { id: '${_holderId}', nomeCompleto: '${nomeCompleto}', curso: '${curso}', situacaoMatricula: '${situacaoMatricula}' },
    })).toString('base64'),
    didUrl: 'did:web:localhost%3A8091', keyManagerAppId: 'CERTIFY_VC_SIGN_ED25519', keyManagerRefId: 'ED25519_SIGN',
    signatureAlgo: 'EdDSA', signatureCryptoSuite: 'eddsa-rdfc-2022',
    metaDataDisplay: meta('Credencial Acadêmica (JSON-LD)'), displayOrder: Object.keys(campos), scope: 'aluno_ldp_poc',
    claims: Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, display(v)])),
    credentialStatusPurposes: ['revocation'],
    cryptographicBindingMethodsSupported: ['did:jwk'], proofTypesSupported: proof,
  },
  // igual à AlunoLdpPOC, mas com @context próprio definindo cada campo (teste-verificacao, achado 1)
  AlunoCtxPOC: {
    credentialConfigKeyId: 'AlunoCtxPOC', credentialFormat: 'ldp_vc',
    contextURLs: ['https://www.w3.org/ns/credentials/v2', 'https://emissor.poc.test/contexts/aluno.json'],
    credentialTypes: ['VerifiableCredential', 'CredencialAcademicaCtxPOC'],
    vcTemplate: Buffer.from(JSON.stringify({
      '@context': ['https://www.w3.org/ns/credentials/v2', 'https://emissor.poc.test/contexts/aluno.json'],
      issuer: '${_issuer}', type: ['VerifiableCredential', 'CredencialAcademicaCtxPOC'],
      validFrom: '${validFrom}', validUntil: '${validUntil}',
      credentialSubject: { id: '${_holderId}', nomeCompleto: '${nomeCompleto}', curso: '${curso}', situacaoMatricula: '${situacaoMatricula}' },
    })).toString('base64'),
    didUrl: 'did:web:emissor.poc.test', keyManagerAppId: 'CERTIFY_VC_SIGN_ED25519', keyManagerRefId: 'ED25519_SIGN',
    signatureAlgo: 'EdDSA', signatureCryptoSuite: 'eddsa-rdfc-2022',
    metaDataDisplay: meta('Credencial Acadêmica (JSON-LD, contexto próprio)'), displayOrder: Object.keys(campos), scope: 'aluno_ctx_poc',
    claims: Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, display(v)])),
    credentialStatusPurposes: ['revocation'],
    cryptographicBindingMethodsSupported: ['did:jwk'], proofTypesSupported: proof,
  },
  AlunoSdJwtPOC: {
    credentialConfigKeyId: 'AlunoSdJwtPOC', credentialFormat: 'dc+sd-jwt', contextURLs: [], credentialTypes: [],
    sdJwtVct: 'CredencialAcademicaPOC',
    vcTemplate: Buffer.from(JSON.stringify({ nomeCompleto: '${nomeCompleto}', curso: '${curso}', situacaoMatricula: '${situacaoMatricula}' })).toString('base64'),
    didUrl: 'did:web:localhost%3A8091', keyManagerAppId: 'CERTIFY_VC_SIGN_EC_R1', keyManagerRefId: 'EC_SECP256R1_SIGN', signatureAlgo: 'ES256',
    metaDataDisplay: meta('Credencial Acadêmica (SD-JWT)'), displayOrder: Object.keys(campos), scope: 'aluno_sdjwt_poc',
    sdJwtClaims: Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, display(v)])),
    credentialStatusPurposes: ['revocation'],
    cryptographicBindingMethodsSupported: ['did:jwk'], proofTypesSupported: proof,
  },
};

// 1. cadastra as configurações (se a SD-JWT com revogação for recusada, registra e tenta sem)
async function cadastrar(id) {
  const existente = await http('GET', '/.well-known/openid-credential-issuer');
  if (existente.json.credential_configurations_supported?.[id]) return { jaExistia: true };
  let r = await http('POST', '/credential-configurations', configs[id]);
  const res = { comRevogacao: { status: r.status, body: r.json } };
  if (r.status >= 300) {
    const semStatus = { ...configs[id] }; delete semStatus.credentialStatusPurposes;
    r = await http('POST', '/credential-configurations', semStatus);
    res.semRevogacao = { status: r.status, body: r.json };
  }
  return res;
}

// 2. carteira mínima: chave ES256, did:jwk, prova de posse
const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = publicKey.export({ format: 'jwk' });
const didJwk = 'did:jwk:' + b64u(JSON.stringify(jwk));
function jwtES256(header, payload) {
  const input = b64u(JSON.stringify(header)) + '.' + b64u(JSON.stringify(payload));
  const sig = crypto.sign('sha256', Buffer.from(input), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return input + '.' + b64u(sig);
}

async function emitir(configId, claims) {
  const offer = await http('POST', '/pre-authorized-data', { credential_configuration_id: configId, claims });
  if (offer.status >= 300) return { etapa: 'oferta', ...offer };
  const offerUri = typeof offer.json === 'string' ? offer.json : (offer.json.credential_offer_uri || offer.json.response?.credential_offer_uri || JSON.stringify(offer.json));
  const offerUrl = decodeURIComponent(offerUri.split('credential_offer_uri=')[1] || '').replace(/^https?:\/\/[^/]+\/v1\/certify/, API);
  const offerData = (await http('GET', offerUrl)).json;
  const code = offerData.grants['urn:ietf:params:oauth:grant-type:pre-authorized_code']['pre-authorized_code'];
  const tok = await fetch(API + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:pre-authorized_code', 'pre-authorized_code': code }) }).then(r => r.json());
  if (!tok.access_token) return { etapa: 'token', offerUri, tok };
  const nonce = (await http('POST', '/nonce', {})).json.c_nonce || tok.c_nonce;
  const meta = (await http('GET', '/.well-known/openid-credential-issuer')).json;
  const proofJwt = jwtES256({ alg: 'ES256', typ: 'openid4vci-proof+jwt', kid: didJwk + '#0' },
    { aud: meta.credential_issuer, iat: Math.floor(Date.now() / 1000), nonce });
  const cred = await http('POST', '/issuance/credential',
    { credential_configuration_id: configId, proofs: { jwt: [proofJwt] } },
    { authorization: 'Bearer ' + tok.access_token });
  if (cred.status >= 300) {
    // fallback para o formato draft 13
    const f = configs[configId].credentialFormat;
    const alt = await http('POST', '/issuance/credential',
      { format: f, ...(f === 'ldp_vc' ? { credential_definition: { '@context': configs[configId].contextURLs, type: configs[configId].credentialTypes } } : { vct: configs[configId].sdJwtVct }),
        proof: { proof_type: 'jwt', jwt: proofJwt } },
      { authorization: 'Bearer ' + tok.access_token });
    return { etapa: 'credencial', offerUri, tentativa1: cred, tentativa2: alt };
  }
  return { etapa: 'ok', offerUri, credencial: cred.json };
}

function bitDaLista(encodedList, index) {
  const bytes = zlib.gunzipSync(Buffer.from(encodedList.replace(/^u/, ''), 'base64url'));
  return (bytes[Math.floor(index / 8)] >> (7 - (index % 8))) & 1;
}

function statusDaCredencial(resultado) {
  const c = resultado.credencial?.credentials?.[0]?.credential ?? resultado.credencial?.credential;
  if (!c) return { formato: 'sem credencial' };
  if (typeof c === 'string') { // SD-JWT: <jwt>~<disclosures>~
    const [jwt, ...disc] = c.split('~');
    const payload = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url'));
    return { formato: 'sd-jwt', payload, disclosures: disc.filter(Boolean).map(d => JSON.parse(Buffer.from(d, 'base64url'))), status: payload.status ?? null };
  }
  return { formato: 'ldp_vc', credentialStatus: c.credentialStatus ?? null, credencial: c };
}

const dados = { nomeCompleto: 'Luana Teste', curso: 'Engenharia de Software', situacaoMatricula: 'ATIVA' };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

for (const id of Object.keys(configs)) {
  log(`\n=== ${id} ===`);
  out[id] = { cadastro: await cadastrar(id) };
  log('cadastro:', JSON.stringify(out[id].cadastro).slice(0, 600));
  const em = await emitir(id, dados);
  out[id].emissao = em;
  log('emissão:', em.etapa, em.etapa === 'ok' ? '' : JSON.stringify(em).slice(0, 1200));
  const st = statusDaCredencial(em);
  out[id].status = st;
  log('status embutido:', JSON.stringify(st.credentialStatus ?? st.status ?? null));
  if (st.formato === 'sd-jwt') log('payload SD-JWT:', JSON.stringify(st.payload).slice(0, 500));
}

// 3. revogação: busca no ledger e marca o índice
const ledger = await http('POST', '/ledger-search', { issuerId: 'did:web:8398-2405-201-1029-3025-e142-9ad3-e1f2-f543.ngrok-free.app', credentialType: 'CredencialAcademicaPOC', indexedAttributesEquals: { curso: dados.curso } });
out.ledger = ledger;
log('\nledger-search:', ledger.status, JSON.stringify(ledger.json).slice(0, 1500));

const cs = out.AlunoLdpPOC.status.credentialStatus;
if (cs && !process.env.SEM_REVOGAR) {
  const antes = await http('GET', cs.statusListCredential);
  out.listaAntes = antes.json;
  const rev = await http('POST', '/credentials/status', {
    credentialStatus: { statusPurpose: cs.statusPurpose, statusListIndex: Number(cs.statusListIndex), statusListCredential: cs.statusListCredential.split('/').pop() }, status: true });
  out.revogacaoLdp = rev;
  log('revogar ldp_vc:', rev.status, JSON.stringify(rev.json).slice(0, 400));
  log('aguardando o job da status list (roda a cada minuto)...');
  let bit = 0;
  for (let i = 0; i < 18 && bit !== 1; i++) {
    await sleep(10000);
    const l = await http('GET', cs.statusListCredential);
    bit = bitDaLista(l.json.credentialSubject.encodedList, Number(cs.statusListIndex));
    out.listaDepois = l.json;
  }
  out.bitRevogadoLdp = bit;
  log('bit na status list depois:', bit, bit === 1 ? '=> REVOGADA' : '=> não mudou');
}

// SD-JWT: tenta revogar pelo que o ledger tiver (se não houver status, registra a impossibilidade)
const sd = (Array.isArray(ledger.json) ? ledger.json : []).filter(e => !e.credentialStatusDetails?.length && !e.statusListCredentialId);
out.sdJwtSemStatusNoLedger = sd.length;
log('entradas do ledger sem status (ex.: SD-JWT):', sd.length);

fs.writeFileSync(new URL('./resultado.json', import.meta.url), JSON.stringify(out, null, 2));
log('\nresultado salvo em resultado.json');
