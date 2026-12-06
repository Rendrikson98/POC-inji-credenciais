// carteira.js — a carteira dentro do k6 (decisões 2 e 3 do design), igual ao adaptador da carteira de teste da api:
//   receber(ofertaUri): OID4VCI pre-authorized pelo gateway, chave do titular nova por iteração, prova ES256 (did:jwk);
//   apresentar(carteira, requestUri): OID4VP com VP ldp_vc e DataIntegrityProof ecdsa-rdfc-2019.
// Funções assíncronas (crypto.subtle): chame de dentro de `export default async function`.
import { sha256 } from 'k6/crypto';
import { get, post, bruto, carteiraUrl, CERTIFY_CARTEIRA } from './http.js';
import { gerarChave, didJwk as didDe, assinarES256, b64urlTexto } from './jwt.js';
import { preencherModelo, base58, montarVp, montarConfigProva } from './prova.js';

const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', hash: 'SHA-256' };
const GRANT = 'urn:ietf:params:oauth:grant-type:pre-authorized_code';

const parametro = (link, nome) => {
  const m = new RegExp('[?&]' + nome + '=([^&]+)').exec(link);
  return m ? decodeURIComponent(m[1]) : null;
};

/**
 * Resgata a oferta. Devolve { credencial, didJwk, chavePrivadaJwk }.
 * opts.tag: prefixo das tags `name` (ex.: 'setup_') para não misturar com as etapas medidas.
 */
export async function receber(ofertaUri, opts = {}) {
  const t = opts.tag || '';
  const link = parametro(ofertaUri, 'credential_offer_uri');
  if (!link) throw new Error('oferta sem credential_offer_uri: ' + ofertaUri);
  const oferta = get(carteiraUrl(link), { name: t + 'carteira_oferta' });
  const configId = (oferta.credential_configuration_ids || [])[0];
  const codigo = ((oferta.grants || {})[GRANT] || {})['pre-authorized_code'];
  if (!configId || !codigo) throw new Error('oferta sem código: ' + JSON.stringify(oferta).slice(0, 200));

  const token = post(CERTIFY_CARTEIRA + '/oauth/token', { grant_type: GRANT, 'pre-authorized_code': codigo }, { name: t + 'carteira_token', form: true });
  const n = bruto('POST', CERTIFY_CARTEIRA + '/nonce', {}, { name: t + 'carteira_nonce' });
  const nonce = (n.status === 200 && n.dados && n.dados.c_nonce) || token.c_nonce;
  const meta = get(CERTIFY_CARTEIRA + '/.well-known/openid-credential-issuer', { name: t + 'carteira_metadados' });

  const { publicJwk, privateJwk } = await gerarChave();
  const did = didDe(publicJwk);
  const prova = await assinarES256(privateJwk,
    { alg: 'ES256', typ: 'openid4vci-proof+jwt', kid: did + '#0' },
    { aud: meta.credential_issuer, iat: Math.floor(Date.now() / 1000), nonce });
  const r = post(CERTIFY_CARTEIRA + '/issuance/credential',
    { credential_configuration_id: configId, proofs: { jwt: [prova] } },
    { name: t + 'carteira_credencial', token: token.access_token });
  const credencial = (r && r.credentials && r.credentials[0] && r.credentials[0].credential) || (r && r.credential);
  if (!credencial || typeof credencial !== 'object') throw new Error('Certify respondeu sem credencial');
  return { credencial, didJwk: did, chavePrivadaJwk: privateJwk };
}

const chaves = new Map(); // d -> CryptoKey
async function chavePrivada(jwk) {
  if (!chaves.has(jwk.d)) {
    const { kty, crv, x, y, d } = jwk;
    chaves.set(jwk.d, await crypto.subtle.importKey('jwk', { kty, crv, x, y, d }, ALG, false, ['sign']));
  }
  return chaves.get(jwk.d);
}

const hexParaBytes = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));

/**
 * Responde ao pedido OID4VP `requestUri` (URL do gateway) com a credencial da carteira preparada pelo seed
 * ({ credencial, didJwk, chavePrivadaJwk, digestVp, modeloProva }).
 */
export async function apresentar(carteira, requestUri) {
  const jwt = String(bruto('GET', carteiraUrl(requestUri), undefined, { name: 'carteira_pedido' }).res.body || '');
  const partes = jwt.split('.');
  if (partes.length < 2) throw new Error('Verify devolveu um pedido ilegível: ' + jwt.slice(0, 200));
  const pedido = JSON.parse(b64urlTexto(partes[1]));
  const alvo = ((pedido.dcql_query || {}).credentials || [])[0];
  if (!alvo) throw new Error('pedido sem dcql_query');

  const valores = { created: new Date().toISOString(), challenge: pedido.nonce, domain: pedido.client_id };
  const hashConfig = new Uint8Array(sha256(preencherModelo(carteira.modeloProva, valores), 'binary'));
  const dados = new Uint8Array(64);
  dados.set(hashConfig, 0);
  dados.set(hexParaBytes(carteira.digestVp), 32);
  const assinatura = await crypto.subtle.sign(SIGN, await chavePrivada(carteira.chavePrivadaJwk), dados);

  const config = montarConfigProva(carteira.didJwk, valores);
  delete config['@context'];
  const vp = montarVp(carteira.didJwk, carteira.credencial);
  vp.proof = Object.assign(config, { proofValue: 'z' + base58(new Uint8Array(assinatura)) });

  post(carteiraUrl(pedido.response_uri), { vp_token: JSON.stringify({ [alvo.id]: [vp] }), state: pedido.state }, { name: 'carteira_envio', form: true });
}
