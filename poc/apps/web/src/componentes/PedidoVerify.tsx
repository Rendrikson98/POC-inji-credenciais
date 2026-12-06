import { lazy, Suspense, useEffect, useState } from 'react';
import estilos from './PedidoVerify.module.css';
import { guardarUltimoPedido } from './ultimo-pedido';

// o SDK traz MUI, pdfjs e zxing: só entra no bundle de quem usa o componente
const OpenID4VPVerification = lazy(() =>
  import('@injistack/react-inji-verify-sdk').then((m) => ({ default: m.OpenID4VPVerification })),
);
type Consulta = React.ComponentProps<typeof OpenID4VPVerification>['dcqlQuery'];

const CLIENT_ID = 'did:web:emissor.poc.test:v1:verify';
const linkDoPedido = (requestId: string) =>
  `openid4vp://authorize?client_id=${encodeURIComponent(CLIENT_ID)}` +
  `&request_uri=${encodeURIComponent(`https://emissor.poc.test/v1/verify/v2/vp-request/${requestId}`)}`;

/** O SDK não expõe o link do QR: observa a resposta da criação da sessão (só lê um clone) enquanto montado. */
function useLinkDoPedido() {
  const [link, setLink] = useState<string>();
  useEffect(() => {
    const original = window.fetch;
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const resposta = await original(...args);
      const url = args[0] instanceof Request ? args[0].url : String(args[0]);
      if (resposta.ok && url.endsWith('/v2/vp-session-request')) {
        resposta
          .clone()
          .json()
          .then(({ requestId }: { requestId?: unknown }) => {
            if (typeof requestId !== 'string') return;
            const novo = linkDoPedido(requestId);
            guardarUltimoPedido(novo);
            setLink(novo);
          })
          .catch(() => {});
      }
      return resposta;
    };
    return () => {
      window.fetch = original;
    };
  }, []);
  return [link, setLink] as const;
}

function LinkDoPedido({ link }: { link: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <p className={estilos.link}>
      <code aria-label="Link do pedido">{link}</code>
      <button
        type="button"
        onClick={() => navigator.clipboard.writeText(link).then(() => setCopiado(true), () => setCopiado(false))}
      >
        {copiado ? 'Copiado' : 'Copiar link'}
      </button>
    </p>
  );
}

export function PedidoVerify({
  dcqlQuery,
  aoReceber,
}: {
  dcqlQuery: unknown;
  aoReceber: (transactionId: string) => void;
}) {
  const [chave, setChave] = useState(0);
  const [aviso, setAviso] = useState<string>();
  const [link, setLink] = useLinkDoPedido();

  if (aviso)
    return (
      <p role="alert" className={estilos.aviso}>
        {aviso}{' '}
        <button
          type="button"
          onClick={() => {
            setAviso(undefined);
            setLink(undefined);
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
      {link && <LinkDoPedido link={link} />}
    </Suspense>
  );
}
