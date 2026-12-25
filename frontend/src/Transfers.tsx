import { useRef, useState, useEffect } from 'react';
import { Check, UploadCloud, X } from 'lucide-react';
import { DuplicateFound, type DuplicateInfo, upload, size, invalidate, type User } from './api';
import { Modal, Icon } from './ui';

type Transfer = {
  id: string;
  name: string;
  controller: AbortController;
  progress: number;
  error?: string;
};
export function useTransfers(user: User, parent: string | null) {
  const [jobs, set] = useState<Transfer[]>([]);
  type Prompt = { name: string; existing: DuplicateInfo; resolve: (keep: boolean) => void };
  const [pending, queue] = useState<Prompt[]>([]);
  const prompt = pending[0];
  const controllers = useRef(new Set<AbortController>());
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const active = controllers.current;
    return () => active.forEach((c) => c.abort());
  }, []);
  function add(files: FileList) {
    const batch = Array.from(files).map((file) => ({
      file,
      id: crypto.randomUUID(),
      name: file.name,
      controller: new AbortController(),
      progress: 0,
    }));
    set((old) => [...old, ...batch]);
    for (const job of batch) controllers.current.add(job.controller);
    async function run() {
      for (const { file, id, controller } of batch) {
        const update = (data: Partial<Transfer>) =>
          set((old) => old.map((t) => (t.id === id ? { ...t, ...data } : t)));
        try {
          if (file.size > user.maxUpload) throw Error('Limit is ' + size(user.maxUpload) + ' per file.');
          const submit = (keep: boolean) =>
            upload(file, parent, (progress) => update({ progress }), controller.signal, true, keep);
          try {
            await submit(false);
          } catch (err) {
            if (!(err instanceof DuplicateFound)) throw err;
            const keep = await new Promise<boolean>((resolve) => {
              queue((list) => [
                ...list,
                {
                  name: file.name,
                  existing: err.duplicate,
                  resolve(choice) {
                    queue((list) => list.slice(1));
                    resolve(choice);
                  },
                },
              ]);
              controller.signal.addEventListener('abort', () => resolve(false), { once: true });
            });
            if (!keep) {
              set((old) => old.filter((t) => t.id !== id));
              continue;
            }
            await submit(true);
          }
          update({ progress: 100 });
          void invalidate();
        } catch (e) {
          update({ error: (e as Error).message });
        } finally {
          controllers.current.delete(controller);
        }
      }
    }
    void run();
  }
  const running = jobs.filter((j) => !j.error && j.progress < 100);
  const transfers = (
    <>
      <input
        hidden
        type="file"
        multiple
        aria-label="Upload files"
        ref={input}
        onChange={(e) => {
          if (e.target.files) add(e.target.files);
          e.target.value = '';
        }}
      />
      {prompt && (
        <Modal title="Duplicate file found" close={() => prompt.resolve(false)}>
          <p className="break-words">
            <b>{prompt.name}</b> matches an existing file.
          </p>
          <div className="duplicate-doc">
            <b>{prompt.existing.name}</b>
            <p>{prompt.existing.location}</p>
          </div>
          <p>
            Keep a separate entry without storing the same bytes twice. Either copy can be renamed, moved
            or deleted independently.
          </p>
          <div className="buttons">
            <button className="btn" onClick={() => prompt.resolve(false)}>
              Skip upload
            </button>
            <button className="btn primary" onClick={() => prompt.resolve(true)}>
              Keep a copy
            </button>
          </div>
        </Modal>
      )}
      {!!jobs.length && (
        <aside className="transfers" aria-label="Uploads">
          <div className="line">
            <b>{running.length ? running.length + ' uploading' : 'Uploads'}</b>
            <Icon
              label={running.length ? 'Cancel uploads' : 'Close uploads'}
              onClick={() => (running.length ? running.forEach((t) => t.controller.abort()) : set([]))}
            >
              <X />
            </Icon>
          </div>
          {jobs.map((t) => (
            <div className="transfer" key={t.id}>
              <UploadCloud />
              <div className="flex-1 min-w-0">
                <span className="block truncate">{t.name}</span>
                {t.error ? (
                  <span className="error">{t.error}</span>
                ) : (
                  <progress value={t.progress} max={100} />
                )}
              </div>
              {!t.error &&
                (t.progress === 100 ? (
                  <Check />
                ) : (
                  <Icon label="Cancel upload" onClick={() => t.controller.abort()}>
                    <X />
                  </Icon>
                ))}
            </div>
          ))}
        </aside>
      )}
    </>
  );
  return { transfers, openUpload: () => input.current?.click(), add };
}
