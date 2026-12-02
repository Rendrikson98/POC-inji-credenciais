import { describe, expect, it } from 'vitest';
import { SondaVerify } from './sonda-verify.js';

const base = 'http://user:senha@host:8192/v1/verify';
const json = (corpo: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(corpo), { status })) as typeof fetch;

async function detalhe(buscar: typeof fetch): Promise<string> {
  try {
    await new SondaVerify(base, buscar).verificar();
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error('deveria falhar');
}

function semUrl(d: string) {
  expect(d).not.toContain('host');
  expect(d).not.toContain('senha');
  expect(d).not.toContain('8192');
}

describe('SondaVerify', () => {
  it('aceita status UP', async () => {
    await expect(new SondaVerify(base, json({ status: 'UP' })).verificar()).resolves.toBeUndefined();
  });

  it('rejeita DOWN', async () => {
    const d = await detalhe(json({ status: 'DOWN' }));
    expect(d).toBe('status DOWN');
    semUrl(d);
  });

  it('rejeita HTTP diferente de 200', async () => {
    const d = await detalhe(json({}, 503));
    expect(d).toBe('HTTP 503');
    semUrl(d);
  });

  it('rejeita conexão recusada', async () => {
    const buscar = (async () => {
      throw new TypeError(`fetch failed ${base}`, { cause: { code: 'ECONNREFUSED' } });
    }) as typeof fetch;
    const d = await detalhe(buscar);
    expect(d).toBe('ECONNREFUSED conexão recusada');
    semUrl(d);
  });
});
