import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { resgatarOferta } from '../carteira-teste/carteira-teste.js';
import { importarPlanilha } from '../../aplicacao/importar-planilha.js';
import { EmissorCertify } from '../inji-certify/emissor-certify.js';
import { DID_EMISSOR } from '../inji-certify/sonda-certify.js';
import { VerificadorVerify } from '../inji-verify/verificador-verify.js';
import { GeradorPdfCertificado } from '../pdf/certificado-pdf.js';
import { criarBanco } from '../postgres/conexao.js';
import { ConsultaAlunosPostgres } from '../postgres/consulta-alunos.js';
import { RepositorioCredenciaisPostgres } from '../postgres/repositorio-credenciais.js';
import { RepositorioLotesEmissaoPostgres } from '../postgres/repositorio-lotes-emissao.js';
import { RepositorioMatriculasPostgres } from '../postgres/repositorio-matriculas.js';
import { criarServidor } from './servidor.js';

const urlBd = process.env.DATABASE_URL ?? 'postgres://poc:poc@localhost:5435/gestao_escolar';
const certify = process.env.CERTIFY_URL ?? 'http://localhost:8190/v1/certify';
const verify = process.env.VERIFY_URL ?? 'http://localhost:8192/v1/verify';
const PASTA_CARTEIRA = fileURLToPath(new URL('../../../../../.carteira-teste/', import.meta.url));
const CPF = '11122230966';
const URL_VALIDACAO = 'http://localhost:5173/validar';

const lerExemplo = (nome: string) => {
  const [cab, ...linhas] = readFileSync(new URL(`../../../../../exemplos/${nome}`, import.meta.url), 'utf8').trim().split(/\r?\n/);
  return [cab, linhas.find((l) => l.startsWith(CPF))].join('\n');
};

describe.skipIf(process.env.POC_TESTE_INTEGRACAO !== '1')('PDF e validação pública (ponta a ponta)', () => {
  const bd = criarBanco(urlBd);
  const repoMatriculas = new RepositorioMatriculasPostgres(bd);
  const repoCredenciais = new RepositorioCredenciaisPostgres(bd);
  const verificador = new VerificadorVerify(verify);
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
    certificados: { gerador: new GeradorPdfCertificado(), verificador, emissorConfiavel: DID_EMISSOR, urlValidacao: URL_VALIDACAO },
  });
  const carteiras: string[] = [];
  afterAll(async () => {
    for (const f of carteiras) rmSync(f, { force: true });
    await app.close();
    await bd.destroy();
  });

  const validarArquivo = (credencial: unknown) => app.inject({ method: 'POST', url: '/validacao/arquivo', payload: { credencial } as object });
  // O Verify às vezes falha ao ler contextos remotos; repete até a resposta esperada ou o limite.
  async function ate<T>(fazer: () => Promise<T>, bom: (r: T) => boolean, limiteMs = 40_000): Promise<T> {
    const limite = Date.now() + limiteMs;
    let r = await fazer();
    while (!bom(r) && Date.now() < limite) {
      await new Promise((x) => setTimeout(x, 2000));
      r = await fazer();
    }
    return r;
  }

  it('gera o PDF, valida por id e pelo arquivo e vê a revogação nos dois caminhos', async () => {
    await repoMatriculas.zerar();
    await importarPlanilha(repoMatriculas, { tipo: 'matricula', arquivo: 'm.csv', conteudo: lerExemplo('01-matriculas.csv') });
    expect(await importarPlanilha(repoMatriculas, { tipo: 'concluintes', arquivo: 'c.csv', conteudo: lerExemplo('04-concluintes-2025.csv') })).toHaveProperty('lote');
    const numero = (await app.inject({ method: 'GET', url: `/alunos/${CPF}` })).json().matriculas[0].numero as string;

    const emitido = await app.inject({ method: 'POST', url: '/credenciais', payload: { tipo: 'certificado', matricula: numero } });
    expect(emitido.statusCode).toBe(201);
    const id = emitido.json().id as string;

    // Antes do resgate: oferta no prazo é válida e já tem PDF.
    expect((await app.inject({ method: 'GET', url: `/validacao/${id}` })).json().situacao).toBe('valido');

    const antes = new Set(existsSync(PASTA_CARTEIRA) ? readdirSync(PASTA_CARTEIRA) : []);
    const credencial = await resgatarOferta(emitido.json().ofertaUri, { certifyUrl: certify });
    carteiras.push(...readdirSync(PASTA_CARTEIRA).filter((f) => !antes.has(f)).map((f) => join(PASTA_CARTEIRA, f)));

    const pdf = await app.inject({ method: 'GET', url: `/credenciais/${id}/pdf?download=1` });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toBe(`attachment; filename="certificado-${numero}.pdf"`);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');

    const porId = await app.inject({ method: 'GET', url: `/validacao/${id}` });
    expect(porId.json()).toMatchObject({ situacao: 'valido', tipo: 'CertificadoConclusao', emissor: DID_EMISSOR, dados: { serie: '9º ano', dataConclusao: '2025-12-12' } });
    expect(porId.json().dados.cpf).toBe('***.222.309-**');

    const arquivo = await ate(() => validarArquivo(credencial), (r) => r.statusCode === 200 && r.json().situacao === 'valido');
    expect(arquivo.json()).toMatchObject({ situacao: 'valido', dados: { cpf: '***.222.309-**', dataConclusao: '2025-12-12' } });

    const adulterada = structuredClone(credencial) as { credentialSubject: Record<string, unknown> };
    adulterada.credentialSubject['dataConclusao'] = '2020-01-01';
    const r = await ate(() => validarArquivo(adulterada), (x) => x.statusCode === 200 && x.json().situacao === 'nao_reconhecido');
    expect(r.json()).toEqual({ situacao: 'nao_reconhecido' });

    const revogacao = await app.inject({ method: 'POST', url: `/credenciais/${id}/revogacao`, payload: { motivo: 'teste de validação' } });
    expect(revogacao.statusCode).toBe(200);
    const revogadoPorId = await app.inject({ method: 'GET', url: `/validacao/${id}` });
    expect(revogadoPorId.json()).toMatchObject({ situacao: 'revogado' });
    expect(revogadoPorId.body).not.toContain('teste de validação');
    expect((await app.inject({ method: 'GET', url: `/credenciais/${id}/pdf` })).statusCode).toBe(409);

    // A status list do Certify é publicada por um job (a cada ~10 s).
    const revogadoArquivo = await ate(() => validarArquivo(credencial), (x) => x.statusCode === 200 && x.json().situacao === 'revogado');
    expect(revogadoArquivo.json().situacao).toBe('revogado');
  }, 120_000);
});
