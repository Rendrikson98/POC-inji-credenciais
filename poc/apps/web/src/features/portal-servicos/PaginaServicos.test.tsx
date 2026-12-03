import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiForaDoAr, ErroDaApi } from '../../api/cliente';
import { PaginaServicos } from './PaginaServicos';

const falso = vi.hoisted(() => ({
  listarModelos: undefined as unknown as () => Promise<unknown>,
  concluirApresentacao: undefined as unknown as (m: string, t: string) => Promise<unknown>,
}));
vi.mock('../../api/cliente', async (original) => ({
  ...(await original<typeof import('../../api/cliente')>()),
  listarModelos: () => falso.listarModelos(),
  concluirApresentacao: (m: string, t: string) => falso.concluirApresentacao(m, t),
}));

// SDK falso: botões para disparar os callbacks; a montagem conta quantas vezes o componente nasceu
const montagens = vi.hoisted(() => ({ n: 0 }));
vi.mock('@injistack/react-inji-verify-sdk', async () => {
  const { useEffect } = await import('react');
  return {
    OpenID4VPVerification: (p: {
      triggerElement: React.ReactNode;
      clientId: string;
      verifyServiceUrl: string;
      isSameDeviceFlowEnabled: boolean;
      onVPReceived: (t: string) => void;
      onQrCodeExpired: () => void;
      onError: (e: { errorMessage: string }) => void;
    }) => {
      useEffect(() => {
        montagens.n++;
      }, []);
      return (
        <div data-testid="sdk" data-client={p.clientId} data-url={p.verifyServiceUrl} data-mesmo={String(p.isSameDeviceFlowEnabled)}>
          {p.triggerElement}
          <button onClick={() => p.onVPReceived('t-1')}>sdk recebeu</button>
          <button onClick={p.onQrCodeExpired}>sdk expirou</button>
          <button onClick={() => p.onError({ errorMessage: 'Falha no SDK.' })}>sdk erro</button>
        </div>
      );
    },
  };
});

const modelos = {
  modelos: [
    { id: 'biblioteca', nome: 'Biblioteca', descricao: 'Empréstimo de livros.', tipoCredencial: 'CredencialEscolar', campos: [{ rotulo: 'Nome', caminho: ['nomeCompleto'] }, { rotulo: 'Escola', caminho: ['escola'] }], dcqlQuery: { credentials: [] } },
    { id: 'transporte', nome: 'Transporte escolar', descricao: 'Passe do ônibus.', tipoCredencial: 'CredencialEscolar', campos: [{ rotulo: 'Turno', caminho: ['turno'] }], dcqlQuery: { credentials: [] } },
  ],
};

async function abrirBiblioteca() {
  const usuario = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PaginaServicos />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await usuario.click(await screen.findByRole('button', { name: 'Escolher Biblioteca' }));
  await screen.findByTestId('sdk');
  return usuario;
}

describe('PaginaServicos', () => {
  it('lista os modelos com os campos pedidos', async () => {
    falso.listarModelos = async () => modelos;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <PaginaServicos />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Biblioteca' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Transporte escolar' })).toBeInTheDocument();
    expect(screen.getByText('Campos pedidos: Nome, Escola')).toBeInTheDocument();
  });

  it('api fora do ar', async () => {
    falso.listarModelos = async () => {
      throw new ApiForaDoAr();
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <PaginaServicos />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('api fora do ar')).toBeInTheDocument();
  });

  it('escolher o modelo mostra o SDK com o fluxo entre aparelhos e o botão Gerar QR', async () => {
    falso.listarModelos = async () => modelos;
    await abrirBiblioteca();
    const sdk = screen.getByTestId('sdk');
    expect(sdk).toHaveAttribute('data-client', 'did:web:emissor.poc.test:v1:verify');
    expect(sdk).toHaveAttribute('data-url', `${location.origin}/v1/verify`);
    expect(sdk).toHaveAttribute('data-mesmo', 'false');
    expect(screen.getByRole('button', { name: 'Gerar QR' })).toBeInTheDocument();
  });

  it('acesso liberado mostra os campos', async () => {
    falso.listarModelos = async () => modelos;
    falso.concluirApresentacao = async (m, t) => {
      expect([m, t]).toEqual(['biblioteca', 't-1']);
      return { decisao: 'aceita', motivos: [], campos: [{ rotulo: 'Nome', valor: 'Ana Souza' }, { rotulo: 'Escola', valor: 'Escola A' }] };
    };
    const usuario = await abrirBiblioteca();
    await usuario.click(screen.getByRole('button', { name: 'sdk recebeu' }));
    expect(await screen.findByRole('heading', { name: 'Acesso liberado' })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'Nome' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Ana Souza' })).toBeInTheDocument();
  });

  it('acesso negado mostra os motivos', async () => {
    falso.listarModelos = async () => modelos;
    falso.concluirApresentacao = async () => ({ decisao: 'recusada', motivos: ['Credencial revogada pelo emissor.'], campos: [{ rotulo: 'Nome', valor: null }] });
    const usuario = await abrirBiblioteca();
    await usuario.click(screen.getByRole('button', { name: 'sdk recebeu' }));
    expect(await screen.findByRole('heading', { name: 'Acesso negado' })).toBeInTheDocument();
    expect(screen.getByText('Credencial revogada pelo emissor.')).toBeInTheDocument();
  });

  it('502 mostra a mensagem e Novo pedido remonta o SDK', async () => {
    falso.listarModelos = async () => modelos;
    falso.concluirApresentacao = async () => {
      throw new ErroDaApi('Verificador indisponível.');
    };
    const usuario = await abrirBiblioteca();
    const antes = montagens.n;
    await usuario.click(screen.getByRole('button', { name: 'sdk recebeu' }));
    expect(await screen.findByText('Verificador indisponível.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Acesso/ })).not.toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Novo pedido' }));
    expect(await screen.findByTestId('sdk')).toBeInTheDocument();
    expect(montagens.n).toBe(antes + 1);
  });

  it('QR expirado oferece Gerar outro QR', async () => {
    falso.listarModelos = async () => modelos;
    const usuario = await abrirBiblioteca();
    await usuario.click(screen.getByRole('button', { name: 'sdk expirou' }));
    expect(screen.getByText('O QR expirou.')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Gerar outro QR' }));
    expect(await screen.findByTestId('sdk')).toBeInTheDocument();
  });

  it('erro do SDK mostra a mensagem', async () => {
    falso.listarModelos = async () => modelos;
    const usuario = await abrirBiblioteca();
    await usuario.click(screen.getByRole('button', { name: 'sdk erro' }));
    expect(screen.getByText(/Falha no SDK\./)).toBeInTheDocument();
  });
});
