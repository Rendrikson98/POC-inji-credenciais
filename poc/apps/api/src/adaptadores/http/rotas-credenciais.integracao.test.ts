import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { request } from 'node:https';
import { sql } from 'kysely';
import { afterAll, describe, expect, it } from 'vitest';
import { resgatarOferta } from '../carteira-teste/carteira-teste.js';
import { importarPlanilha } from '../../aplicacao/importar-planilha.js';
import { EmissorCertify } from '../inji-certify/emissor-certify.js';
import { criarBanco } from '../postgres/conexao.js';
import { ConsultaAlunosPostgres } from '../postgres/consulta-alunos.js';
import { RepositorioCredenciaisPostgres } from '../postgres/repositorio-credenciais.js';
import { RepositorioMatriculasPostgres } from '../postgres/repositorio-matriculas.js';
import { criarServidor } from './servidor.js';

const urlBd = process.env.DATABASE_URL ?? 'postgres://poc:poc@localhost:5435/gestao_escolar';
const certify = process.env.CERTIFY_URL ?? 'http://localhost:8190/v1/certify';
const verify = process.env.VERIFY_URL ?? 'http://localhost:8192/v1/verify';
const CERT_PEM = new URL('../../../../../infra/certs/cert.pem', import.meta.url);

/** POST no gateway local (127.0.0.1:8443) como se fosse https://emissor.poc.test, confiando no certificado da POC. */
const postNoGateway = (caminho: string) =>
  new Promise<number>((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: 8443,
        path: caminho,
        method: 'POST',
        headers: { Host: 'emissor.poc.test', 'content-type': 'application/json' },
        ca: readFileSync(CERT_PEM),
        servername: 'emissor.poc.test',
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    req.end('{}');
  });

const verificar = async (vc: unknown) => {
  const r = await fetch(`${verify}/v2/vc-verification`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ verifiableCredential: JSON.stringify(vc), includeClaims: true }),
  });
  return (await r.json()) as { allChecksSuccessful?: boolean };
};

/** Bit `indice` da status list publicada (multibase `u` + base64url de um GZIP; bit mais significativo primeiro). */
const bitDaLista = async (idLista: string, indice: number) => {
  const r = await fetch(`${certify}/credentials/status-list/${idLista}`);
  const lista = (await r.json()) as { credentialSubject: { encodedList: string } };
  const bytes = gunzipSync(Buffer.from(lista.credentialSubject.encodedList.slice(1), 'base64url'));
  return (bytes[Math.floor(indice / 8)]! >> (7 - (indice % 8))) & 1;
};

describe.skipIf(process.env.POC_TESTE_INTEGRACAO !== '1')('emissão da Credencial Escolar (ponta a ponta)', () => {
  const bd = criarBanco(urlBd);
  const repoMatriculas = new RepositorioMatriculasPostgres(bd);
  const consultaAlunos = new ConsultaAlunosPostgres(bd);
  const app = criarServidor({
    sondas: [],
    repositorioMatriculas: repoMatriculas,
    consultaAlunos,
    credenciais: {
      repo: new RepositorioCredenciaisPostgres(bd),
      emissor: new EmissorCertify(certify),
      agora: () => new Date(),
    },
  });
  afterAll(async () => {
    await app.close();
    await bd.destroy();
  });

  it('importa, emite, resgata, verifica, adultera, recusa a segunda e zera', async () => {
    await repoMatriculas.zerar();
    for (const [arquivo, tipo] of [
      ['01-matriculas.csv', 'matricula'],
      ['02-frequencia.csv', 'frequencia'],
      ['03-notas-parcial.csv', 'notas'],
      ['04-concluintes-2025.csv', 'concluintes'],
      ['05-notas-atualizacao.csv', 'notas'],
      ['06-concluintes-2026.csv', 'concluintes'],
    ] as const) {
      const conteudo = readFileSync(new URL(`../../../../../exemplos/${arquivo}`, import.meta.url), 'utf8');
      const r = await importarPlanilha(repoMatriculas, { tipo, arquivo, conteudo });
      expect(r).toHaveProperty('lote');
    }

    // As planilhas de exemplo não têm aluno com dois anos: dá a uma matrícula ativa com notas de 2026 um 2025 concluído.
    await sql`
      with alvo as (
        select m.cpf, m.numero, m.escola, m.turma from matricula m
        where m.situacao = 'ativa' and exists (select 1 from nota n where n.matricula_id = m.id)
        order by m.numero limit 1),
      antiga as (
        select a.escola, a.turma from matricula a, alvo
        where a.situacao = 'concluida' and a.ano_letivo = 2025 and (a.escola, a.turma) <> (alvo.escola, alvo.turma) limit 1),
      nova as (
        insert into matricula (numero, cpf, escola, turma, ano_letivo, situacao)
        select 'T-2025-' || alvo.cpf, alvo.cpf, antiga.escola, antiga.turma, 2025, 'concluida' from alvo, antiga
        returning id)
      insert into nota (matricula_id, ano_letivo, disciplina, nota)
      select nova.id, 2025, d.disciplina, d.nota from nova, (values ('Matemática', 8.5), ('Arte', 9)) as d (disciplina, nota)`.execute(bd);
    const { rows: alvos } = await sql<{ numero: string; cpf: string }>`
      select m.numero, m.cpf from matricula m
      where m.situacao = 'ativa' and exists (select 1 from nota n where n.matricula_id = m.id)
        and exists (select 1 from matricula x where x.cpf = m.cpf and x.numero like 'T-2025-%')
      limit 1`.execute(bd);
    expect(alvos).toHaveLength(1);
    const { numero, cpf } = alvos[0]!;

    const emitida = await app.inject({ method: 'POST', url: '/credenciais', payload: { tipo: 'escolar', matricula: numero } });
    expect(emitida.statusCode).toBe(201);
    const { id, ofertaUri, situacao } = emitida.json();
    expect(situacao).toBe('ofertada');

    const lida = await app.inject({ method: 'GET', url: `/credenciais/${id}` });
    expect(lida.json()).toMatchObject({ situacao: 'ofertada' });

    const credencial = await resgatarOferta(ofertaUri, { certifyUrl: certify });
    expect(credencial.validUntil).toBe('2026-12-31T23:59:59Z');
    expect(credencial.credentialStatus).toBeTruthy();
    const sujeito = credencial.credentialSubject as { nomeCompleto: string; historico: { anoLetivo: number }[] };
    expect(sujeito.historico.map((h) => h.anoLetivo)).toEqual([2025, 2026]);

    const recebida = await app.inject({ method: 'GET', url: `/credenciais/${id}` });
    expect(recebida.json()).toMatchObject({ situacao: 'recebida', ofertaUri: null });
    expect(recebida.json().recebidaEm).toBeTruthy();
    const doAluno = await app.inject({ method: 'GET', url: `/alunos/${cpf}/credenciais` });
    expect(doAluno.json().itens).toMatchObject([{ id, situacao: 'recebida' }]);

    expect((await verificar(credencial)).allChecksSuccessful).toBe(true);
    const adulterada = { ...credencial, credentialSubject: { ...sujeito, nomeCompleto: `${sujeito.nomeCompleto} Adulterado` } };
    expect((await verificar(adulterada)).allChecksSuccessful).toBe(false);

    const segunda = await app.inject({ method: 'POST', url: '/credenciais', payload: { tipo: 'escolar', matricula: numero } });
    expect(segunda.statusCode).toBe(409);
    expect(segunda.json().erro).toBe('A matrícula já tem uma Credencial Escolar vigente.');

    // Revogação: pedido ao Certify, status list atualizada pelo job (a cada 10 s), Verify recusa.
    const estado = credencial.credentialStatus as { statusListCredential: string; statusListIndex: string | number };
    const idLista = estado.statusListCredential.split('/').pop()!;
    const indice = Number(estado.statusListIndex);
    expect(await bitDaLista(idLista, indice)).toBe(0);
    const revogada = await app.inject({ method: 'POST', url: `/credenciais/${id}/revogacao`, payload: { motivo: 'Teste de revogação' } });
    expect(revogada.statusCode).toBe(200);
    expect(revogada.json()).toMatchObject({ situacao: 'revogada', motivoRevogacao: 'Teste de revogação' });
    expect(revogada.json().revogadaEm).toBeTruthy();
    const limite = Date.now() + 30_000;
    while ((await bitDaLista(idLista, indice)) !== 1 && Date.now() < limite) await new Promise((r) => setTimeout(r, 1000));
    expect(await bitDaLista(idLista, indice)).toBe(1);
    expect((await verificar(credencial)).allChecksSuccessful).toBe(false);

    const denovo = await app.inject({ method: 'POST', url: `/credenciais/${id}/revogacao`, payload: { motivo: 'Outra vez' } });
    expect([denovo.statusCode, denovo.json().erro]).toEqual([409, 'A credencial já está revogada.']);
    const nova = await app.inject({ method: 'POST', url: '/credenciais', payload: { tipo: 'escolar', matricula: numero } });
    expect(nova.statusCode).toBe(201);

    expect(await postNoGateway('/v1/certify/pre-authorized-data')).toBe(403);

    expect(await repoMatriculas.zerar()).toMatchObject({ credenciais: 2 });
  }, 120_000);
});
