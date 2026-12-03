import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { sql } from 'kysely';
import { afterAll, describe, expect, it } from 'vitest';
import { apresentar, resgatarOferta } from '../../../scripts/carteira-teste.js';
import { importarPlanilha } from '../../aplicacao/importar-planilha.js';
import { consultaDcql, MODELO_TRANSFERENCIA } from '../../dominio/apresentacao.js';
import { EmissorCertify } from '../inji-certify/emissor-certify.js';
import { DID_EMISSOR } from '../inji-certify/sonda-certify.js';
import { VerificadorVerify } from '../inji-verify/verificador-verify.js';
import { criarBanco } from '../postgres/conexao.js';
import { ConsultaAlunosPostgres } from '../postgres/consulta-alunos.js';
import { RepositorioCredenciaisPostgres } from '../postgres/repositorio-credenciais.js';
import { RepositorioLotesEmissaoPostgres } from '../postgres/repositorio-lotes-emissao.js';
import { RepositorioMatriculasPostgres } from '../postgres/repositorio-matriculas.js';
import { criarServidor } from './servidor.js';

const urlBd = process.env.DATABASE_URL ?? 'postgres://poc:poc@localhost:5435/gestao_escolar';
const certify = process.env.CERTIFY_URL ?? 'http://localhost:8190/v1/certify';
const verify = process.env.VERIFY_URL ?? 'http://localhost:8192/v1/verify';
const CLIENT_ID = 'did:web:emissor.poc.test:v1:verify';
const PASTA_CARTEIRA = fileURLToPath(new URL('../../../../../.carteira-teste/', import.meta.url));

// Primeira linha da planilha de exemplo: AL-MCZ-01, EF6A-M, 2026. O destino é AL-ARA-02 (só Fundamental).
const [cabecalho, linha] = readFileSync(new URL('../../../../../exemplos/01-matriculas.csv', import.meta.url), 'utf8')
  .trim()
  .split(/\r?\n/);
const CSV = [cabecalho, linha].join('\n');
const CPF = linha!.split(',')[0]!;
const DESTINO = 'AL-ARA-02';

const bitDaLista = async (idLista: string, indice: number) => {
  const r = await fetch(`${certify}/credentials/status-list/${idLista}`);
  const lista = (await r.json()) as { credentialSubject: { encodedList: string } };
  const bytes = gunzipSync(Buffer.from(lista.credentialSubject.encodedList.slice(1), 'base64url'));
  return (bytes[Math.floor(indice / 8)]! >> (7 - (indice % 8))) & 1;
};

// O Verify baixa o contexto do w3.org a cada leitura e às vezes falha (502 ou assinatura "inválida"): repete.
async function ate<T extends { statusCode: number }>(fazer: () => Promise<T>, bom: (r: T) => boolean): Promise<T> {
  let r = await fazer();
  for (let i = 0; i < 6 && !bom(r); i++) {
    await new Promise((x) => setTimeout(x, 3000));
    r = await fazer();
  }
  return r;
}

describe.skipIf(process.env.POC_TESTE_INTEGRACAO !== '1')('transferência na escola (ponta a ponta)', () => {
  const bd = criarBanco(urlBd);
  const repoMatriculas = new RepositorioMatriculasPostgres(bd);
  const repoCredenciais = new RepositorioCredenciaisPostgres(bd);
  const emissor = new EmissorCertify(certify);
  const agora = () => new Date();
  const app = criarServidor({
    sondas: [],
    repositorioMatriculas: repoMatriculas,
    consultaAlunos: new ConsultaAlunosPostgres(bd),
    credenciais: { repo: repoCredenciais, emissor, agora },
    lotes: {
      repo: new RepositorioLotesEmissaoPostgres(bd),
      credenciais: repoCredenciais,
      processador: { despertar: async () => {} },
      agora,
    },
    apresentacoes: { verificador: new VerificadorVerify(verify), emissorConfiavel: DID_EMISSOR, agora },
  });
  const carteiras: string[] = [];
  afterAll(async () => {
    for (const f of carteiras) rmSync(f, { force: true });
    await app.close();
    await bd.destroy();
  });

  it('confere, confirma, revoga a credencial da origem e recusa a segunda confirmação', async () => {
    await repoMatriculas.zerar();
    expect(await importarPlanilha(repoMatriculas, { tipo: 'matricula', arquivo: 'um.csv', conteudo: CSV })).toHaveProperty('lote');

    const antes = new Set(existsSync(PASTA_CARTEIRA) ? readdirSync(PASTA_CARTEIRA) : []);
    const aluno = await app.inject({ method: 'GET', url: `/alunos/${CPF}` });
    const numero = aluno.json().matriculas[0].numero as string;
    const emitida = await app.inject({ method: 'POST', url: '/credenciais', payload: { tipo: 'escolar', matricula: numero } });
    expect(emitida.statusCode).toBe(201);
    const credencial = await resgatarOferta(emitida.json().ofertaUri, { certifyUrl: certify });
    const novo = readdirSync(PASTA_CARTEIRA).filter((f) => !antes.has(f));
    expect(novo).toHaveLength(1);
    const arquivo = join(PASTA_CARTEIRA, novo[0]!);
    carteiras.push(arquivo);

    const sessao = await fetch(`${verify}/v2/vp-session-request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientId: CLIENT_ID, dcqlQuery: consultaDcql(MODELO_TRANSFERENCIA) }),
    });
    expect(sessao.status).toBe(201);
    const { requestId, transactionId } = (await sessao.json()) as { requestId: string; transactionId: string };
    const link =
      `openid4vp://authorize?client_id=${encodeURIComponent(CLIENT_ID)}` +
      `&request_uri=${encodeURIComponent(`https://emissor.poc.test/v1/verify/v2/vp-request/${requestId}`)}`;
    await apresentar(link, { verifyUrl: verify, arquivo });

    // Conferência e confirmação leem o mesmo transactionId: prova que o resultado pode ser relido.
    const conf = await ate(
      () => app.inject({ method: 'POST', url: '/escola/transferencias/conferencia', payload: { escola: DESTINO, transactionId } }),
      (r) => r.statusCode === 200 && r.json().decisao === 'aceita',
    );
    expect(conf.statusCode).toBe(200);
    expect(conf.json()).toMatchObject({
      decisao: 'aceita',
      motivos: [],
      origem: { numero, escola: 'AL-MCZ-01', turma: 'EF6A-M', anoLetivo: 2026 },
      sugerida: 'EF6A-M',
    });

    const corpo = { escola: DESTINO, transactionId, turma: 'EF6A-M' };
    const res = await ate(
      () => app.inject({ method: 'POST', url: '/escola/transferencias', payload: corpo }),
      (r) => r.statusCode === 201,
    );
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      matricula: { escola: DESTINO, turma: 'EF6A-M', anoLetivo: 2026, situacao: 'ativa' },
      origem: { numero, situacao: 'transferida' },
      revogacao: 'revogada',
    });

    const { rows } = await sql<{ numero: string; escola: string; situacao: string }>`
      select numero, escola, situacao from matricula order by numero`.execute(bd);
    expect(rows.map((m) => [m.escola, m.situacao])).toEqual([
      ['AL-MCZ-01', 'transferida'],
      [DESTINO, 'ativa'],
    ]);
    const emissoes = await repoCredenciais.listarPorCpf(CPF);
    expect(emissoes.map((e) => [e.numeroMatricula, e.situacao, e.motivoRevogacao])).toEqual([
      [numero, 'revogada', 'Transferência para Escola Municipal Rio Coruripe'],
    ]);

    // A status list do Certify é atualizada por um job (a cada ~10 s).
    const estado = credencial.credentialStatus as { statusListCredential: string; statusListIndex: string | number };
    const idLista = estado.statusListCredential.split('/').pop()!;
    const limite = Date.now() + 40_000;
    while ((await bitDaLista(idLista, Number(estado.statusListIndex))) !== 1 && Date.now() < limite) {
      await new Promise((x) => setTimeout(x, 1000));
    }
    expect(await bitDaLista(idLista, Number(estado.statusListIndex))).toBe(1);

    const repetida = await ate(
      () => app.inject({ method: 'POST', url: '/escola/transferencias', payload: corpo }),
      (r) => r.statusCode !== 502,
    );
    expect([repetida.statusCode, repetida.json().erro]).toEqual([409, expect.stringContaining('A matrícula de origem não está ativa.')]);

    await repoMatriculas.zerar();
  }, 120_000);
});
