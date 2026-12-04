import type { Catalogo } from '@poc/contratos';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { conferirPorCertificado, confirmarPorCertificado, modeloCertificado } from '../../api/cliente';
import { PedidoVerify } from '../../componentes/PedidoVerify';
import { CamposDoAluno, SeletorTurma } from './ConferenciaComum';
import { Erro } from './Erro';
import estilos from './Escola.module.css';

export function MatriculaPorCertificado({ escola, turmas }: { escola: string; turmas: Catalogo['turmas'] }) {
  const cliente = useQueryClient();
  const modelo = useQuery({ queryKey: ['escola', 'modelo-certificado'], queryFn: modeloCertificado, retry: false });
  const [transactionId, setTransactionId] = useState<string>();
  const [turma, setTurma] = useState('');
  const conferencia = useMutation({
    mutationFn: (id: string) => conferirPorCertificado({ escola, transactionId: id }),
    onSuccess: (c) => setTurma(c.sugerida ?? ''),
  });
  const confirmacao = useMutation({
    mutationFn: () => confirmarPorCertificado({ escola, transactionId: transactionId!, turma }),
    onSuccess: () => cliente.invalidateQueries({ queryKey: ['escola', 'matriculas'] }),
  });
  const novoPedido = () => {
    setTransactionId(undefined);
    conferencia.reset();
    confirmacao.reset();
  };

  if (confirmacao.isSuccess) {
    const m = confirmacao.data;
    return (
      <section aria-label="Matrícula com certificado concluída">
        <p role="status">
          Matrícula {m.numero} criada na turma {turmas.find((t) => t.cod === m.turma)?.nome ?? m.turma} em {m.anoLetivo}.
        </p>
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
      <section aria-labelledby="titulo-recusa-certificado">
        <h3 id="titulo-recusa-certificado" className={estilos.erro}>Matrícula recusada</h3>
        <ul aria-label="Motivos">
          {c.motivos.map((m) => <li key={m}>{m}</li>)}
        </ul>
        <button type="button" onClick={novoPedido}>Novo pedido</button>
      </section>
    );

  return (
    <form
      aria-label="Conferência da matrícula com certificado"
      onSubmit={(e) => {
        e.preventDefault();
        confirmacao.mutate();
      }}
    >
      <CamposDoAluno campos={c.campos} />
      {c.origem && <p>Série concluída: {c.origem.serie} do {c.origem.etapa} (matrícula {c.origem.numero}, {c.origem.escola}).</p>}
      {c.anoLetivo && <p>Ano letivo da nova matrícula: {c.anoLetivo}.</p>}
      <SeletorTurma turmas={c.turmas} sugerida={c.sugerida} valor={turma} aoMudar={setTurma} />
      <button type="submit" disabled={confirmacao.isPending}>Confirmar matrícula</button>{' '}
      <button type="button" onClick={novoPedido}>Novo pedido</button>
      {confirmacao.isError && <Erro erro={confirmacao.error} />}
    </form>
  );
}
