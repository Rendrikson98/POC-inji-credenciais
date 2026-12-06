import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { sql } from 'kysely';
import { afterAll, describe, expect, it } from 'vitest';
import { apresentar, resgatarOferta } from '../carteira-teste/carteira-teste.js';
import { importarPlanilha } from '../../aplicacao/importar-planilha.js';
import { consultaDcql, MODELO_CERTIFICADO, MODELO_TRANSFERENCIA } from '../../dominio/apresentacao.js';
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
    await new RepositorioLotesEmissaoPostgres(bd).definirChave('escolar', false); // lote automático ficaria na fila e travaria o zerar
    expect(await repoMatriculas.zerar()).not.toHaveProperty('recusado');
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

// Isabela (11122230966): 9º ano A da manhã em 2025, concluinte na planilha 04.
const CPF_CONCLUINTE = '11122230966';
const lerExemplo = (nome: string, cpf: string) => {
  const [cab, ...linhas] = readFileSync(new URL(`../../../../../exemplos/${nome}`, import.meta.url), 'utf8').trim().split(/\r?\n/);
  return [cab, linhas.find((l) => l.startsWith(cpf))].join('\n');
};

describe.skipIf(process.env.POC_TESTE_INTEGRACAO !== '1')('matrícula com certificado (ponta a ponta)', () => {
  const bd = criarBanco(urlBd);
  const repoMatriculas = new RepositorioMatriculasPostgres(bd);
  const repoCredenciais = new RepositorioCredenciaisPostgres(bd);
  const agora = () => new Date();
  const app = criarServidor({
    sondas: [],
    repositorioMatriculas: repoMatriculas,
    consultaAlunos: new ConsultaAlunosPostgres(bd),
    credenciais: { repo: repoCredenciais, emissor: new EmissorCertify(certify), agora },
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

  const resgatar = async (ofertaUri: string) => {
    const antes = new Set(existsSync(PASTA_CARTEIRA) ? readdirSync(PASTA_CARTEIRA) : []);
    const credencial = await resgatarOferta(ofertaUri, { certifyUrl: certify });
    const novo = readdirSync(PASTA_CARTEIRA).filter((f) => !antes.has(f));
    expect(novo).toHaveLength(1);
    const arquivo = join(PASTA_CARTEIRA, novo[0]!);
    carteiras.push(arquivo);
    return { credencial, arquivo };
  };

  it('emite e resgata o certificado, revoga a Credencial Escolar e matricula na série seguinte', async () => {
    await new RepositorioLotesEmissaoPostgres(bd).definirChave('escolar', false);
    expect(await repoMatriculas.zerar()).not.toHaveProperty('recusado');
    await importarPlanilha(repoMatriculas, { tipo: 'matricula', arquivo: 'm.csv', conteudo: lerExemplo('01-matriculas.csv', CPF_CONCLUINTE) });
    // Histórico com 8 notas (uma é 8.1): a prova do titular precisa conferir com listas e decimais (contexto v2).
    for (const [tipo, nome] of [['frequencia', '02-frequencia.csv'], ['notas', '03-notas-parcial.csv']] as const) {
      const [cab, ...linhas] = readFileSync(new URL(`../../../../../exemplos/${nome}`, import.meta.url), 'utf8').trim().split(/\r?\n/);
      const conteudo = [cab, ...linhas.filter((l) => l.startsWith(CPF_CONCLUINTE + ','))].join('\n');
      await importarPlanilha(repoMatriculas, { tipo, arquivo: nome, conteudo });
    }
    const aluno = await app.inject({ method: 'GET', url: `/alunos/${CPF_CONCLUINTE}` });
    const numero = aluno.json().matriculas[0].numero as string;

    const escolar = await app.inject({ method: 'POST', url: '/credenciais', payload: { tipo: 'escolar', matricula: numero } });
    expect([escolar.statusCode, escolar.json().erro]).toEqual([201, undefined]);
    const { credencial: credEscolar } = await resgatar(escolar.json().ofertaUri);

    // Ainda ativa: o certificado é recusado; depois da planilha de concluintes, é emitido.
    const cedo = await app.inject({ method: 'POST', url: '/credenciais', payload: { tipo: 'certificado', matricula: numero } });
    expect([cedo.statusCode, cedo.json().erro]).toEqual([409, 'Só matrícula concluída recebe o Certificado de Conclusão.']);
    expect(await importarPlanilha(repoMatriculas, { tipo: 'concluintes', arquivo: 'c.csv', conteudo: lerExemplo('04-concluintes-2025.csv', CPF_CONCLUINTE) })).toHaveProperty('lote');

    const emitido = await app.inject({ method: 'POST', url: '/credenciais', payload: { tipo: 'certificado', matricula: numero } });
    expect([emitido.statusCode, emitido.json().erro]).toEqual([201, undefined]);
    expect(emitido.json()).toMatchObject({ tipo: 'certificado', situacao: 'ofertada', revogacao: 'revogada' });
    const repetido = await app.inject({ method: 'POST', url: '/credenciais', payload: { tipo: 'certificado', matricula: numero } });
    expect([repetido.statusCode, repetido.json().erro]).toEqual([409, 'A matrícula já tem um Certificado de Conclusão vigente.']);

    const { credencial: certificado, arquivo } = await resgatar(emitido.json().ofertaUri);
    expect(certificado.type).toEqual(['VerifiableCredential', 'CertificadoConclusao']);
    expect(certificado).not.toHaveProperty('validUntil');
    expect(certificado.credentialSubject).toMatchObject({ numeroMatricula: numero, dataConclusao: '2025-12-12', serie: '9º ano' });

    const lista = await app.inject({ method: 'GET', url: `/alunos/${CPF_CONCLUINTE}/credenciais` });
    const itens = lista.json().itens as { tipo: string; situacao: string; motivoRevogacao: string | null }[];
    expect(itens.map((e) => [e.tipo, e.situacao, e.motivoRevogacao]).sort()).toEqual([
      ['certificado', 'recebida', null],
      ['escolar', 'revogada', 'Certificado de Conclusão emitido'],
    ]);

    // A status list do Certify é atualizada por um job (a cada ~10 s).
    const estado = credEscolar.credentialStatus as { statusListCredential: string; statusListIndex: string | number };
    const idLista = estado.statusListCredential.split('/').pop()!;
    const limite = Date.now() + 40_000;
    while ((await bitDaLista(idLista, Number(estado.statusListIndex))) !== 1 && Date.now() < limite) {
      await new Promise((x) => setTimeout(x, 1000));
    }
    expect(await bitDaLista(idLista, Number(estado.statusListIndex))).toBe(1);

    const sessao = await fetch(`${verify}/v2/vp-session-request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientId: CLIENT_ID, dcqlQuery: consultaDcql(MODELO_CERTIFICADO) }),
    });
    expect(sessao.status).toBe(201);
    const { requestId, transactionId } = (await sessao.json()) as { requestId: string; transactionId: string };
    const link =
      `openid4vp://authorize?client_id=${encodeURIComponent(CLIENT_ID)}` +
      `&request_uri=${encodeURIComponent(`https://emissor.poc.test/v1/verify/v2/vp-request/${requestId}`)}`;
    await apresentar(link, { verifyUrl: verify, arquivo });

    const DESTINO_CERT = 'AL-MCZ-03';
    const conf = await ate(
      () => app.inject({ method: 'POST', url: '/escola/certificados/conferencia', payload: { escola: DESTINO_CERT, transactionId } }),
      (r) => r.statusCode === 200 && r.json().decisao === 'aceita',
    );
    expect(conf.json()).toMatchObject({
      decisao: 'aceita',
      motivos: [],
      origem: { numero, escola: 'AL-MCZ-01', turma: 'EF9A-M', anoLetivo: 2025, serie: '9º ano' },
      anoLetivo: 2026,
      sugerida: 'EM1A-M',
    });

    const corpo = { escola: DESTINO_CERT, transactionId, turma: 'EM1A-M' };
    const res = await ate(
      () => app.inject({ method: 'POST', url: '/escola/certificados', payload: corpo }),
      (r) => r.statusCode === 201,
    );
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ escola: DESTINO_CERT, turma: 'EM1A-M', anoLetivo: 2026, situacao: 'ativa' });

    const { rows } = await sql<{ numero: string; escola: string; ano_letivo: number; situacao: string }>`
      select numero, escola, ano_letivo, situacao from matricula order by ano_letivo`.execute(bd);
    expect(rows.map((m) => [m.escola, m.ano_letivo, m.situacao])).toEqual([
      ['AL-MCZ-01', 2025, 'concluida'],
      [DESTINO_CERT, 2026, 'ativa'],
    ]);
    const depois = await app.inject({ method: 'GET', url: `/alunos/${CPF_CONCLUINTE}/credenciais` });
    expect((depois.json().itens as { tipo: string; situacao: string }[]).find((e) => e.tipo === 'certificado')?.situacao).toBe('recebida');

    const repetida = await ate(
      () => app.inject({ method: 'POST', url: '/escola/certificados', payload: corpo }),
      (r) => r.statusCode !== 502,
    );
    expect([repetida.statusCode, repetida.json().erro]).toEqual([409, expect.stringContaining('O aluno já tem matrícula ativa em 2026.')]);
    const { rows: total } = await sql<{ n: number }>`select count(*)::int as n from matricula`.execute(bd);
    expect(total[0]!.n).toBe(2);

    await repoMatriculas.zerar();
  }, 180_000);
});
