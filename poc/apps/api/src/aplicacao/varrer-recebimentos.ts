import { atualizarRecebimento, type DepsConsulta } from './consultar-credenciais.js';

/** Consulta o ledger de cada oferta pendente, uma por vez; emissor fora do ar deixa a emissão como estava. */
export async function varrerRecebimentos(deps: Pick<DepsConsulta, 'repo' | 'emissor' | 'agora'>): Promise<void> {
  for (const emissao of await deps.repo.listarOfertadas()) await atualizarRecebimento(deps, emissao);
}
