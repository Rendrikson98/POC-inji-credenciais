import { describe, expect, it } from 'vitest';
import {
  VerificadorIndisponivel,
  type ResultadoVerificacao,
  type VerificadorApresentacoes,
} from '../portas/verificador-apresentacoes.js';
import { concluirApresentacao } from './concluir-apresentacao.js';

const EMISSOR = 'did:web:emissor.poc.test';

const resultadoValido: ResultadoVerificacao = {
  credenciais: [
    {
      credencial: {
        issuer: EMISSOR,
        type: ['VerifiableCredential', 'CredencialEscolar'],
        validUntil: '2026-12-31T23:59:59Z',
        credentialSubject: { nomeCompleto: 'Ana', escola: 'A', anoLetivo: 2026, situacaoMatricula: 'ATIVA' },
      },
      assinaturaValida: true,
      titularValido: true,
      validadeOk: true,
      revogacao: { valida: true, erro: false },
    },
  ],
};

function concluir(resultado: () => Promise<ResultadoVerificacao | null>) {
  const verificador: VerificadorApresentacoes = { resultado };
  return concluirApresentacao({ verificador, emissorConfiavel: EMISSOR, agora: () => new Date('2026-06-01T00:00:00Z') });
}

describe('concluirApresentacao', () => {
  it('ok com a avaliação', async () => {
    const r = await concluir(async () => resultadoValido)('biblioteca', 't');
    expect(r).toMatchObject({ tipo: 'ok', avaliacao: { decisao: 'aceita', motivos: [] } });
  });

  it('modelo inexistente, sem consultar o verificador', async () => {
    let chamou = false;
    const r = await concluir(async () => {
      chamou = true;
      return null;
    })('x', 't');
    expect(r).toEqual({ tipo: 'modelo-inexistente' });
    expect(chamou).toBe(false);
  });

  it('inexistente quando o verificador não tem resultado', async () => {
    expect(await concluir(async () => null)('biblioteca', 't')).toEqual({ tipo: 'inexistente' });
  });

  it('verificador indisponível', async () => {
    const r = await concluir(async () => {
      throw new VerificadorIndisponivel('HTTP 500');
    })('biblioteca', 't');
    expect(r).toEqual({ tipo: 'verificador-indisponivel' });
  });

  it('outros erros sobem', async () => {
    await expect(
      concluir(async () => {
        throw new Error('bug');
      })('biblioteca', 't'),
    ).rejects.toThrow('bug');
  });
});
