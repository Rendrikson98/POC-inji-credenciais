// G1. Resgate em massa da Credencial Escolar pela carteira do aluno (decisões 4 e 5 do design).
// Fluxo medido (fluxo_g1_resgate_*): oferta -> token pre-authorized -> nonce -> metadados -> credencial com prova ES256,
//   tudo pelo gateway emissor.poc.test. Sucesso só se a credencial for CredencialEscolar do CPF da oferta.
// Diferença da POC Sunbird (DECISOES.md): sem consulta por CPF+nascimento nem confirmação (o Inji não tem, E15); a api
//   descobre o recebimento pela varredura do ledger (30 s), fora do fluxo. O teardown conta os recebidos numa amostra.
// Ofertas de uso único: cada iteração usa a oferta de índice G3_CARTEIRAS + iterationInTest (as primeiras são do G3).
// Taxa: D05 G1 (carga 4,3/s; pico 13/s; estresse até 45/s), em lib/perfis.js.
// Seed: node seed/seed.mjs --alunos 5000 && npx tsx seed/carteiras-g3.ts   (--alunos 20000 no pico e no estresse)
// Rodar (de testes-carga/):  PERFIL=smoke|carga|pico|estresse k6 run cenarios/g1.js
import { SharedArray } from 'k6/data';
import exec from 'k6/execution';
import { check } from 'k6';
import { Counter, Gauge } from 'k6/metrics';
import { montarScenarios, limites, OPCOES_BASE } from '../lib/perfis.js';
import { criarFluxo } from '../lib/fluxo.js';
import { criarResumo } from '../lib/resumo.js';
import { OPCOES_REDE } from '../lib/http.js';
import { receber } from '../lib/carteira.js';
import { registrarErro, credenciaisDo } from '../lib/poc.js';

const ofertas = new SharedArray('ofertas', () => JSON.parse(open('../.dados/seed.json')).escolares);
const RESERVADAS = Number(__ENV.G3_CARTEIRAS) || 50;
const fluxo = criarFluxo('g1_resgate');
const cSemOferta = new Counter('g1_sem_oferta');
const gRecebidas = new Gauge('g1_amostra_recebidas');

export const options = {
  ...OPCOES_BASE, ...OPCOES_REDE,
  scenarios: montarScenarios('g1_resgate'),
  thresholds: limites([{ id: 'g1_resgate', tipo: 'interativo' }]),
};

export default async function () {
  const i = RESERVADAS + exec.scenario.iterationInTest;
  const e = ofertas[i];
  if (!e) cSemOferta.add(1);
  const r = await fluxo.executar(async () => {
    if (!e) throw new Error('sem oferta disponível: semeie mais alunos');
    const { credencial } = await receber(e.ofertaUri);
    const tipos = credencial.type || [];
    if (!tipos.includes('CredencialEscolar') || (credencial.credentialSubject || {}).cpf !== e.cpf) {
      throw new Error('credencial recebida não é a do aluno ' + e.cpf);
    }
  });
  check(r, { 'resgate completo': (x) => x.ok });
  registrarErro('g1', r);
}

// Amostra: das 20 primeiras ofertas usadas, quantas a api já vê como recebidas (a varredura roda a cada 30 s).
export function teardown() {
  const amostra = ofertas.slice(RESERVADAS, RESERVADAS + 20);
  const recebidas = amostra.filter((e) => credenciaisDo(e.cpf, { tag: 'teardown_' }).some((c) => c.tipo === 'escolar' && c.situacao === 'recebida')).length;
  gRecebidas.add(recebidas);
  console.log(`G1: ${recebidas} de ${amostra.length} resgates da amostra já constam como recebidos na api.`);
}

export const handleSummary = criarResumo('g1');
