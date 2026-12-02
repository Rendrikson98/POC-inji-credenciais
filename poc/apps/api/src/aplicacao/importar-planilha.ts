import { COLUNAS_MATRICULA, validarLinhaMatricula, type MatriculaValida } from '../dominio/matricula.js';
import { colunasFaltando, lerCsv } from '../dominio/planilha/ler-csv.js';
import type { LoteGravado, Rejeicao, RepositorioMatriculas, TipoPlanilha } from '../portas/repositorio-matriculas.js';

export type ResultadoImportacao = { recusada: string; colunasFaltando?: string[] } | { lote: LoteGravado };

export async function importarPlanilha(
  repo: RepositorioMatriculas,
  entrada: { tipo: TipoPlanilha; arquivo: string; conteudo: string },
): Promise<ResultadoImportacao> {
  const csv = lerCsv(entrada.conteudo);
  if ('erro' in csv) return { recusada: csv.erro };
  const faltando = colunasFaltando(COLUNAS_MATRICULA, csv.colunas);
  if (faltando.length) return { recusada: `Faltam colunas: ${faltando.join(', ')}.`, colunasFaltando: faltando };

  const validas: MatriculaValida[] = [];
  const rejeicoes: Rejeicao[] = [];
  for (const { numero, valores } of csv.linhas) {
    const r = validarLinhaMatricula(valores);
    if (r.ok) validas.push(r.dados);
    else rejeicoes.push({ linha: numero, motivo: r.motivo });
  }
  const lote = await repo.gravarLote(
    { tipo: entrada.tipo, arquivo: entrada.arquivo, total: csv.linhas.length, rejeicoes },
    validas,
  );
  return { lote };
}
