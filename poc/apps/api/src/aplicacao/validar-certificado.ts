import type { ResultadoValidacao } from '@poc/contratos';
import { situacaoAtual } from '../dominio/credencial-escolar.js';
import { dadosPublicos, situacaoPorRegistro, situacaoPorVerificacao, TIPO_CERTIFICADO } from '../dominio/validacao.js';
import { EmissorIndisponivel } from '../portas/emissor-credenciais.js';
import { VerificadorIndisponivel } from '../portas/verificador-apresentacoes.js';
import { atualizarRecebimento, type DepsConsulta } from './consultar-credenciais.js';
import type { VerificadorCredenciais } from '../portas/verificador-credenciais.js';

export interface DepsValidacao extends Pick<DepsConsulta, 'repo' | 'emissor' | 'agora'> {
  verificador: VerificadorCredenciais;
  emissorConfiavel: string;
}

export type ResultadoValidacaoArquivo = { tipo: 'ok'; resultado: ResultadoValidacao } | { tipo: 'verificador-indisponivel' };

/** Pelo registro da api e pela status list do Certify; a assinatura não é conferida (a api não guarda a credencial assinada). */
export const validarPorId =
  (deps: DepsValidacao) =>
  async (id: string): Promise<ResultadoValidacao> => {
    const lida = await deps.repo.obter(id);
    if (!lida || lida.tipo !== 'certificado') return { situacao: 'nao_encontrado' };
    const e = await atualizarRecebimento(deps, lida);
    const situacao = situacaoAtual(e, deps.agora());
    if (situacao === 'expirada' || situacao === 'substituida') return { situacao: 'nao_encontrado' };

    let revogadaNaLista = false;
    let indeterminado = false;
    if (situacao === 'recebida') {
      if (e.statusListUrl === null || e.statusListIndex === null) indeterminado = true;
      else {
        try {
          revogadaNaLista = await deps.emissor.estaRevogada({ statusListUrl: e.statusListUrl, statusListIndex: e.statusListIndex });
        } catch (erro) {
          if (!(erro instanceof EmissorIndisponivel)) throw erro;
          indeterminado = true;
        }
      }
    }
    const decisao = indeterminado ? 'indeterminado' : situacaoPorRegistro({ situacao, revogadaNaLista });
    return {
      situacao: decisao,
      tipo: TIPO_CERTIFICADO,
      emissor: deps.emissorConfiavel,
      emitidoEm: e.emitidaEm.toISOString(),
      ...(decisao === 'revogado' && e.revogadaEm ? { revogadaEm: e.revogadaEm.toISOString() } : {}),
      dados: dadosPublicos(e.dados),
    };
  };

/** Pelo Inji Verify: assinatura, emissor, tipo e revogação. Credencial não reconhecida não devolve dados. */
export const validarArquivo =
  (deps: Pick<DepsValidacao, 'verificador' | 'emissorConfiavel'>) =>
  async (credencial: Record<string, unknown>): Promise<ResultadoValidacaoArquivo> => {
    let resultado;
    try {
      resultado = await deps.verificador.verificar(credencial);
    } catch (erro) {
      if (erro instanceof VerificadorIndisponivel) return { tipo: 'verificador-indisponivel' };
      throw erro;
    }
    const situacao = situacaoPorVerificacao({ resultado, credencial, emissorConfiavel: deps.emissorConfiavel });
    if (situacao === 'nao_reconhecido') return { tipo: 'ok', resultado: { situacao } };
    const emitidoEm = credencial['validFrom'] ?? credencial['issuanceDate'];
    return {
      tipo: 'ok',
      resultado: {
        situacao,
        tipo: TIPO_CERTIFICADO,
        emissor: deps.emissorConfiavel,
        ...(typeof emitidoEm === 'string' ? { emitidoEm } : {}),
        dados: dadosPublicos(credencial['credentialSubject']),
      },
    };
  };
