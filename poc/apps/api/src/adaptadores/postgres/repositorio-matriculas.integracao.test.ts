import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { validarLinhaMatricula, type MatriculaValida } from '../../dominio/matricula.js';
import { lerCsv } from '../../dominio/planilha/ler-csv.js';
import { criarBanco } from './conexao.js';
import { RepositorioMatriculasPostgres } from './repositorio-matriculas.js';

const url = process.env.DATABASE_URL ?? 'postgres://poc:poc@localhost:5435/gestao_escolar';

function planilhaExemplo(): MatriculaValida[] {
  const texto = readFileSync(new URL('../../../../../exemplos/01-matriculas.csv', import.meta.url), 'utf8');
  const lido = lerCsv(texto);
  if ('erro' in lido) throw new Error(lido.erro);
  return lido.linhas.map((l) => {
    const r = validarLinhaMatricula(l.valores);
    if (!r.ok) throw new Error(r.motivo);
    return r.dados;
  });
}

const lote = (total: number, rejeicoes: { linha: number; motivo: string }[] = []) => ({
  tipo: 'matricula' as const,
  arquivo: 'teste.csv',
  total,
  rejeicoes,
});

describe.skipIf(process.env.POC_TESTE_INTEGRACAO !== '1')('RepositorioMatriculasPostgres (integração)', () => {
  const bd = criarBanco(url);
  const repo = new RepositorioMatriculasPostgres(bd);
  const contar = async (tabela: 'aluno' | 'matricula' | 'lote_importacao') =>
    (await sql<{ n: number }>`select count(*)::int as n from ${sql.table(tabela)}`.execute(bd)).rows[0]!.n;

  beforeEach(async () => {
    await repo.zerar();
  });
  afterAll(async () => {
    await bd.destroy();
  });

  it('planilha de exemplo grava 550 alunos e 550 matrículas', async () => {
    const mat = planilhaExemplo();
    const t0 = performance.now();
    const r = await repo.gravarLote(lote(mat.length), mat);
    console.log(`gravarLote 550 linhas: ${Math.round(performance.now() - t0)} ms`);
    expect(r).toMatchObject({ total: 550, aceitas: 550, rejeitadas: 0, novas: 550, atualizadas: 0, tipo: 'matricula' });
    expect(new Date(r.recebidoEm).toISOString()).toBe(r.recebidoEm);
    expect(await contar('aluno')).toBe(550);
    expect(await contar('matricula')).toBe(550);
    const { rows } = await sql<{ numero: string }>`select numero from matricula`.execute(bd);
    expect(new Set(rows.map((x) => x.numero.slice(5))).size).toBe(550); // sequência única, ano na frente
    expect(rows.every((x) => /^\d{4}-\d{6}$/.test(x.numero))).toBe(true);
  });

  it('reenvio não duplica e conta 550 atualizadas', async () => {
    const mat = planilhaExemplo();
    await repo.gravarLote(lote(550), mat);
    const r = await repo.gravarLote(lote(550), mat);
    expect(r).toMatchObject({ novas: 0, atualizadas: 550 });
    expect(await contar('aluno')).toBe(550);
    expect(await contar('matricula')).toBe(550);
  });

  it('mesmo CPF em outra turma gera duas matrículas e um aluno', async () => {
    const a = planilhaExemplo()[0]!;
    const r = await repo.gravarLote(lote(2), [a, { ...a, turma: 'EF7A-M' }]);
    expect(r).toMatchObject({ novas: 2, atualizadas: 0 });
    expect(await contar('aluno')).toBe(1);
    expect(await contar('matricula')).toBe(2);
  });

  it('linha repetida no arquivo conta 1 nova e 1 atualizada, valendo a última', async () => {
    const a = planilhaExemplo()[0]!;
    const r = await repo.gravarLote(lote(2), [a, { ...a, situacao: 'cancelada' }]);
    expect(r).toMatchObject({ aceitas: 2, novas: 1, atualizadas: 1 });
    expect(await contar('matricula')).toBe(1);
    const { rows } = await sql<{ situacao: string }>`select situacao from matricula`.execute(bd);
    expect(rows[0]!.situacao).toBe('cancelada');
  });

  it('zerar devolve as contagens e a reimportação recomeça em 000001', async () => {
    const mat = planilhaExemplo();
    await repo.gravarLote(lote(550), mat);
    expect(await repo.zerar()).toEqual({ alunos: 550, matriculas: 550, lotes: 1 });
    expect(await contar('matricula')).toBe(0);
    await repo.gravarLote(lote(1), [mat[0]!]);
    const { rows } = await sql<{ numero: string }>`select numero from matricula`.execute(bd);
    expect(rows[0]!.numero).toMatch(/-000001$/);
  });

  it('atomicidade: rejeição com \u0000 faz o lote falhar e nada fica gravado', async () => {
    await expect(repo.gravarLote(lote(551, [{ linha: 2, motivo: 'x\u0000y' }]), planilhaExemplo())).rejects.toThrow();
    expect(await contar('aluno')).toBe(0);
    expect(await contar('matricula')).toBe(0);
    expect(await contar('lote_importacao')).toBe(0);
  });

  it('listarLotes em ordem decrescente de recebimento, com rejeições', async () => {
    const [a, b] = planilhaExemplo();
    await repo.gravarLote({ ...lote(1), arquivo: 'primeiro.csv' }, [a!]);
    await repo.gravarLote({ ...lote(2, [{ linha: 3, motivo: 'ruim' }]), arquivo: 'segundo.csv' }, [b!]);
    const lotes = await repo.listarLotes();
    expect(lotes.map((l) => l.arquivo)).toEqual(['segundo.csv', 'primeiro.csv']);
    expect(lotes[0]!.rejeicoes).toEqual([{ linha: 3, motivo: 'ruim' }]);
  });
});
