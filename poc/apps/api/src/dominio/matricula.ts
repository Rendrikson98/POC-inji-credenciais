import { cpfValido, normalizarCpf } from './cpf.js';
import { contextoDaTurma } from './catalogo.js';
import { anoLetivo, data, normalizarTexto } from './planilha/valores.js';

export const COLUNAS_MATRICULA = ['cpf', 'nome', 'data_nascimento', 'escola', 'turma', 'ano_letivo', 'situacao'] as const;

export const SITUACOES = ['ativa', 'transferida', 'cancelada', 'concluida'] as const;
export type Situacao = (typeof SITUACOES)[number];

export interface MatriculaValida {
  cpf: string;
  nome: string;
  nascimento: string;
  escola: string;
  turma: string;
  anoLetivo: number;
  situacao: Situacao;
}

export type ResultadoLinha = { ok: true; dados: MatriculaValida } | { ok: false; motivo: string };

export function validarLinhaMatricula(v: Record<string, string>): ResultadoLinha {
  const vazios = COLUNAS_MATRICULA.filter((c) => !v[c]);
  if (vazios.length) return { ok: false, motivo: `Campo obrigatório vazio: ${vazios.join(', ')}.` };
  const [cpfBruto, nome, nascBruto, escolaBruta, turmaBruta, anoBruto, sitBruta] = COLUNAS_MATRICULA.map((c) => v[c]!) as [
    string, string, string, string, string, string, string,
  ];

  const cpf = normalizarCpf(cpfBruto);
  if (!cpfValido(cpf)) {
    return { ok: false, motivo: `CPF inválido: "${cpfBruto}" (precisa ter 11 dígitos e dígitos verificadores corretos).` };
  }

  const escola = escolaBruta.toUpperCase();
  const turma = turmaBruta.toUpperCase();
  if (!contextoDaTurma(escola, turma)) {
    return { ok: false, motivo: `Escola ou turma fora do catálogo: escola "${escolaBruta}", turma "${turmaBruta}".` };
  }

  const ano = anoLetivo(anoBruto);
  if (ano === null) return { ok: false, motivo: `Ano letivo inválido: "${anoBruto}".` };

  const nascimento = data(nascBruto);
  if (!nascimento) {
    return { ok: false, motivo: `Data de nascimento inválida: "${nascBruto}" (use AAAA-MM-DD ou DD/MM/AAAA).` };
  }

  const situacao = SITUACOES.find((s) => s === normalizarTexto(sitBruta));
  if (!situacao) {
    return { ok: false, motivo: `Situação inválida: "${sitBruta}" (use ativa, transferida, cancelada ou concluida).` };
  }

  return { ok: true, dados: { cpf, nome, nascimento, escola, turma, anoLetivo: ano, situacao } };
}
