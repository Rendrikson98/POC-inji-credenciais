import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiForaDoAr, RespostaInvalida, obterSaude } from './cliente';

function mockFetch(impl: () => Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(impl));
}

afterEach(() => vi.unstubAllGlobals());

describe('obterSaude', () => {
  it('devolve a resposta válida', async () => {
    const corpo = { estado: 'ok', servicos: [{ nome: 'banco', disponivel: true }] };
    mockFetch(async () => Response.json(corpo));
    await expect(obterSaude()).resolves.toEqual(corpo);
  });

  it('rejeita corpo fora do contrato', async () => {
    mockFetch(async () => Response.json({ estado: 'quebrado', servicos: [] }));
    await expect(obterSaude()).rejects.toBeInstanceOf(RespostaInvalida);
  });

  it('rede indisponível vira ApiForaDoAr', async () => {
    mockFetch(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(obterSaude()).rejects.toBeInstanceOf(ApiForaDoAr);
  });

  it('HTTP diferente de 200 vira ApiForaDoAr', async () => {
    mockFetch(async () => new Response('', { status: 502 }));
    await expect(obterSaude()).rejects.toBeInstanceOf(ApiForaDoAr);
  });
});
