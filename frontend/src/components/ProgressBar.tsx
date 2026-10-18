export function ProgressBar({ known, learning, total }: { known: number; learning: number; total: number }) {
  const pct = (n: number) => (total ? `${(n / total) * 100}%` : '0%');
  return (
    <div className="bar" aria-label={`${known}/${total}`}>
      <span className="known" style={{ width: pct(known) }} />
      <span className="learning" style={{ width: pct(learning) }} />
    </div>
  );
}
