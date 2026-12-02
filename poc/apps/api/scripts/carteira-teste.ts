// Carteira mínima para a POC: resgata uma oferta OID4VCI (pre-authorized) como a Inji Mobile faria.
import { generateKeyPairSync, sign } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const GATEWAY = 'https://emissor.poc.test/v1/certify';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any; // shortcut: respostas do Certify sem esquema, aceitável num script de teste; validar com zod se virar código de produção
const b64u = (b: string | Buffer) => Buffer.from(b).toString('base64url');

export async function resgatarOferta(
  ofertaUri: string,
  { certifyUrl }: { certifyUrl: string },
): Promise<Record<string, unknown>> {
  const pedir = async (url: string, init?: RequestInit): Promise<Json> => {
    const r = await fetch(url.startsWith(GATEWAY) ? certifyUrl + url.slice(GATEWAY.length) : url, init);
    const corpo = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`${init?.method ?? 'GET'} ${new URL(url).pathname}: HTTP ${r.status} ${JSON.stringify(corpo)}`);
    return corpo;
  };
  const postJson = (url: string, corpo: unknown, auth?: string) =>
    pedir(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
      body: JSON.stringify(corpo),
    });

  const link = new URL(ofertaUri).searchParams.get('credential_offer_uri');
  if (!link) throw new Error('Link sem credential_offer_uri.');
  const oferta = await pedir(link);
  const configId: string = oferta.credential_configuration_ids[0];
  const codigo: string = oferta.grants['urn:ietf:params:oauth:grant-type:pre-authorized_code']['pre-authorized_code'];

  const token = await pedir(`${certifyUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:pre-authorized_code',
      'pre-authorized_code': codigo,
    }),
  });
  const nonce: string = (await postJson(`${certifyUrl}/nonce`, {}).catch(() => null))?.c_nonce ?? token.c_nonce;
  const meta = await pedir(`${certifyUrl}/.well-known/openid-credential-issuer`);

  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const didJwk = 'did:jwk:' + b64u(JSON.stringify(publicKey.export({ format: 'jwk' })));
  const entrada =
    b64u(JSON.stringify({ alg: 'ES256', typ: 'openid4vci-proof+jwt', kid: `${didJwk}#0` })) +
    '.' +
    b64u(JSON.stringify({ aud: meta.credential_issuer, iat: Math.floor(Date.now() / 1000), nonce }));
  const prova = entrada + '.' + b64u(sign('sha256', Buffer.from(entrada), { key: privateKey, dsaEncoding: 'ieee-p1363' }));

  const resposta = await postJson(
    `${certifyUrl}/issuance/credential`,
    { credential_configuration_id: configId, proofs: { jwt: [prova] } },
    token.access_token,
  );
  const credencial = resposta.credentials?.[0]?.credential ?? resposta.credential;
  if (!credencial || typeof credencial !== 'object') throw new Error('Resposta sem credencial.');
  return credencial;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const oferta = process.argv[2];
  if (!oferta) {
    console.error('Uso: npm run resgatar -w @poc/api -- "<link da oferta>"');
    process.exit(2);
  }
  const certifyUrl = process.env.CERTIFY_URL ?? 'http://localhost:8190/v1/certify';
  resgatarOferta(oferta, { certifyUrl })
    .then((c) => {
      const sujeito = c.credentialSubject as { nomeCompleto?: string } | undefined;
      console.log('Tipo:', (c.type as string[]).join(', '));
      console.log('Nome:', sujeito?.nomeCompleto);
      console.log('Válida até:', c.validUntil);
    })
    .catch((e: Error) => {
      console.error('Falha no resgate:', e.message);
      process.exit(1);
    });
}
