import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ErroCarteira } from '../../portas/carteira-teste.js';
import { CarteiraTesteArquivos } from './carteira-teste.js';

const ESCOLAR = '11122230109-00000000-0000-0000-0000-000000000001';
const CERTIFICADO = '11122230109-00000000-0000-0000-0000-000000000002';
const PEDIDO =
  'openid4vp://authorize?client_id=x&request_uri=' + encodeURIComponent('https://emissor.poc.test/v1/verify/v2/vp-request/req_1');

const pastas: string[] = [];
afterEach(() => pastas.splice(0).forEach((p) => rmSync(p, { recursive: true, force: true })));

function montar() {
  const pasta = mkdtempSync(join(tmpdir(), 'carteira-'));
  pastas.push(pasta);
  const guardar = (id: string, tipo: string, segundos: number) => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const credencial = {
      '@context': ['https://www.w3.org/ns/credentials/v2', 'https://emissor.poc.test/contexts/credencial-escolar-v2.json'],
      type: ['VerifiableCredential', tipo],
      issuer: 'did:web:emissor.poc.test',
      credentialSubject: { nomeCompleto: 'Ana Clara', cpf: '11122230109', numeroMatricula: 'M-1' },
    };
    const arquivo = join(pasta, id + '.json');
    writeFileSync(arquivo, JSON.stringify({ chavePrivadaJwk: privateKey.export({ format: 'jwk' }), didJwk: 'did:jwk:x', credencial }));
    utimesSync(arquivo, segundos, segundos);
  };
  guardar(ESCOLAR, 'CredencialEscolar', 1_000);
  guardar(CERTIFICADO, 'CertificadoConclusao', 2_000);
  writeFileSync(join(pasta, ESCOLAR + '.credencial.json'), '{}'); // exportada: não é carteira

  const chamadas: { url: string; corpo?: string }[] = [];
  const pedido = (tipo: string) =>
    'h.' +
    Buffer.from(
      JSON.stringify({
        nonce: 'n',
        client_id: 'x',
        state: 's',
        response_uri: 'https://emissor.poc.test/v1/verify/v2/vp-submission/direct-post',
        dcql_query: { credentials: [{ id: 'credencial', meta: { type_values: [[tipo]] } }] },
      }),
    ).toString('base64url') +
    '.a';
  let tipoPedido = 'CredencialEscolar';
  const buscar = (async (url: string, init?: RequestInit) => {
    chamadas.push({ url, corpo: init?.body?.toString() });
    return new Response(url.endsWith('req_1') ? pedido(tipoPedido) : '{}', { status: 200 });
  }) as typeof fetch;
  const carteira = new CarteiraTesteArquivos({ certifyUrl: 'http://c', verifyUrl: 'http://v', pasta, buscar });
  return { carteira, chamadas, pedirTipo: (t: string) => (tipoPedido = t) };
}

const motivo = (p: Promise<unknown>) => p.then(() => null, (e: ErroCarteira) => [e.motivo, e.message]);

describe('CarteiraTesteArquivos', () => {
  it('lista da mais recente para a mais antiga, sem chave privada e sem as exportadas', async () => {
    const { carteira } = montar();
    const lista = await carteira.listar();
    expect(lista.map((c) => c.id)).toEqual([CERTIFICADO, ESCOLAR]);
    expect(lista[1]).toMatchObject({ tipos: ['VerifiableCredential', 'CredencialEscolar'], nome: 'Ana Clara', numeroMatricula: 'M-1' });
    expect(JSON.stringify(lista)).not.toContain('chavePrivadaJwk');
    expect(JSON.stringify(await carteira.obter(ESCOLAR))).not.toContain('"d"');
  });

  it('recusa id fora do formato (sem ler caminho arbitrário)', async () => {
    const { carteira } = montar();
    expect(await carteira.obter('../../etc/passwd')).toBeNull();
    expect(await carteira.obter(ESCOLAR + '.credencial')).toBeNull();
  });

  it('sem escolha, apresenta a mais recente do tipo pedido', async () => {
    const { carteira, chamadas } = montar();
    await carteira.apresentar(PEDIDO);
    expect(chamadas.map((c) => c.url)).toEqual(['http://v/v2/vp-request/req_1', 'http://v/v2/vp-submission/direct-post']);
    const vp = JSON.parse(new URLSearchParams(chamadas[1]!.corpo).get('vp_token')!).credencial[0];
    expect(vp.verifiableCredential[0].type).toContain('CredencialEscolar');
    expect(vp.proof.proofValue).toMatch(/^z/);
  });

  it('tipo errado ou nenhum do tipo: recusa sem enviar nada ao Verify', async () => {
    const { carteira, chamadas, pedirTipo } = montar();
    expect(await motivo(carteira.apresentar(PEDIDO, CERTIFICADO))).toEqual(['nao-atende', 'A credencial escolhida não atende ao pedido.']);
    pedirTipo('OutroTipo');
    expect(await motivo(carteira.apresentar(PEDIDO))).toEqual(['nenhuma', 'Nenhuma credencial guardada atende ao pedido.']);
    expect(chamadas.every((c) => c.url.endsWith('req_1'))).toBe(true);
  });

  it('link fora do esquema ou fora do gateway: recusa sem chamar ninguém', async () => {
    const { carteira, chamadas } = montar();
    expect(await motivo(carteira.resgatar(PEDIDO))).toEqual(['link-invalido', 'Link de oferta inválido.']);
    expect(await motivo(carteira.resgatar('openid-credential-offer://?credential_offer_uri=http%3A%2F%2Foutro%2Fx'))).toEqual([
      'link-invalido',
      'Link de oferta inválido.',
    ]);
    expect(await motivo(carteira.apresentar('qualquer coisa'))).toEqual(['link-invalido', 'Link de pedido inválido.']);
    expect(chamadas).toHaveLength(0);
  });

  it('falha do serviço vira erro com a mensagem dele, sem URL', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'carteira-'));
    pastas.push(pasta);
    const buscar = (async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })) as unknown as typeof fetch;
    const carteira = new CarteiraTesteArquivos({ certifyUrl: 'http://c', verifyUrl: 'http://v', pasta, buscar });
    const oferta = 'openid-credential-offer://?credential_offer_uri=' + encodeURIComponent('https://emissor.poc.test/v1/certify/credential-offer-data/abc');
    expect(await motivo(carteira.resgatar(oferta))).toEqual(['servico', 'Certify recusou (HTTP 400): invalid_grant.']);
  });
});
