import { useEffect, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import type { Role } from '@/lib/types';
import { useAuth } from '@/store/auth';
import { Loading } from './Loading';

/** Re-checks the role with the server first, so a role granted by an admin works without logging out. */
export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const user = useAuth((s) => s.user);
  const refresh = useAuth((s) => s.refresh);
  const [checked, setChecked] = useState(false);
  useEffect(() => { refresh().finally(() => setChecked(true)); }, [refresh]);
  if (user && roles.includes(user.role)) return <>{children}</>;
  if (!checked) return <Loading />;
  return <Navigate to="/" replace />;
}
