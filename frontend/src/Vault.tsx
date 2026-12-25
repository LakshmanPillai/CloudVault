import { useState, useRef, useEffect, useContext, useCallback, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, KeyRound, LockKeyhole, ShieldCheck, FileLock2, Trash2, Upload } from 'lucide-react';
import { api, request, invalidate, date, size, type User } from './api';
import { derive, openSealed, openText, encode64, seal, sealText } from './crypto';
import { Secret, Icon, Loading, Failure, Modal, Notify } from './ui';

type Sealed = { id: string; sealedName: string; bytes: number; created: string };
type State = { setup: { salt: string; verifier: string } | null; files: Sealed[] };
const idle = 300000;
const marker = 'CloudVault private vault';
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.download = name;
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function Vault({ user }: { user: User }) {
  const notify = useContext(Notify);
  const state = useQuery({ queryKey: ['drive', 'vault', user.id], queryFn: () => api<State>('/vault') });
  const [key, setKey] = useState<CryptoKey>();
  const [names, label] = useState<Record<string, string>>({});
  const [busy, status] = useState(''),
    [error, fail] = useState(''),
    [target, remove] = useState<Sealed>();
  const generation = useRef(0),
    last = useRef(0),
    input = useRef<HTMLInputElement>(null);
  const lock = useCallback(() => {
    generation.current++;
    setKey(undefined);
    label({});
    remove(undefined);
    fail('');
    status('');
  }, []);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  useEffect(() => {
    if (!key) return;
    const check = () => {
      if (Date.now() - last.current >= idle) lock();
    };
    const touch = () => {
      check();
      last.current = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'pointermove', 'wheel', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pagehide', lock);
    const timer = window.setInterval(check, 1000);
    return () => {
      clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pagehide', lock);
    };
  }, [key, lock]);
  useEffect(() => {
    if (!key || !state.data) return;
    const epoch = generation.current;
    void Promise.all(
      state.data.files.map(async (f) => [
        f.id,
        await openText(key, f.sealedName, user.id + '/' + f.id + '/name').catch(
          () => 'Damaged filename',
        ),
      ]),
    ).then((entries) => {
      if (epoch === generation.current) label(Object.fromEntries(entries));
    });
  }, [key, state.data, user.id]);
  if (state.isPending) return <Loading />;
  if (state.error) return <Failure message={state.error.message} retry={state.refetch} />;
  const { setup, files } = state.data;
  async function unlock(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    fail('');
    const epoch = generation.current;
    const data = new FormData(e.currentTarget);
    const pass = String(data.get('passphrase'));
    if (!setup && pass !== data.get('repeat')) {
      fail('Passphrases must match.');
      return;
    }
    if (!pass.trim()) {
      fail('Enter a passphrase.');
      return;
    }
    e.currentTarget.reset();
    status('Deriving your key…');
    try {
      const salt = setup?.salt || encode64(crypto.getRandomValues(new Uint8Array(32)));
      const secret = await derive(pass, salt);
      if (epoch !== generation.current) return;
      if (setup) {
        const check = await openText(secret, setup.verifier, user.id + '/check');
        if (check !== marker) throw Error();
      } else {
        await api('/vault', 'POST', {
          salt,
          verifier: await sealText(secret, marker, user.id + '/check'),
        });
        await state.refetch();
      }
      if (epoch === generation.current) {
        last.current = Date.now();
        setKey(secret);
      }
    } catch (e) {
      if (epoch === generation.current)
        fail(setup ? 'Incorrect passphrase or damaged vault.' : (e as Error).message);
    } finally {
      if (epoch === generation.current) status('');
    }
  }
  async function send(files: File[]) {
    const epoch = generation.current;
    if (!key || busy) return;
    fail('');
    try {
      for (const file of files) {
        if (file.size + 28 > user.maxUpload)
          throw Error('This file exceeds the encrypted upload limit.');
        if (file.name.length > 255) throw Error('Choose a shorter file name.');
        status('Encrypting on this device…');
        const id = crypto.randomUUID(),
          prefix = user.id + '/' + id;
        const data = new FormData();
        data.set('id', id);
        data.set('sealedName', await sealText(key, file.name, prefix + '/name'));
        const bytes = await seal(key, await file.arrayBuffer(), prefix + '/body');
        data.set('file', new Blob([bytes], { type: 'application/octet-stream' }), 'sealed.bin');
        if (epoch !== generation.current) return;
        status('Sending encrypted file…');
        await api('/vault/files', 'POST', data);
        if (epoch !== generation.current) return;
      }
      notify('Encrypted upload complete');
    } catch (e) {
      if (epoch === generation.current) fail((e as Error).message);
    } finally {
      if (epoch === generation.current) status('');
      void invalidate();
    }
  }
  async function read(f: Sealed) {
    if (!key) return;
    const epoch = generation.current;
    status('Verifying and decrypting…');
    fail('');
    try {
      const encrypted = await (await request('/vault/files/' + f.id)).arrayBuffer();
      const data = await openSealed(key, new Uint8Array(encrypted), user.id + '/' + f.id + '/body');
      if (epoch === generation.current)
        saveBlob(new Blob([data], { type: 'application/octet-stream' }), names[f.id]);
    } catch {
      if (epoch === generation.current) fail('Could not verify this file. No decrypted copy was saved.');
    } finally {
      if (epoch === generation.current) status('');
    }
  }
  if (!crypto.subtle)
    return <p className="error">Private Vault requires HTTPS or localhost and Web Crypto.</p>;
  if (!key)
    return (
      <div className="vault-entry">
        <div className="feature-symbol">
          <LockKeyhole />
        </div>
        <h2>{setup ? 'Unlock your vault' : 'Set up your private vault'}</h2>
        <p>Files and names are encrypted in this browser. Only the vault passphrase can unlock them.</p>
        <form onSubmit={unlock}>
          <label>
            Vault passphrase
            <Secret
              name="passphrase"
              autoComplete="off"
              required
              minLength={12}
              maxLength={256}
              placeholder={setup ? 'Enter your vault passphrase' : 'At least 12 characters'}
            />
          </label>
          {!setup && (
            <label>
              Confirm passphrase
              <Secret name="repeat" required autoComplete="off" />
            </label>
          )}
          <div className="warning">
            <KeyRound />
            <span>
              Use a separate passphrase and keep it safe. If you forget it, your files cannot be
              recovered.
            </span>
          </div>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button className="btn primary" disabled={!!busy}>
            {busy || (setup ? 'Unlock vault' : 'Create vault')}
          </button>
        </form>
      </div>
    );
  return (
    <section
      className="feature vault-files"
      onDrop={(e) => {
        e.stopPropagation();
        e.preventDefault();
        void send(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="feature-tools">
        <p>
          <ShieldCheck />
          Encrypted locally · Locks after 5 minutes of inactivity
        </p>
        <div className="controls">
          <button className="btn" onClick={lock}>
            <LockKeyhole />
            Lock
          </button>
          <button className="btn primary" disabled={!!busy} onClick={() => input.current?.click()}>
            <Upload />
            Encrypt & upload
          </button>
        </div>
      </div>
      <input
        type="file"
        hidden
        multiple
        aria-label="Encrypt files"
        ref={input}
        onChange={(e) => {
          void send(Array.from(e.target.files || []));
          e.target.value = '';
        }}
      />
      {busy && <p role="status">{busy}</p>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {files.length ? (
        files.map((f) => (
          <div className="linkline" key={f.id}>
            <FileLock2 />
            <div className="min-w-0 flex-1">
              <b className="block truncate">{names[f.id] || 'Decrypting…'}</b>
              <p>
                {size(f.bytes - 28)} · {date(f.created)}
              </p>
            </div>
            <Icon label="Decrypt and download" disabled={!names[f.id] || !!busy} onClick={() => read(f)}>
              <Download />
            </Icon>
            <Icon label="Delete encrypted file" disabled={!!busy} onClick={() => remove(f)}>
              <Trash2 />
            </Icon>
          </div>
        ))
      ) : (
        <div className="empty">
          <FileLock2 />
          <h2>Your vault is empty</h2>
          <p>Drop files here to encrypt them before upload.</p>
        </div>
      )}
      {target && (
        <Modal title="Delete encrypted file?" close={() => remove(undefined)}>
          <p>This permanently removes the encrypted file. It cannot be restored from Trash.</p>
          <div className="buttons">
            <button className="btn" onClick={() => remove(undefined)}>
              Cancel
            </button>
            <button
              className="btn danger"
              onClick={async () => {
                try {
                  await api('/vault/files/' + target.id, 'DELETE');
                  await invalidate();
                } catch (e) {
                  fail((e as Error).message);
                } finally {
                  remove(undefined);
                }
              }}
            >
              Delete permanently
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
