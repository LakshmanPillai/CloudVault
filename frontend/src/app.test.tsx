import '@testing-library/jest-dom/vitest';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Auth } from './Auth';
import { api, cache, kind, session, size } from './api';
import { Failure, Glyph, Loading, Providers, ThemeSwitch } from './ui';
import { Shares, Storage } from './Actions';

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  cache.clear();
});
describe('access and identity', () => {
  it('keeps the session observer attached after a failed refresh', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })));
    cache.setQueryData(['drive', 'me'], { name: 'User' });
    const original = cache.getQueryCache().find({ queryKey: ['drive', 'me'] });
    expect(await session()).toBeNull();
    expect(cache.getQueryCache().find({ queryKey: ['drive', 'me'] })).toBe(original);
  });
  it('renews once and retries a protected query', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(new Response('{}'))
      .mockResolvedValueOnce(new Response('[]'));
    vi.stubGlobal('fetch', fetch);
    expect(await api('/items')).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  it('checks registration fields and exposes a password toggle', async () => {
    const u = userEvent.setup();
    render(
      <MemoryRouter>
        <Auth registering />
      </MemoryRouter>,
    );
    await u.type(screen.getByPlaceholderText('At least 10 characters'), 'password123');
    await u.click(screen.getAllByLabelText('Show password')[0]);
    expect(screen.getByPlaceholderText('At least 10 characters')).toHaveAttribute('type', 'text');
    await u.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Passwords must match.')).toBeInTheDocument();
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument();
  });
  it('reports sign-in errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{"message":"Check credentials"}', { status: 401 })),
    );
    const u = userEvent.setup();
    render(
      <MemoryRouter>
        <Auth />
      </MemoryRouter>,
    );
    await u.type(screen.getByPlaceholderText('you@example.com'), 'alex@example.test');
    await u.type(screen.getByPlaceholderText('Enter your password'), 'test');
    await u.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Check credentials');
  });
});
describe('workspace components', () => {
  it('persists the selected theme', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => values.get(k),
      setItem: (k: string, v: string) => values.set(k, v),
    });
    render(
      <Providers>
        <ThemeSwitch />
      </Providers>,
    );
    await userEvent.click(screen.getByLabelText('Dark mode'));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('theme')).toBe('dark');
  });
  it('provides loading and recovery states', async () => {
    const retry = vi.fn();
    render(
      <>
        <Loading />
        <Failure message="Unavailable" retry={retry} />
      </>,
    );
    expect(screen.getByRole('status')).toHaveAccessibleName('Loading');
    await userEvent.click(screen.getByText('Try again'));
    expect(retry).toHaveBeenCalledOnce();
  });
  it('uses a real quota fraction and distinct file types', () => {
    const item = { name: 'report.pdf', mime: 'application/pdf', folder: false };
    expect(kind(item)).toBe('PDF');
    expect(size(1024)).toBe('1 KB');
    const { container } = render(
      <>
        <Glyph item={item} />
        <Storage
          user={{
            name: 'A',
            email: 'a@b.co',
            id: '1',
            used: 50,
            saved: 0,
            quota: 100,
            maxUpload: 10,
            created: '',
          }}
        />
      </>,
    );
    expect(container.querySelector('.PDF')).toBeTruthy();
    expect(screen.getByText('50%')).toBeVisible();
  });
  it('only offers revocation on active links', async () => {
    const revoke = vi.fn();
    render(
      <Shares
        revoke={revoke}
        links={(['Active', 'Revoked', 'Expired'] as const).map((status) => ({
          status,
          id: status,
          fileId: 'id',
          remaining: null,
          downloads: 0,
          protectedByPassword: false,
          name: 'test.txt',
          expires: '2027-01-01',
        }))}
      />,
    );
    await userEvent.click(screen.getByText('Revoke'));
    expect(revoke.mock.calls[0][0].status).toBe('Active');
  });
});
