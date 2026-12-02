import { sql, type Kysely } from 'kysely';
import type { MatriculaValida } from '../../dominio/matricula.js';
import type {
  LoteGravado,
  LoteNovo,
  RepositorioMatriculas,
  ResumoZerar,
} from '../../portas/repositorio-matriculas.js';

const BLOCO = 1000;

function blocos<T>(itens: T[]): T[][] {
  const saida: T[][] = [];
  for (let i = 0; i < itens.length; i += BLOCO) saida.push(itens.slice(i, i + BLOCO));
  return saida;
}

const chave = (m: { cpf: string; escola: string; turma: string }) => `${m.cpf}|${m.escola}|${m.turma}`;

/** Fica a última ocorrência de cada chave (a ordem de inserção do Map não importa). */
function ultimaPor<T>(itens: T[], f: (i: T) => string): T[] {
  return [...new Map(itens.map((i) => [f(i), i])).values()];
}

interface LinhaLote {
  id: string;
  tipo: 'matricula';
  arquivo: string;
  recebido_em: Date;
  total: number;
  aceitas: number;
  rejeitadas: number;
  novas: number;
  atualizadas: number;
  rejeicoes: LoteGravado['rejeicoes'];
}

const paraLote = (l: LinhaLote): LoteGravado => ({
  id: l.id,
  tipo: l.tipo,
  arquivo: l.arquivo,
  recebidoEm: l.recebido_em.toISOString(),
  total: l.total,
  aceitas: l.aceitas,
  rejeitadas: l.rejeitadas,
  novas: l.novas,
  atualizadas: l.atualizadas,
  rejeicoes: l.rejeicoes,
});

export class RepositorioMatriculasPostgres implements RepositorioMatriculas {
  constructor(private readonly bd: Kysely<unknown>) {}

  async gravarLote(lote: LoteNovo, matriculas: MatriculaValida[]): Promise<LoteGravado> {
    return this.bd.transaction().execute(async (tx) => {
      const alunos = ultimaPor(matriculas, (m) => m.cpf);
      const unicas = ultimaPor(matriculas, chave);

      for (const b of blocos(alunos)) {
        await sql`
          insert into aluno (cpf, nome, data_nascimento)
          select * from unnest(${b.map((a) => a.cpf)}::char(11)[], ${b.map((a) => a.nome)}::text[], ${b.map((a) => a.nascimento)}::date[])
          on conflict (cpf) do update
            set nome = excluded.nome, data_nascimento = excluded.data_nascimento, atualizado_em = now()`.execute(tx);
      }

      // chaves já existentes para os CPFs do lote
      const existentes = new Set<string>();
      for (const b of blocos(alunos)) {
        const { rows } = await sql<{ cpf: string; escola: string; turma: string }>`
          select cpf, escola, turma from matricula where cpf = any(${b.map((a) => a.cpf)}::char(11)[])`.execute(tx);
        rows.forEach((r) => existentes.add(chave(r)));
      }
      const novas = unicas.filter((m) => !existentes.has(chave(m)));
      const antigas = unicas.filter((m) => existentes.has(chave(m)));

      for (const b of blocos(novas)) {
        await sql`
          insert into matricula (numero, cpf, escola, turma, ano_letivo, situacao)
          select ano || '-' || lpad(nextval('matricula_numero_seq')::text, 6, '0'), cpf, escola, turma, ano, situacao
          from unnest(${b.map((m) => m.cpf)}::char(11)[], ${b.map((m) => m.escola)}::text[], ${b.map((m) => m.turma)}::text[],
                      ${b.map((m) => m.anoLetivo)}::int[], ${b.map((m) => m.situacao)}::text[])
            as t(cpf, escola, turma, ano, situacao)`.execute(tx);
      }
      for (const b of blocos(antigas)) {
        await sql`
          update matricula m set situacao = t.situacao, ano_letivo = t.ano, atualizada_em = now()
          from unnest(${b.map((x) => x.cpf)}::char(11)[], ${b.map((x) => x.escola)}::text[], ${b.map((x) => x.turma)}::text[],
                      ${b.map((x) => x.anoLetivo)}::int[], ${b.map((x) => x.situacao)}::text[])
            as t(cpf, escola, turma, ano, situacao)
          where m.cpf = t.cpf and m.escola = t.escola and m.turma = t.turma`.execute(tx);
      }

      const { rows } = await sql<LinhaLote>`
        insert into lote_importacao (tipo, arquivo, total, aceitas, rejeitadas, novas, atualizadas, rejeicoes)
        values (${lote.tipo}, ${lote.arquivo}, ${lote.total}, ${matriculas.length}, ${lote.rejeicoes.length},
                ${novas.length}, ${matriculas.length - novas.length}, ${JSON.stringify(lote.rejeicoes)}::jsonb)
        returning *`.execute(tx);
      return paraLote(rows[0]!);
    });
  }

  async listarLotes(): Promise<LoteGravado[]> {
    const { rows } = await sql<LinhaLote>`select * from lote_importacao order by recebido_em desc, id`.execute(this.bd);
    return rows.map(paraLote);
  }

  async zerar(): Promise<ResumoZerar> {
    return this.bd.transaction().execute(async (tx) => {
      const { rows } = await sql<{ alunos: number; matriculas: number; lotes: number }>`
        select (select count(*) from aluno)::int as alunos,
               (select count(*) from matricula)::int as matriculas,
               (select count(*) from lote_importacao)::int as lotes`.execute(tx);
      await sql`truncate lote_importacao, matricula, aluno`.execute(tx);
      await sql`alter sequence matricula_numero_seq restart`.execute(tx);
      return rows[0]!;
    });
  }
}
