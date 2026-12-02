import type { Situacao } from '../dominio/matricula.js';

export type TipoCredencial = 'escolar';
export type SituacaoEmissao = 'ofertada' | 'recebida' | 'expirada' | 'revogada' | 'substituida';

export interface Emissao {
  id: string;
  tipo: TipoCredencial;
  matriculaId: string;
  numeroMatricula: string;
  cpf: string;
  situacao: SituacaoEmissao;
  ofertaUri: string;
  expiraEm: Date;
  emitidaEm: Date;
  recebidaEm: Date | null;
  revogadaEm: Date | null;
  motivoRevogacao: string | null;
  credentialId: string | null;
  statusListUrl: string | null;
  statusListIndex: number | null;
  statusPurpose: string | null;
  dados: unknown;
  desatualizada: boolean;
}

export interface NovaEmissao {
  id: string;
  tipo: TipoCredencial;
  matriculaId: string;
  ofertaUri: string;
  expiraEm: Date;
  dados: unknown;
}

/** Vem do ledger do Certify; o que o ledger não trouxer fica null. */
export interface Recebimento {
  credentialId: string;
  recebidaEm: Date;
  statusListUrl: string | null;
  statusListIndex: number | null;
  statusPurpose: string | null;
}

export interface MatriculaParaEmissao {
  id: string;
  numero: string;
  cpf: string;
  escola: string;
  turma: string;
  anoLetivo: number;
  situacao: Situacao;
}

export interface RepositorioCredenciais {
  matriculaPorNumero(numero: string): Promise<MatriculaParaEmissao | null>;
  registrar(nova: NovaEmissao): Promise<Emissao>;
  obter(id: string): Promise<Emissao | null>;
  /** Mais recentes primeiro. */
  listarPorCpf(cpf: string): Promise<Emissao[]>;
  /** true se há uma 'recebida' ou uma 'ofertada' ainda no prazo (expira_em >= agora). */
  vigenteDaMatricula(matriculaId: string, tipo: TipoCredencial, agora: Date): Promise<boolean>;
  /** Matrículas ativas sem emissão vigente (mesma regra de vigenteDaMatricula), por número. */
  matriculasElegiveis(tipo: TipoCredencial, agora: Date): Promise<{ id: string; numero: string }[]>;
  /** Emissões 'ofertada' (mesmo vencidas) e 'substituida' no prazo, mais antigas primeiro. */
  listarOfertadas(): Promise<Emissao[]>;
  /** Vigentes (mesma regra de vigenteDaMatricula) ainda não marcadas como desatualizadas. */
  listarVigentes(tipo: TipoCredencial, agora: Date): Promise<Emissao[]>;
  marcarDesatualizadas(ids: string[]): Promise<void>;
  /** Só altera emissão 'ofertada'; false se outra situação. */
  marcarSubstituida(id: string): Promise<boolean>;
  vigenteDesatualizadaDaMatricula(matriculaId: string, tipo: TipoCredencial, agora: Date): Promise<Emissao | null>;
  /** Matrículas ativas com emissão vigente desatualizada, por número. */
  matriculasDesatualizadas(tipo: TipoCredencial, agora: Date): Promise<{ id: string; numero: string }[]>;
  marcarRecebida(id: string, recebimento: Recebimento): Promise<void>;
  marcarExpirada(id: string): Promise<void>;
  /** Só altera emissão 'recebida' ou 'substituida'; false se outra situação (ex.: já revogada). */
  marcarRevogada(id: string, r: { revogadaEm: Date; motivo: string }): Promise<boolean>;
}
