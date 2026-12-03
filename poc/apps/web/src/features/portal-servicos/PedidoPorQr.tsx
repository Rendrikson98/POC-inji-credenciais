import type { ModeloPedido, ResultadoApresentacao } from '@poc/contratos';
import { useMutation } from '@tanstack/react-query';
import { ApiForaDoAr, ErroDaApi, concluirApresentacao } from '../../api/cliente';
import { PedidoVerify } from '../../componentes/PedidoVerify';
import { ResultadoAcesso } from './ResultadoAcesso';

const mensagem = (e: unknown) =>
  e instanceof ApiForaDoAr ? 'api fora do ar' : e instanceof ErroDaApi ? e.message : 'resposta inesperada da api';

export function PedidoPorQr({ modelo }: { modelo: ModeloPedido }) {
  const conclusao = useMutation<ResultadoApresentacao, unknown, string>({
    mutationFn: (transactionId) => concluirApresentacao(modelo.id, transactionId),
  });
  const novoPedido = () => conclusao.reset();

  if (conclusao.isPending) return <p role="status">Conferindo a apresentação…</p>;
  if (conclusao.isSuccess || conclusao.isError)
    return (
      <ResultadoAcesso
        resultado={conclusao.data}
        erro={conclusao.isError ? mensagem(conclusao.error) : undefined}
        aoNovoPedido={novoPedido}
      />
    );

  return <PedidoVerify dcqlQuery={modelo.dcqlQuery} aoReceber={(id) => conclusao.mutate(id)} />;
}
