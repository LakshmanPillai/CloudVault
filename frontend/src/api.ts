import { QueryClient } from '@tanstack/react-query';
export type User = {
  id: string;
  name: string;
  email: string;
  created: string;
  used: number;
  quota: number;
  maxUpload: number;
  saved: number;
};
export type Entry = {
  id: string;
  name: string;
  parentId: string | null;
  folder: boolean;
  starred: boolean;
  bytes: number;
  mime: string | null;
  created: string;
  modified: string;
  accessed: string;
  deleted: string | null;
  trashRoot: string | null;
};
export type Shared = {
  id: string;
  fileId: string;
  name: string;
  expires: string;
  status: 'Active' | 'Expired' | 'Revoked' | 'Exhausted';
  remaining: number | null;
  downloads: number;
  protectedByPassword: boolean;
};
export type PublicFile = Pick<Entry, 'name' | 'bytes' | 'mime'> & {
  expires: string;
  remaining: number | null;
  protectedByPassword: boolean;
};
export const cache = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 15000, refetchOnWindowFocus: false } },
});
export function invalidate() {
  return cache.invalidateQueries({ queryKey: ['drive'] });
}
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
let renewing: Promise<boolean> | undefined;
export async function renew() {
  renewing ??= fetch('/api/auth/refresh', { method: 'POST', headers: { 'X-CloudVault': '1' } })
    .then((r) => r.ok)
    .finally(() => {
      renewing = undefined;
    });
  const valid = await renewing;
  if (!valid) {
    cache.removeQueries({ predicate: (q) => q.queryKey[1] !== 'me' });
    cache.setQueryData(['drive', 'me'], null);
  }
  return valid;
}
export async function request(path: string, method = 'GET', data?: unknown) {
  const options = {
    method,
    headers: {
      'X-CloudVault': '1',
      ...(data && !(data instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
    },
    body: data instanceof FormData ? data : data ? JSON.stringify(data) : undefined,
  };
  let r = await fetch('/api' + path, options);
  if (r.status === 401 && !/^\/(auth\/(login|register)|public)/.test(path) && (await renew()))
    r = await fetch('/api' + path, options);
  if (!r.ok)
    throw new ApiError(
      (await r.json().catch(() => null))?.message || 'Connection failed. Please retry.',
      r.status,
    );
  return r;
}
export async function api<T = void>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const r = await request(path, method, data);
  return r.status === 204 ? (undefined as T) : await r.json();
}
export async function session() {
  try {
    return await api<User>('/auth/me');
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  }
}
export async function download(path: string) {
  const { url } = await api<{ url: string }>(path + '/download');
  const a = document.createElement('a');
  a.href = url;
  a.rel = 'noreferrer';
  a.click();
}
export type DuplicateInfo = { name: string; location: string };
export class DuplicateFound extends Error {
  constructor(readonly duplicate: DuplicateInfo) {
    super('Duplicate file');
  }
}
export function upload(
  file: File,
  parent: string | null,
  progress: (pct: number) => void,
  signal: AbortSignal,
  retry = true,
  keepCopy = false,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    if (signal.aborted) {
      reject(Error('Canceled'));
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    const query = new URLSearchParams();
    if (parent) query.set('parentId', parent);
    if (keepCopy) query.set('keepCopy', 'true');
    xhr.open('POST', '/api/files/upload?' + query);
    xhr.setRequestHeader('X-CloudVault', '1');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) progress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.responseType = 'json';
    xhr.onload = () => {
      if (xhr.status === 401 && retry)
        renew()
          .then((ok) =>
            ok
              ? upload(file, parent, progress, signal, false, keepCopy)
              : Promise.reject(Error('Sign in again.')),
          )
          .then(resolve, reject);
      else if (xhr.status === 201) resolve();
      else if (xhr.status === 409 && xhr.response?.duplicate)
        reject(new DuplicateFound(xhr.response.duplicate));
      else reject(Error(xhr.response?.message || 'Upload failed. Try again.'));
    };
    xhr.onabort = () => reject(Error('Canceled'));
    xhr.onerror = () => reject(Error('Connection failed.'));
    xhr.onloadend = () => signal.removeEventListener('abort', abort);
    const data = new FormData();
    data.append('file', file);
    xhr.send(data);
  });
}
export function size(n: number) {
  if (n < 1024) return n + ' B';
  return n < 1048576 ? +(n / 1024).toFixed(1) + ' KB' : +(n / 1048576).toFixed(2) + ' MB';
}
export function date(s: string, time = false) {
  return new Date(s).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...(time ? { hour: 'numeric', minute: '2-digit' } : {}),
  });
}
export function kind(i: Pick<Entry, 'folder' | 'mime' | 'name'>) {
  if (i.folder) return 'Folder';
  if (i.mime === 'application/pdf') return 'PDF';
  if (i.mime?.startsWith('image')) return 'Image';
  if (i.mime?.startsWith('video')) return 'Video';
  if (i.mime?.startsWith('audio')) return 'Audio';
  if (/\.(xlsx?|csv|ods)$/i.test(i.name)) return 'Spreadsheet';
  if (/\.(zip|7z|tar|gz|rar)$/i.test(i.name)) return 'Archive';
  if (/\.(docx?|txt|md|odt)$/i.test(i.name)) return 'Document';
  return i.mime === 'text/plain' ? 'Text' : 'File';
}
