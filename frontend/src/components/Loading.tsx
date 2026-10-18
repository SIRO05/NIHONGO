import { useT } from '@/i18n';

export function Loading({ error }: { error?: boolean }) {
  const t = useT();
  return <div className="empty">{error ? t('common.contentMissing') : t('common.loading')}</div>;
}
