import { lazy, Suspense, useState } from 'react';
import estilos from './PedidoVerify.module.css';

// o SDK traz MUI, pdfjs e zxing: só entra no bundle de quem usa o componente
const OpenID4VPVerification = lazy(() =>
  import('@injistack/react-inji-verify-sdk').then((m) => ({ default: m.OpenID4VPVerification })),
);
type Consulta = React.ComponentProps<typeof OpenID4VPVerification>['dcqlQuery'];

const CLIENT_ID = 'did:web:emissor.poc.test:v1:verify';

export function PedidoVerify({
  dcqlQuery,
  aoReceber,
}: {
  dcqlQuery: unknown;
  aoReceber: (transactionId: string) => void;
}) {
  const [chave, setChave] = useState(0);
  const [aviso, setAviso] = useState<string>();

  if (aviso)
    return (
      <p role="alert" className={estilos.aviso}>
        {aviso}{' '}
        <button
          type="button"
          onClick={() => {
            setAviso(undefined);
            setChave((c) => c + 1);
          }}
        >
          Gerar outro QR
        </button>
      </p>
    );

  return (
    <Suspense fallback={<p role="status">Carregando o verificador…</p>}>
      <OpenID4VPVerification
        key={chave}
        triggerElement={<button type="button">Gerar QR</button>}
        verifyServiceUrl={`${location.origin}/v1/verify`}
        clientId={CLIENT_ID}
        isSameDeviceFlowEnabled={false}
        dcqlQuery={dcqlQuery as Consulta}
        onVPReceived={aoReceber}
        onQrCodeExpired={() => setAviso('O QR expirou.')}
        onError={(e) => setAviso(e.errorMessage || 'Erro ao gerar o pedido.')}
      />
    </Suspense>
  );
}
