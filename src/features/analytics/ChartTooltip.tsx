import { formatIso } from '@/lib/utils';

interface Props {
  active?: boolean;
  payload?: { payload: Record<string, unknown> }[];
  render: (p: Record<string, any>) => string; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export function ChartTooltip({ active, payload, render }: Props) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-line bg-card px-3 py-2 text-[12px] shadow-lift">
      {typeof p.date === 'string' && <p className="font-semibold">{formatIso(p.date, 'EEE, MMM d')}</p>}
      {typeof p.name === 'string' && !p.date && <p className="font-semibold">{p.name}</p>}
      <p className="text-muted">{render(p)}</p>
    </div>
  );
}
