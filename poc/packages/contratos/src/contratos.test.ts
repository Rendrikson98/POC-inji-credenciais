import { describe, expect, it } from 'vitest';
import { Catalogo, EnvioPlanilha, ErroResposta, ListaLotes, ResumoLote, ResumoZerar } from './index.js';

const lote = {
  id: 'a1',
  tipo: 'matricula',
  arquivo: 'm.csv',
  recebidoEm: '2026-01-01T00:00:00.000Z',
  total: 3,
  aceitas: 2,
  rejeitadas: 1,
  novas: 1,
  atualizadas: 1,
  rejeicoes: [{ linha: 3, motivo: 'CPF inválido' }],
};

describe('contratos de planilhas e erros', () => {
  it('EnvioPlanilha aceita os quatro tipos e recusa boletim ou arquivo vazio', () => {
    expect(EnvioPlanilha.safeParse({ tipo: 'matricula', arquivo: 'a.csv', conteudo: '' }).success).toBe(true);
    expect(EnvioPlanilha.safeParse({ tipo: 'notas', arquivo: 'a.csv', conteudo: 'x' }).success).toBe(true);
    expect(EnvioPlanilha.safeParse({ tipo: 'boletim', arquivo: 'a.csv', conteudo: 'x' }).success).toBe(false);
    expect(EnvioPlanilha.safeParse({ tipo: 'matricula', arquivo: '', conteudo: 'x' }).success).toBe(false);
  });

  it('ResumoLote completo é aceito e incompleto não', () => {
    expect(ResumoLote.safeParse(lote).success).toBe(true);
    expect(ListaLotes.safeParse([lote]).success).toBe(true);
    expect(ResumoLote.safeParse({ ...lote, novas: undefined }).success).toBe(false);
  });

  it('ResumoZerar e ErroResposta', () => {
    expect(
      ResumoZerar.safeParse({ alunos: 1, matriculas: 2, frequencias: 3, notas: 4, conclusoes: 5, lotes: 6 }).success,
    ).toBe(true);
    expect(ResumoZerar.safeParse({ alunos: 1, matriculas: 2, lotes: 3 }).success).toBe(false);
    expect(ErroResposta.safeParse({ erro: 'x', colunasFaltando: ['cpf'] }).success).toBe(true);
    expect(ErroResposta.safeParse({}).success).toBe(false);
  });

  it('Catalogo exige as duas etapas em disciplinas', () => {
    const vazio = { estados: [], municipios: [], escolas: [], turmas: [], etapas: [], turnos: [], disciplinas: { EF: [], EM: [] } };
    expect(Catalogo.safeParse(vazio).success).toBe(true);
    expect(Catalogo.safeParse({ ...vazio, disciplinas: { EF: [] } }).success).toBe(false);
  });
});
