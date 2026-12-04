import { z } from 'zod';
import {
  VerificadorIndisponivel,
  type ResultadoVerificacao,
  type VerificadorApresentacoes,
} from '../../portas/verificador-apresentacoes.js';
import type { ResultadoVerificacaoCredencial } from '../../dominio/validacao.js';
import type { VerificadorCredenciais } from '../../portas/verificador-credenciais.js';
import { descreverErroRede } from '../http-cliente/erro-rede.js';

const Verificacao = z.object({ valid: z.boolean() });
const RespostaVerify = z.object({
  credentialResults: z.array(
    z.object({
      verifiableCredential: z.string(),
      schemaAndSignatureCheck: Verificacao,
      expiryCheck: Verificacao,
      holderProofCheck: Verificacao.nullish(),
      statusCheck: z
        .array(z.object({ purpose: z.string(), valid: z.boolean(), error: z.unknown().nullish() }))
        .nullish(),
    }),
  ),
});

const RespostaCredencial = z.object({
  schemaAndSignatureCheck: Verificacao,
  expiryCheck: Verificacao.nullish(),
  statusCheck: z
    .array(z.object({ purpose: z.string(), valid: z.boolean(), error: z.unknown().nullish() }))
    .nullish(),
});

// 404 sem submissão (NO_VP_SUBMISSION) e id desconhecido (INVALID_TRANSACTION_ID) viram null.
export class VerificadorVerify implements VerificadorApresentacoes, VerificadorCredenciais {
  constructor(
    private readonly urlBase: string,
    private readonly buscar: typeof fetch = fetch,
  ) {}

  async verificar(credencial: Record<string, unknown>): Promise<ResultadoVerificacaoCredencial> {
    let resposta: Response;
    let texto: string;
    try {
      resposta = await this.buscar(`${this.urlBase}/v2/vc-verification`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ verifiableCredential: JSON.stringify(credencial), includeClaims: false }),
        signal: AbortSignal.timeout(10_000),
      });
      texto = await resposta.text();
    } catch (erro) {
      throw new VerificadorIndisponivel(descreverErroRede(erro));
    }
    if (resposta.status !== 200) throw new VerificadorIndisponivel(`HTTP ${resposta.status}`);
    try {
      const r = RespostaCredencial.parse(JSON.parse(texto));
      const revogacao = r.statusCheck?.find((s) => s.purpose === 'revocation');
      return {
        assinaturaValida: r.schemaAndSignatureCheck.valid,
        // Sem expiryCheck (credencial sem validade) não há o que vencer.
        validadeOk: r.expiryCheck?.valid ?? true,
        revogacao: revogacao ? { valida: revogacao.valid, erro: revogacao.error != null } : null,
      };
    } catch {
      throw new VerificadorIndisponivel('resposta inválida do verificador');
    }
  }

  async resultado(transactionId: string): Promise<ResultadoVerificacao | null> {
    let resposta: Response;
    let texto: string;
    try {
      resposta = await this.buscar(`${this.urlBase}/v2/vp-results/${encodeURIComponent(transactionId)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(10_000),
      });
      texto = await resposta.text();
    } catch (erro) {
      throw new VerificadorIndisponivel(descreverErroRede(erro));
    }
    if (resposta.status === 404) return null;
    if (resposta.status !== 200) throw new VerificadorIndisponivel(`HTTP ${resposta.status}`);

    try {
      const dto = RespostaVerify.parse(JSON.parse(texto));
      return {
        credenciais: dto.credentialResults.map((r) => {
          const revogacao = r.statusCheck?.find((s) => s.purpose === 'revocation');
          return {
            credencial: z.record(z.string(), z.unknown()).parse(JSON.parse(r.verifiableCredential)),
            assinaturaValida: r.schemaAndSignatureCheck.valid,
            titularValido: r.holderProofCheck?.valid ?? null,
            validadeOk: r.expiryCheck.valid,
            revogacao: revogacao ? { valida: revogacao.valid, erro: revogacao.error != null } : null,
          };
        }),
      };
    } catch {
      throw new VerificadorIndisponivel('resposta inválida do verificador');
    }
  }
}
