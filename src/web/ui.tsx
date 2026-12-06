import { useId, useState, type ReactNode } from 'react';
import type { Severity } from '../shared/types.ts';
import { grade } from '../shared/scoring.ts';

const PATHS = {
  plus: 'M8 3v10M3 8h10',
  compare: 'M3 5h9l-2.5-2.5M13 11H4l2.5 2.5',
  search: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM14 14l-3.5-3.5',
  chevron: 'M6 3.5L10.5 8 6 12.5',
  check: 'M3 8.5l3 3 7-7',
  x: 'M4 4l8 8M12 4l-8 8',
  trash: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5',
  download: 'M8 2.5v8M4.5 7.5L8 11l3.5-3.5M3 13.5h10',
  external: 'M9.5 2.5h4v4M13.5 2.5L7.5 8.5M11.5 9.5v4h-9v-9h4',
  info: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 7.5V11M8 5h.01',
  critical: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 5v3.5M8 11h.01',
  warning: 'M8 2.5l6 10.5H2zM8 6.5v3M8 11.5h.01',
  globe: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM2 8h12M8 2c1.7 1.8 2.5 3.8 2.5 6S9.7 12.2 8 14C6.3 12.2 5.5 10.2 5.5 8S6.3 3.8 8 2z',
  sun: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1',
  moon: 'M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7z',
  circle: 'M8 13A5 5 0 1 0 8 3a5 5 0 0 0 0 10z',
  spinner: 'M8 2a6 6 0 1 0 6 6',
  help: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM6.2 6.2a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.4M8 11.3h.01',
  doc: 'M4 1.5h5.5L12.5 4.5v10h-8.5zM9 1.5V5h3.5M6 8.5h4M6 11h4',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Accessible tooltip: shown on hover and keyboard focus, described via aria-describedby. */
export function Tooltip({ text, children, label = 'More information' }: { text: string; children?: ReactNode; label?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className="tip-wrap" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      {children ?? (
        <button type="button" className="tip-trigger" aria-label={label} aria-describedby={id}
          onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
          <Icon name="help" size={13} />
        </button>
      )}
      <span role="tooltip" id={id} className="tip" hidden={!open}>{text}</span>
    </span>
  );
}

export function ScoreRing({ score, size = 112 }: { score: number; size?: number }) {
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const g = grade(score);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Score ${score} out of 100`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`var(--${g})`} strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={`${(score / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={size * 0.3} fontWeight="600"
        fill="var(--text)" style={{ fontVariantNumeric: 'tabular-nums' }}>{score}</text>
    </svg>
  );
}

export const ScorePill = ({ score }: { score: number }) => <span className={`score-pill num g-${grade(score)}`}>{score}</span>;

export const GRADE_LABEL = { good: 'Good', fair: 'Needs work', poor: 'Poor' } as const;

export const SEVERITY_LABEL: Record<Severity, string> = { critical: 'Critical', warning: 'Warning', info: 'Info' };

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span className={`sev-badge sev-${severity}`} title={SEVERITY_LABEL[severity]}>
      <Icon name={severity} size={14} />
      <span className="sr-only">{SEVERITY_LABEL[severity]}</span>
    </span>
  );
}

/** Signed change; `higherIsBetter` decides the colour. */
export function Delta({ value, higherIsBetter = true, format = (v: number) => String(v) }: { value: number | null; higherIsBetter?: boolean; format?: (v: number) => string }) {
  if (value == null) return <span className="delta delta-flat">n/a</span>;
  const better = higherIsBetter ? value > 0 : value < 0;
  const cls = Math.abs(value) < 1e-9 ? 'delta-flat' : better ? 'delta-up' : 'delta-down';
  return <span className={`delta num ${cls}`}>{value > 0 ? '+' : value < 0 ? '−' : '±'}{format(Math.abs(value))}</span>;
}

export const hostOf = (url: string) => {
  try { return new URL(url).host; } catch { return url; }
};
export const pathOf = (url: string) => {
  try { const u = new URL(url); return u.pathname + u.search; } catch { return url; }
};
export const formatDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
