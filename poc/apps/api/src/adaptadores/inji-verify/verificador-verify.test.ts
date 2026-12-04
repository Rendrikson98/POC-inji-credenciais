import { describe, expect, it } from 'vitest';
import { VerificadorIndisponivel } from '../../portas/verificador-apresentacoes.js';
import { VerificadorVerify } from './verificador-verify.js';

const base = 'http://user:senha@verify:8192';
const vc = { issuer: 'did:web:emissor.poc.test', credentialSubject: { nomeCompleto: 'Ana' } };

const resultadoCompleto = {
  allChecksSuccessful: true,
  credentialResults: [
    {
      verifiableCredential: JSON.stringify(vc),
      claims: {},
      schemaAndSignatureCheck: { valid: true },
      expiryCheck: { valid: true },
      holderProofCheck: { valid: true },
      statusCheck: [{ purpose: 'revocation', valid: true, error: null }],
    },
  ],
};

function fake(resposta: () => Response | Promise<Response>) {
  const chamadas: { url: string; init: RequestInit }[] = [];
  const buscar = (async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    return resposta();
  }) as unknown as typeof fetch;
  return { chamadas, buscar };
}
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

describe('VerificadorVerify', () => {
  it('chama vp-results com corpo {} e normaliza o resultado', async () => {
    const { chamadas, buscar } = fake(() => json(resultadoCompleto));
    const r = await new VerificadorVerify(base, buscar).resultado('t 1');
    expect(chamadas[0]!.url).toBe(`${base}/v2/vp-results/t%201`);
    expect(chamadas[0]!.init.method).toBe('POST');
    expect(chamadas[0]!.init.body).toBe('{}');
    expect(r).toEqual({
      credenciais: [
        {
          credencial: vc,
          assinaturaValida: true,
          titularValido: true,
          validadeOk: true,
          revogacao: { valida: true, erro: false },
        },
      ],
    });
  });

  it('holder ausente vira null e status com erro vira erro', async () => {
    const c = {
      ...resultadoCompleto.credentialResults[0]!,
      holderProofCheck: undefined,
      statusCheck: [{ purpose: 'revocation', valid: false, error: { errorCode: 'X' } }],
    };
    const { buscar } = fake(() => json({ credentialResults: [c] }));
    const r = await new VerificadorVerify(base, buscar).resultado('t');
    expect(r!.credenciais[0]).toMatchObject({ titularValido: null, revogacao: { valida: false, erro: true } });
  });

  it('sem statusCheck de revogação, revogacao é null', async () => {
    const c = { ...resultadoCompleto.credentialResults[0]!, statusCheck: [] };
    const { buscar } = fake(() => json({ credentialResults: [c] }));
    const r = await new VerificadorVerify(base, buscar).resultado('t');
    expect(r!.credenciais[0]!.revogacao).toBeNull();
  });

  it.each(['NO_VP_SUBMISSION', 'INVALID_TRANSACTION_ID'])('404 %s vira null', async (errorCode) => {
    const { buscar } = fake(() => json({ errorCode }, 404));
    expect(await new VerificadorVerify(base, buscar).resultado('t')).toBeNull();
  });

  it('5xx vira VerificadorIndisponivel', async () => {
    const { buscar } = fake(() => json({}, 500));
    await expect(new VerificadorVerify(base, buscar).resultado('t')).rejects.toThrow(VerificadorIndisponivel);
  });

  it('erro de rede vira VerificadorIndisponivel sem vazar a URL', async () => {
    const { buscar } = fake(() => {
      throw Object.assign(new Error(`falha em ${base}`), { cause: { code: 'ECONNREFUSED' } });
    });
    const erro = await new VerificadorVerify(base, buscar).resultado('t').catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(VerificadorIndisponivel);
    expect((erro as Error).message).not.toContain('senha');
  });

  it('corpo fora do formato vira VerificadorIndisponivel', async () => {
    const { buscar } = fake(() => json({ credentialResults: [{ verifiableCredential: 'não é json' }] }));
    await expect(new VerificadorVerify(base, buscar).resultado('t')).rejects.toThrow(VerificadorIndisponivel);
  });
});

describe('VerificadorVerify.verificar', () => {
  const credencial = { issuer: 'did:web:emissor.poc.test', credentialSubject: { nomeCompleto: 'Ana' } };
  // Formato de teste-verificacao/resultado.json.
  const resposta = (o: object = {}) => ({
    allChecksSuccessful: true,
    schemaAndSignatureCheck: { valid: true, error: null },
    expiryCheck: { valid: true },
    statusCheck: [{ purpose: 'revocation', valid: true, error: null }],
    claims: {},
    ...o,
  });

  it('envia a credencial em texto para v2/vc-verification e normaliza o resultado', async () => {
    const { chamadas, buscar } = fake(() => json(resposta()));
    const r = await new VerificadorVerify(base, buscar).verificar(credencial);
    expect(chamadas[0]!.url).toBe(`${base}/v2/vc-verification`);
    expect(JSON.parse(chamadas[0]!.init.body as string)).toEqual({
      verifiableCredential: JSON.stringify(credencial),
      includeClaims: false,
    });
    expect(r).toEqual({ assinaturaValida: true, validadeOk: true, revogacao: { valida: true, erro: false } });
  });

  it('revogada, assinatura inválida, erro na revogação e sem validade', async () => {
    const v = async (o: object) => new VerificadorVerify(base, fake(() => json(resposta(o))).buscar).verificar(credencial);
    expect((await v({ statusCheck: [{ purpose: 'revocation', valid: false, error: null }] })).revogacao).toEqual({ valida: false, erro: false });
    expect((await v({ schemaAndSignatureCheck: { valid: false, error: { errorCode: 'x' } }, expiryCheck: null })).assinaturaValida).toBe(false);
    expect((await v({ statusCheck: [{ purpose: 'revocation', valid: false, error: { errorCode: 'x' } }] })).revogacao).toEqual({ valida: false, erro: true });
    expect(await v({ expiryCheck: null, statusCheck: [] })).toMatchObject({ validadeOk: true, revogacao: null });
  });

  it('HTTP de falha, rede e corpo fora do formato viram VerificadorIndisponivel', async () => {
    await expect(new VerificadorVerify(base, fake(() => json({}, 500)).buscar).verificar(credencial)).rejects.toThrow(VerificadorIndisponivel);
    await expect(new VerificadorVerify(base, fake(() => json({ x: 1 })).buscar).verificar(credencial)).rejects.toThrow(VerificadorIndisponivel);
    const rede = fake(() => {
      throw Object.assign(new Error(`falha em ${base}`), { cause: { code: 'ECONNREFUSED' } });
    });
    const erro = await new VerificadorVerify(base, rede.buscar).verificar(credencial).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(VerificadorIndisponivel);
    expect((erro as Error).message).not.toContain('senha');
  });
});
