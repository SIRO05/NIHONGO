import { GuestHint } from '@/components/GuestHint';
import { Loading } from '@/components/Loading';
import { TimeReport } from '@/components/TimeReport';
import { useActivity } from '@/hooks/studyTimer';
import { useMyStats } from '@/hooks/useMyStats';
import { useT } from '@/i18n';
import { useAuth } from '@/store/auth';
import { ProgressPanel } from '@/components/ProgressPanel';

export function StatsPage() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const stats = useMyStats(30);
  useActivity('other');
  return (
    <div className="stack" style={{ gap: 24 }}>
      <h1>{t('stats.title')}</h1>
      {!user && <GuestHint />}
      <ProgressPanel />
      {stats ? <TimeReport data={stats} /> : user ? <Loading /> : null}
    </div>
  );
}
