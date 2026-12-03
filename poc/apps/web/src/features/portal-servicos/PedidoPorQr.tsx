import type { ModeloPedido, ResultadoApresentacao } from '@poc/contratos';
import { useMutation } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { ApiForaDoAr, ErroDaApi, concluirApresentacao } from '../../api/cliente';
import estilos from './PortalServicos.module.css';
import { ResultadoAcesso } from './ResultadoAcesso';

// o SDK traz MUI, pdfjs e zxing: só entra no bundle desta rota
const OpenID4VPVerification = lazy(() =>
  import('@injistack/react-inji-verify-sdk').then((m) => ({ default: m.OpenID4VPVerification })),
);
type Consulta = React.ComponentProps<typeof OpenID4VPVerification>['dcqlQuery'];

const CLIENT_ID = 'did:web:emissor.poc.test:v1:verify';

const mensagem = (e: unknown) =>
  e instanceof ApiForaDoAr ? 'api fora do ar' : e instanceof ErroDaApi ? e.message : 'resposta inesperada da api';

export function PedidoPorQr({ modelo }: { modelo: ModeloPedido }) {
  const [chave, setChave] = useState(0);
  const [aviso, setAviso] = useState<string>();
  const conclusao = useMutation<ResultadoApresentacao, unknown, string>({
    mutationFn: (transactionId) => concluirApresentacao(modelo.id, transactionId),
  });
  const novoPedido = () => {
    conclusao.reset();
    setAviso(undefined);
    setChave((c) => c + 1);
  };

  if (conclusao.isPending) return <p role="status">Conferindo a apresentação…</p>;
  if (conclusao.isSuccess || conclusao.isError)
    return (
      <ResultadoAcesso
        resultado={conclusao.data}
        erro={conclusao.isError ? mensagem(conclusao.error) : undefined}
        aoNovoPedido={novoPedido}
      />
    );

  return (
    <div>
      {aviso ? (
        <p role="alert" className={estilos.negado}>
          {aviso} <button type="button" onClick={novoPedido}>Gerar outro QR</button>
        </p>
      ) : (
        <Suspense fallback={<p role="status">Carregando o verificador…</p>}>
          <OpenID4VPVerification
            key={chave}
            triggerElement={<button type="button">Gerar QR</button>}
            verifyServiceUrl={`${location.origin}/v1/verify`}
            clientId={CLIENT_ID}
            isSameDeviceFlowEnabled={false}
            dcqlQuery={modelo.dcqlQuery as unknown as Consulta}
            onVPReceived={(transactionId) => conclusao.mutate(transactionId)}
            onQrCodeExpired={() => setAviso('O QR expirou.')}
            onError={(e) => setAviso(e.errorMessage || 'Erro ao gerar o pedido.')}
          />
        </Suspense>
      )}
    </div>
  );
}
