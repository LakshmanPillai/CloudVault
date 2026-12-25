import { useState, useEffect, useRef, useContext } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams, Link } from 'react-router-dom';
import { Download, ChevronLeft, ChevronRight, Clock3 } from 'lucide-react';
import { api, request, download, size, date, kind, type PublicFile } from './api';
import { Brand, Glyph, ThemeSwitch, Notify, Loading, Failure, Icon } from './ui';

type Media = Pick<PublicFile, 'name' | 'bytes' | 'mime'>;
export function DownloadButton({ path }: { path: string }) {
  const notify = useContext(Notify);
  return (
    <button className="primary btn" onClick={() => download(path).catch((e) => notify(e.message, true))}>
      <Download />
      Download
    </button>
  );
}
function PDF({ blob, fail }: { blob: Blob; fail: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [page, set] = useState(1),
    [pages, count] = useState(0);
  useEffect(() => {
    let active = true;
    let cleanup: (() => void) | undefined;
    async function render() {
      const pdf = await import('pdfjs-dist');
      pdf.GlobalWorkerOptions.workerSrc = (
        await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
      ).default;
      const data = await blob.arrayBuffer();
      if (!active) return;
      const job = pdf.getDocument({ data, stopAtErrors: true, maxImageSize: 16000000 });
      cleanup = () => {
        void job.destroy();
      };
      const doc = await job.promise;
      if (!active) return;
      count(doc.numPages);
      const sheet = await doc.getPage(page);
      if (!active) return;
      const node = canvas.current!;
      const { height, width } = sheet.getViewport({ scale: 1 });
      const viewport = sheet.getViewport({ scale: Math.min(2, 1800 / width, 2400 / height) });
      node.width = viewport.width;
      node.height = viewport.height;
      await sheet.render({ canvas: node, viewport }).promise;
    }
    render().catch(() => {
      if (active) fail();
    });
    return () => {
      active = false;
      cleanup?.();
    };
  }, [blob, page, fail]);
  return (
    <div className="pdf">
      <div className="flex items-center justify-center gap-3">
        <Icon label="Previous page" disabled={page === 1} onClick={() => set(page - 1)}>
          <ChevronLeft />
        </Icon>
        {pages ? page + ' / ' + pages : 'Loading…'}
        <Icon label="Next page" disabled={page >= pages} onClick={() => set(page + 1)}>
          <ChevronRight />
        </Icon>
      </div>
      <canvas ref={canvas} aria-label={'PDF page ' + page} />
    </div>
  );
}
export function Preview({ item, path, thumb = false }: { item: Media; path: string; thumb?: boolean }) {
  const [source, set] = useState<{ url: string; blob: Blob }>();
  const [bad, error] = useState(false);
  const fail = useRef(() => error(true)).current;
  const mime = item.mime || '';
  const supported = /^(audio|video|image)\/|^(text\/plain|application\/pdf)$/.test(mime);
  const [text, write] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!supported) return;
    let active = true,
      url = '';
    const read = async () => {
      const result = await request(path + '/preview' + (thumb ? '?thumbnail=true' : ''));
      const blob = (await result.blob()).slice(0, item.bytes, mime);
      if (!active) return;
      if (mime === 'text/plain') write(await blob.slice(0, 512000).text());
      if (active) {
        url = URL.createObjectURL(blob);
        set({ url, blob });
      }
    };
    const observer = thumb
      ? new IntersectionObserver((entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            observer?.disconnect();
            read().catch(fail);
          }
        })
      : null;
    if (observer) observer.observe(ref.current!);
    else read().catch(fail);
    return () => {
      observer?.disconnect();
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [path, supported, mime, item.bytes, thumb, fail]);
  return (
    <div ref={ref} className={thumb ? 'thumb' : 'preview'}>
      {bad || !supported ? (
        <>
          <Glyph item={{ ...item, folder: false }} big />
          {!thumb && <p>Preview unavailable. Download to open this file.</p>}
        </>
      ) : !source ? (
        <span className="spinner" role="status" aria-label="Loading preview" />
      ) : mime.startsWith('image') ? (
        <img src={source.url} alt={item.name} onError={fail} />
      ) : mime.startsWith('video') ? (
        <video src={source.url} controls onError={fail} />
      ) : mime.startsWith('audio') ? (
        <audio src={source.url} controls onError={fail} />
      ) : mime === 'application/pdf' ? (
        <PDF blob={source.blob} fail={fail} />
      ) : (
        <pre>
          {text}
          {item.bytes > 512000 ? '\n… Preview truncated' : ''}
        </pre>
      )}
    </div>
  );
}
import { saveBlob } from './Vault';
import { Secret } from './ui';
function Receive({ item, path, refresh }: { item: PublicFile; path: string; refresh: () => void }) {
  const [busy, wait] = useState(false),
    [error, fail] = useState('');
  const limited = item.remaining !== null;
  const restricted = limited || item.protectedByPassword;
  return (
    <form
      className={'stack ' + (restricted ? 'restricted' : '')}
      onSubmit={async (e) => {
        e.preventDefault();
        const password = new FormData(e.currentTarget).get('password');
        wait(true);
        fail('');
        try {
          const response = await request(path + '/download', 'POST', { password });
          const filename = decodeURIComponent(response.headers.get('X-CloudVault-Name') || 'download');
          saveBlob(await response.blob(), filename);
          if (limited) refresh();
        } catch (e) {
          fail((e as Error).message);
        } finally {
          wait(false);
        }
      }}
    >
      <div className="line">
        <div className="min-w-0">
          <h1 className="truncate">{item.name}</h1>
          {!item.protectedByPassword && (
            <p>
              {kind({ ...item, folder: false })} · {size(item.bytes)}
            </p>
          )}
        </div>
      </div>
      {item.protectedByPassword && (
        <label>
          Link password
          <Secret required name="password" autoComplete="off" />
        </label>
      )}
      {limited && (
        <p>
          {item.remaining} {item.remaining === 1 ? 'download' : 'downloads'} remaining. Downloads count
          when delivery starts, even if interrupted.
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button className="btn primary self-start" disabled={busy}>
        <Download />
        {busy ? 'Downloading…' : 'Download'}
      </button>
      {!restricted && <Preview item={item} path={path} />}
      <p className="subline">
        <Clock3 /> Link expires {date(item.expires, true)}
      </p>
    </form>
  );
}
export function PublicPage() {
  const { token } = useParams();
  const path = '/public/shares/' + token;
  const data = useQuery({
    queryKey: ['public', token],
    queryFn: () => api<PublicFile>(path),
    gcTime: 0,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
  const item = data.data;
  return (
    <main className="public">
      <header className="line">
        <Link to="/">
          <Brand />
        </Link>
        <ThemeSwitch />
      </header>
      <section>
        {data.isPending ? (
          <Loading />
        ) : data.error ? (
          <Failure retry={data.refetch} message={data.error.message} />
        ) : (
          item && <Receive key={path} item={item} path={path} refresh={data.refetch} />
        )}
      </section>
    </main>
  );
}
