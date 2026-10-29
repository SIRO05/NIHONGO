import { Link } from 'react-router-dom';
import { useT } from '@/i18n';
import { useAuth } from '@/store/auth';
import { PORTABLE } from '@/lib/portable';
import { Icon, IconText } from '@/components/Icon';

export function GuestHint({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const user = useAuth((s) => s.user);
  if (user) return null;
  return (
    <div className="notice">
      <div style={{ fontSize: 26 }}><Icon n="timer" /></div>
      <div style={{ flex: 1, minWidth: 220 }}>
        <b><IconText text={compact ? t(PORTABLE ? 'guest.timerLocal' : 'guest.timer') : t('guest.title')} /></b>
        {!compact && <div className="small muted">{t(PORTABLE ? 'guest.textLocal' : 'guest.text')}</div>}
      </div>
      <Link className="btn primary sm" to="/register">{t('nav.register')}</Link>
      <Link className="btn sm" to="/login">{t('nav.login')}</Link>
    </div>
  );
}
