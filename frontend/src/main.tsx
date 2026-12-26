import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import '@fontsource-variable/inter';
import './styles.css';
import './privacy.css';
import { cache, session } from './api';
import { Auth } from './Auth';
import { Providers, Brand, Failure } from './ui';
import { PublicPage } from './Preview';
import { Portal } from './Requests';
import { Workspace } from './Workspace';

class BackendStartingError extends Error {
  constructor() {
    super('CloudVault could not connect. Please try again.');
  }
}

// Each health check is bounded, and only this read-only probe is retried.
async function checkBackend(signal: AbortSignal) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  const timeout = setTimeout(cancel, 25000);
  try {
    const response = await fetch('/api/health', {
      signal: controller.signal,
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok || (await response.json())?.status !== 'up') {
      throw new BackendStartingError();
    }
  } catch {
    throw new BackendStartingError();
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
  }
}

async function startupSession({ signal }: { signal: AbortSignal }) {
  await checkBackend(signal);
  if (signal.aborted) throw new BackendStartingError();
  return session();
}

function StartingCloudVault() {
  return (
    <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div role="status" aria-live="polite" style={{ maxWidth: 360, textAlign: 'center' }}>
        <Brand />
        <h2 style={{ marginTop: 24 }}>Starting CloudVault…</h2>
        <p>The server may be waking up. This can take a few minutes on free hosting.</p>
        <progress aria-label="Connecting to CloudVault" style={{ width: '100%', marginTop: 16 }} />
        <p style={{ marginTop: 16 }}>You will continue automatically when it is ready.</p>
      </div>
    </main>
  );
}

function Private() {
  const path = useLocation().pathname;
  const me = useQuery({
    queryKey: ['drive', 'me'],
    queryFn: startupSession,
    networkMode: 'always',
    retry: (failureCount, error) => failureCount < 7 && error instanceof BackendStartingError,
    retryDelay: 3500,
  });
  if (me.isPending) return <StartingCloudVault />;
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
