import { describe, expect, it } from 'vitest';
import {
  ConferenciaTransferencia,
  ConfirmacaoTransferencia,
  NovaMatriculaManual,
  TransferenciaConfirmada,
} from './escola.js';

describe('contratos da escola', () => {
  it('NovaMatriculaManual exige todos os campos e ano inteiro', () => {
    const ok = { escola: 'E', turma: 'T', anoLetivo: 2026, cpf: '1', nome: 'Ana', dataNascimento: '2010-01-01' };
    expect(NovaMatriculaManual.safeParse(ok).success).toBe(true);
    expect(NovaMatriculaManual.safeParse({ ...ok, anoLetivo: '2026' }).success).toBe(false);
    expect(NovaMatriculaManual.safeParse({ ...ok, nome: '' }).success).toBe(false);
  });

  it('ConferenciaTransferencia aceita origem nula', () => {
    const base = { decisao: 'recusada', motivos: ['x'], campos: [], origem: null, turmas: [], sugerida: null };
    expect(ConferenciaTransferencia.safeParse(base).success).toBe(true);
    expect(ConferenciaTransferencia.safeParse({ ...base, decisao: 'talvez' }).success).toBe(false);
  });

  it('ConfirmacaoTransferencia exige a turma', () => {
    expect(ConfirmacaoTransferencia.safeParse({ escola: 'E', transactionId: 't' }).success).toBe(false);
    expect(ConfirmacaoTransferencia.safeParse({ escola: 'E', transactionId: 't', turma: 'X' }).success).toBe(true);
  });

  it('TransferenciaConfirmada limita a revogação', () => {
    const ok = {
      matricula: { numero: '2026-000001', escola: 'E', turma: 'T', anoLetivo: 2026, situacao: 'ativa' },
      origem: { numero: '2026-000002', situacao: 'transferida' },
      revogacao: 'pendente',
    };
    expect(TransferenciaConfirmada.safeParse(ok).success).toBe(true);
    expect(TransferenciaConfirmada.safeParse({ ...ok, revogacao: 'talvez' }).success).toBe(false);
  });
});
