import { useState, useContext, type FormEvent } from 'react';
import { Check, Copy, Folder, Link2, ShieldCheck, Trash2, Undo2 } from 'lucide-react';
import { api, size, date, invalidate, cache, type User, type Entry, type Shared } from './api';
import { Notify, Modal, Secret, Theme, Glyph } from './ui';
import { Preview, DownloadButton } from './Preview';

export type Action =
  | 'folder'
  | 'trash'
  | 'restore'
  | 'purge'
  | 'empty'
  | 'move'
  | 'share'
  | 'preview'
  | 'revoke'
  | 'rename';
export type Task = { type: Action; items: Entry[]; link?: Shared };
export function path(item: Entry, all: Entry[]) {
  const parents: Entry[] = [];
  let p = all.find((x) => x.id === item.parentId);
  while (p) {
    parents.unshift(p);
    const id: string | null = p.parentId;
    p = all.find((x) => x.id === id);
  }
  return parents;
}
export function ActionModal({
  task,
  all,
  parent,
  close,
  done,
}: {
  task: Task;
  all: Entry[];
  parent: string | null;
  close: () => void;
  done: () => void;
}) {
  const { type, items, link } = task;
  const first = items[0];
  const [budget, limit] = useState('');
  const [protectedLink, protect] = useState(false);
  const [value, set] = useState(type === 'share' ? '24' : type === 'rename' ? first.name : '');
  const [busy, wait] = useState(false),
    [url, show] = useState(''),
    [copied, copy] = useState(false),
    [error, fail] = useState('');
  const notify = useContext(Notify);
  if (type === 'preview') {
    const resource = '/files/' + first.id;
    return (
      <Modal wide title={first.name} close={close}>
        <Preview item={first} path={resource} />
        <div className="line">
          <p>{size(first.bytes)}</p>
          <DownloadButton path={resource} />
        </div>
      </Modal>
    );
  }
  const destructive = ['trash', 'purge', 'empty', 'revoke'].includes(type);
  const title = {
    folder: 'New folder',
    move: 'Move to',
    share: 'Share file',
    revoke: 'Revoke link?',
    rename: 'Rename',
    trash: 'Move to trash?',
    restore: 'Restore items?',
    purge: 'Delete permanently?',
    empty: 'Empty trash?',
  }[type];
  const submit = {
    folder: 'Create folder',
    move: 'Move here',
    share: 'Create link',
    revoke: 'Revoke link',
    rename: 'Save',
    trash: 'Move to trash',
    restore: 'Restore',
    purge: 'Delete permanently',
    empty: 'Empty trash',
  }[type];
  const detail = {
    trash: 'Active sharing links will be revoked. You can restore the items from Trash.',
    restore: 'Items return to their original folder when available, or My Files.',
    purge: 'This will permanently delete the selection and its contents. This cannot be undone.',
    empty: 'Everything in Trash will be deleted permanently. This cannot be undone.',
    revoke: 'Anyone with this link will lose access. Downloads already authorized can continue briefly.',
    share: 'Choose who can download this file and when access ends.',
    folder: '',
    move: '',
    rename: '',
  }[type];
  async function act(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    wait(true);
    fail('');
    try {
      if (type === 'folder') await api('/folders', 'POST', { name: value.trim(), parentId: parent });
      else if (type === 'share') {
        show(
          (
            await api<{ url: string }>('/files/' + first.id + '/shares', 'POST', {
              hours: Number(value) || 0,
              limit: budget === 'custom' ? Number(fields.get('custom')) : Number(budget) || null,
              expires: value === 'custom' ? new Date(String(fields.get('expires'))).toISOString() : null,
              password: fields.get('linkPassword'),
            })
          ).url,
        );
        void invalidate();
        return;
      } else if (type === 'revoke') await api('/shares/' + link!.id, 'DELETE');
      else if (type === 'empty') await api('/trash', 'DELETE');
      else
        for (const i of items) {
          const endpoint = '/items/' + i.id;
          if (type === 'move') await api(endpoint, 'PATCH', { move: true, parentId: value || null });
          if (type === 'rename') await api(endpoint, 'PATCH', { name: value.trim() });
          if (type === 'trash') await api(endpoint, 'DELETE');
          if (type === 'purge') await api(endpoint + '/permanent', 'DELETE');
          if (type === 'restore') await api(endpoint + '/restore', 'POST');
        }
      notify(
        {
          preview: 'Preview',
          folder: 'Folder created',
          revoke: 'Link revoked',
          empty: 'Trash emptied',
          move: 'Moved',
          rename: 'Renamed',
          trash: 'Moved to trash',
          restore: 'Restored',
          purge: 'Permanently deleted',
        }[type],
      );
      done();
    } catch (err) {
      fail((err as Error).message);
      void invalidate();
    } finally {
      wait(false);
    }
  }
  return (
    <Modal title={title} close={() => !busy && close()}>
      {url ? (
        <>
          <div className="notice">
            <ShieldCheck />
            Link created · {budget ? 'Download limit set' : 'Unlimited downloads'}
          </div>
          <label>
            Copy this link now. It won’t be shown again.
            <input readOnly value={url} onFocus={(e) => e.target.select()} />
          </label>
          {error && <p className="error">{error}</p>}
          <div className="buttons">
            <button className="btn" onClick={done}>
              Done
            </button>
            <button
              className="primary btn"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  copy(true);
                } catch {
                  fail('Select the link and copy it manually.');
                }
              }}
            >
              {copied ? (
                <>
                  <Check />
                  Copied
                </>
              ) : (
                <>
                  <Copy />
                  Copy link
                </>
              )}
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={act}>
          {first && type !== 'rename' && (
            <div className="picked">
              <Glyph item={first} />
              <b className="truncate">{items.length === 1 ? first.name : items.length + ' items'}</b>
            </div>
          )}
          {link && <b className="truncate block">{link.name}</b>}
          {detail && <p>{detail}</p>}
          {(type === 'folder' || type === 'rename') && (
            <label>
              Name
              <input
                autoFocus
                required
                maxLength={200}
                value={value}
                onChange={(e) => set(e.target.value)}
                placeholder="Untitled folder"
              />
            </label>
          )}
          {type === 'share' && (
            <>
              <label>
                Link expires in
                <select value={value} onChange={(e) => set(e.target.value)}>
                  <option value="1">1 hour</option>
                  <option value="24">24 hours</option>
                  <option value="168">7 days</option>
                  <option value="custom">Custom date and time</option>
                </select>
              </label>
              {value === 'custom' && (
                <label>
                  Expires at
                  <input name="expires" required type="datetime-local" />
                </label>
              )}
              <label>
                Download limit
                <select value={budget} onChange={(e) => limit(e.target.value)}>
                  <option value="">Unlimited</option>
                  {[1, 3, 5, 10].map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? 'download' : 'downloads'}
                    </option>
                  ))}
                  <option value="custom">Custom limit</option>
                </select>
              </label>
              {budget === 'custom' && (
                <label>
                  Maximum downloads
                  <input type="number" required min={1} max={10000} name="custom" />
                </label>
              )}
              <label className="checkrow">
                <input
                  type="checkbox"
                  checked={protectedLink}
                  onChange={(e) => protect(e.target.checked)}
                />
                Require a password
              </label>
              {protectedLink && (
                <label>
                  Link password
                  <Secret
                    name="linkPassword"
                    required
                    minLength={8}
                    maxLength={72}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                  />
                </label>
              )}
              {(budget || protectedLink) && (
                <p>
                  Preview is disabled. Each authorized download counts when delivery starts, even if
                  interrupted.
                </p>
              )}
            </>
          )}
          {type === 'move' && (
            <div className="destinations">
              {[
                null,
                ...all.filter(
                  (f) => f.folder && !f.deleted && ![f, ...path(f, all)].some((n) => items.includes(n)),
                ),
              ].map((f) => (
                <button
                  type="button"
                  className="row"
                  key={f?.id || 'root'}
                  aria-pressed={(f?.id || '') === value}
                  onClick={() => set(f?.id || '')}
                >
                  <Folder />
                  <span className="truncate">
                    {f ? [...path(f, all), f].map((v) => v.name).join(' / ') : 'My Files'}
                  </span>
                  {(f?.id || '') === value && <Check />}
                </button>
              ))}
            </div>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="buttons">
            <button type="button" className="btn" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button disabled={busy} className={'btn ' + (destructive ? 'danger' : 'primary')}>
              {busy ? 'Working…' : submit}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
export function Storage({ user }: { user: User }) {
  return (
    <div className="storage">
      <div className="line">
        <b>Storage</b>
        <span>{+((user.used / user.quota) * 100).toFixed(1)}%</span>
      </div>
      <progress value={user.used} max={user.quota} />
      <span>
        {size(user.used)} of {size(user.quota)} used
      </span>
      {user.saved > 0 && <span className="saved">{size(user.saved)} saved by copies</span>}
    </div>
  );
}
export function Settings({ user }: { user: User }) {
  const notify = useContext(Notify),
    theme = useContext(Theme);
  const [busy, wait] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>, password = false) {
    e.preventDefault();
    const form = e.currentTarget,
      data = Object.fromEntries(new FormData(form));
    if (password && data.password !== data.confirm) {
      notify('New passwords must match.', true);
      return;
    }
    wait(true);
    try {
      const result = await api<User>(
        password ? '/auth/password' : '/auth/profile',
        password ? 'POST' : 'PATCH',
        data,
      );
      cache.setQueryData(['drive', 'me'], result);
      if (password) form.reset();
      notify(password ? 'Password changed. Other sessions signed out.' : 'Profile saved');
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="settings">
      <section>
        <h2>Account</h2>
        <p>
          {user.email} · Joined {date(user.created)}
        </p>
        <form onSubmit={save}>
          <label>
            Full name
            <input required name="name" maxLength={80} defaultValue={user.name} />
          </label>
          <button className="btn" disabled={busy}>
            Save changes
          </button>
        </form>
      </section>
      <section>
        <h2>Appearance</h2>
        <label>
          Workspace theme
          <select value={theme.dark ? 'dark' : 'light'} onChange={theme.toggle}>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
      </section>
      <section>
        <Storage user={user} />
        <p>
          {size(user.quota - user.used)} available · {size(user.maxUpload)} per upload. Trash counts
          toward your quota.
        </p>
      </section>
      <section>
        <h2>Change password</h2>
        <form onSubmit={(e) => save(e, true)}>
          <label>
            Current password
            <Secret required name="current" autoComplete="current-password" />
          </label>
          <label>
            New password
            <Secret
              autoComplete="new-password"
              name="password"
              required
              minLength={10}
              placeholder="At least 10 characters"
            />
          </label>
          <label>
            Confirm new password
            <Secret required autoComplete="new-password" name="confirm" />
          </label>
          <button className="btn primary" disabled={busy}>
            Change password
          </button>
        </form>
      </section>
    </div>
  );
}
export function Shares({ links, revoke }: { links: Shared[]; revoke: (link: Shared) => void }) {
  return links.length ? (
    <div className="links">
      {links.map((link) => (
        <div className="linkline" key={link.id}>
          <Link2 />
          <div className="min-w-0 flex-1">
            <b className="truncate block">{link.name}</b>
            <p>
              {link.protectedByPassword ? 'Password · ' : ''}
              {link.status === 'Active' && link.remaining != null
                ? link.remaining + (link.remaining === 1 ? ' download left' : ' downloads left')
                : link.downloads + (link.downloads === 1 ? ' download' : ' downloads')}
              <span className="link-expiry">
                {link.status === 'Expired' ? 'Expired' : 'Expires'} {date(link.expires, true)}
              </span>
            </p>
          </div>
          <span className={link.status === 'Active' ? 'active-text' : ''}>{link.status}</span>
          {link.status === 'Active' && (
            <button className="btn red" onClick={() => revoke(link)}>
              Revoke
            </button>
          )}
        </div>
      ))}
    </div>
  ) : (
    <div className="empty">
      <Link2 />
      <h2>No shared links</h2>
      <p>Use Share on a file to create a time-limited link.</p>
    </div>
  );
}
export function TrashButtons({ act }: { act: (action: Action) => void }) {
  return (
    <>
      <button className="btn" onClick={() => act('restore')}>
        <Undo2 />
        Restore
      </button>
      <button className="btn red" onClick={() => act('purge')}>
        <Trash2 />
        Delete forever
      </button>
    </>
  );
}
