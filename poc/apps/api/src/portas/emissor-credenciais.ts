import type { DadosCertificadoConclusao } from '../dominio/certificado-conclusao.js';
import type { DadosCredencialEscolar } from '../dominio/credencial-escolar.js';
import type { Recebimento, TipoCredencial } from './repositorio-credenciais.js';

export class EmissorIndisponivel extends Error {
  constructor(detalhe: string) {
    super(detalhe);
    this.name = 'EmissorIndisponivel';
  }
}

export type DadosEmissao = DadosCredencialEscolar | DadosCertificadoConclusao;

export interface EmissorCredenciais {
  /** Garante a configuração no emissor e cria a oferta pre-authorized. */
  criarOferta(tipo: TipoCredencial, dados: DadosEmissao, validadeSegundos: number): Promise<{ ofertaUri: string }>;
  /** null enquanto a carteira não resgatou a oferta. */
  buscarRecebimento(tipo: TipoCredencial, idEmissao: string): Promise<Recebimento | null>;
  /** Pede ao emissor para marcar a posição na status list; repetir é seguro. */
  revogar(ref: { statusListUrl: string; statusListIndex: number; statusPurpose: string }): Promise<void>;
  /** Lê o bit da posição na status list publicada pelo emissor; qualquer falha ou formato inesperado lança EmissorIndisponivel. */
  estaRevogada(ref: { statusListUrl: string; statusListIndex: number }): Promise<boolean>;
}
