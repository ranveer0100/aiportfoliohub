import type { ReactNode } from 'react';

export function PageHeader({ title, sub }: { title: string; sub?: string }) {
  return <header className="ph"><h1>{title}</h1>{sub ? <p className="muted">{sub}</p> : null}</header>;
}
export function Tile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return <div className="tile"><span className="tl">{label}</span><span className="tv">{value}</span>{sub ? <span className="ts">{sub}</span> : null}</div>;
}
export function Pill({ kind = 'mute', children }: { kind?: 'ok' | 'warn' | 'bad' | 'info' | 'mute'; children: ReactNode }) {
  return <span className={'pill ' + kind}>{children}</span>;
}
