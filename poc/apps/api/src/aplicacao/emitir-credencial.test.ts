import { describe, expect, it } from 'vitest';
import type { DadosCredencialEscolar } from '../dominio/credencial-escolar.js';
import type { AlunoDetalhado, ConsultaAlunos } from '../portas/consulta-alunos.js';
import { EmissorIndisponivel, type EmissorCredenciais } from '../portas/emissor-credenciais.js';
import type {
  MatriculaParaEmissao,
  NovaEmissao,
  RepositorioCredenciais,
} from '../portas/repositorio-credenciais.js';
import { emitirCredencialEscolar } from './emitir-credencial.js';

const AGORA = new Date('2026-12-02T12:00:00Z');
const MATRICULA: MatriculaParaEmissao = {
  id: 'mat-1', numero: 'M-1', cpf: '52998224725', escola: 'AL-MCZ-01', turma: 'EF6A-M', anoLetivo: 2026, situacao: 'ativa',
};
const ALUNO: AlunoDetalhado = {
  cpf: '52998224725',
  nome: 'Ana Souza',
  dataNascimento: '2014-03-12',
  matriculas: [
    {
      numero: 'M-1', escola: 'AL-MCZ-01', turma: 'EF6A-M', anoLetivo: 2026, situacao: 'ativa',
      frequencias: [], notas: [{ anoLetivo: 2026, disciplina: 'Arte', nota: 9 }], conclusao: null,
    },
  ],
};

function montar(opcoes: { matricula?: MatriculaParaEmissao | null; vigente?: boolean; emissorFalha?: Error } = {}) {
  const { matricula = MATRICULA, vigente = false, emissorFalha } = opcoes;
  const registradas: NovaEmissao[] = [];
  const ofertas: { dados: DadosCredencialEscolar; validade: number }[] = [];
  const repo = {
    matriculaPorNumero: async () => matricula,
    vigenteDaMatricula: async () => vigente,
    registrar: async (n: NovaEmissao) => {
      registradas.push(n);
      return { ...n, numeroMatricula: 'M-1', cpf: ALUNO.cpf, situacao: 'ofertada', emitidaEm: AGORA, recebidaEm: null } as never;
    },
  } as unknown as RepositorioCredenciais;
  const emissor: EmissorCredenciais = {
    criarOferta: async (dados, validade) => {
      if (emissorFalha) throw emissorFalha;
      ofertas.push({ dados, validade });
      return { ofertaUri: 'openid-credential-offer://?x=1' };
    },
    buscarRecebimento: async () => null,
    revogar: async () => {},
  };
  const consulta: ConsultaAlunos = { listar: async () => ({ itens: [], total: 0 }), detalhar: async () => ALUNO };
  const emitir = emitirCredencialEscolar({ repo, consulta, emissor, agora: () => AGORA });
  return { emitir, registradas, ofertas };
}

describe('emitirCredencialEscolar', () => {
  it('ok: cria a oferta de 24 h e registra os dados enviados', async () => {
    const { emitir, registradas, ofertas } = montar();
    const r = await emitir('M-1');
    expect(r.tipo).toBe('ok');
    expect(ofertas[0]!.validade).toBe(86400);
    expect(registradas).toHaveLength(1);
    expect(registradas[0]).toMatchObject({
      matriculaId: 'mat-1',
      tipo: 'escolar',
      ofertaUri: 'openid-credential-offer://?x=1',
      expiraEm: new Date('2026-12-03T12:00:00Z'),
      dados: ofertas[0]!.dados,
    });
    expect(ofertas[0]!.dados).toMatchObject({ idEmissao: registradas[0]!.id, nomeCompleto: 'Ana Souza', anoLetivo: 2026 });
  });

  it('Certify falha: nada é registrado', async () => {
    const { emitir, registradas } = montar({ emissorFalha: new EmissorIndisponivel('HTTP 500') });
    expect(await emitir('M-1')).toEqual({ tipo: 'emissor-indisponivel' });
    expect(registradas).toEqual([]);
  });

  it('erro inesperado do emissor não vira emissor-indisponivel', async () => {
    await expect(montar({ emissorFalha: new Error('bug') }).emitir('M-1')).rejects.toThrow('bug');
  });

  it('matrícula inexistente', async () => {
    expect(await montar({ matricula: null }).emitir('X')).toEqual({ tipo: 'matricula-inexistente' });
  });

  it('matrícula não ativa é recusada sem criar oferta', async () => {
    const { emitir, ofertas } = montar({ matricula: { ...MATRICULA, situacao: 'concluida' } });
    expect(await emitir('M-1')).toEqual({ tipo: 'recusada', mensagem: 'Só matrícula ativa recebe a Credencial Escolar.' });
    expect(ofertas).toEqual([]);
  });

  it('vigente é recusada sem criar oferta', async () => {
    const { emitir, ofertas } = montar({ vigente: true });
    expect(await emitir('M-1')).toEqual({ tipo: 'recusada', mensagem: 'A matrícula já tem uma Credencial Escolar vigente.' });
    expect(ofertas).toEqual([]);
  });
});
