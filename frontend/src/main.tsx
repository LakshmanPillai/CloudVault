import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import '@fontsource-variable/inter';
import './styles.css';
import './privacy.css';
import { cache, session } from './api';
import { Auth } from './Auth';
import { Providers, Loading, Failure } from './ui';
import { PublicPage } from './Preview';
import { Portal } from './Requests';
import { Workspace } from './Workspace';

function Private() {
  const path = useLocation().pathname;
  const me = useQuery({ queryKey: ['drive', 'me'], queryFn: session });
  if (me.isPending) return <Loading />;
  if (me.error) return <Failure message={me.error.message} retry={me.refetch} />;
  if (!me.data)
    return path === '/register' ? (
      <Auth key="register" registering />
    ) : path === '/login' ? (
      <Auth key="login" />
    ) : (
      <Navigate to="/login" replace />
    );
  if (
    !/^\/(home|files(\/[\w-]+)?|recent|starred|vault|requests|activity|shared|trash|settings)$/.test(
      path,
    )
  )
    return <Navigate to="/home" replace />;
  return <Workspace key={me.data.id} user={me.data} />;
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={cache}>
    <Providers>
      <BrowserRouter>
        <Routes>
          <Route path="/r/:token" element={<Portal />} />
          <Route path="/s/:token" element={<PublicPage />} />
          <Route path="*" element={<Private />} />
        </Routes>
      </BrowserRouter>
    </Providers>
  </QueryClientProvider>,
);
