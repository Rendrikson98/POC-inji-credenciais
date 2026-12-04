import type { DadosCertificadoConclusao } from '../dominio/certificado-conclusao.js';

export interface GeradorPdf {
  /** PDF A4 paisagem do certificado; o QR e o endereço levam a `urlValidacao`. */
  gerarCertificado(
    dados: DadosCertificadoConclusao,
    opcoes: { urlValidacao: string; emitidoEm: Date; emissor: string },
  ): Promise<Uint8Array>;
}
