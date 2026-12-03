import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiForaDoAr, type obterSaude } from '../../api/cliente';
import { PaginaPortal } from './PaginaPortal';

// função simples, não vi.fn: o vitest 5 deixa a rejeição de um vi.fn sem tratamento
const falso = vi.hoisted(() => ({ obterSaude: undefined as unknown as typeof obterSaude }));
vi.mock('../../api/cliente', async (original) => ({
  ...(await original<typeof import('../../api/cliente')>()),
  obterSaude: () => falso.obterSaude(),
}));

function renderizar() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PaginaPortal />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PaginaPortal', () => {
  it('Hub, Módulo de credenciais, Escola e Portal de serviços são links e as outras áreas aparecem "em breve"', async () => {
    falso.obterSaude = async () => ({ estado: 'ok', servicos: [] });
    renderizar();
    expect(screen.getAllByText('em breve')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Hub de dados' })).toHaveAttribute('href', '/hub-dados');
    expect(screen.getByRole('link', { name: 'Módulo de credenciais' })).toHaveAttribute('href', '/modulo-credenciais');
    expect(screen.getByRole('link', { name: 'Portal de serviços' })).toHaveAttribute('href', '/servicos');
    expect(screen.getByRole('link', { name: 'Escola' })).toHaveAttribute('href', '/escola');
    await screen.findByText('ok');
  });

  it('banco indisponível mostra o detalhe', async () => {
    falso.obterSaude = async () => ({
      estado: 'degradado',
      servicos: [{ nome: 'banco', disponivel: false, detalhe: 'ECONNREFUSED' }],
    });
    renderizar();
    expect(await screen.findByText(/indisponível/)).toBeInTheDocument();
    expect(screen.getByText(/ECONNREFUSED/)).toBeInTheDocument();
  });

  it('api fora do ar mantém o roteiro', async () => {
    falso.obterSaude = async () => {
      throw new ApiForaDoAr();
    };
    renderizar();
    expect(await screen.findByText('api fora do ar')).toBeInTheDocument();
    expect(screen.getByText('Hub de dados')).toBeInTheDocument();
  });
});
