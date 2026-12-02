import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { PaginaHub } from './features/hub-dados/PaginaHub';
import { PaginaAluno } from './features/modulo-credenciais/PaginaAluno';
import { PaginaModuloCredenciais } from './features/modulo-credenciais/PaginaModuloCredenciais';
import { PaginaPortal } from './features/portal/PaginaPortal';

const clienteQuery = new QueryClient();

export function App() {
  return (
    <QueryClientProvider client={clienteQuery}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<PaginaPortal />} />
          <Route path="/hub-dados" element={<PaginaHub />} />
          <Route path="/modulo-credenciais" element={<PaginaModuloCredenciais />} />
          <Route path="/modulo-credenciais/alunos/:cpf" element={<PaginaAluno />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
