import { useState, useEffect, useContext, Fragment } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  File,
  Link2,
  Inbox,
  ShieldCheck,
  ShieldAlert,
  LockKeyhole,
  Download,
  History,
  Search,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { request, api, type User } from './api';
import { Failure, Loading, Notify } from './ui';
import { saveBlob } from './Vault';

const kinds = {
  Security: ShieldCheck,
  Files: File,
  Sharing: Link2,
  Requests: Inbox,
  Vault: LockKeyhole,
};
type Event = {
  id: number;
  category: keyof typeof kinds;
  created: string;
  action: string;
  detail: string;
  client: string;
};
type Result = { events: Event[]; more: boolean };
function boundary(day: string, next = false) {
  const d = new Date(day + 'T00:00:00');
  if (next) d.setDate(d.getDate() + 1);
  return d.toISOString();
}
function dayOf(row: Event) {
  return new Date(row.created).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
export function ActivityCenter({ user }: { user: User }) {
  const notify = useContext(Notify);
  const [category, type] = useState(''),
    [from, start] = useState(''),
    [to, end] = useState('');
  const [input, search] = useState(''),
    [q, apply] = useState(''),
    [page, turn] = useState(0);
  const [exporting, busy] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      apply(input.trim());
      turn(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [input]);
  const parameters = new URLSearchParams();
  if (q) parameters.set('q', q);
  if (category) parameters.set('category', category);
  if (from) parameters.set('from', boundary(from));
  if (to) parameters.set('to', boundary(to, true));
  const filters = parameters.toString();
  const data = useQuery({
    queryKey: ['drive', 'activity', user.id, filters, page],
    queryFn: () => api<Result>('/activity?page=' + page + '&' + filters),
    staleTime: 0,
    refetchInterval: page === 0 ? 30000 : false,
  });
  async function download() {
    busy(true);
    try {
      saveBlob(await (await request('/activity/export?' + filters)).blob(), 'cloudvault-activity.csv');
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      busy(false);
    }
  }
  const rows = data.data?.events || [];
  return (
    <section className="feature">
      <div className="feature-tools">
        <p>Review sign-ins, file changes and public access.</p>
        <button
          className="btn"
          onClick={download}
          disabled={!rows.length || exporting || input.trim() !== q}
        >
          <Download />
          Export CSV
        </button>
      </div>
      <div className="log-filters">
        <label>
          Search activity
          <span className="log-search">
            <Search />
            <input
              type="search"
              name="activity"
              placeholder="Event, file or device"
              value={input}
              maxLength={120}
              onChange={(e) => search(e.target.value)}
            />
          </span>
        </label>
        <label>
          Event type
          <select
            value={category}
            onChange={(e) => {
              turn(0);
              type(e.target.value);
            }}
          >
            <option value="">All events</option>
            {Object.keys(kinds).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            max={to || '9999-12-31'}
            value={from}
            onChange={(e) => {
              turn(0);
              start(e.target.value);
            }}
          />
        </label>
        <label>
          Through
          <input
            type="date"
            min={from}
            max="9999-12-31"
            value={to}
            onChange={(e) => {
              turn(0);
              end(e.target.value);
            }}
          />
        </label>
      </div>
      {filters && (
        <button
          className="text-link self-start"
          onClick={() => {
            type('');
            search('');
            apply('');
            start('');
            end('');
            turn(0);
          }}
        >
          Clear filters
        </button>
      )}
      {data.isPending ? (
        <Loading />
      ) : data.error ? (
        <Failure message={data.error.message} retry={data.refetch} />
      ) : !rows.length ? (
        <div className="empty">
          <History />
          <h2>No matching events</h2>
          <p>Activity appears here as you use CloudVault.</p>
        </div>
      ) : (
        <div className="timeline">
          {rows.map((row, i) => {
            const failed = row.action === 'Failed sign-in';
            const Icon = failed ? ShieldAlert : kinds[row.category];
            return (
              <Fragment key={row.id}>
                {(!i || dayOf(row) !== dayOf(rows[i - 1])) && <h2>{dayOf(row)}</h2>}
                <article className={'event' + (failed ? ' failed' : '')}>
                  <div className="event-icon">
                    <Icon />
                  </div>
                  <div className="min-w-0">
                    <b>{row.action}</b>
                    <p className="truncate" title={row.detail}>
                      {row.detail || row.category}
                    </p>
                  </div>
                  <span>{row.client}</span>
                  <time dateTime={row.created} title={new Date(row.created).toLocaleString()}>
                    {new Date(row.created).toLocaleTimeString(undefined, {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </article>
              </Fragment>
            );
          })}
        </div>
      )}
      {(page > 0 || data.data?.more) && (
        <div className="line">
          <button className="btn" disabled={page === 0} onClick={() => turn(page - 1)}>
            <ChevronLeft />
            Newer
          </button>
          <span>Page {page + 1}</span>
          <button className="btn" disabled={!data.data?.more} onClick={() => turn(page + 1)}>
            Older
            <ChevronRight />
          </button>
        </div>
      )}
    </section>
  );
}
