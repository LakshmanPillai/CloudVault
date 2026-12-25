import { useState, useRef, useEffect, useContext, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownAZ,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Clock3,
  Download,
  Ellipsis,
  Eye,
  FileUp,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  House,
  Info,
  LayoutGrid,
  Link2,
  List,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Star,
  Trash2,
  Upload,
  X,
  CloudUpload,
  HardDrive,
  Check,
  ChevronsUpDown,
} from 'lucide-react';
import {
  api,
  cache,
  invalidate,
  download,
  date,
  size,
  kind,
  type Entry,
  type User,
  type Shared,
} from './api';
import { Brand, ThemeSwitch, Glyph, Icon, Loading, Failure, Notify, Modal } from './ui';
import {
  ActionModal,
  Storage,
  Shares,
  Settings,
  path,
  TrashButtons,
  type Action,
  type Task,
} from './Actions';
import { Preview } from './Preview';
import { RequestManager } from './Requests';
import { Inbox, Activity } from 'lucide-react';
import { ActivityCenter } from './Activity';
import { Vault } from './Vault';
import { ShieldCheck } from 'lucide-react';
import { useTransfers } from './Transfers';

const routes = [
  ['home', 'Home', House],
  ['files', 'My Files', Folder],
  ['recent', 'Recent', Clock3],
  ['starred', 'Starred', Star],
  ['vault', 'Private Vault', ShieldCheck],
  ['shared', 'Shared Links', Link2],
  ['requests', 'File Requests', Inbox],
  ['activity', 'Activity Center', Activity],
  ['trash', 'Trash', Trash2],
  ['settings', 'Settings', Settings2],
] as const;
const empty: Entry[] = [];
const sortLabels = {
  name: 'Name',
  modified: 'Last modified',
  bytes: 'Size',
  type: 'Type',
  accessed: 'Last opened',
};
type Sort = keyof typeof sortLabels;
type Popup = {
  name: 'new' | 'account' | 'sort' | 'filter' | 'item';
  item?: Entry;
  x?: number;
  y?: number;
};
export function Workspace({ user }: { user: User }) {
  const nav = useNavigate(),
    location = useLocation(),
    notify = useContext(Notify);
  const [, section, id] = location.pathname.split('/');
  const [collapsed, collapse] = useState(localStorage.getItem('collapsed') === 'true');
  const [drawer, draw] = useState(false),
    [drag, dragging] = useState(false);
  const [grid, view] = useState(localStorage.getItem('view') === 'grid');
  const [filter, filterBy] = useState('All types'),
    [sort, sortBy] = useState<Sort>('name'),
    [desc, order] = useState(false);
  const [selection, select] = useState<string[]>([]),
    [detail, details] = useState(true);
  const [menu, popup] = useState<Popup>(),
    [task, dialog] = useState<Task>(),
    [editing, rename] = useState<string>();
  const [query, search] = useState(''),
    [q, setQ] = useState('');
  const searchBox = useRef<HTMLInputElement>(null);
  const data = useQuery({
    queryKey: ['drive', 'items', user.id],
    queryFn: () => api<Entry[]>('/items'),
  });
  const shares = useQuery({
    queryKey: ['drive', 'shares', user.id],
    queryFn: () => api<Shared[]>('/shares'),
    refetchInterval: 30000,
  });
  const all = data.data || empty,
    links = shares.data || [];
  const parent = all.find((i) => i.id === id && i.folder && !i.deleted);
  const trail = parent ? [...path(parent, all), parent] : [];
  const searchMode = !!q,
    home = !q && section === 'home',
    trash = !q && section === 'trash',
    recent = !q && section === 'recent';
  const destination = searchMode ? null : parent?.id || null;
  const { transfers, add, openUpload } = useTransfers(user, destination);
  const active = all.filter((i) => !i.deleted);
  const choices = searchMode
    ? active.filter((i) => i.name.toLowerCase().includes(q.toLowerCase()))
    : trash
      ? all.filter((i) => i.id === i.trashRoot)
      : section === 'starred'
        ? active.filter((i) => i.starred)
        : home || recent
          ? active.filter((i) => !i.folder)
          : active.filter((i) => i.parentId === destination);
  const folders = active
    .filter((i) => i.folder)
    .sort((a, b) => b.accessed.localeCompare(a.accessed))
    .slice(0, 4);
  const compare = (a: Entry, b: Entry) => {
    if (a.folder !== b.folder && sort === 'name') return a.folder ? -1 : 1;
    const result =
      sort === 'bytes'
        ? a.bytes - b.bytes
        : sort === 'type'
          ? kind(a).localeCompare(kind(b))
          : a[sort].localeCompare(b[sort], undefined, { numeric: true, sensitivity: 'base' });
    return desc ? -result : result;
  };
  const files = choices
    .filter((i) => filter === 'All types' || kind(i) === filter)
    .sort(compare)
    .slice(0, home ? 8 : undefined);
  const selected = files.filter((i) => selection.includes(i.id));
  const one = selected.length === 1 ? selected[0] : undefined;
  const label = routes.find((r) => r[0] === section)![1];
  const privateView = section === 'vault';
  const isDrive =
    !privateView && (searchMode || !['settings', 'activity', 'requests', 'shared'].includes(section));
  const menuItem = menu?.item;
  const selectedOrder = (key: Sort) =>
    sort === key ? (
      <span className="sort-dir" aria-label={desc ? 'Descending' : 'Ascending'}>
        {desc ? <ArrowDown /> : <ArrowUp />}
      </span>
    ) : null;
  function reset() {
    popup(undefined);
    select([]);
    rename(undefined);
    draw(false);
    dialog(undefined);
  }
  function go(url: string) {
    reset();
    search('');
    setQ('');
    nav(url);
  }
  function act(type: Action, items = selected) {
    popup(undefined);
    draw(false);
    dialog({ type, items });
  }
  function done() {
    reset();
    void invalidate();
  }
  function toggleMenu(name: Popup['name']) {
    popup(menu?.name === name ? undefined : { name });
  }
  function toggle(item: Entry, multi = false) {
    select((old) =>
      multi ? (old.includes(item.id) ? old.filter((v) => v !== item.id) : [...old, item.id]) : [item.id],
    );
    details(!multi);
  }
  function itemMenu(item: Entry, e: MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    popup({
      name: 'item',
      item,
      x: Math.max(
        8,
        Math.min(window.innerWidth - 212, e.type === 'contextmenu' ? e.clientX : rect.right - 200),
      ),
      y: Math.max(
        8,
        Math.min(
          window.innerHeight - (trash ? 125 : 355),
          e.type === 'contextmenu' ? e.clientY : rect.bottom + 4,
        ),
      ),
    });
  }
  function open(item: Entry) {
    if (item.deleted) return;
    popup(undefined);
    if (item.folder) {
      go('/files/' + item.id);
      void api('/items/' + item.id + '/visit', 'POST')
        .then(() => invalidate())
        .catch((e) => notify(e.message, true));
    } else act('preview', [item]);
  }
  async function patch(item: Entry, changes: Partial<Entry>) {
    popup(undefined);
    try {
      await api('/items/' + item.id, 'PATCH', changes);
      await invalidate();
      rename(undefined);
    } catch (e) {
      notify((e as Error).message, true);
    }
  }
  async function logout() {
    try {
      await api('/auth/logout', 'POST');
      cache.setQueryData(['drive', 'me'], null);
      cache.removeQueries({ predicate: (q) => q.queryKey[1] !== 'me' });
      nav('/login', { replace: true });
    } catch (e) {
      notify((e as Error).message, true);
    }
  }
  function setSort(key: Sort) {
    order(sort === key ? !desc : key === 'modified' || key === 'accessed' || key === 'bytes');
    sortBy(key);
    popup(undefined);
  }
  useEffect(() => {
    const id = setTimeout(() => {
      setQ(query.trim());
      select([]);
      filterBy('All types');
    }, 220);
    return () => clearTimeout(id);
  }, [query]);
  useEffect(() => {
    reset();
    if (section === 'vault') {
      search('');
      setQ('');
    }
    filterBy('All types');
    sortBy(home || recent ? 'accessed' : 'name');
    order(home || recent);
  }, [location.pathname, home, recent, section]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (task) return;
      if (e.key === 'Escape') {
        if (menu) popup(undefined);
        else if (editing) rename(undefined);
        else if (drawer) draw(false);
        else if (selection.length) select([]);
        else search('');
        return;
      }
      if (e.target instanceof HTMLElement && e.target.matches('input,textarea,select,[contenteditable]'))
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchBox.current?.focus();
      }
      if (e.key === 'Delete' && selected.length && !trash && !drawer) {
        e.preventDefault();
        act('trash');
      }
    }
    function outside(e: Event) {
      if (!(e.target as HTMLElement).closest('[data-popup]')) popup(undefined);
    }
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', outside);
    };
  });
  const avatar = user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0])
    .join('')
    .toUpperCase();
  const side = (
    <div className="sidebody">
      <div className="sidehead line">
        <Link to="/home" onClick={() => go('/home')}>
          <Brand />
        </Link>
        {!drawer && (
          <Icon
            label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => {
              collapse(!collapsed);
              localStorage.setItem('collapsed', String(!collapsed));
            }}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Icon>
        )}
      </div>
      {!privateView && (
        <div className="relative" data-popup>
          <button
            className="btn primary new"
            aria-label="New"
            aria-expanded={menu?.name === 'new'}
            onClick={() => toggleMenu('new')}
          >
            <Plus />
            <span>New</span>
            <ChevronDown />
          </button>
          {menu?.name === 'new' && (
            <div className="popup">
              <button onClick={() => act('folder', [])}>
                <FolderPlus />
                New folder
              </button>
              <button
                onClick={() => {
                  draw(false);
                  popup(undefined);
                  openUpload();
                }}
              >
                <FileUp />
                Upload files
              </button>
            </div>
          )}
        </div>
      )}
      <nav>
        {routes.map(([route, title, Symbol]) => (
          <Link
            key={route}
            title={title}
            aria-label={title}
            aria-current={section === route && !q ? 'page' : undefined}
            className="row"
            to={'/' + route}
            onClick={(e) => {
              e.preventDefault();
              go('/' + route);
            }}
          >
            <Symbol />
            <span>{title}</span>
            {route === 'trash' && all.some((i) => i.deleted) && (
              <span className="count">{all.filter((i) => i.id === i.trashRoot).length}</span>
            )}
          </Link>
        ))}
      </nav>
      <div className="sidebottom">
        <Storage user={user} />
        <div className="profile relative" data-popup>
          <button
            className="profile-btn"
            aria-label="Profile menu"
            aria-expanded={menu?.name === 'account'}
            onClick={() => toggleMenu('account')}
          >
            <span className="avatar">{avatar}</span>
            <span className="min-w-0 flex-1 text-left">
              <b className="truncate block">{user.name}</b>
              <small className="truncate block">{user.email}</small>
            </span>
            <ChevronsUpDown />
          </button>
          <ThemeSwitch />
          {menu?.name === 'account' && (
            <div className="popup above">
              <button onClick={() => go('/settings')}>
                <Settings2 />
                Account settings
              </button>
              <button onClick={logout}>
                <LogOut />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
  const uploadButton = (
    <button className="btn upload" aria-label="Upload" onClick={openUpload}>
      <Upload />
      <span>Upload</span>
    </button>
  );
  const star = (item: Entry) => (
    <Icon
      className={item.starred ? 'starred' : ''}
      label={(item.starred ? 'Unstar ' : 'Star ') + item.name}
      aria-pressed={item.starred}
      onClick={(e) => {
        e.stopPropagation();
        void patch(item, { starred: !item.starred });
      }}
    >
      <Star />
    </Icon>
  );
  const more = (i: Entry) => (
    <Icon label={'Actions for ' + i.name} onClick={(e) => itemMenu(i, e)}>
      <Ellipsis />
    </Icon>
  );
  const allChecked = !!files.length && selected.length === files.length;
  const checkbox = (
    <input
      type="checkbox"
      aria-label="Select all"
      checked={allChecked}
      onChange={() => {
        select(allChecked ? [] : files.map((i) => i.id));
        details(false);
      }}
    />
  );
  const controls = (
    <div className="controls">
      {grid && files.length > 0 && checkbox}
      <div className="relative" data-popup>
        <button
          aria-label="Filter files"
          title="Filter files"
          className={'btn ' + (filter === 'All types' ? '' : 'tinted')}
          onClick={() => toggleMenu('filter')}
        >
          <SlidersHorizontal />
          <span>{filter === 'All types' ? 'Filter' : filter}</span>
        </button>
        {menu?.name === 'filter' && (
          <div className="popup end">
            {['All types', ...new Set(choices.map(kind))].map((f) => (
              <button
                key={f}
                onClick={() => {
                  filterBy(f);
                  popup(undefined);
                  select([]);
                }}
              >
                {f}
                {f === filter && <Check />}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="relative" data-popup>
        <button className="btn" title="Sort" aria-label="Sort" onClick={() => toggleMenu('sort')}>
          {desc ? <ArrowDown /> : <ArrowUp />}
          <span>{sortLabels[sort]}</span>
        </button>
        {menu?.name === 'sort' && (
          <div className="popup end">
            {(Object.keys(sortLabels) as Sort[]).map((k) => (
              <button key={k} onClick={() => setSort(k)}>
                {sortLabels[k]}
                {sort === k && <Check />}
              </button>
            ))}
            <hr />
            {[false, true].map((d) => (
              <button
                key={String(d)}
                onClick={() => {
                  order(d);
                  popup(undefined);
                }}
              >
                <ArrowDownAZ />
                {d ? 'Descending' : 'Ascending'}
                {d === desc && <Check />}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="switch">
        {[false, true].map((value) => (
          <Icon
            key={String(value)}
            label={value ? 'Grid view' : 'List view'}
            aria-pressed={grid === value}
            onClick={() => {
              view(value);
              localStorage.setItem('view', value ? 'grid' : 'list');
            }}
          >
            {value ? <LayoutGrid /> : <List />}
          </Icon>
        ))}
      </div>
    </div>
  );
  const bar = (
    <div className="bar">
      {selected.length ? (
        <>
          <button className="flex gap-2 items-center" onClick={() => select([])}>
            <X />
            {selected.length} selected
          </button>
          <div className="controls">
            {trash ? (
              <TrashButtons act={act} />
            ) : (
              <>
                {one && (
                  <Icon label="Details" onClick={() => details(!detail)}>
                    <Info />
                  </Icon>
                )}
                <button className="btn" aria-label="Move" onClick={() => act('move')}>
                  <FolderInput />
                  <span>Move</span>
                </button>
                <button className="btn red" aria-label="Move to trash" onClick={() => act('trash')}>
                  <Trash2 />
                  <span>Move to trash</span>
                </button>
              </>
            )}
          </div>
        </>
      ) : (
        <>
          {home ? (
            <h2>Recent files</h2>
          ) : (
            <p>
              {files.length} {files.length === 1 ? 'item' : 'items'}
            </p>
          )}
          {controls}
        </>
      )}
    </div>
  );
  function row(i: Entry) {
    const selected = selection.includes(i.id);
    return (
      <div
        className={'file ' + (selected ? 'selected' : '')}
        key={i.id}
        onClick={(e) => toggle(i, e.ctrlKey || e.metaKey || e.shiftKey)}
        onContextMenu={(e) => itemMenu(i, e)}
      >
        <input
          type="checkbox"
          checked={selected}
          aria-label={'Select ' + i.name}
          onClick={(e) => e.stopPropagation()}
          onChange={() => toggle(i, true)}
        />
        {grid && i.mime?.startsWith('image/') && !trash ? (
          <Preview thumb item={i} path={'/files/' + i.id} />
        ) : (
          <Glyph item={i} big={grid} />
        )}
        {editing === i.id ? (
          <form
            className="inline-edit"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              void patch(i, { name: String(new FormData(e.currentTarget).get('name')) });
            }}
          >
            <input
              autoFocus
              name="name"
              aria-label="Rename"
              required
              maxLength={200}
              defaultValue={i.name}
              onFocus={(e) => e.target.select()}
            />
            <button className="icon" aria-label="Save name">
              <Check />
            </button>
            <Icon label="Cancel rename" onClick={() => rename(undefined)}>
              <X />
            </Icon>
          </form>
        ) : (
          <button
            className="filename"
            aria-label={i.name}
            title={i.name}
            onClick={(e) => {
              e.stopPropagation();
              if (trash || e.ctrlKey || e.metaKey) toggle(i, e.metaKey || e.ctrlKey);
              else open(i);
            }}
          >
            <span className="block truncate">{i.name}</span>
            <small>
              {i.folder ? 'Folder' : size(i.bytes)} · {date(i.deleted || i.modified)}
            </small>
          </button>
        )}
        <span className="file-type">{kind(i)}</span>
        <span className="file-size">{i.folder ? '—' : size(i.bytes)}</span>
        <span className="file-date">
          {date(i.deleted || (home || recent ? i.accessed : i.modified))}
        </span>
        <div className="file-actions">
          {!trash && star(i)}
          {more(i)}
        </div>
      </div>
    );
  }
  const emptyState =
    filter !== 'All types' || q
      ? ['No matches', 'Try a different name or filter.']
      : trash
        ? ['Trash is empty', 'Deleted files and folders will appear here.']
        : section === 'starred'
          ? ['No starred items', 'Star a file or folder to keep it here.']
          : recent
            ? ['No recent files', 'Files you open or change will appear here.']
            : [
                home ? 'Your vault is ready' : 'This folder is empty',
                'Drop files here or upload from your device.',
              ];
  return (
    <div
      className={'workspace ' + (collapsed ? 'collapsed' : '')}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          if (!privateView) dragging(true);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragging(false);
        if (!privateView && e.dataTransfer.files.length) add(e.dataTransfer.files);
      }}
    >
      <aside className="sidebar">{!drawer && side}</aside>
      {drawer && (
        <Modal title="Navigation" close={() => draw(false)} drawer>
          {side}
        </Modal>
      )}
      <main className="main">
        <header className="top">
          <Icon className="hamburger" label="Open navigation" onClick={() => draw(true)}>
            <Menu />
          </Icon>
          <div className="crumbs">
            <HardDrive />
            <ChevronRight />
            <button onClick={() => go('/' + section)}>{label}</button>
            {trail.slice(-2).map((i) => (
              <span key={i.id}>
                <ChevronRight />
                <button className="truncate" onClick={() => go('/files/' + i.id)}>
                  {i.name}
                </button>
              </span>
            ))}
          </div>
          {!privateView && (
            <div className="search">
              <Search />
              <input
                aria-label="Search files"
                placeholder="Search files and folders"
                ref={searchBox}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {query ? (
                <Icon label="Clear search" onClick={() => search('')}>
                  <X />
                </Icon>
              ) : (
                <kbd>Ctrl K</kbd>
              )}
            </div>
          )}
          {!privateView && uploadButton}
        </header>
        <div className="bodywrap">
          <section className="content" key={location.pathname}>
            {parent && !searchMode && (
              <button
                className="up"
                onClick={() => go(parent.parentId ? '/files/' + parent.parentId : '/files')}
              >
                <ChevronLeft />
                <span className="truncate">{trail.at(-2)?.name || 'My Files'}</span>
              </button>
            )}
            <div className="line heading">
              <h1 className="truncate">
                {q
                  ? 'Results for “' + q + '”'
                  : home
                    ? 'Welcome, ' + user.name.split(' ')[0]
                    : parent?.name || label}
              </h1>
              {trash && choices.length > 0 ? (
                <button className="btn red" onClick={() => act('empty', [])}>
                  <Trash2 />
                  Empty trash
                </button>
              ) : !q && (home || section === 'files') ? (
                <button className="btn" onClick={() => act('folder', [])}>
                  <FolderPlus />
                  New folder
                </button>
              ) : null}
            </div>
            {privateView ? (
              <Vault user={user} />
            ) : data.isPending ? (
              <Loading />
            ) : data.error ? (
              <Failure retry={data.refetch} message={data.error.message} />
            ) : !isDrive ? (
              section === 'activity' ? (
                <ActivityCenter user={user} />
              ) : section === 'requests' ? (
                <RequestManager all={all} user={user} />
              ) : section === 'settings' ? (
                <Settings user={user} />
              ) : shares.error ? (
                <Failure message={shares.error.message} retry={shares.refetch} />
              ) : shares.isPending ? (
                <Loading />
              ) : (
                <Shares links={links} revoke={(link) => dialog({ type: 'revoke', items: [], link })} />
              )
            ) : id && !parent && !q ? (
              <Failure retry={() => go('/files')} message="Folder unavailable" />
            ) : (
              <>
                {home && folders.length > 0 && (
                  <section className="recent-folders">
                    <h2>Recent folders</h2>
                    <div className="folder-grid">
                      {folders.map((i) => (
                        <button key={i.id} onClick={() => open(i)} onContextMenu={(e) => itemMenu(i, e)}>
                          <Glyph item={i} />
                          <span className="truncate">{i.name}</span>
                          <ChevronRight />
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                {bar}
                {files.length > 0 ? (
                  <div className={grid ? 'grid-view' : 'list-view'}>
                    {!grid && (
                      <div className="file table-top">
                        {checkbox}
                        <button onClick={() => setSort('name')}>Name{selectedOrder('name')}</button>
                        <button className="file-type" onClick={() => setSort('type')}>
                          Type{selectedOrder('type')}
                        </button>
                        <button className="file-size" onClick={() => setSort('bytes')}>
                          Size{selectedOrder('bytes')}
                        </button>
                        <button
                          className="file-date"
                          disabled={trash}
                          onClick={() => setSort(home || recent ? 'accessed' : 'modified')}
                        >
                          {trash ? 'Deleted' : home || recent ? 'Last opened' : 'Last modified'}
                          {!trash && selectedOrder(home || recent ? 'accessed' : 'modified')}
                        </button>
                      </div>
                    )}
                    {files.map(row)}
                  </div>
                ) : (
                  <div className="empty">
                    {trash ? (
                      <Trash2 />
                    ) : q ? (
                      <Search />
                    ) : section === 'starred' ? (
                      <Star />
                    ) : (
                      <CloudUpload />
                    )}
                    <h2>{emptyState[0]}</h2>
                    <p>{emptyState[1]}</p>
                    {!q && filter === 'All types' && (home || section === 'files') && (
                      <button className="btn primary" onClick={openUpload}>
                        <Upload />
                        Upload files
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
          {isDrive && one && detail && (
            <aside className="details" aria-label="Item details">
              <div className="line">
                <h2>Details</h2>
                <Icon label="Close details" onClick={() => details(false)}>
                  <X />
                </Icon>
              </div>
              {!trash && one.mime?.startsWith('image') ? (
                <Preview key={one.id} item={one} path={'/files/' + one.id} />
              ) : (
                <Glyph item={one} big />
              )}
              <h2>{one.name}</h2>
              <div className="flex flex-wrap gap-2">
                {trash ? (
                  <TrashButtons act={act} />
                ) : (
                  <>
                    <button className="btn" onClick={() => open(one)}>
                      {one.folder ? 'Open' : 'Preview'}
                    </button>
                    {!one.folder && (
                      <>
                        <Icon
                          label="Download"
                          onClick={() =>
                            download('/files/' + one.id).catch((e) => notify(e.message, true))
                          }
                        >
                          <Download />
                        </Icon>
                        <Icon label="Share" onClick={() => act('share')}>
                          <Link2 />
                        </Icon>
                      </>
                    )}
                    {more(one)}
                  </>
                )}
              </div>
              <dl>
                {Object.entries({
                  Type: kind(one),
                  Size: one.folder ? '—' : size(one.bytes),
                  Owner: user.name,
                  Location: ['My Files', ...path(one, all).map((i) => i.name)].join(' / '),
                  Created: date(one.created, true),
                  Modified: date(one.modified, true),
                  Sharing: links.some((l) => l.fileId === one.id && l.status === 'Active')
                    ? 'Shared via link'
                    : 'Private',
                }).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </aside>
          )}
        </div>
      </main>
      {menuItem && (
        <div
          ref={(node) => {
            if (node && !node.contains(document.activeElement)) node.querySelector('button')?.focus();
          }}
          data-popup
          className="popup context"
          style={{ left: menu.x, top: menu.y }}
        >
          {trash ? (
            <TrashButtons act={(a) => act(a, [menuItem])} />
          ) : (
            <>
              <button onClick={() => open(menuItem)}>
                {menuItem.folder ? (
                  <>
                    <FolderOpen />
                    Open
                  </>
                ) : (
                  <>
                    <Eye />
                    Preview
                  </>
                )}
              </button>
              {!menuItem.folder && (
                <>
                  <button
                    onClick={() => {
                      popup(undefined);
                      download('/files/' + menuItem.id).catch((e) => notify(e.message, true));
                    }}
                  >
                    <Download />
                    Download
                  </button>
                  <button onClick={() => act('share', [menuItem])}>
                    <Link2 />
                    Share
                  </button>
                </>
              )}
              <hr />
              <button
                onClick={() => {
                  popup(undefined);
                  if (grid || !files.includes(menuItem)) act('rename', [menuItem]);
                  else rename(menuItem.id);
                }}
              >
                <Pencil />
                Rename
              </button>
              <button onClick={() => act('move', [menuItem])}>
                <FolderInput />
                Move
              </button>
              <button onClick={() => patch(menuItem, { starred: !menuItem.starred })}>
                <Star />
                {menuItem.starred ? 'Unstar' : 'Star'}
              </button>
              {files.includes(menuItem) && (
                <button
                  onClick={() => {
                    toggle(menuItem);
                    popup(undefined);
                  }}
                >
                  <Info />
                  Details
                </button>
              )}
              <hr />
              <button className="red" onClick={() => act('trash', [menuItem])}>
                <Trash2 />
                Move to trash
              </button>
            </>
          )}
        </div>
      )}
      {task && (
        <ActionModal
          task={task}
          all={all}
          parent={destination}
          close={() => dialog(undefined)}
          done={done}
        />
      )}
      {transfers}
      {drag && (
        <div className="drop" onDragLeave={() => dragging(false)}>
          <CloudUpload />
          Drop files into {parent?.name || 'My Files'}
        </div>
      )}
    </div>
  );
}
