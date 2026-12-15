import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import QRCode from 'qrcode';
import {
  authConfig, confirmEnrolment, CurrentUser, login, startEnrolment, verifyCode, ApiError,
} from '../api';

type Step =
  | { name: 'password' }
  | { name: 'mfa'; challengeToken: string }
  | { name: 'enroll'; challengeToken: string; secret: string; otpauthUri: string; qr: string }
  | { name: 'codes'; user: CurrentUser; recoveryCodes: string[] };

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: { sitekey: string }) => string;
      getResponse: (widgetId: string) => string | undefined;
      reset: (widgetId?: string) => void;
    };
  }
}

export function Login({ onSignedIn }: { onSignedIn: (u: CurrentUser) => void }) {
  const [step, setStep] = useState<Step>({ name: 'password' });
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const passwordForm = useForm<{ email: string; password: string }>({ defaultValues: { email: '', password: '' } });
  const { register: registerPassword, handleSubmit: handlePasswordSubmit, formState: { isSubmitting: signingIn } } = passwordForm;
  const codeForm = useForm<{ code: string }>({ defaultValues: { code: '' } });
  const { register: registerCode, handleSubmit: handleCodeSubmit, reset: resetCode, formState: { isSubmitting: checkingCode } } = codeForm;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const widgetRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);

  useEffect(() => {
    authConfig().then((c) => setSiteKey(c.turnstileSiteKey)).catch(() => setSiteKey(null));
  }, []);

  // Render the Turnstile widget once the script has loaded and a site key is known.
  useEffect(() => {
    if (!siteKey || !widgetRef.current || step.name !== 'password') return;
    const tryRender = () => {
      if (window.turnstile && widgetRef.current && widgetId.current === null) {
        widgetId.current = window.turnstile.render(widgetRef.current, { sitekey: siteKey });
      } else if (!window.turnstile) {
        setTimeout(tryRender, 200);
      }
    };
    tryRender();
  }, [siteKey, step.name]);

  const turnstileToken = () => (widgetId.current && window.turnstile ? window.turnstile.getResponse(widgetId.current) ?? '' : '');

  const submitPassword = handlePasswordSubmit(async ({ email, password }) => {
    setBusy(true);
    setError(null);
    try {
      const next = await login(email, password, turnstileToken());
      if (next.kind === 'signed_in') return onSignedIn(next.user);
      if (next.kind === 'mfa') return setStep({ name: 'mfa', challengeToken: next.challengeToken });
      // Admins enrol two-factor authentication before their first session.
      const enrol = await startEnrolment(next.challengeToken);
      const qr = await QRCode.toDataURL(enrol.otpauthUri, { margin: 1, width: 220 });
      setStep({ name: 'enroll', challengeToken: next.challengeToken, secret: enrol.secret, otpauthUri: enrol.otpauthUri, qr });
    } catch (err) {
      setError(err instanceof ApiError && err.code === 'rate_limited' ? 'Too many attempts. Wait a few minutes.' : 'Sign-in failed. Check your details and try again.');
      widgetId.current && window.turnstile?.reset(widgetId.current);
    } finally {
      setBusy(false);
    }
  });

  const submitCode = handleCodeSubmit(async ({ code }) => {
    if (step.name === 'password') return;
    setBusy(true);
    setError(null);
    try {
      if (step.name === 'mfa') {
        onSignedIn(await verifyCode(step.challengeToken, code));
      } else if (step.name === 'enroll') {
        const done = await confirmEnrolment(step.challengeToken, code);
        // Show the recovery codes once, before the session is used.
        setStep({ name: 'codes', user: done.user, recoveryCodes: done.recoveryCodes });
      }
    } catch {
      // Same message for a wrong code and an expired challenge.
      setError('That code did not work. Check the code in your authenticator app and try again.');
    } finally {
      setBusy(false);
      resetCode({ code: '' });
    }
  });

  if (step.name === 'codes') {
    return (
      <main className="center">
        <div className="card login">
          <h1>Save your recovery codes</h1>
          <p>Each code signs you in once if you lose your authenticator app. These codes are shown only now. Store them somewhere safe, such as a password manager.</p>
          <ul className="recovery-codes">
            {step.recoveryCodes.map((c) => (
              <li key={c}><code>{c}</code></li>
            ))}
          </ul>
          <button type="button" onClick={() => onSignedIn(step.user)}>I have saved these codes</button>
        </div>
      </main>
    );
  }

  if (step.name === 'password') {
    return (
      <main className="center">
        <form className="card login" onSubmit={submitPassword} noValidate>
          <h1>AAS Admin</h1>
          <label>Email
            <input type="email" autoComplete="username" {...registerPassword('email', { required: 'Enter your email.' })} />
          </label>
          <label>Password
            <input type="password" autoComplete="current-password" {...registerPassword('password', { required: 'Enter your password.' })} />
          </label>
          {siteKey && <div ref={widgetRef} />}
          {error && <p role="alert" className="error">{error}</p>}
          <button type="submit" disabled={busy || signingIn}>{busy || signingIn ? 'Signing in…' : 'Sign in'}</button>
        </form>
      </main>
    );
  }

  return (
    <main className="center">
      <form className="card login" onSubmit={submitCode} noValidate>
        {step.name === 'enroll' ? (
          <>
            <h1>Set up two-factor sign-in</h1>
            <p>Scan this code with an authenticator app, then enter the 6-digit code it shows.</p>
            <img src={step.qr} width={220} height={220} alt="Authenticator setup code" />
            <p className="muted">Or enter this key manually: <code className="secret">{step.secret}</code></p>
          </>
        ) : (
          <>
            <h1>Enter your code</h1>
            <p>Open your authenticator app and enter the current 6-digit code. If you cannot use the app, enter one of your recovery codes.</p>
          </>
        )}
        <label>Code or recovery code
          <input inputMode="text" autoComplete="one-time-code" spellCheck={false} {...registerCode('code', { required: 'Enter the code.' })} />
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit" disabled={busy || checkingCode}>{busy || checkingCode ? 'Checking…' : 'Continue'}</button>
      </form>
    </main>
  );
}
