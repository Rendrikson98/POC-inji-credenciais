import type { Catalogo } from '@poc/contratos';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { conferirTransferencia, confirmarTransferencia, modeloTransferencia } from '../../api/cliente';
import { PedidoVerify } from '../../componentes/PedidoVerify';
import { Erro } from './Erro';
import estilos from './Escola.module.css';

export function Transferencia({ escola, turmas }: { escola: string; turmas: Catalogo['turmas'] }) {
  const cliente = useQueryClient();
  const modelo = useQuery({ queryKey: ['escola', 'modelo'], queryFn: modeloTransferencia, retry: false });
  const [transactionId, setTransactionId] = useState<string>();
  const [turma, setTurma] = useState('');
  const conferencia = useMutation({
    mutationFn: (id: string) => conferirTransferencia({ escola, transactionId: id }),
    onSuccess: (c) => setTurma(c.sugerida ?? ''),
  });
  const confirmacao = useMutation({
    mutationFn: () => confirmarTransferencia({ escola, transactionId: transactionId!, turma }),
    onSuccess: () => cliente.invalidateQueries({ queryKey: ['escola', 'matriculas'] }),
  });
  const novoPedido = () => {
    setTransactionId(undefined);
    conferencia.reset();
    confirmacao.reset();
  };
  const nomeTurma = (cod: string) => turmas.find((t) => t.cod === cod)?.nome ?? cod;

  if (confirmacao.isSuccess) {
    const { matricula, revogacao } = confirmacao.data;
    return (
      <section aria-label="Transferência concluída">
        <p role="status">Matrícula {matricula.numero} criada na turma {nomeTurma(matricula.turma)}.</p>
        {revogacao === 'pendente' && (
          <p role="alert">
            A credencial da matrícula de origem ainda precisa ser revogada no{' '}
            <Link to="/modulo-credenciais">módulo de credenciais</Link>.
          </p>
        )}
        <button type="button" onClick={novoPedido}>Novo pedido</button>
      </section>
    );
  }

  if (modelo.error) return <Erro erro={modelo.error} />;
  if (!modelo.data) return <p role="status">Carregando…</p>;
  if (conferencia.isError) return (
    <>
      <Erro erro={conferencia.error} />
      <button type="button" onClick={novoPedido}>Novo pedido</button>
    </>
  );
  if (conferencia.isPending) return <p role="status">Conferindo a apresentação…</p>;

  const c = conferencia.data;
  if (!c)
    return (
      <PedidoVerify
        dcqlQuery={modelo.data.dcqlQuery}
        aoReceber={(id) => {
          setTransactionId(id);
          conferencia.mutate(id);
        }}
      />
    );

  if (c.decisao === 'recusada')
    return (
      <section aria-labelledby="titulo-recusa">
        <h3 id="titulo-recusa" className={estilos.erro}>Transferência recusada</h3>
        <ul aria-label="Motivos">
          {c.motivos.map((m) => <li key={m}>{m}</li>)}
        </ul>
        <button type="button" onClick={novoPedido}>Novo pedido</button>
      </section>
    );

  return (
    <form
      aria-label="Conferência da transferência"
      onSubmit={(e) => {
        e.preventDefault();
        confirmacao.mutate();
      }}
    >
      <table className={estilos.tabela}>
        <caption>Dados do aluno</caption>
        <tbody>
          {c.campos.map((f) => (
            <tr key={f.rotulo}><th scope="row">{f.rotulo}</th><td>{f.valor ?? '—'}</td></tr>
          ))}
        </tbody>
      </table>
      {c.origem && (
        <p>Matrícula de origem: {c.origem.numero}, {c.origem.escola}, turma {c.origem.turma}, {c.origem.anoLetivo}.</p>
      )}
      <label className={estilos.campo}>
        Turma
        <select value={turma} onChange={(e) => setTurma(e.target.value)} required>
          <option value="" disabled>Escolha</option>
          {c.turmas.map((t) => (
            <option key={t.cod} value={t.cod}>{t.nome}{t.cod === c.sugerida ? ' (sugerida)' : ''}</option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={confirmacao.isPending}>Confirmar matrícula</button>{' '}
      <button type="button" onClick={novoPedido}>Novo pedido</button>
      {confirmacao.isError && <Erro erro={confirmacao.error} />}
    </form>
  );
}
