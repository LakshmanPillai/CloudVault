import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { ArrowRight, LockKeyhole } from 'lucide-react';
import { api, cache, type User } from './api';
import { Brand, ThemeSwitch, Secret } from './ui';

function Landscape() {
  return (
    <svg
      className="landscape"
      aria-hidden="true"
      viewBox="0 0 720 500"
      preserveAspectRatio="xMidYMax slice"
    >
      <defs>
        <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse">
          <path d="M0 1H5" stroke="currentColor" opacity=".5" />
        </pattern>
      </defs>
      <circle cx="526" cy="142" r="76" fill="url(#hatch)" stroke="currentColor" strokeWidth=".6" />
      {[0, 1, 2].map((layer) => (
        <g key={layer}>
          {Array.from({ length: 62 }, (_, i) => {
            const y = 128 + layer * 96 + i * 5;
            const lift = i * 1.5;
            const line = [
              'M-30 ' +
                (y + 65) +
                ' C150 ' +
                (y - 152 + lift) +
                ' 268 ' +
                (y + 114) +
                ' 474 ' +
                (y + 56) +
                ' S654 ' +
                (y - 33) +
                ' 760 ' +
                y,
              'M-30 ' +
                (y + 44) +
                ' C183 ' +
                (y + 130) +
                ' 246 ' +
                (y - 58 + lift) +
                ' 415 ' +
                (y + 6) +
                ' S610 ' +
                (y + 14) +
                ' 770 ' +
                (y - 66 + lift),
              'M-30 ' +
                (y - 38) +
                ' C184 ' +
                (y - 80 + lift) +
                ' 228 ' +
                (y + 157 - lift) +
                ' 500 ' +
                (y + 32) +
                ' S726 ' +
                (y + 27) +
                ' 770 ' +
                (y + 32),
            ][layer];
            return (
              <path
                key={i}
                d={line + (i === 0 ? ' V540 H-30Z' : '')}
                stroke="currentColor"
                strokeWidth=".85"
                strokeOpacity={0.36 + layer * 0.2}
                fill={i === 0 ? 'var(--sky)' : 'none'}
              />
            );
          })}
        </g>
      ))}
    </svg>
  );
}
type Inputs = { name: string; email: string; password: string; confirm: string };
export function Auth({ registering = false }: { registering?: boolean }) {
  const {
    register,
    handleSubmit,
    getValues,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Inputs>();
  const nav = useNavigate();
  const submit = handleSubmit(async ({ name, email, password }) => {
    try {
      const me = await api<User>(registering ? '/auth/register' : '/auth/login', 'POST', {
        name: name?.trim(),
        email: email.trim(),
        password,
      });
      cache.setQueryData(['drive', 'me'], me);
      nav('/home', { replace: true });
    } catch (e) {
      setError('root', { message: (e as Error).message });
    }
  });
  return (
    <main className="auth">
      <section className="auth-main">
        <header className="line">
          <Brand />
          <ThemeSwitch />
        </header>
        <form onSubmit={submit} noValidate>
          <h1>{registering ? 'Create an account' : 'Welcome back'}</h1>
          <p>
            {registering
              ? 'Get started with your personal cloud storage.'
              : 'Sign in to your CloudVault account.'}
          </p>
          {registering && (
            <label>
              Full name
              <input
                autoComplete="name"
                placeholder="Your full name"
                {...register('name', {
                  required: 'Enter your full name.',
                  validate: (v) => (!!v.trim() && v.length <= 80) || 'Enter up to 80 characters.',
                })}
              />
              <small>{errors.name?.message}</small>
            </label>
          )}
          <label>
            Email address
            <input
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              {...register('email', {
                required: 'Enter your email address.',
                pattern: { value: /^\S+@\S+\.\S+$/, message: 'Enter a valid email address.' },
              })}
            />
            <small>{errors.email?.message}</small>
          </label>
          <label>
            Password
            <Secret
              autoComplete={registering ? 'new-password' : 'current-password'}
              placeholder={registering ? 'At least 10 characters' : 'Enter your password'}
              {...register('password', {
                required: 'Enter your password.',
                minLength: registering
                  ? { value: 10, message: 'Use at least 10 characters.' }
                  : undefined,
              })}
            />
            <small>{errors.password?.message}</small>
          </label>
          {registering && (
            <label>
              Confirm password
              <Secret
                autoComplete="new-password"
                placeholder="Repeat your password"
                {...register('confirm', {
                  validate: (v) => v === getValues('password') || 'Passwords must match.',
                })}
              />
              <small>{errors.confirm?.message}</small>
            </label>
          )}
          {errors.root && (
            <div role="alert" className="error">
              {errors.root.message}
            </div>
          )}
          <button className="primary btn" disabled={isSubmitting}>
            {isSubmitting ? 'Please wait…' : registering ? 'Create account' : 'Sign in'}
            <ArrowRight />
          </button>
          <p className="center">
            {registering ? 'Already have an account?' : 'Don’t have an account?'}{' '}
            <Link to={registering ? '/login' : '/register'}>
              {registering ? 'Sign in' : 'Create account'}
            </Link>
          </p>
        </form>
        <footer>
          <LockKeyhole /> Private by default
        </footer>
      </section>
      <aside className="vista">
        <h2>
          Your files.
          <br />
          <span>Wherever you are.</span>
        </h2>
        <Landscape />
      </aside>
    </main>
  );
}
