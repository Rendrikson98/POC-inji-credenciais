import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { PaginaHub } from './features/hub-dados/PaginaHub';
import { PaginaPortal } from './features/portal/PaginaPortal';

const clienteQuery = new QueryClient();

export function App() {
  return (
    <QueryClientProvider client={clienteQuery}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<PaginaPortal />} />
          <Route path="/hub-dados" element={<PaginaHub />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
