import type { DadosCredencialEscolar } from '../dominio/credencial-escolar.js';
import type { Recebimento } from './repositorio-credenciais.js';

export class EmissorIndisponivel extends Error {
  constructor(detalhe: string) {
    super(detalhe);
    this.name = 'EmissorIndisponivel';
  }
}

export interface EmissorCredenciais {
  /** Garante a configuração no emissor e cria a oferta pre-authorized. */
  criarOferta(dados: DadosCredencialEscolar, validadeSegundos: number): Promise<{ ofertaUri: string }>;
  /** null enquanto a carteira não resgatou a oferta. */
  buscarRecebimento(idEmissao: string): Promise<Recebimento | null>;
  /** Pede ao emissor para marcar a posição na status list; repetir é seguro. */
  revogar(ref: { statusListUrl: string; statusListIndex: number; statusPurpose: string }): Promise<void>;
}
