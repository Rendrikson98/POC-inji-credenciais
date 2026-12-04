import { describe, expect, it } from 'vitest';
import { EmissorIndisponivel, type EmissorCredenciais } from '../portas/emissor-credenciais.js';
import type { Emissao, RepositorioCredenciais } from '../portas/repositorio-credenciais.js';
import { VerificadorIndisponivel } from '../portas/verificador-apresentacoes.js';
import type { VerificadorCredenciais } from '../portas/verificador-credenciais.js';
import { validarArquivo, validarPorId } from './validar-certificado.js';

const AGORA = new Date('2026-12-02T12:00:00Z');
const EMISSOR = 'did:web:emissor.poc.test';
const DADOS = {
  idEmissao: 'x', numeroMatricula: '2026-000093', nomeCompleto: 'Ana Souza', cpf: '70000155357', dataNascimento: '2010-03-12',
  escola: 'E1', municipio: 'Maceió', estado: 'AL', etapa: 'Ensino Fundamental', serie: '9º ano', turma: 'A', turno: 'M',
  anoLetivo: 2025, dataConclusao: '2025-12-12', historico: [{ anoLetivo: 2025 }],
};
const CERT: Emissao = {
  id: 'c1', tipo: 'certificado', matriculaId: 'm', numeroMatricula: '2026-000093', cpf: '70000155357', situacao: 'recebida',
  ofertaUri: 'o', expiraEm: new Date('2026-12-03T12:00:00Z'), emitidaEm: new Date('2026-12-01T12:00:00Z'), recebidaEm: AGORA,
  revogadaEm: null, motivoRevogacao: null, credentialId: 'cr', statusListUrl: 'https://s/l', statusListIndex: 7, statusPurpose: 'revocation',
  dados: DADOS, desatualizada: false,
};

function montar(e: Partial<Emissao> | null, estaRevogada: EmissorCredenciais['estaRevogada'] = async () => false) {
  const repo = { obter: async () => (e ? { ...CERT, ...e } : null), marcarExpirada: async () => {}, marcarRecebida: async () => {} } as unknown as RepositorioCredenciais;
  const emissor = { estaRevogada, buscarRecebimento: async () => null } as unknown as EmissorCredenciais;
  const verificador = {} as VerificadorCredenciais;
  return validarPorId({ repo, emissor, verificador, emissorConfiavel: EMISSOR, agora: () => AGORA })('c1');
}

describe('validarPorId', () => {
  it('recebida e fora da lista é válida, com os dados públicos e o CPF mascarado', async () => {
    const r = await montar({});
    expect(r).toEqual({
      situacao: 'valido', tipo: 'CertificadoConclusao', emissor: EMISSOR, emitidoEm: '2026-12-01T12:00:00.000Z',
      dados: {
        nomeCompleto: 'Ana Souza', cpf: '***.001.553-**', escola: 'E1', municipio: 'Maceió', estado: 'AL',
        etapa: 'Ensino Fundamental', serie: '9º ano', anoLetivo: 2025, dataConclusao: '2025-12-12',
      },
    });
    expect(JSON.stringify(r)).not.toMatch(/2010-03-12|2026-000093|historico/);
  });

  it('bit ligado na lista é revogado', async () => {
    expect((await montar({}, async () => true)).situacao).toBe('revogado');
  });

  it('revogada na api é revogado com a data, sem o motivo', async () => {
    const r = await montar({ situacao: 'revogada', revogadaEm: AGORA, motivoRevogacao: 'segredo' });
    expect(r).toMatchObject({ situacao: 'revogado', revogadaEm: AGORA.toISOString() });
    expect(JSON.stringify(r)).not.toContain('segredo');
  });

  it('ofertada no prazo é válida sem consultar a lista', async () => {
    const r = await montar({ situacao: 'ofertada' }, async () => {
      throw new Error('não deveria consultar');
    });
    expect(r.situacao).toBe('valido');
  });

  it('status list fora do ar ou sem referência é indeterminado, nunca válido', async () => {
    const r = await montar({}, async () => {
      throw new EmissorIndisponivel('x');
    });
    expect(r.situacao).toBe('indeterminado');
    expect((await montar({ statusListUrl: null })).situacao).toBe('indeterminado');
  });

  it('desconhecida, Credencial Escolar, expirada e substituída são nao_encontrado sem dados', async () => {
    for (const e of [null, { tipo: 'escolar' as const }, { situacao: 'expirada' as const }, { situacao: 'ofertada' as const, expiraEm: new Date('2026-12-01T00:00:00Z') }, { situacao: 'substituida' as const }]) {
      expect(await montar(e)).toEqual({ situacao: 'nao_encontrado' });
    }
  });
});

describe('validarArquivo', () => {
  const credencial = {
    issuer: EMISSOR, type: ['VerifiableCredential', 'CertificadoConclusao'], validFrom: '2026-12-01T12:00:00Z',
    credentialSubject: DADOS,
  };
  const ok = { assinaturaValida: true, validadeOk: true, revogacao: { valida: true, erro: false } };
  const rodar = (v: VerificadorCredenciais['verificar']) => validarArquivo({ verificador: { verificar: v }, emissorConfiavel: EMISSOR })(credencial);

  it('válido devolve os dados públicos lidos da credencial', async () => {
    const r = await rodar(async () => ok);
    expect(r).toMatchObject({ tipo: 'ok', resultado: { situacao: 'valido', emitidoEm: '2026-12-01T12:00:00Z', dados: { cpf: '***.001.553-**' } } });
  });

  it('revogado e indeterminado seguem o Verify', async () => {
    expect(await rodar(async () => ({ ...ok, revogacao: { valida: false, erro: false } }))).toMatchObject({ resultado: { situacao: 'revogado' } });
    expect(await rodar(async () => ({ ...ok, revogacao: null }))).toMatchObject({ resultado: { situacao: 'indeterminado' } });
  });

  it('não reconhecido não devolve dados', async () => {
    expect(await rodar(async () => ({ ...ok, assinaturaValida: false }))).toEqual({ tipo: 'ok', resultado: { situacao: 'nao_reconhecido' } });
  });

  it('Verify fora do ar', async () => {
    expect(
      await rodar(async () => {
        throw new VerificadorIndisponivel('x');
      }),
    ).toEqual({ tipo: 'verificador-indisponivel' });
  });
});
