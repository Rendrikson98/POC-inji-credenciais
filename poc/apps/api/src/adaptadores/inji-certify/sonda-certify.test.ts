import { describe, expect, it } from 'vitest';
import { DID_EMISSOR, SondaCertify } from './sonda-certify.js';

const base = 'http://user:senha@host:8190/v1/certify';
const json = (corpo: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(corpo), { status })) as typeof fetch;

async function detalhe(buscar: typeof fetch): Promise<string> {
  try {
    await new SondaCertify(base, buscar).verificar();
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error('deveria falhar');
}

function semUrl(d: string) {
  expect(d).not.toContain('host');
  expect(d).not.toContain('senha');
  expect(d).not.toContain('8190');
}

describe('SondaCertify', () => {
  it('chama o did.json com timeout e aceita o DID do emissor, mesmo sem chave', async () => {
    let chamada: [unknown, RequestInit | undefined] | undefined;
    const buscar = (async (u: unknown, i?: RequestInit) => {
      chamada = [u, i];
      return new Response(JSON.stringify({ id: DID_EMISSOR, verificationMethod: [] }));
    }) as typeof fetch;
    await expect(new SondaCertify(base, buscar).verificar()).resolves.toBeUndefined();
    expect(chamada?.[0]).toBe(`${base}/.well-known/did.json`);
    expect(chamada?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('DID de outro emissor', async () => {
    const d = await detalhe(json({ id: 'did:web:outro.exemplo' }));
    expect(d).toBe('DID diferente do emissor da POC');
    semUrl(d);
  });

  it('corpo ilegível', async () => {
    const buscar = (async () => new Response('<html>')) as typeof fetch;
    expect(await detalhe(buscar)).toBe('DID ilegível');
  });

  it('HTTP 500', async () => {
    const d = await detalhe(json({}, 500));
    expect(d).toBe('HTTP 500');
    semUrl(d);
  });

  it('ECONNREFUSED', async () => {
    const buscar = (async () => {
      throw new TypeError(`fetch failed ${base}`, { cause: { code: 'ECONNREFUSED' } });
    }) as typeof fetch;
    const d = await detalhe(buscar);
    expect(d).toBe('ECONNREFUSED conexão recusada');
    semUrl(d);
  });
});
