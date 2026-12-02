import { randomUUID } from 'node:crypto';
import { montarCredencialEscolar, podeEmitirEscolar } from '../dominio/credencial-escolar.js';
import type { ConsultaAlunos } from '../portas/consulta-alunos.js';
import { EmissorIndisponivel, type EmissorCredenciais } from '../portas/emissor-credenciais.js';
import type { Emissao, RepositorioCredenciais } from '../portas/repositorio-credenciais.js';

const VALIDADE_OFERTA_SEGUNDOS = 24 * 60 * 60;

export interface DepsEmissao {
  repo: RepositorioCredenciais;
  consulta: ConsultaAlunos;
  emissor: EmissorCredenciais;
  agora: () => Date;
}

export type ResultadoEmissao =
  | { tipo: 'ok'; emissao: Emissao }
  | { tipo: 'matricula-inexistente' }
  | { tipo: 'recusada'; mensagem: string }
  | { tipo: 'emissor-indisponivel' };

export const emitirCredencialEscolar =
  ({ repo, consulta, emissor, agora }: DepsEmissao) =>
  async (numeroMatricula: string): Promise<ResultadoEmissao> => {
    const matricula = await repo.matriculaPorNumero(numeroMatricula);
    if (!matricula) return { tipo: 'matricula-inexistente' };
    const instante = agora();
    const vigente = await repo.vigenteDaMatricula(matricula.id, 'escolar', instante);
    const mensagem = podeEmitirEscolar(matricula.situacao, vigente);
    if (mensagem) return { tipo: 'recusada', mensagem };

    const aluno = await consulta.detalhar(matricula.cpf);
    if (!aluno) throw new Error(`Aluno da matrícula ${numeroMatricula} não encontrado.`);
    const id = randomUUID();
    const dados = montarCredencialEscolar({ aluno, numeroMatricula, agora: instante, idEmissao: id });

    // Certify primeiro: se ele falhar, nada é gravado.
    let ofertaUri: string;
    try {
      ({ ofertaUri } = await emissor.criarOferta(dados, VALIDADE_OFERTA_SEGUNDOS));
    } catch (erro) {
      if (erro instanceof EmissorIndisponivel) return { tipo: 'emissor-indisponivel' };
      throw erro;
    }
    const emissao = await repo.registrar({
      id,
      tipo: 'escolar',
      matriculaId: matricula.id,
      ofertaUri,
      expiraEm: new Date(instante.getTime() + VALIDADE_OFERTA_SEGUNDOS * 1000),
      dados,
    });
    return { tipo: 'ok', emissao };
  };

