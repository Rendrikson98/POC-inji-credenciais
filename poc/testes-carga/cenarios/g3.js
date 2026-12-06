// G3. Verificação no portal de serviços: modelo Transporte escolar (decisões 2 e 3 do design).
// Fluxo medido (fluxo_g3_validacao_*), igual à tela PedidoVerify + carteira:
//   o verificador (papel do SDK) cria a sessão no Inji Verify com a consulta DCQL do modelo, a carteira lê o pedido pelo
//   gateway e envia a VP ldp_vc (DataIntegrityProof ecdsa-rdfc-2019 assinada no k6), o SDK lê o status, e a api conclui
//   a apresentação (POST /servicos/apresentacoes). Sucesso só com decisão "aceita" e nenhum motivo.
// Carteiras: G3_CARTEIRAS (50) preparadas por seed/carteiras-g3.ts; cada iteração usa uma ao acaso (pedido e nonce novos).
// Taxa: D05 G3 (carga 5/s; pico 15/s; estresse até 50/s), em lib/perfis.js.
// Seed: node seed/seed.mjs --alunos 5000 && npx tsx seed/carteiras-g3.ts
// Rodar (de testes-carga/):  PERFIL=smoke|carga|pico|estresse k6 run cenarios/g3.js
import { SharedArray } from 'k6/data';
import { check } from 'k6';
import { montarScenarios, limites, OPCOES_BASE } from '../lib/perfis.js';
import { criarFluxo } from '../lib/fluxo.js';
import { criarResumo } from '../lib/resumo.js';
import { OPCOES_REDE } from '../lib/http.js';
import { apresentar } from '../lib/carteira.js';
import { criarSessao, statusPedido } from '../lib/verificador.js';
import { registrarErro, dcqlDoModelo, concluirApresentacao } from '../lib/poc.js';

const carteiras = new SharedArray('carteiras', () => JSON.parse(open('../.dados/carteiras-g3.json')));
const fluxo = criarFluxo('g3_validacao');
const MODELO = 'transporte';

export const options = {
  ...OPCOES_BASE, ...OPCOES_REDE,
  scenarios: montarScenarios('g3_validacao'),
  thresholds: limites([{ id: 'g3_validacao', tipo: 'interativo' }]),
};

export function setup() {
  return { dcql: dcqlDoModelo(MODELO, { tag: 'setup_' }) };
}

export default async function (d) {
  const carteira = carteiras[Math.floor(Math.random() * carteiras.length)];
  const r = await fluxo.executar(async () => {
    const s = criarSessao(d.dcql);
    await apresentar(carteira, s.requestUri);
    const st = statusPedido(s.requestId);
    if (st !== 'VP_SUBMITTED') throw new Error('status do pedido depois do envio: ' + st);
    const av = concluirApresentacao(MODELO, s.transactionId);
    if (av.decisao !== 'aceita' || (av.motivos || []).length) throw new Error(`apresentação ${av.decisao}: ${(av.motivos || []).join('; ')}`);
  });
  check(r, { 'passe verificado': (x) => x.ok });
  registrarErro('g3', r);
}

export const handleSummary = criarResumo('g3');
