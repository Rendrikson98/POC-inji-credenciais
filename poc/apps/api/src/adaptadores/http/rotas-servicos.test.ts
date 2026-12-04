import { ErroResposta, ListaModelos, ResultadoApresentacao } from '@poc/contratos';
import { describe, expect, it } from 'vitest';
import { VerificadorIndisponivel, type ResultadoVerificacao } from '../../portas/verificador-apresentacoes.js';
import type { RepositorioMatriculas } from '../../portas/repositorio-matriculas.js';
import type { ConsultaAlunos } from '../../portas/consulta-alunos.js';
import { criarServidor } from './servidor.js';

const EMISSOR = 'did:web:emissor.poc.test';
const RESULTADO: ResultadoVerificacao = {
  credenciais: [
    {
      credencial: {
        issuer: EMISSOR,
        type: ['VerifiableCredential', 'CredencialEscolar'],
        validUntil: '2026-12-31T23:59:59Z',
        credentialSubject: { nomeCompleto: 'Ana', escola: 'AL-MCZ-01', anoLetivo: 2026, situacaoMatricula: 'ATIVA' },
      },
      assinaturaValida: true,
      titularValido: true,
      validadeOk: true,
      revogacao: { valida: true, erro: false },
    },
  ],
};

function servidor(resultado: () => Promise<ResultadoVerificacao | null>) {
  return criarServidor({
    sondas: [],
    repositorioMatriculas: {} as RepositorioMatriculas,
    consultaAlunos: {} as ConsultaAlunos,
    apresentacoes: {
      verificador: { resultado },
      emissorConfiavel: EMISSOR,
      agora: () => new Date('2026-06-01T12:00:00Z'),
    },
  });
}
const enviar = (app: ReturnType<typeof servidor>, payload: unknown) =>
  app.inject({ method: 'POST', url: '/servicos/apresentacoes', payload: payload as object });

describe('rotas de serviços', () => {
  it('GET /servicos/modelos traz a DCQL de cada modelo', async () => {
    const res = await servidor(async () => null).inject({ method: 'GET', url: '/servicos/modelos' });
    expect(res.statusCode).toBe(200);
    const { modelos } = ListaModelos.parse(res.json());
    expect(modelos.map((m) => m.id)).toEqual(['biblioteca', 'transporte']); // sem transferência nem certificado: só a escola os usa
    expect(JSON.stringify(modelos[0]!.dcqlQuery)).toContain('CredencialEscolar');
  });

  it('POST 200 aceita', async () => {
    const res = await enviar(servidor(async () => RESULTADO), { modelo: 'biblioteca', transactionId: 't1' });
    expect(res.statusCode).toBe(200);
    expect(ResultadoApresentacao.parse(res.json())).toMatchObject({ decisao: 'aceita', motivos: [] });
  });

  it('POST 404 modelo e transação', async () => {
    const m = await enviar(servidor(async () => RESULTADO), { modelo: 'x', transactionId: 't1' });
    expect([m.statusCode, ErroResposta.parse(m.json()).erro]).toEqual([404, 'Modelo não encontrado.']);
    const t = await enviar(servidor(async () => null), { modelo: 'biblioteca', transactionId: 't1' });
    expect([t.statusCode, t.json().erro]).toEqual([404, 'Apresentação não encontrada.']);
  });

  it('POST 502 com verificador fora', async () => {
    const res = await enviar(
      servidor(async () => {
        throw new VerificadorIndisponivel('http://verify:8080 recusou');
      }),
      { modelo: 'biblioteca', transactionId: 't1' },
    );
    expect([res.statusCode, res.json()]).toEqual([502, { erro: 'Verificador indisponível.' }]);
  });

  it('POST 400 com corpo inválido', async () => {
    const res = await enviar(servidor(async () => null), { modelo: 'biblioteca' });
    expect(res.statusCode).toBe(400);
  });
});
