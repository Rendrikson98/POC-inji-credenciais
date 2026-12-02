import { describe, expect, it } from 'vitest';
import type { MatriculaValida } from '../dominio/matricula.js';
import type { LoteGravado, LoteNovo, RepositorioMatriculas } from '../portas/repositorio-matriculas.js';
import { importarPlanilha } from './importar-planilha.js';
import { listarLotes } from './listar-lotes.js';
import { zerarDados } from './zerar-dados.js';

const CAB = 'cpf,nome,data_nascimento,escola,turma,ano_letivo,situacao';
const OK = (cpf: string) => `${cpf},Ana Souza,2012-03-04,AL-MCZ-01,EF6A-M,2026,ativa`;

function repoFalso() {
  const chamadas: { lote: LoteNovo; matriculas: MatriculaValida[] }[] = [];
  const gravado = (lote: LoteNovo, m: MatriculaValida[]): LoteGravado => ({
    id: 'lote-1', tipo: lote.tipo, arquivo: lote.arquivo, recebidoEm: '2026-01-01T00:00:00.000Z', total: lote.total,
    aceitas: m.length, rejeitadas: lote.rejeicoes.length, novas: m.length, atualizadas: 0, rejeicoes: lote.rejeicoes,
  });
  const repo: RepositorioMatriculas = {
    gravarLote: async (lote, m) => { chamadas.push({ lote, matriculas: m }); return gravado(lote, m); },
    listarLotes: async () => [gravado({ tipo: 'matricula', arquivo: 'a.csv', total: 0, rejeicoes: [] }, [])],
    zerar: async () => ({ alunos: 2, matriculas: 3, lotes: 1 }),
  };
  return { repo, chamadas };
}

const entrada = (conteudo: string) => ({ tipo: 'matricula' as const, arquivo: 'a.csv', conteudo });

describe('importarPlanilha', () => {
  it('recusa arquivo vazio sem chamar a porta', async () => {
    const { repo, chamadas } = repoFalso();
    expect(await importarPlanilha(repo, entrada('  \n'))).toEqual({ recusada: 'O arquivo está vazio.' });
    expect(chamadas).toHaveLength(0);
  });

  it('recusa coluna faltando sem chamar a porta', async () => {
    const { repo, chamadas } = repoFalso();
    const r = await importarPlanilha(repo, entrada('cpf,nome\n52998224725,Ana'));
    expect(r).toEqual({
      recusada: 'Faltam colunas: data_nascimento, escola, turma, ano_letivo, situacao.',
      colunasFaltando: ['data_nascimento', 'escola', 'turma', 'ano_letivo', 'situacao'],
    });
    expect(chamadas).toHaveLength(0);
  });

  it('envia só as válidas, com rejeições numeradas pela linha do arquivo', async () => {
    const { repo, chamadas } = repoFalso();
    // linha 2 válida, 3 em branco, 4 CPF inválido, 5 válida
    const csv = [CAB, OK('52998224725'), '', OK('11111111111'), OK('52998224725')].join('\n');
    const r = await importarPlanilha(repo, entrada(csv));
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.matriculas).toHaveLength(2);
    expect(chamadas[0]!.lote).toMatchObject({ tipo: 'matricula', arquivo: 'a.csv', total: 3 });
    expect(chamadas[0]!.lote.rejeicoes).toHaveLength(1);
    expect(chamadas[0]!.lote.rejeicoes[0]!.linha).toBe(4);
    expect('lote' in r && r.lote.rejeitadas).toBe(1);
  });
});

describe('listarLotes e zerarDados', () => {
  it('delegam à porta', async () => {
    const { repo } = repoFalso();
    expect(await listarLotes(repo)).toHaveLength(1);
    expect(await zerarDados(repo)).toEqual({ alunos: 2, matriculas: 3, lotes: 1 });
  });
});
