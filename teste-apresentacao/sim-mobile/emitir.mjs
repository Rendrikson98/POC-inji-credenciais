// Emite uma ldp_vc VCDM 2.0 (AlunoCtxPOC) via authorization code no auth-stub, guardando a chave do titular,
// para que o harness Java (mesma biblioteca OID4VP da Inji Mobile) possa apresentá-la.
import fs from 'node:fs';
import crypto from 'node:crypto';

const STUB = 'http://localhost:8095';
const CERTIFY = 'http://localhost:8090/v1/certify';
const ISSUER = 'https://emissor.poc.test';               // credential_issuer (aud da prova)
const CONFIG = process.env.CONFIG || 'AlunoCtxPOC';
const b64u = (b) => Buffer.from(b).toString('base64url');

// 1. código de autorização (o stub aprova sem tela) + token com PKCE
const verifier = b64u(crypto.randomBytes(32));
const challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
const auth = await fetch(`${STUB}/authorize?` + new URLSearchParams({ response_type: 'code', client_id: 'sim-mobile', scope: 'aluno_ctx_poc', redirect_uri: 'http://localhost/cb', state: 's', code_challenge: challenge, code_challenge_method: 'S256' }), { redirect: 'manual' });
const code = new URL(auth.headers.get('location')).searchParams.get('code');
const tok = await (await fetch(`${STUB}/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: 'sim-mobile', redirect_uri: 'http://localhost/cb' }) })).json();

// 2. chave do titular ES256 e prova de posse
const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pub = publicKey.export({ format: 'jwk' });
const did = 'did:jwk:' + b64u(JSON.stringify({ kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }));
const nonce = (await (await fetch(`${CERTIFY}/nonce`, { method: 'POST' })).json()).c_nonce;
const h = b64u(JSON.stringify({ alg: 'ES256', typ: 'openid4vci-proof+jwt', kid: did + '#0' }));
const p = b64u(JSON.stringify({ aud: ISSUER, iat: Math.floor(Date.now() / 1000), nonce }));
const sig = crypto.sign('sha256', Buffer.from(`${h}.${p}`), { key: privateKey, dsaEncoding: 'ieee-p1363' });
const proof = `${h}.${p}.${b64u(sig)}`;

// 3. credencial
const res = await fetch(`${CERTIFY}/issuance/credential`, {
  method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok.access_token}` },
  body: JSON.stringify({ credential_configuration_id: CONFIG, proofs: { jwt: [proof] } }),
});
const corpo = await res.json();
if (res.status !== 200) { console.error('emissão falhou', res.status, JSON.stringify(corpo)); process.exit(1); }
const vc = corpo.credentials?.[0]?.credential ?? corpo.credential;
fs.writeFileSync(new URL('./credencial.json', import.meta.url), JSON.stringify(vc, null, 2));
// shortcut: chave privada de teste gravada em arquivo; só para este teste local
fs.writeFileSync(new URL('./titular-chave.json', import.meta.url), JSON.stringify({ did, jwk: privateKey.export({ format: 'jwk' }) }, null, 2));
console.log('emitida', vc.type, 'titular', vc.credentialSubject.id.slice(0, 40) + '...', 'proof', vc.proof?.cryptosuite);
