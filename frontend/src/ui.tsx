import {
  useState,
  useRef,
  useEffect,
  createContext,
  useContext,
  type ReactNode,
  type ComponentProps,
} from 'react';
import {
  Moon,
  Sun,
  Eye,
  EyeOff,
  X,
  File,
  FileText,
  Image,
  FileArchive,
  FileSpreadsheet,
  FileCode,
  FolderClosed,
  Music2,
  Film,
  FileType2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { kind, type Entry } from './api';
export const Theme = createContext({ dark: false, toggle: () => {} });
export const Notify = createContext<(message: string, error?: boolean) => void>(() => {});
export function Providers({ children }: { children: ReactNode }) {
  const [dark, set] = useState(localStorage.getItem('theme') === 'dark');
  const [toast, show] = useState<{ message: string; error?: boolean }>();
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);
  useEffect(() => {
    const id = setTimeout(() => show(undefined), 4000);
    return () => clearTimeout(id);
  }, [toast]);
  return (
    <Theme.Provider value={{ dark, toggle: () => set(!dark) }}>
      <Notify.Provider value={(message, error) => show({ message, error })}>
        {children}
        {toast && (
          <div className={'toast ' + (toast.error ? 'error' : '')} role="status">
            {toast.error ? <AlertCircle /> : <CheckCircle2 />}
            {toast.message}
            <Icon label="Dismiss" onClick={() => show(undefined)}>
              <X />
            </Icon>
          </div>
        )}
      </Notify.Provider>
    </Theme.Provider>
  );
}
export function ThemeSwitch() {
  const { dark, toggle } = useContext(Theme);
  return (
    <Icon label={dark ? 'Light mode' : 'Dark mode'} onClick={toggle}>
      {dark ? <Sun /> : <Moon />}
    </Icon>
  );
}
export function Brand() {
  return (
    <span className="brand">
      <img src="/vault.svg" width={36} height={36} alt="" />
      CloudVault
    </span>
  );
}
export function Icon({
  label,
  children,
  className = '',
  ...props
}: ComponentProps<'button'> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={'icon ' + className} {...props}>
      {children}
    </button>
  );
}
export function Secret(props: ComponentProps<'input'>) {
  const [visible, set] = useState(false);
  return (
    <span className="secret">
      <input {...props} type={visible ? 'text' : 'password'} />
      <Icon label={visible ? 'Hide password' : 'Show password'} onClick={() => set(!visible)}>
        {visible ? <EyeOff /> : <Eye />}
      </Icon>
    </span>
  );
}
export function Glyph({
  item,
  big = false,
}: {
  item: Pick<Entry, 'folder' | 'mime' | 'name'>;
  big?: boolean;
}) {
  const type = kind(item);
  const Symbol =
    (
      {
        Image,
        PDF: FileType2,
        Document: FileText,
        Text: FileCode,
        Folder: FolderClosed,
        Spreadsheet: FileSpreadsheet,
        Archive: FileArchive,
        Audio: Music2,
        Video: Film,
      } as Record<string, typeof File>
    )[type] || File;
  return (
    <span className={'glyph ' + type + (big ? ' big' : '')}>
      <Symbol />
    </span>
  );
}
export function Modal({
  title,
  close,
  children,
  wide = false,
  drawer = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
  drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={drawer ? 'drawer' : wide ? 'wide' : ''}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialog-body">
        <div className="line">
          <h2 className="truncate">{title}</h2>
          <Icon label="Close" onClick={close}>
            <X />
          </Icon>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Loading() {
  return (
    <div className="loading" role="status" aria-label="Loading">
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} />
      ))}
    </div>
  );
}
export function Failure({ retry, message }: { retry: () => void; message: string }) {
  return (
    <div className="empty" role="alert">
      <AlertCircle />
      <h2>{message}</h2>
      <button className="btn" onClick={retry}>
        Try again
      </button>
    </div>
  );
}
