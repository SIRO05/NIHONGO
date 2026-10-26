import { GuestHint } from '@/components/GuestHint';
import { Loading } from '@/components/Loading';
import { TimeReport } from '@/components/TimeReport';
import { useActivity } from '@/hooks/studyTimer';
import { useMyStats } from '@/hooks/useMyStats';
import { useT } from '@/i18n';
import { useAuth } from '@/store/auth';
import { LevelCards } from './HomePage';

export function StatsPage() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const stats = useMyStats(30);
  useActivity('other');
  return (
    <div className="stack" style={{ gap: 24 }}>
      <h1>{t('stats.title')}</h1>
      {!user && <GuestHint />}
      {stats ? <TimeReport data={stats} /> : user ? <Loading /> : null}
      {!user && (
        <>
          <h2>{t('stats.progress')}</h2>
          <LevelCards />
        </>
      )}
    </div>
  );
}
