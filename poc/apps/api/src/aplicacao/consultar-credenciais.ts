import { cpfValido, normalizarCpf } from '../dominio/cpf.js';
import type { ConsultaAlunos } from '../portas/consulta-alunos.js';
import { EmissorIndisponivel, type EmissorCredenciais } from '../portas/emissor-credenciais.js';
import type { Emissao, RepositorioCredenciais } from '../portas/repositorio-credenciais.js';

export interface DepsConsulta {
  repo: RepositorioCredenciais;
  consulta: ConsultaAlunos;
  emissor: EmissorCredenciais;
  agora: () => Date;
}

/** Só emissão `ofertada` consulta o ledger. Erro do emissor deixa a emissão como estava. */
export async function atualizarRecebimento(
  { repo, emissor, agora }: Pick<DepsConsulta, 'repo' | 'emissor' | 'agora'>,
  emissao: Emissao,
): Promise<Emissao> {
  if (emissao.situacao !== 'ofertada') return emissao;
  try {
    const r = await emissor.buscarRecebimento(emissao.id);
    if (r) {
      await repo.marcarRecebida(emissao.id, r);
      return { ...emissao, ...r, situacao: 'recebida' };
    }
  } catch (erro) {
    if (erro instanceof EmissorIndisponivel) return emissao;
    throw erro;
  }
  if (emissao.expiraEm < agora()) {
    await repo.marcarExpirada(emissao.id);
    return { ...emissao, situacao: 'expirada' };
  }
  return emissao;
}

export async function obterEmissao(deps: DepsConsulta, id: string): Promise<Emissao | null> {
  const e = await deps.repo.obter(id);
  return e && atualizarRecebimento(deps, e);
}

export type ResultadoLista =
  | { tipo: 'invalido' }
  | { tipo: 'inexistente' }
  | { tipo: 'ok'; emissoes: Emissao[] };

export async function listarEmissoesDoAluno(deps: DepsConsulta, cpf: string): Promise<ResultadoLista> {
  const limpo = normalizarCpf(cpf);
  if (!cpfValido(limpo)) return { tipo: 'invalido' };
  if (!(await deps.consulta.detalhar(limpo))) return { tipo: 'inexistente' };
  const emissoes = await Promise.all((await deps.repo.listarPorCpf(limpo)).map((e) => atualizarRecebimento(deps, e)));
  return { tipo: 'ok', emissoes };
}
