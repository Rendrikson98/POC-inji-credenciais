import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { apresentar, resgatarOferta } from '../../../scripts/carteira-teste.js';
import { importarPlanilha } from '../../aplicacao/importar-planilha.js';
import { consultaDcql, MODELOS } from '../../dominio/apresentacao.js';
import { EmissorCertify } from '../inji-certify/emissor-certify.js';
import { DID_EMISSOR } from '../inji-certify/sonda-certify.js';
import { VerificadorVerify } from '../inji-verify/verificador-verify.js';
import { criarBanco } from '../postgres/conexao.js';
import { ConsultaAlunosPostgres } from '../postgres/consulta-alunos.js';
import { RepositorioCredenciaisPostgres } from '../postgres/repositorio-credenciais.js';
import { RepositorioMatriculasPostgres } from '../postgres/repositorio-matriculas.js';
import { criarServidor } from './servidor.js';

const urlBd = process.env.DATABASE_URL ?? 'postgres://poc:poc@localhost:5435/gestao_escolar';
const certify = process.env.CERTIFY_URL ?? 'http://localhost:8190/v1/certify';
const verify = process.env.VERIFY_URL ?? 'http://localhost:8192/v1/verify';
const CLIENT_ID = 'did:web:emissor.poc.test:v1:verify';
const PASTA_CARTEIRA = fileURLToPath(new URL('../../../../../.carteira-teste/', import.meta.url));

// Três alunos da planilha de exemplo: dois de 2026 e um de 2025 (credencial já vencida).
const [cabecalho, ...linhas] = readFileSync(new URL('../../../../../exemplos/01-matriculas.csv', import.meta.url), 'utf8')
  .trim()
  .split(/\r?\n/);
const CSV = [cabecalho, linhas[0], linhas[1], linhas[2]!.replace(',2026,', ',2025,')].join('\n');
const CPFS = linhas.slice(0, 3).map((l) => l.split(',')[0]!);

const bitDaLista = async (idLista: string, indice: number) => {
  const r = await fetch(`${certify}/credentials/status-list/${idLista}`);
  const lista = (await r.json()) as { credentialSubject: { encodedList: string } };
  const bytes = gunzipSync(Buffer.from(lista.credentialSubject.encodedList.slice(1), 'base64url'));
  return (bytes[Math.floor(indice / 8)]! >> (7 - (indice % 8))) & 1;
};

describe.skipIf(process.env.POC_TESTE_INTEGRACAO !== '1')('apresentação a um serviço (ponta a ponta)', () => {
  const bd = criarBanco(urlBd);
  const repoMatriculas = new RepositorioMatriculasPostgres(bd);
  const app = criarServidor({
    sondas: [],
    repositorioMatriculas: repoMatriculas,
    consultaAlunos: new ConsultaAlunosPostgres(bd),
    credenciais: {
      repo: new RepositorioCredenciaisPostgres(bd),
      emissor: new EmissorCertify(certify),
      agora: () => new Date(),
    },
    apresentacoes: { verificador: new VerificadorVerify(verify), emissorConfiavel: DID_EMISSOR, agora: () => new Date() },
  });
  const carteiras: string[] = [];
  afterAll(async () => {
    for (const f of carteiras) rmSync(f, { force: true });
    await app.close();
    await bd.destroy();
  });

  /** Emite e resgata de imediato (a oferta expira em minutos). */
  async function emitirEResgatar(cpf: string) {
    const antes = new Set(existsSync(PASTA_CARTEIRA) ? readdirSync(PASTA_CARTEIRA) : []);
    const aluno = await app.inject({ method: 'GET', url: `/alunos/${cpf}` });
    const numero = aluno.json().matriculas[0].numero as string;
    const emitida = await app.inject({ method: 'POST', url: '/credenciais', payload: { tipo: 'escolar', matricula: numero } });
    expect(emitida.statusCode).toBe(201);
    const credencial = await resgatarOferta(emitida.json().ofertaUri, { certifyUrl: certify });
    const novo = readdirSync(PASTA_CARTEIRA).filter((f) => !antes.has(f));
    expect(novo).toHaveLength(1);
    const arquivo = join(PASTA_CARTEIRA, novo[0]!);
    carteiras.push(arquivo);
    return { id: emitida.json().id as string, credencial, arquivo };
  }

  /** Faz o papel do SDK: cria a sessão, monta o link do QR, apresenta com a carteira de teste e pede o resultado. */
  async function apresentarAoModelo(idModelo: string, arquivo: string) {
    const modelo = MODELOS.find((m) => m.id === idModelo)!;
    const sessao = await fetch(`${verify}/v2/vp-session-request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientId: CLIENT_ID, dcqlQuery: consultaDcql(modelo) }),
    });
    expect(sessao.status).toBe(201);
    const { requestId, transactionId } = (await sessao.json()) as { requestId: string; transactionId: string };
    const link =
      `openid4vp://authorize?client_id=${encodeURIComponent(CLIENT_ID)}` +
      `&request_uri=${encodeURIComponent(`https://emissor.poc.test/v1/verify/v2/vp-request/${requestId}`)}`;
    await apresentar(link, { verifyUrl: verify, arquivo });
    const res = await app.inject({ method: 'POST', url: '/servicos/apresentacoes', payload: { modelo: idModelo, transactionId } });
    expect(res.statusCode).toBe(200);
    return res.json() as { decisao: string; motivos: string[]; campos: { rotulo: string; valor: unknown }[] };
  }

  it('aceita, recusa revogada, recusa vencida e aceita o transporte', async () => {
    await repoMatriculas.zerar();
    const r = await importarPlanilha(repoMatriculas, { tipo: 'matricula', arquivo: 'tres.csv', conteudo: CSV });
    expect(r).toHaveProperty('lote');

    const a = await emitirEResgatar(CPFS[0]!);
    const b = await emitirEResgatar(CPFS[1]!);
    const c = await emitirEResgatar(CPFS[2]!);

    const ok = await apresentarAoModelo('biblioteca', a.arquivo);
    expect(ok).toMatchObject({ decisao: 'aceita', motivos: [] });
    expect(ok.campos.map((x) => x.rotulo)).toEqual(['Nome', 'Escola', 'Ano letivo', 'Situação da matrícula']);
    expect(ok.campos.at(-1)!.valor).toBe('ATIVA');

    const transporte = await apresentarAoModelo('transporte', a.arquivo);
    expect(transporte.decisao).toBe('aceita');
    expect(transporte.campos).toHaveLength(6);
    expect(transporte.campos.every((x) => x.valor !== null)).toBe(true);

    // Revogação: a status list é atualizada pelo job do Certify (a cada ~10 s).
    const estado = b.credencial.credentialStatus as { statusListCredential: string; statusListIndex: string | number };
    const idLista = estado.statusListCredential.split('/').pop()!;
    const indice = Number(estado.statusListIndex);
    const rev = await app.inject({ method: 'POST', url: `/credenciais/${b.id}/revogacao`, payload: { motivo: 'Teste' } });
    expect(rev.statusCode).toBe(200);
    const limite = Date.now() + 40_000;
    while ((await bitDaLista(idLista, indice)) !== 1 && Date.now() < limite) await new Promise((x) => setTimeout(x, 1000));
    const revogada = await apresentarAoModelo('biblioteca', b.arquivo);
    expect(revogada.decisao).toBe('recusada');
    expect(revogada.motivos).toContain('Credencial revogada pelo emissor.');

    const vencida = await apresentarAoModelo('biblioteca', c.arquivo);
    expect(vencida.decisao).toBe('recusada');
    expect(vencida.motivos).toContain('Credencial fora da validade.');

    await repoMatriculas.zerar();
  }, 180_000);
});
