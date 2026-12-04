import type { ResultadoVerificacaoCredencial } from '../dominio/validacao.js';

export interface VerificadorCredenciais {
  /** Confere a credencial inteira (assinatura, validade e revogação); lança VerificadorIndisponivel se o verificador não responder. */
  verificar(credencial: Record<string, unknown>): Promise<ResultadoVerificacaoCredencial>;
}
