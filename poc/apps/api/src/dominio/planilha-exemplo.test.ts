import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lerCsv } from './planilha/ler-csv.js';
import { validarLinhaMatricula } from './matricula.js';

const texto = readFileSync(new URL('../../../../exemplos/01-matriculas.csv', import.meta.url), 'utf8');

describe('planilha de exemplo 01-matriculas.csv', () => {
  it('tem 550 linhas válidas, sem rejeição, com CPFs distintos', () => {
    const lido = lerCsv(texto);
    if ('erro' in lido) throw new Error(lido.erro);
    expect(lido.linhas).toHaveLength(550);

    const resultados = lido.linhas.map((l) => ({ numero: l.numero, r: validarLinhaMatricula(l.valores) }));
    const rejeicoes = resultados.flatMap(({ numero, r }) => (r.ok ? [] : [`linha ${numero}: ${r.motivo}`]));
    expect(rejeicoes).toEqual([]);

    const cpfs = resultados.flatMap(({ r }) => (r.ok ? [r.dados.cpf] : []));
    expect(new Set(cpfs).size).toBe(550);
  });
});
