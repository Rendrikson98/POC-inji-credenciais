import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PedidoVerify } from './PedidoVerify';
import { lerUltimoPedido } from './ultimo-pedido';

// SDK falso: o botão cria a sessão pelo fetch global, como o SDK real, e guarda o que recebeu
const recebido = vi.hoisted(() => ({ status: 0, corpo: null as unknown }));
vi.mock('@injistack/react-inji-verify-sdk', () => ({
  OpenID4VPVerification: () => (
    <button
      onClick={async () => {
        const r = await fetch('/v1/verify/v2/vp-session-request', { method: 'POST' });
        recebido.status = r.status;
        recebido.corpo = await r.json();
      }}
    >
      Gerar QR
    </button>
  ),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('PedidoVerify', () => {
  it('mostra o link do pedido, copia, guarda como último pedido e o SDK recebe a resposta original', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ requestId: 'req_1', transactionId: 't' }, { status: 201 })));
    const u = userEvent.setup();
    const copiar = vi.spyOn(navigator.clipboard, 'writeText');
    render(<PedidoVerify dcqlQuery={{}} aoReceber={() => {}} />);
    await u.click(await screen.findByRole('button', { name: 'Gerar QR' }));

    const link = await screen.findByLabelText('Link do pedido');
    const esperado =
      'openid4vp://authorize?client_id=did%3Aweb%3Aemissor.poc.test%3Av1%3Averify&request_uri=' +
      encodeURIComponent('https://emissor.poc.test/v1/verify/v2/vp-request/req_1');
    expect(link).toHaveTextContent(esperado);
    expect(recebido).toEqual({ status: 201, corpo: { requestId: 'req_1', transactionId: 't' } });
    expect(lerUltimoPedido()).toBe(esperado);

    await u.click(screen.getByRole('button', { name: 'Copiar link' }));
    expect(copiar).toHaveBeenCalledWith(esperado);
    expect(await screen.findByRole('button', { name: 'Copiado' })).toBeInTheDocument();
  });

  it('restaura o fetch ao desmontar', async () => {
    const original = vi.fn();
    vi.stubGlobal('fetch', original);
    const { unmount } = render(<PedidoVerify dcqlQuery={{}} aoReceber={() => {}} />);
    await screen.findByRole('button', { name: 'Gerar QR' });
    expect(window.fetch).not.toBe(original);
    unmount();
    expect(window.fetch).toBe(original);
  });
});
