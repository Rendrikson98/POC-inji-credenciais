import { Catalogo, ErroResposta, ListaLotes, ResumoLote, ResumoZerar } from '@poc/contratos';
import { describe, expect, it } from 'vitest';
import { chaveMatricula, type Situacao } from '../../dominio/matricula.js';
import type { ConsultaAlunos } from '../../portas/consulta-alunos.js';
import type { LoteGravado, RepositorioMatriculas } from '../../portas/repositorio-matriculas.js';
import { criarServidor } from './servidor.js';

const CAB = 'cpf,nome,data_nascimento,escola,turma,ano_letivo,situacao';
const LINHA = '11122230109,Ana Clara Ribeiro,2014-03-12,AL-MCZ-01,EF6A-M,2026,ativa';
const CAB_NOTAS = 'cpf,escola,turma,ano_letivo,disciplina,nota';
const LINHA_NOTA = '52998224725,AL-MCZ-01,EF6A-M,2026,Matemática,8';

const gravado = (arquivo: string, total: number, aceitas: number, rejeicoes: LoteGravado['rejeicoes']): LoteGravado => ({
  id: 'lote-1', tipo: 'matricula', arquivo, recebidoEm: '2026-01-01T00:00:00.000Z', total,
  aceitas, rejeitadas: rejeicoes.length, novas: aceitas, atualizadas: 0, rejeicoes,
});

const repoFalso = (sobrescrever: Partial<RepositorioMatriculas> = {}): RepositorioMatriculas => ({
  gravarLote: async (l, r) => ({ ...gravado(l.arquivo, l.total, r.itens.length, l.rejeicoes), tipo: l.tipo }),
  situacoesDasMatriculas: async (chaves) => new Map<string, Situacao>(chaves.map((c) => [chaveMatricula(c), 'ativa'] as const)),
  listarLotes: async () => [gravado('a.csv', 1, 1, [])],
  zerar: async () => ({ alunos: 2, matriculas: 3, frequencias: 4, notas: 5, conclusoes: 6, credenciais: 0, lotes: 1, lotesEmissao: 0 }),
  ...sobrescrever,
});

const consultaAlunos = {} as ConsultaAlunos; // estas rotas não leem alunos
const servidor = (repo = repoFalso()) => criarServidor({ sondas: [], repositorioMatriculas: repo, consultaAlunos });
const envio = (conteudo: string, tipo = 'matricula') => ({ tipo, arquivo: 'a.csv', conteudo });

describe('rotas de catálogo, planilhas e dados', () => {
  it('GET /catalogo 200 no formato do contrato', async () => {
    const res = await servidor().inject({ method: 'GET', url: '/catalogo' });
    expect(res.statusCode).toBe(200);
    expect(Catalogo.parse(res.json()).escolas.length).toBeGreaterThan(0);
  });

  it('POST /planilhas 201 com ResumoLote', async () => {
    const res = await servidor().inject({ method: 'POST', url: '/planilhas', payload: envio(`${CAB}\n${LINHA}`) });
    expect(res.statusCode).toBe(201);
    expect(ResumoLote.parse(res.json())).toMatchObject({ total: 1, aceitas: 1, rejeitadas: 0 });
  });

  it('POST /planilhas 422 com colunasFaltando', async () => {
    const res = await servidor().inject({ method: 'POST', url: '/planilhas', payload: envio('cpf,nome\n1,a') });
    expect(res.statusCode).toBe(422);
    const corpo = ErroResposta.parse(res.json());
    expect(corpo.colunasFaltando).toContain('escola');
  });

  it('POST /planilhas 422 para arquivo vazio, sem colunasFaltando', async () => {
    const res = await servidor().inject({ method: 'POST', url: '/planilhas', payload: envio('') });
    expect(res.statusCode).toBe(422);
    expect(ErroResposta.parse(res.json()).colunasFaltando).toBeUndefined();
  });

  it('POST /planilhas 201 com tipo notas', async () => {
    const res = await servidor().inject({
      method: 'POST', url: '/planilhas', payload: envio(`${CAB_NOTAS}\n${LINHA_NOTA}`, 'notas'),
    });
    expect(res.statusCode).toBe(201);
    expect(ResumoLote.parse(res.json())).toMatchObject({ tipo: 'notas', total: 1, aceitas: 1, rejeitadas: 0 });
  });

  it("POST /planilhas 400 com tipo 'boletim'", async () => {
    const res = await servidor().inject({ method: 'POST', url: '/planilhas', payload: envio('x', 'boletim') });
    expect(res.statusCode).toBe(400);
    const corpo = ErroResposta.parse(res.json());
    expect(corpo.erro).toContain('tipo');
  });

  it('POST /planilhas 413 acima de 2 MB', async () => {
    const res = await servidor().inject({
      method: 'POST',
      url: '/planilhas',
      payload: envio('a'.repeat(2 * 1024 * 1024 + 1)),
    });
    expect(res.statusCode).toBe(413);
    expect(ErroResposta.parse(res.json()).erro).toBe('arquivo grande demais');
  });

  it('erro do repositório vira 500 sem a mensagem original', async () => {
    const repo = repoFalso({
      gravarLote: async () => {
        throw new Error('senha do banco vazou');
      },
    });
    const res = await servidor(repo).inject({ method: 'POST', url: '/planilhas', payload: envio(`${CAB}\n${LINHA}`) });
    expect(res.statusCode).toBe(500);
    expect(ErroResposta.parse(res.json()).erro).toBe('erro interno');
    expect(res.body).not.toContain('senha');
  });

  it('GET /planilhas 200 com lista de lotes', async () => {
    const res = await servidor().inject({ method: 'GET', url: '/planilhas' });
    expect(res.statusCode).toBe(200);
    expect(ListaLotes.parse(res.json())).toHaveLength(1);
  });

  it('POST /dados/zerar 200 com resumo', async () => {
    const res = await servidor().inject({ method: 'POST', url: '/dados/zerar' });
    expect(res.statusCode).toBe(200);
    expect(ResumoZerar.parse(res.json())).toEqual({
      alunos: 2, matriculas: 3, frequencias: 4, notas: 5, conclusoes: 6, credenciais: 0, lotes: 1, lotesEmissao: 0,
    });
  });

  it('POST /dados/zerar 409 quando há lote de emissão ativo', async () => {
    const repo = repoFalso({ zerar: async () => ({ recusado: 'Há um lote de emissão em andamento.' }) });
    const res = await servidor(repo).inject({ method: 'POST', url: '/dados/zerar' });
    expect(res.statusCode).toBe(409);
    expect(ErroResposta.parse(res.json()).erro).toBe('Há um lote de emissão em andamento.');
  });

  it('JSON vazio ou malformado é erro do cliente (4xx), não 500', async () => {
    const vazio = await servidor().inject({
      method: 'POST', url: '/dados/zerar', headers: { 'content-type': 'application/json' }, payload: '',
    });
    expect(vazio.statusCode).toBe(400);
    ErroResposta.parse(vazio.json());
    const malformado = await servidor().inject({
      method: 'POST', url: '/planilhas', headers: { 'content-type': 'application/json' }, payload: '{x',
    });
    expect(malformado.statusCode).toBe(400);
  });
});
