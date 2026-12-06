// verificador.js — o papel do SDK do Inji Verify na tela (PedidoVerify.tsx): cria a sessão OID4VP e lê o status.
// Chama o Verify pela porta local (decisão 2 do design); o link do pedido aponta para o gateway, como o da tela.
import { randomBytes } from 'k6/crypto';
import { post, get, VERIFY_URL, GATEWAY } from './http.js';

export const CLIENT_ID = 'did:web:emissor.poc.test:v1:verify';
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

/** Cria a sessão (o SDK manda clientId, nonce e a consulta DCQL). Devolve { transactionId, requestId, requestUri }. */
export function criarSessao(dcqlQuery, opts = {}) {
  const r = post(VERIFY_URL + '/v2/vp-session-request',
    { clientId: CLIENT_ID, nonce: hex(randomBytes(16)), dcqlQuery },
    { name: (opts.tag || '') + 'verify_sessao', ok: [201] });
  return { transactionId: r.transactionId, requestId: r.requestId, requestUri: `${GATEWAY}/v1/verify/v2/vp-request/${r.requestId}` };
}

/** Status do pedido, como o SDK consulta antes de avisar a tela (VP_SUBMITTED depois do envio da carteira). */
export const statusPedido = (requestId) => get(`${VERIFY_URL}/vp-request/${requestId}/status`, { name: 'verify_status' }).status;
