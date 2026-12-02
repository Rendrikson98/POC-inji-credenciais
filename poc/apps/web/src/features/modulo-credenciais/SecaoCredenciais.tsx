import type { EmissaoCredencial } from '@poc/contratos';
import { dataHoraBr } from './formatar';
import estilos from './ModuloCredenciais.module.css';

export const ROTULO_EMISSAO: Record<EmissaoCredencial['situacao'], string> = {
  ofertada: 'Aguardando a carteira',
  recebida: 'Recebida',
  expirada: 'Oferta expirada',
};

export function SecaoCredenciais({ itens, aoVerOferta }: { itens: EmissaoCredencial[]; aoVerOferta: (id: string) => void }) {
  return (
    <section aria-labelledby="titulo-credenciais">
      <h2 id="titulo-credenciais">Credenciais</h2>
      {itens.length === 0 ? (
        <p>Nenhuma credencial emitida.</p>
      ) : (
        <div className={estilos.rolagem}>
          <table className={estilos.tabela}>
            <thead>
              <tr><th>Tipo</th><th>Matrícula</th><th>Situação</th><th>Emitida em</th><th>Recebida em</th><th></th></tr>
            </thead>
            <tbody>
              {itens.map((e) => (
                <tr key={e.id}>
                  <td>Credencial Escolar</td>
                  <td>{e.numeroMatricula}</td>
                  <td>{ROTULO_EMISSAO[e.situacao]}</td>
                  <td>{dataHoraBr(e.emitidaEm)}</td>
                  <td>{e.recebidaEm ? dataHoraBr(e.recebidaEm) : '—'}</td>
                  <td>{e.situacao === 'ofertada' && <button onClick={() => aoVerOferta(e.id)}>Ver oferta</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
