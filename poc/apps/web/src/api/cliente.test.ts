import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiForaDoAr, ErroDaApi, RespostaInvalida, emitirCredencial, revogarCredencial, enviarPlanilha, listarAlunos, listarCredenciaisDoAluno, obterEmissao, listarLotes, obterAluno, obterSaude, zerarDados } from './cliente';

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

describe('requisitar (funções do Hub)', () => {
  it('422 com ErroResposta vira ErroDaApi com colunasFaltando', async () => {
    mockFetch(async () => Response.json({ erro: 'faltam colunas', colunasFaltando: ['situacao'] }, { status: 422 }));
    const erro = await listarLotes().catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroDaApi);
    expect(erro).toMatchObject({ message: 'faltam colunas', colunasFaltando: ['situacao'] });
  });

  it('5xx e rede viram ApiForaDoAr', async () => {
    mockFetch(async () => new Response('', { status: 500 }));
    await expect(listarLotes()).rejects.toBeInstanceOf(ApiForaDoAr);
    mockFetch(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(zerarDados()).rejects.toBeInstanceOf(ApiForaDoAr);
  });

  it('5xx com corpo de erro da api vira ErroDaApi', async () => {
    mockFetch(async () => Response.json({ erro: 'Emissor indisponível.' }, { status: 502 }));
    await expect(emitirCredencial('M1')).rejects.toMatchObject({ name: 'ErroDaApi', message: 'Emissor indisponível.' });
  });

  it('resposta fora do contrato vira RespostaInvalida', async () => {
    mockFetch(async () => Response.json({ alunos: 'x' }));
    await expect(zerarDados()).rejects.toBeInstanceOf(RespostaInvalida);
  });

  it('enviarPlanilha manda tipo, nome e conteúdo do arquivo', async () => {
    const lote = { id: '1', tipo: 'matricula', arquivo: 'm.csv', recebidoEm: 'x', total: 1, aceitas: 1, rejeitadas: 0, novas: 1, atualizadas: 0, rejeicoes: [] };
    const f = vi.fn<typeof fetch>(async () => Response.json(lote, { status: 201 }));
    vi.stubGlobal('fetch', f);
    await expect(enviarPlanilha(new File(['cpf\n1'], 'm.csv'), 'notas')).resolves.toEqual(lote);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/api/planilhas');
    expect(JSON.parse(init!.body as string)).toEqual({ tipo: 'notas', arquivo: 'm.csv', conteudo: 'cpf\n1' });
  });

  it('zerarDados faz POST sem corpo e sem content-type JSON', async () => {
    const f = vi.fn<typeof fetch>(async () => Response.json({ alunos: 0, matriculas: 0, frequencias: 0, notas: 0, conclusoes: 0, credenciais: 0, lotes: 0 }));
    vi.stubGlobal('fetch', f);
    await zerarDados();
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/api/dados/zerar');
    expect(init).toEqual({ method: 'POST' });
  });
});

describe('alunos', () => {
  const pagina = { itens: [], total: 0, pagina: 1, tamanho: 50 };

  it('listarAlunos só leva na querystring os campos preenchidos', async () => {
    const f = vi.fn<typeof fetch>(async () => Response.json(pagina));
    vi.stubGlobal('fetch', f);
    await listarAlunos({ pagina: 2, busca: 'Júlia', escola: '', situacao: undefined });
    expect(f.mock.calls[0]![0]).toBe('/api/alunos?pagina=2&busca=J%C3%BAlia');
    await listarAlunos({});
    expect(f.mock.calls[1]![0]).toBe('/api/alunos');
  });

  it('obterAluno codifica o CPF e 404 vira ErroDaApi', async () => {
    const f = vi.fn<typeof fetch>(async () => Response.json({ erro: 'Aluno não encontrado.' }, { status: 404 }));
    vi.stubGlobal('fetch', f);
    await expect(obterAluno('1/2')).rejects.toMatchObject({ message: 'Aluno não encontrado.' });
    expect(f.mock.calls[0]![0]).toBe('/api/alunos/1%2F2');
  });
});

describe('credenciais', () => {
  const emissao = {
    id: '3f1c1b5e-6c1a-4a53-9a38-1d9f3c0a1b11', tipo: 'escolar', numeroMatricula: 'M1', situacao: 'ofertada',
    emitidaEm: '2026-01-01T10:00:00Z', expiraEm: '2026-01-01T10:15:00Z', recebidaEm: null, revogadaEm: null, motivoRevogacao: null, ofertaUri: 'openid-credential-offer://x',
  };

  it('emitirCredencial faz POST com tipo e matrícula', async () => {
    const f = vi.fn<typeof fetch>(async () => Response.json(emissao, { status: 201 }));
    vi.stubGlobal('fetch', f);
    await expect(emitirCredencial('M1')).resolves.toEqual(emissao);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/api/credenciais');
    expect(JSON.parse(init!.body as string)).toEqual({ tipo: 'escolar', matricula: 'M1' });
  });

  it('revogarCredencial faz POST do motivo; 409 vira ErroDaApi', async () => {
    const f = vi.fn<typeof fetch>(async () => Response.json({ ...emissao, situacao: 'revogada', revogadaEm: '2026-01-02T10:00:00Z', motivoRevogacao: 'Erro' }));
    vi.stubGlobal('fetch', f);
    await expect(revogarCredencial(emissao.id, 'Erro')).resolves.toMatchObject({ situacao: 'revogada' });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe(`/api/credenciais/${emissao.id}/revogacao`);
    expect(JSON.parse(init!.body as string)).toEqual({ motivo: 'Erro' });
    mockFetch(async () => Response.json({ erro: 'Já revogada.' }, { status: 409 }));
    await expect(revogarCredencial(emissao.id, 'x')).rejects.toMatchObject({ name: 'ErroDaApi', message: 'Já revogada.' });
  });

  it('obterEmissao e listarCredenciaisDoAluno chamam as rotas certas', async () => {
    const f = vi.fn<typeof fetch>(async (u) => Response.json(String(u).endsWith('credenciais') ? { itens: [emissao] } : emissao));
    vi.stubGlobal('fetch', f);
    await obterEmissao(emissao.id);
    await listarCredenciaisDoAluno('111');
    expect(f.mock.calls.map(([u]) => u)).toEqual([`/api/credenciais/${emissao.id}`, '/api/alunos/111/credenciais']);
  });
});
