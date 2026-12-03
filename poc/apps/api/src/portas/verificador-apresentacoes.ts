export class VerificadorIndisponivel extends Error {
  constructor(detalhe: string) {
    super(detalhe);
    this.name = 'VerificadorIndisponivel';
  }
}

export interface ResultadoVerificacao {
  credenciais: {
    credencial: Record<string, unknown>;
    assinaturaValida: boolean;
    titularValido: boolean | null;
    validadeOk: boolean;
    revogacao: { valida: boolean; erro: boolean } | null;
  }[];
}

export interface VerificadorApresentacoes {
  /** null quando o verificador não tem resultado para a transação. */
  resultado(transactionId: string): Promise<ResultadoVerificacao | null>;
}
