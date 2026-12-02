import type { MatriculaValida } from '../dominio/matricula.js';

export type TipoPlanilha = 'matricula';

export interface Rejeicao {
  linha: number;
  motivo: string;
}

export interface LoteNovo {
  tipo: TipoPlanilha;
  arquivo: string;
  total: number;
  rejeicoes: Rejeicao[];
}

export interface LoteGravado {
  id: string; // uuid
  tipo: TipoPlanilha;
  arquivo: string;
  recebidoEm: string; // ISO
  total: number;
  aceitas: number;
  rejeitadas: number;
  novas: number;
  atualizadas: number;
  rejeicoes: Rejeicao[];
}

export interface ResumoZerar {
  alunos: number;
  matriculas: number;
  lotes: number;
}

export interface RepositorioMatriculas {
  /** Uma transação: lote e matrículas gravam juntos ou nada grava. aceitas = matriculas.length; rejeitadas = rejeicoes.length. */
  gravarLote(lote: LoteNovo, matriculas: MatriculaValida[]): Promise<LoteGravado>;
  /** Mais recentes primeiro. */
  listarLotes(): Promise<LoteGravado[]>;
  zerar(): Promise<ResumoZerar>;
}
