import { useState, useContext, useRef, type FormEvent } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  CircleCheck,
  Clipboard,
  FileUp,
  FolderOpen,
  History,
  Inbox,
  LockKeyhole,
  Plus,
  Send,
  Upload,
} from 'lucide-react';
import { api, date, size, invalidate, type Entry, type User } from './api';
import { Brand, Failure, Loading, Modal, Notify, Secret, ThemeSwitch } from './ui';
import { path } from './Actions';

type PublicInfo = {
  title: string;
  description: string;
  expires: string;
  maxBytes: number;
  allowed: string[];
  protectedByPassword: boolean;
};
type Collection = {
  id: string;
  folderId: string | null;
  info: PublicInfo;
  maximum: number;
  submissions: number;
  status: string;
};
type Submission = { id: string; filename: string; bytes: number; created: string };
const formats = ['pdf', 'txt', 'png', 'jpg'];
function nextWeek() {
  const d = new Date(Date.now() + 7 * 86400000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function CreateRequest({ folders, user, close }: { folders: Entry[]; user: User; close: () => void }) {
  const [url, show] = useState(''),
    [error, fail] = useState(''),
    [copied, copy] = useState(false),
    [busy, wait] = useState(false);
  const cap = user.maxUpload / 1048576;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    fail('');
    const input = new FormData(e.currentTarget),
      fields = Object.fromEntries(input);
    const allowed = input.getAll('types');
    if (!allowed.length) {
      fail('Select at least one file type.');
      return;
    }
    wait(true);
    try {
      const result = await api<{ url: string }>('/requests', 'POST', {
        title: fields.title,
        description: fields.description,
        folderId: fields.folder,
        allowed,
        expires: new Date(String(fields.expires)).toISOString(),
        password: fields.password,
        maxBytes: Math.floor(Number(fields.mb) * 1048576),
        maximum: Number(fields.count),
      });
      show(result.url);
      void invalidate();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <Modal
      title={url ? 'Request ready' : 'New file request'}
      close={() => {
        if (!busy) close();
      }}
    >
      {url ? (
        <div className="stack">
          <div className="notice">
            <CircleCheck />
            Your upload-only link is active.
          </div>
          <label>
            Copy the link now. It won’t be shown again.
            <input value={url} readOnly onFocus={(e) => e.target.select()} />
          </label>
          <p>Send any password separately. Recipients can upload files without seeing your folder.</p>
          {error && <p className="error">{error}</p>}
          <div className="buttons">
            <button className="btn" onClick={close}>
              Done
            </button>
            <button
              className="btn primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  copy(true);
                } catch {
                  fail('Select and copy the link manually.');
                }
              }}
            >
              <Clipboard />
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
        </div>
      ) : !folders.length ? (
        <div className="stack">
          <p>Create a destination folder in My Files before making a request.</p>
          <Link to="/files">Go to My Files</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="request-form">
          <label>
            Request title
            <input
              name="title"
              required
              maxLength={100}
              placeholder="e.g. Final assignments"
              autoFocus
            />
          </label>
          <label>
            Description (optional)
            <textarea
              name="description"
              maxLength={800}
              rows={2}
              placeholder="Instructions for contributors"
            />
          </label>
          <label>
            Destination folder
            <select name="folder" required>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {[...path(f, folders), f].map((v) => v.name).join(' / ')}
                </option>
              ))}
            </select>
          </label>
          <label>
            Expires at
            <input name="expires" type="datetime-local" defaultValue={nextWeek()} required />
          </label>
          <div className="pair">
            <label>
              File limit (MB)
              <input
                name="mb"
                type="number"
                defaultValue={Math.min(cap, 10)}
                step="any"
                min={0.000001}
                max={cap}
                required
              />
            </label>
            <label>
              Max submissions
              <input name="count" type="number" min={1} max={500} defaultValue={20} required />
            </label>
          </div>
          <fieldset>
            <legend>Allowed file types</legend>
            <div className="format-options">
              {formats.map((v) => (
                <label className="checkrow" key={v}>
                  <input type="checkbox" defaultChecked={v === 'pdf'} value={v} name="types" />
                  {v.toUpperCase()}
                </label>
              ))}
            </div>
          </fieldset>
          <label>
            Password (optional)
            <Secret
              name="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={72}
              placeholder="At least 8 characters"
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="buttons">
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
            <button className="btn primary" disabled={busy}>
              Create request
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
function HistoryList({ request, close }: { request: Collection; close: () => void }) {
  const log = useQuery({
    queryKey: ['drive', 'submissions', request.id],
    queryFn: () => api<Submission[]>('/requests/' + request.id + '/submissions'),
    staleTime: 0,
  });
  return (
    <Modal title="Submission history" close={close}>
      <p className="truncate">{request.info.title}</p>
      {log.isPending ? (
        <Loading />
      ) : log.error ? (
        <Failure message={log.error.message} retry={log.refetch} />
      ) : !log.data.length ? (
        <p>No files received yet.</p>
      ) : (
        log.data.map((s) => (
          <div className="linkline" key={s.id}>
            <FileUp />
            <div className="min-w-0">
              <b className="truncate block">{s.filename}</b>
              <p>
                {size(s.bytes)} · {date(s.created, true)}
              </p>
            </div>
          </div>
        ))
      )}
    </Modal>
  );
}
export function RequestManager({ all, user }: { all: Entry[]; user: User }) {
  const [create, show] = useState(false),
    [history, inspect] = useState<Collection>(),
    [target, revoke] = useState<Collection>();
  const notify = useContext(Notify);
  const folders = all.filter((i) => i.folder && !i.deleted);
  const data = useQuery({
    queryKey: ['drive', 'requests', user.id],
    queryFn: () => api<Collection[]>('/requests'),
    refetchInterval: 20000,
    staleTime: 0,
  });
  async function change(item: Collection, cancel = false) {
    try {
      await api(
        '/requests/' + item.id,
        cancel ? 'DELETE' : 'PATCH',
        cancel ? undefined : { active: item.status === 'Paused' },
      );
      await invalidate();
      notify(
        cancel ? 'Request revoked' : item.status === 'Paused' ? 'Request activated' : 'Request paused',
      );
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      revoke(undefined);
    }
  }
  if (data.isPending) return <Loading />;
  if (data.error) return <Failure message={data.error.message} retry={data.refetch} />;
  return (
    <div className="feature">
      <div className="feature-tools">
        <p>Collect files through an upload-only link. Your folder stays private.</p>
        <button className="btn primary" onClick={() => show(true)}>
          <Plus />
          New request
        </button>
      </div>
      {!data.data.length ? (
        <div className="empty">
          <Inbox />
          <h2>No file requests yet</h2>
          <p>Create a link for assignments, applications or documents.</p>
        </div>
      ) : (
        <div>
          {data.data.map((item) => {
            const r = item.info,
              folder = folders.find((f) => f.id === item.folderId);
            return (
              <article className="collection" key={item.id}>
                <div className="feature-symbol">
                  <Inbox />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="subline">
                    <b className="truncate">{r.title}</b>
                    {r.protectedByPassword && <LockKeyhole />}
                  </div>
                  <p className="subline">
                    <FolderOpen />
                    {folder ? (
                      <Link className="truncate" to={'/files/' + folder.id}>
                        {folder.name}
                      </Link>
                    ) : (
                      'Unavailable'
                    )}{' '}
                    · {item.submissions} of {item.maximum} received
                  </p>
                  <p>
                    {r.allowed.join(', ').toUpperCase()} · {size(r.maxBytes)} per file ·{' '}
                    {date(r.expires, true)}
                  </p>
                </div>
                <div className="collection-actions">
                  <span className={item.status === 'Active' ? 'active-text' : ''}>{item.status}</span>
                  <button className="btn" onClick={() => inspect(item)}>
                    <History />
                    History
                  </button>
                  {['Active', 'Paused'].includes(item.status) && (
                    <button className="btn" onClick={() => change(item)}>
                      {item.status === 'Active' ? 'Pause' : 'Activate'}
                    </button>
                  )}
                  {['Active', 'Paused', 'Unavailable'].includes(item.status) && (
                    <button className="btn red" onClick={() => revoke(item)}>
                      Revoke
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {create && <CreateRequest folders={folders} user={user} close={() => show(false)} />}
      {history && <HistoryList request={history} close={() => inspect(undefined)} />}
      {target && (
        <Modal title="Revoke request?" close={() => revoke(undefined)}>
          <p>Uploads will stop permanently. Files already received stay in your folder.</p>
          <div className="buttons">
            <button className="btn" onClick={() => revoke(undefined)}>
              Cancel
            </button>
            <button className="btn danger" onClick={() => change(target, true)}>
              Revoke request
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
function SendFile({ info, endpoint }: { info: PublicInfo; endpoint: string }) {
  const [pct, progress] = useState<number>(),
    [sent, success] = useState(false),
    [error, fail] = useState(''),
    [file, pick] = useState<File>();
  const upload = useRef<XMLHttpRequest | null>(null);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    fail('');
    if (!file || !file.size || file.size > info.maxBytes) {
      fail('Select a non-empty file within the size limit.');
      return;
    }
    const form = new FormData(e.currentTarget);
    form.set('file', file);
    const xhr = (upload.current = new XMLHttpRequest());
    xhr.open('POST', '/api' + endpoint);
    xhr.setRequestHeader('X-CloudVault', '1');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) progress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.onload = () => {
      if (xhr.status === 204) success(true);
      else fail(xhr.response?.message || 'Submission failed. Please retry.');
    };
    xhr.onerror = () => fail('Connection failed. Try again.');
    xhr.onabort = () => fail('Upload canceled.');
    xhr.onloadend = () => progress(undefined);
    progress(0);
    xhr.send(form);
  }
  if (sent)
    return (
      <div className="empty">
        <CircleCheck />
        <h2>File submitted</h2>
        <p>The recipient received your file.</p>
      </div>
    );
  return (
    <form onSubmit={submit} className="stack">
      <div className="feature-symbol">
        <Send />
      </div>
      <h1>{info.title}</h1>
      {info.description && <p className="whitespace-pre-wrap">{info.description}</p>}
      <label
        className="drop-input"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (pct == null) pick(e.dataTransfer.files[0]);
        }}
      >
        <Upload />
        <b>{file ? file.name : 'Choose a file or drop it here'}</b>
        <p>
          {info.allowed.join(', ').toUpperCase()} · Up to {size(info.maxBytes)}
        </p>
        <input
          aria-label="Choose file"
          type="file"
          disabled={pct != null}
          accept={info.allowed.map((v) => (v === 'jpg' ? '.jpg,.jpeg' : '.' + v)).join(',')}
          onChange={(e) => pick(e.target.files?.[0])}
        />
      </label>
      {info.protectedByPassword && (
        <label>
          Request password
          <Secret name="password" autoComplete="off" required />
        </label>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {pct != null ? (
        <div className="subline">
          <progress value={pct} max={100} />
          {pct}%
          <button type="button" className="btn" onClick={() => upload.current?.abort()}>
            Cancel
          </button>
        </div>
      ) : (
        <button className="btn primary" disabled={!file}>
          <FileUp />
          Submit file
        </button>
      )}
      <p>Upload only · Closes {date(info.expires, true)}</p>
    </form>
  );
}
export function Portal() {
  const { token } = useParams(),
    endpoint = '/public/requests/' + token;
  const data = useQuery({
    queryKey: ['portal', token],
    queryFn: () => api<PublicInfo>(endpoint),
    gcTime: 0,
    staleTime: 0,
  });
  return (
    <main className="public">
      <header className="line">
        <Brand />
        <ThemeSwitch />
      </header>
      <section className="portal">
        {data.isPending ? (
          <Loading />
        ) : data.error ? (
          <Failure retry={data.refetch} message={data.error.message} />
        ) : (
          <SendFile key={endpoint} info={data.data} endpoint={endpoint} />
        )}
      </section>
    </main>
  );
}
