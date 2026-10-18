import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useT } from '@/i18n';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/store/auth';

function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const t = useT();
  const nav = useNavigate();
  const { login, register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (mode === 'login') await login(email, password);
      else await register(name, email, password);
      nav('/');
    } catch (err) {
      setError(err instanceof ApiError && err.status === 0 ? t('auth.offline') : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 420, margin: '40px auto' }}>
      <form className="card stack" onSubmit={submit}>
        <h1>{mode === 'login' ? t('auth.loginTitle') : t('auth.registerTitle')}</h1>
        {mode === 'register' && (
          <label className="field">{t('auth.name')}<input className="input" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
        )}
        <label className="field">{t('auth.email')}<input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
        <label className="field">{t('auth.password')}
          <input className="input" type="password" required minLength={mode === 'register' ? 6 : undefined} value={password}
            onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          {mode === 'register' && <span className="small muted" style={{ fontWeight: 400 }}>{t('auth.passwordMin')}</span>}
        </label>
        {error && <div className="error-text">{error}</div>}
        <button className="btn primary" disabled={busy}>{mode === 'login' ? t('nav.login') : t('nav.register')}</button>
        <div className="small muted" style={{ textAlign: 'center' }}>
          {mode === 'login'
            ? <>{t('auth.noAccount')} <Link to="/register" style={{ color: 'var(--accent)' }}>{t('nav.register')}</Link></>
            : <>{t('auth.haveAccount')} <Link to="/login" style={{ color: 'var(--accent)' }}>{t('nav.login')}</Link></>}
        </div>
      </form>
    </div>
  );
}

export const LoginPage = () => <AuthForm mode="login" />;
export const RegisterPage = () => <AuthForm mode="register" />;
