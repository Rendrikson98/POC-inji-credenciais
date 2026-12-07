// Verificação de uma credencial pelo serviço do Inji Verify (POST /v2/vc-verification), o mesmo que a api da POC usa
// em /validacao/arquivo. Normaliza a resposta para as dimensões da avaliação.
import { VERIFY, http } from './rede.mjs';

/** Devolve { assinatura: valida|invalida|indisponivel, revogacao: revogada|nao_revogada|indisponivel|sem_status, http, bruto }. */
export async function verificarNoVerify(cred) {
  const r = await http(VERIFY + '/v2/vc-verification', { metodo: 'POST', corpo: { verifiableCredential: JSON.stringify(cred), includeClaims: false }, timeoutMs: 20_000 });
  if (r.status !== 200 || typeof r.corpo !== 'object') return { assinatura: 'indisponivel', revogacao: 'indisponivel', http: r.status || r.erro, bruto: r.corpo ?? r.erro };
  const st = [].concat(r.corpo.statusCheck ?? r.corpo.statusChecks ?? []).find((s) => s.purpose === 'revocation');
  const revogacao = !st ? 'sem_status' : st.error != null ? 'indisponivel' : st.valid ? 'nao_revogada' : 'revogada';
  return { assinatura: r.corpo.schemaAndSignatureCheck?.valid ? 'valida' : 'invalida', revogacao, http: 200, bruto: r.corpo };
}
