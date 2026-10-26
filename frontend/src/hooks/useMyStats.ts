import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { Overview } from '@/lib/types';
import { useAuth } from '@/store/auth';
import { guestOverview } from '@/lib/guestTime';
import { PORTABLE } from '@/lib/portable';
import { useProgress } from '@/store/progress';

export function useMyStats(days = 30) {
  const token = useAuth((s) => s.token);
  const [data, setData] = useState<Overview | null>(null);
  useEffect(() => {
    if (!token) {
      if (!PORTABLE) { setData(null); return; }
      // the portable copy: a guest's time and progress, kept in this browser
      const make = () => setData(guestOverview(days, useProgress.getState().items));
      make();
      window.addEventListener('guest-time', make);
      return () => window.removeEventListener('guest-time', make);
    }
    let alive = true;
    api<Overview>(`/me/stats?days=${days}`).then((d) => alive && setData(d)).catch(() => {});
    return () => { alive = false; };
  }, [token, days]);
  return data;
}
