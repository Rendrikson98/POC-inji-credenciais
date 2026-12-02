import type { ConclusaoValida } from '../dominio/conclusao.js';
import type { FrequenciaValida } from '../dominio/frequencia.js';
import type { MatriculaValida, Situacao } from '../dominio/matricula.js';
import type { NotaValida } from '../dominio/nota.js';
import type { TipoPlanilha } from '../dominio/planilha/tipos.js';

export type { TipoPlanilha };

export interface ChaveMatricula {
  cpf: string;
  escola: string;
  turma: string;
}

export type RegistrosLote =
  | { tipo: 'matricula'; itens: MatriculaValida[] }
  | { tipo: 'frequencia'; itens: FrequenciaValida[] }
  | { tipo: 'notas'; itens: NotaValida[] }
  | { tipo: 'concluintes'; itens: ConclusaoValida[] };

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
  frequencias: number;
  notas: number;
  conclusoes: number;
  credenciais: number;
  alunos: number;
  matriculas: number;
  lotes: number;
  lotesEmissao: number;
}

export interface RepositorioMatriculas {
  /** Uma transação: lote e registros gravam juntos ou nada grava. aceitas = registros.itens.length; rejeitadas = rejeicoes.length. */
  gravarLote(lote: LoteNovo, registros: RegistrosLote): Promise<LoteGravado>;
  /** Situação de cada matrícula existente; a chave do Map é chaveMatricula(...). Chave sem matrícula não aparece. */
  situacoesDasMatriculas(chaves: ChaveMatricula[]): Promise<Map<string, Situacao>>;
  /** Mais recentes primeiro. */
  listarLotes(): Promise<LoteGravado[]>;
  /** Recusa (sem apagar nada) enquanto houver lote de emissão na fila ou em andamento. */
  zerar(): Promise<ResumoZerar | { recusado: string }>;
}
