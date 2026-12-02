import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router-dom';
import { obterAluno } from '../../api/cliente';
import { Erro } from './Erro';
import { ROTULO_SITUACAO, cpfFormatado, dataBr, numeroBr } from './formatar';
import estilos from './ModuloCredenciais.module.css';

export function PaginaAluno() {
  const { cpf = '' } = useParams();
  const state = useLocation().state as { lista?: string } | null;
  const { data, error, isPending } = useQuery({ queryKey: ['aluno', cpf], queryFn: () => obterAluno(cpf), retry: false });

  return (
    <main className={estilos.pagina}>
      <Link to={`/modulo-credenciais${state?.lista ?? ''}`}>← Voltar à lista</Link>
      {isPending && !error && <p>Carregando…</p>}
      {error && <Erro erro={error} />}
      {data && (
        <>
          <h1>{data.nome}</h1>
          <p>CPF {cpfFormatado(data.cpf)} · Nascimento {dataBr(data.dataNascimento)}</p>
          {data.matriculas.map((m) => (
              <section key={m.numero} className={estilos.matricula} aria-label={`Matrícula ${m.numero}`}>
                <h2>Matrícula {m.numero}</h2>
                <p>{m.escolaNome} · {m.turmaNome} · {m.anoLetivo} · {ROTULO_SITUACAO[m.situacao]}</p>
                <h3>Frequência</h3>
                {m.frequencias.length ? (
                  m.frequencias.map((f) => (
                    <p key={f.anoLetivo}>
                      {f.anoLetivo}: aulas dadas {f.aulasDadas} · faltas {f.faltas} · {numeroBr(f.percentual)}%
                    </p>
                  ))
                ) : (
                  <p>Ainda não recebida</p>
                )}
                <h3>Notas</h3>
                {m.notas.length ? (
                  <table className={estilos.tabela}>
                    <thead><tr><th>Disciplina</th><th>Nota</th></tr></thead>
                    <tbody>
                      {m.notas.map((n) => (
                        <tr key={`${n.anoLetivo}-${n.disciplina}`}><td>{n.disciplina}</td><td>{numeroBr(n.nota)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p>Ainda não recebidas</p>
                )}
                {m.conclusao && <p>Concluída em {dataBr(m.conclusao.dataConclusao)}</p>}
              </section>
          ))}
        </>
      )}
    </main>
  );
}
