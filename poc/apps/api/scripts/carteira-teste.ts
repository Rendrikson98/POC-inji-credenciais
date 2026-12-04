// Carteira mínima para a POC: resgata uma oferta OID4VCI (pre-authorized) e apresenta a credencial
// a um pedido OID4VP, como a Inji Mobile faria.
import { createHash, createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import jsonld from 'jsonld';

const AQUI = dirname(fileURLToPath(import.meta.url));
const PASTA_CARTEIRA = join(AQUI, '../../../.carteira-teste');
const GATEWAY = 'https://emissor.poc.test/v1/certify';
const GATEWAY_VERIFY = 'https://emissor.poc.test/v1/verify';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any; // shortcut: respostas do Certify e do Verify sem esquema, aceitável num script de teste; validar com zod se virar código de produção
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

  // Guarda a carteira para a apresentação: a chave do resgate é a do titular da credencial.
  const cpf = credencial.credentialSubject?.cpf ?? 'sem-cpf';
  const idEmissao = String(link).split('/').pop();
  mkdirSync(PASTA_CARTEIRA, { recursive: true });
  const carteira = { chavePrivadaJwk: privateKey.export({ format: 'jwk' }), didJwk, credencial };
  writeFileSync(join(PASTA_CARTEIRA, `${cpf}-${idEmissao}.json`), JSON.stringify(carteira, null, 2));
  return credencial;
}

// --- Apresentação (OID4VP) ---------------------------------------------------------------------

const lerContexto = (caminho: string) => JSON.parse(readFileSync(join(AQUI, caminho), 'utf8'));
// Contextos embutidos: o canonizador não pode depender de rede nem do domínio fictício do emissor.
const CONTEXTOS: Record<string, Json> = {
  'https://www.w3.org/ns/credentials/v2': lerContexto('../../../infra/gateway/w3/credentials-v2.json'),
  'https://w3id.org/security/data-integrity/v2': lerContexto('contextos/data-integrity-v2.json'),
  'https://emissor.poc.test/contexts/credencial-escolar.json': lerContexto(
    '../../../infra/gateway/contexts/credencial-escolar.json',
  ),
  'https://emissor.poc.test/contexts/certificado-conclusao.json': lerContexto(
    '../../../infra/gateway/contexts/certificado-conclusao.json',
  ),
};
const documentLoader = async (url: string) => {
  if (!CONTEXTOS[url]) throw new Error(`Contexto sem cópia local: ${url}`);
  return { documentUrl: url, document: CONTEXTOS[url] };
};

const ALFABETO = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(bytes: Buffer): string {
  let n = BigInt('0x' + bytes.toString('hex'));
  let saida = '';
  for (; n > 0n; n /= 58n) saida = ALFABETO[Number(n % 58n)] + saida;
  return '1'.repeat(bytes.findIndex((b) => b !== 0)) + saida;
}

const sha256 = (t: string) => createHash('sha256').update(t).digest();
const canonizar = (doc: object): Promise<string> =>
  jsonld.canonize(doc, { algorithm: 'URDNA2015', format: 'application/n-quads', documentLoader });

function caminhoDaCarteira(arquivo?: string): string {
  // Sem arquivo, usa a credencial resgatada por último (as exportadas não são carteiras).
  const recente = readdirSync(PASTA_CARTEIRA)
    .filter((f) => f.endsWith('.json') && !f.endsWith('.credencial.json'))
    .map((f) => join(PASTA_CARTEIRA, f))
    .sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs)
    .at(-1);
  return arquivo ?? recente ?? '';
}

function carteiraDe(arquivo?: string) {
  return JSON.parse(readFileSync(caminhoDaCarteira(arquivo), 'utf8')) as { chavePrivadaJwk: Json; didJwk: string; credencial: Json };
}

/** Responde a um pedido `openid4vp://` com a credencial guardada, assinando a VP com a chave do titular. */
export async function apresentar(pedidoUri: string, { verifyUrl, arquivo }: { verifyUrl: string; arquivo?: string }) {
  const local = (url: string) => (url.startsWith(GATEWAY_VERIFY) ? verifyUrl + url.slice(GATEWAY_VERIFY.length) : url);
  const requestUri = new URL(pedidoUri).searchParams.get('request_uri');
  if (!requestUri) throw new Error('Link sem request_uri.');
  const jwt = await (await fetch(local(requestUri))).text(); // o Verify devolve o pedido como JWT
  const pedido = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString());

  const { chavePrivadaJwk, didJwk, credencial } = carteiraDe(arquivo);
  const alvo = pedido.dcql_query.credentials[0];
  const tipos: string[] = alvo.meta.type_values[0];
  if (!tipos.every((t) => credencial.type.includes(t))) throw new Error('A credencial guardada não atende ao pedido.');

  const vp = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiablePresentation'],
    holder: didJwk,
    verifiableCredential: [credencial],
  };
  const configProva = {
    '@context': vp['@context'],
    type: 'DataIntegrityProof',
    cryptosuite: 'ecdsa-rdfc-2019',
    created: new Date().toISOString(),
    verificationMethod: `${didJwk}#0`,
    proofPurpose: 'authentication',
    challenge: pedido.nonce,
    domain: pedido.client_id,
  };
  const dados = Buffer.concat([sha256(await canonizar(configProva)), sha256(await canonizar(vp))]);
  const chave = createPrivateKey({ key: chavePrivadaJwk, format: 'jwk' });
  const assinatura = sign('sha256', dados, { key: chave, dsaEncoding: 'ieee-p1363' });
  const prova = { ...configProva, '@context': undefined, proofValue: 'z' + base58(assinatura) };
  const vpAssinada = { ...vp, proof: prova };

  const r = await fetch(local(pedido.response_uri), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ vp_token: JSON.stringify({ [alvo.id]: [vpAssinada] }), state: pedido.state }),
  });
  const corpo = await r.text();
  if (!r.ok) throw new Error(`direct_post: HTTP ${r.status} ${corpo}`);
  return corpo;
}

/** Grava só a credencial assinada (sem a chave privada) em `<carteira>.credencial.json`, para enviar à página de validação. */
export function exportarCredencial(arquivo?: string): string {
  const origem = caminhoDaCarteira(arquivo);
  const destino = origem.replace(/\.json$/, '') + '.credencial.json';
  writeFileSync(destino, JSON.stringify(carteiraDe(origem).credencial, null, 2));
  return destino;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [modo, arg, arquivo] = process.argv.slice(2);
  const certifyUrl = process.env.CERTIFY_URL ?? 'http://localhost:8190/v1/certify';
  const verifyUrl = process.env.VERIFY_URL ?? 'http://localhost:8192/v1/verify';
  if (modo === 'exportar') {
    console.log('Credencial gravada em', exportarCredencial(arg));
    process.exit(0);
  }
  const tarefa =
    modo === 'apresentar' && arg
      ? apresentar(arg, { verifyUrl, arquivo }).then((r) => console.log('Apresentação enviada.', r))
      : modo === 'resgatar' && arg
        ? resgatarOferta(arg, { certifyUrl }).then((c) => {
            const sujeito = c.credentialSubject as { nomeCompleto?: string } | undefined;
            console.log('Tipo:', (c.type as string[]).join(', '));
            console.log('Nome:', sujeito?.nomeCompleto);
            console.log('Válida até:', c.validUntil ?? 'sem validade');
          })
        : null;
  if (!tarefa) {
    console.error('Uso: npm run resgatar -w @poc/api -- "<link da oferta>"');
    console.error('     npm run exportar -w @poc/api -- [arquivo da carteira]');
    console.error('     npm run apresentar -w @poc/api -- "<openid4vp://...>" [arquivo da carteira]');
    process.exit(2);
  }
  tarefa.catch((e: Error) => {
    console.error(`Falha (${modo}):`, e.message);
    process.exit(1);
  });
}
