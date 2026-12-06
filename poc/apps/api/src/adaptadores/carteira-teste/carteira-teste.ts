// Carteira mínima para a POC: resgata uma oferta OID4VCI (pre-authorized) e apresenta a credencial
// a um pedido OID4VP, como a Inji Mobile faria. Guarda { chavePrivadaJwk, didJwk, credencial } por arquivo.
import { createHash, createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import jsonld from 'jsonld';
import { ErroCarteira, type CarteiraTeste, type ResumoCarteira } from '../../portas/carteira-teste.js';
import { descreverErroRede } from '../http-cliente/erro-rede.js';

export const PASTA_CARTEIRA = fileURLToPath(new URL('../../../../../.carteira-teste/', import.meta.url));
const GATEWAY = 'https://emissor.poc.test/v1/certify';
const GATEWAY_VERIFY = 'https://emissor.poc.test/v1/verify';
const ID_VALIDO = /^\d{11}-[0-9a-f-]{36}$/;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any; // shortcut: respostas do Certify e do Verify sem esquema, aceitável numa ferramenta de teste local; validar com zod se virar produção
const b64u = (b: string | Buffer) => Buffer.from(b).toString('base64url');

interface Arquivo {
  chavePrivadaJwk: Json;
  didJwk: string;
  credencial: Json;
}

const lerContexto = (caminho: string) => JSON.parse(readFileSync(new URL(caminho, import.meta.url), 'utf8'));
// Contextos embutidos: o canonizador não pode depender de rede nem do domínio fictício do emissor.
const INFRA = '../../../../../infra/gateway/';
const CONTEXTOS: Record<string, Json> = {
  'https://www.w3.org/ns/credentials/v2': lerContexto(INFRA + 'w3/credentials-v2.json'),
  'https://w3id.org/security/data-integrity/v2': lerContexto('contextos/data-integrity-v2.json'),
  'https://emissor.poc.test/contexts/credencial-escolar.json': lerContexto(INFRA + 'contexts/credencial-escolar.json'),
  'https://emissor.poc.test/contexts/credencial-escolar-v2.json': lerContexto(INFRA + 'contexts/credencial-escolar-v2.json'),
  'https://emissor.poc.test/contexts/certificado-conclusao.json': lerContexto(INFRA + 'contexts/certificado-conclusao.json'),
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
// O rdf-canonize 5 para em nonUnique^1 iterações por padrão; notas iguais no histórico geram nós anônimos
// parecidos e estouram esse limite. O documento é nosso, então o limite maior não abre risco.
export const canonizar = (doc: object): Promise<string> =>
  jsonld.canonize(doc, {
    algorithm: 'URDNA2015',
    format: 'application/n-quads',
    documentLoader,
    canonizeOptions: { maxWorkFactor: 3 },
  } as Parameters<typeof jsonld.canonize>[1]);

/** Lê o link e confere o esquema e o parâmetro; o endereço interno tem de ser o do gateway (não busca URL qualquer). */
function linkDe(link: string, esquema: string, parametro: string, base: string, erro: string): string {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    throw new ErroCarteira('link-invalido', erro);
  }
  const alvo = url.protocol === esquema ? url.searchParams.get(parametro) : null;
  if (!alvo?.startsWith(base + '/')) throw new ErroCarteira('link-invalido', erro);
  return alvo;
}

const texto = (v: unknown) => (typeof v === 'string' ? v : null);

export class CarteiraTesteArquivos implements CarteiraTeste {
  constructor(
    private readonly opcoes: { certifyUrl: string; verifyUrl: string; pasta?: string; buscar?: typeof fetch },
  ) {}

  private get pasta() {
    return this.opcoes.pasta ?? PASTA_CARTEIRA;
  }

  /** Chama o Certify ou o Verify; falha vira ErroCarteira('servico') com a mensagem do serviço, sem a URL. */
  private async pedir(servico: string, url: string, init?: RequestInit): Promise<{ corpo: Json; texto: string }> {
    const local = url.startsWith(GATEWAY)
      ? this.opcoes.certifyUrl + url.slice(GATEWAY.length)
      : url.startsWith(GATEWAY_VERIFY)
        ? this.opcoes.verifyUrl + url.slice(GATEWAY_VERIFY.length)
        : url;
    let r: Response;
    let t: string;
    try {
      r = await (this.opcoes.buscar ?? fetch)(local, { ...init, signal: AbortSignal.timeout(15_000) });
      t = await r.text();
    } catch (e) {
      throw new ErroCarteira('servico', `${servico} indisponível: ${descreverErroRede(e)}.`);
    }
    let corpo: Json = null;
    try {
      corpo = t ? JSON.parse(t) : null;
    } catch {
      corpo = null;
    }
    if (!r.ok) {
      const detalhe = corpo?.error_description ?? corpo?.error ?? corpo?.errors?.[0]?.errorMessage ?? '';
      throw new ErroCarteira('servico', `${servico} recusou (HTTP ${r.status})${detalhe ? `: ${detalhe}` : ''}.`);
    }
    return { corpo, texto: t };
  }

  private async postJson(url: string, corpo: unknown, auth?: string) {
    const headers = { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) };
    return (await this.pedir('Certify', url, { method: 'POST', headers, body: JSON.stringify(corpo) })).corpo;
  }

  private async arquivos(): Promise<{ id: string; mtime: number }[]> {
    let nomes: string[];
    try {
      nomes = await readdir(this.pasta);
    } catch {
      return [];
    }
    const ids = nomes.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((id) => ID_VALIDO.test(id));
    const comData = await Promise.all(ids.map(async (id) => ({ id, mtime: (await stat(join(this.pasta, id + '.json'))).mtimeMs })));
    return comData.sort((a, b) => b.mtime - a.mtime);
  }

  private async ler(id: string): Promise<Arquivo | null> {
    if (!ID_VALIDO.test(id)) return null;
    try {
      return JSON.parse(await readFile(join(this.pasta, id + '.json'), 'utf8')) as Arquivo;
    } catch {
      return null;
    }
  }

  async listar(): Promise<ResumoCarteira[]> {
    const lista: ResumoCarteira[] = [];
    for (const { id, mtime } of await this.arquivos()) {
      const c = (await this.ler(id))?.credencial;
      if (!c) continue;
      const s = c.credentialSubject ?? {};
      lista.push({
        id,
        tipos: Array.isArray(c.type) ? c.type.filter((t: unknown) => typeof t === 'string') : [],
        nome: texto(s.nomeCompleto),
        cpf: texto(s.cpf),
        numeroMatricula: texto(s.numeroMatricula),
        emissor: texto(c.issuer) ?? texto(c.issuer?.id),
        recebidaEm: new Date(mtime),
      });
    }
    return lista;
  }

  async obter(id: string): Promise<Record<string, unknown> | null> {
    return (await this.ler(id))?.credencial ?? null;
  }

  async resgatar(ofertaUri: string): Promise<{ id: string; credencial: Record<string, unknown> }> {
    const link = linkDe(ofertaUri, 'openid-credential-offer:', 'credential_offer_uri', GATEWAY, 'Link de oferta inválido.');
    const { certifyUrl } = this.opcoes;
    const { corpo: oferta } = await this.pedir('Certify', link);
    const configId: string = oferta?.credential_configuration_ids?.[0];
    const codigo: string = oferta?.grants?.['urn:ietf:params:oauth:grant-type:pre-authorized_code']?.['pre-authorized_code'];
    if (!configId || !codigo) throw new ErroCarteira('servico', 'Certify devolveu uma oferta sem código.');

    const { corpo: token } = await this.pedir('Certify', `${certifyUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:pre-authorized_code',
        'pre-authorized_code': codigo,
      }),
    });
    const nonce: string = (await this.postJson(`${certifyUrl}/nonce`, {}).catch(() => null))?.c_nonce ?? token.c_nonce;
    const { corpo: meta } = await this.pedir('Certify', `${certifyUrl}/.well-known/openid-credential-issuer`);

    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const didJwk = 'did:jwk:' + b64u(JSON.stringify(publicKey.export({ format: 'jwk' })));
    const entrada =
      b64u(JSON.stringify({ alg: 'ES256', typ: 'openid4vci-proof+jwt', kid: `${didJwk}#0` })) +
      '.' +
      b64u(JSON.stringify({ aud: meta.credential_issuer, iat: Math.floor(Date.now() / 1000), nonce }));
    const prova = entrada + '.' + b64u(sign('sha256', Buffer.from(entrada), { key: privateKey, dsaEncoding: 'ieee-p1363' }));

    const resposta = await this.postJson(
      `${certifyUrl}/issuance/credential`,
      { credential_configuration_id: configId, proofs: { jwt: [prova] } },
      token.access_token,
    );
    const credencial = resposta?.credentials?.[0]?.credential ?? resposta?.credential;
    if (!credencial || typeof credencial !== 'object') throw new ErroCarteira('servico', 'Certify respondeu sem credencial.');

    // A chave do resgate é a do titular da credencial: fica guardada para a apresentação.
    const id = `${credencial.credentialSubject?.cpf ?? 'sem-cpf'}-${link.split('/').pop()}`;
    await mkdir(this.pasta, { recursive: true });
    const arquivo: Arquivo = { chavePrivadaJwk: privateKey.export({ format: 'jwk' }), didJwk, credencial };
    await writeFile(join(this.pasta, id + '.json'), JSON.stringify(arquivo, null, 2));
    return { id, credencial };
  }

  async apresentar(pedidoUri: string, idCredencial?: string): Promise<void> {
    const requestUri = linkDe(pedidoUri, 'openid4vp:', 'request_uri', GATEWAY_VERIFY, 'Link de pedido inválido.');
    const { texto: jwt } = await this.pedir('Verify', requestUri); // o Verify devolve o pedido como JWT
    let pedido: Json;
    try {
      pedido = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString());
    } catch {
      throw new ErroCarteira('servico', 'Verify devolveu um pedido ilegível.');
    }
    const alvo = pedido?.dcql_query?.credentials?.[0];
    const tipos: string[] = alvo?.meta?.type_values?.[0] ?? [];
    const atende = (a: Arquivo | null) => Array.isArray(a?.credencial?.type) && tipos.every((t) => a!.credencial.type.includes(t));

    let carteira: Arquivo | null = null;
    if (idCredencial) {
      carteira = await this.ler(idCredencial);
      if (!carteira) throw new ErroCarteira('inexistente', 'Credencial não encontrada na carteira.');
      if (!atende(carteira)) throw new ErroCarteira('nao-atende', 'A credencial escolhida não atende ao pedido.');
    } else {
      for (const { id } of await this.arquivos()) {
        const a = await this.ler(id);
        if (atende(a)) {
          carteira = a;
          break;
        }
      }
      if (!carteira) throw new ErroCarteira('nenhuma', 'Nenhuma credencial guardada atende ao pedido.');
    }

    const { chavePrivadaJwk, didJwk, credencial } = carteira;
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

    await this.pedir('Verify', pedido.response_uri, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ vp_token: JSON.stringify({ [alvo.id]: [{ ...vp, proof: prova }] }), state: pedido.state }),
    });
  }
}

// --- Atalhos usados pela linha de comando e pelos testes de integração --------------------------

const idDoArquivo = (arquivo: string) => arquivo.replace(/\\/g, '/').split('/').pop()!.replace(/\.json$/, '');

export async function resgatarOferta(ofertaUri: string, { certifyUrl }: { certifyUrl: string }) {
  return (await new CarteiraTesteArquivos({ certifyUrl, verifyUrl: '' }).resgatar(ofertaUri)).credencial;
}

/** Responde a um pedido `openid4vp://`; sem arquivo, usa a credencial mais recente do tipo pedido. */
export async function apresentar(pedidoUri: string, { verifyUrl, arquivo }: { verifyUrl: string; arquivo?: string }) {
  await new CarteiraTesteArquivos({ certifyUrl: '', verifyUrl }).apresentar(pedidoUri, arquivo && idDoArquivo(arquivo));
}

/** Grava só a credencial assinada (sem a chave privada) em `<carteira>.credencial.json`, para a página de validação. */
export async function exportarCredencial(arquivo?: string): Promise<string> {
  const carteira = new CarteiraTesteArquivos({ certifyUrl: '', verifyUrl: '' });
  const id = arquivo ? idDoArquivo(arquivo) : (await carteira.listar())[0]?.id;
  const credencial = id && (await carteira.obter(id));
  if (!credencial) throw new Error('Nenhuma credencial na carteira.');
  const destino = join(PASTA_CARTEIRA, `${id}.credencial.json`);
  await writeFile(destino, JSON.stringify(credencial, null, 2));
  return destino;
}
