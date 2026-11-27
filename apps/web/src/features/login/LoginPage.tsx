import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { authClient } from '../../app/auth';
import { SESSION_QUERY_KEY, useSessionQuery } from '../../app/session';
import { usePageChrome } from '../../lib/page-chrome';

const INPUT_CLASS =
  'sans-ui w-full px-3.5 py-2.5 text-sm rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20 focus:outline-none transition-all shadow-2xs';

type SubmitState = 'idle' | 'submitting' | 'success';

export function LoginPage() {
  usePageChrome(
    'Acesso à Biblioteca | Cadernos de Estudo Acadêmico',
    'min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] transition-colors duration-200 flex flex-col justify-between py-8 px-4 sm:px-6',
  );
  const [params] = useSearchParams();
  const redirect = params.get('redirect') || '/';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useSessionQuery();
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<SubmitState>('idle');
  // The Android app signs in to a server the user chooses (self-hosted); the website to its own.
  const serverChoice = authClient().serverChoice;
  const [server, setServer] = useState(() => serverChoice?.lastServer() ?? '');
  const [username, setUsername] = useState('');
  const recentAccounts = serverChoice?.recentAccounts() ?? [];
  // First sign-in on the device: the server comes first.
  const focusServer = Boolean(serverChoice) && !serverChoice?.lastServer();

  // Already signed in when arriving here (not when this page just signed the user in).
  if (session.data && state !== 'success') return <Navigate to="/" replace />;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setState('submitting');
    try {
      const result = await authClient().signIn({
        username: String(form.get('username') ?? ''),
        password: String(form.get('password') ?? ''),
        server: serverChoice ? String(form.get('server') ?? '') : undefined,
      });
      if (result.ok) {
        setState('success');
        await queryClient.resetQueries({ queryKey: SESSION_QUERY_KEY });
        navigate(redirect, { replace: true });
      } else {
        setError(result.error || 'Falha na autenticação. Verifique os dados.');
        setState('idle');
      }
    } catch {
      setError('Erro de rede ou servidor indisponível. Tente novamente.');
      setState('idle');
    }
  }

  const submitText =
    state === 'submitting'
      ? 'Autenticando...'
      : state === 'success'
        ? 'Sucesso! Redirecionando...'
        : 'Entrar na Biblioteca';

  return (
    <>
      <header className="max-w-md mx-auto w-full text-center space-y-2">
        <span className="sans-ui text-[11px] font-mono uppercase tracking-widest text-[var(--accent)] font-semibold">
          Biblioteca Acadêmica Digital
        </span>
        <div className="h-0.5 w-12 bg-[var(--accent)] mx-auto rounded-full" />
      </header>

      <main className="max-w-md mx-auto w-full my-auto">
        <div className="p-8 sm:p-10 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-sm space-y-8">
          <div className="text-center space-y-2">
            <h1 className="font-serif text-3xl sm:text-4xl font-bold text-[var(--text-primary)] tracking-tight">
              Autenticação
            </h1>
            <p className="font-serif text-sm text-[var(--text-secondary)] italic">
              Informe suas credenciais para acessar seus cadernos de estudo e materiais didáticos.
            </p>
          </div>

          <div
            id="error-banner"
            className={`${error ? '' : 'hidden '}p-3.5 rounded-lg border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 text-xs sans-ui text-center leading-relaxed`}
            role="alert"
          >
            {error}
          </div>

          <form id="login-form" className="space-y-5" method="POST" action="/api/login" onSubmit={onSubmit}>
            <input type="hidden" name="redirect" id="redirect-input" value={redirect} />

            {serverChoice && (
              <div className="space-y-1.5">
                <label
                  htmlFor="server"
                  className="block sans-ui text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider"
                >
                  Servidor
                </label>
                <input
                  type="text"
                  inputMode="url"
                  id="server"
                  name="server"
                  required
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="url"
                  // biome-ignore lint/a11y/noAutofocus: the login page exists to type credentials.
                  autoFocus={focusServer}
                  placeholder="https://estudos.exemplo.com"
                  value={server}
                  onChange={(e) => setServer(e.target.value)}
                  className={INPUT_CLASS}
                />
                {recentAccounts.length > 0 && (
                  <fieldset className="flex flex-wrap gap-1.5 pt-1 border-0 p-0 m-0">
                    <legend className="sr-only">Contas usadas neste aparelho</legend>
                    {recentAccounts.map((account) => (
                      <button
                        key={`${account.server}|${account.username}`}
                        type="button"
                        className="sans-ui px-2 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-page)] hover:border-[var(--accent)] text-[11px] text-[var(--text-secondary)] cursor-pointer"
                        title={`Preencher ${account.displayName} em ${account.server}`}
                        onClick={() => {
                          setServer(account.server);
                          setUsername(account.username);
                          document.getElementById('password')?.focus();
                        }}
                      >
                        {account.username}@{new URL(account.server).host}
                      </button>
                    ))}
                  </fieldset>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="username"
                className="block sans-ui text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider"
              >
                Usuário
              </label>
              <input
                type="text"
                id="username"
                name="username"
                required
                // biome-ignore lint/a11y/noAutofocus: the login page exists to type credentials.
                autoFocus={!focusServer}
                autoComplete="username"
                autoCapitalize="none"
                placeholder="seu.usuario"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="password"
                className="block sans-ui text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider"
              >
                Senha
              </label>
              <input
                type="password"
                id="password"
                name="password"
                required
                autoComplete="current-password"
                placeholder="••••••••"
                className={INPUT_CLASS}
              />
            </div>

            <button
              type="submit"
              id="submit-btn"
              disabled={state !== 'idle'}
              className="sans-ui w-full py-3 px-4 rounded-lg border border-[var(--accent)] bg-[var(--accent)] hover:opacity-90 text-white dark:text-black font-semibold text-sm transition-all cursor-pointer shadow-xs flex items-center justify-center gap-2 mt-2"
            >
              <span id="submit-text">{submitText}</span>
              <span id="submit-spinner" className={`${state === 'idle' ? 'hidden ' : ''}animate-spin`}>
                &#9696;
              </span>
            </button>
          </form>

          <div className="pt-4 border-t border-[var(--border-subtle)] text-center">
            <p className="font-serif text-xs text-[var(--text-muted)] italic">
              Contas são criadas e administradas pelo responsável do sistema.
            </p>
          </div>
        </div>
      </main>

      <footer className="max-w-md mx-auto w-full text-center sans-ui text-xs text-[var(--text-muted)]">
        Sessão protegida por criptografia com controle de acesso granular.
      </footer>
    </>
  );
}
