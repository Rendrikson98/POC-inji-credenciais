import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { PaginaPortal } from './features/portal/PaginaPortal';

const clienteQuery = new QueryClient();

export function App() {
  return (
    <QueryClientProvider client={clienteQuery}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<PaginaPortal />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
