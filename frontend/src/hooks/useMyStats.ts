import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { Overview } from '@/lib/types';
import { useAuth } from '@/store/auth';

export function useMyStats(days = 30) {
  const token = useAuth((s) => s.token);
  const [data, setData] = useState<Overview | null>(null);
  useEffect(() => {
    if (!token) { setData(null); return; }
    let alive = true;
    api<Overview>(`/me/stats?days=${days}`).then((d) => alive && setData(d)).catch(() => {});
    return () => { alive = false; };
  }, [token, days]);
  return data;
}
