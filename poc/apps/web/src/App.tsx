import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { PaginaEscola } from './features/escola/PaginaEscola';
import { PaginaHub } from './features/hub-dados/PaginaHub';
import { PaginaAluno } from './features/modulo-credenciais/PaginaAluno';
import { PaginaModuloCredenciais } from './features/modulo-credenciais/PaginaModuloCredenciais';
import { PaginaServicos } from './features/portal-servicos/PaginaServicos';
import { PaginaValidacao } from './features/validacao/PaginaValidacao';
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
          <Route path="/escola" element={<PaginaEscola />} />
          <Route path="/servicos" element={<PaginaServicos />} />
          <Route path="/validar" element={<PaginaValidacao />} />
          <Route path="/validar/:id" element={<PaginaValidacao />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
