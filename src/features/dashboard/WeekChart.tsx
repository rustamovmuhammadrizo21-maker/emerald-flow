import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { addDays, dailyAggregates, type HabitLogLike, type HabitWithId } from '@shared/stats-core';
import { formatIso } from '@/lib/utils';
import { ChartTooltip } from '@/features/analytics/ChartTooltip';

export default function WeekChart({ habits, logs, today }: { habits: HabitWithId[]; logs: HabitLogLike[]; today: string }) {
  const data = dailyAggregates(habits, logs, addDays(today, -6), today, today).map((d) => ({
    label: formatIso(d.date, 'EEE'),
    date: d.date,
    rate: d.rate == null ? 0 : Math.round(d.rate * 100),
    completed: d.completed,
    scheduled: d.scheduled,
  }));
  if (!habits.length)
    return <div className="grid h-full place-items-center text-[13px] text-muted">Create habits to see your weekly productivity.</div>;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="rgb(var(--line))" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: 'rgb(var(--muted))', fontSize: 12 }} />
        <YAxis domain={[0, 100]} tickLine={false} axisLine={false} tick={{ fill: 'rgb(var(--muted))', fontSize: 12 }} tickFormatter={(v) => `${v}%`} />
        <Tooltip
          cursor={{ fill: 'rgb(var(--mint-light))' }}
          content={<ChartTooltip render={(p) => `${p.completed} of ${p.scheduled} habits · ${p.rate}%`} />}
        />
        <Bar dataKey="rate" fill="rgb(var(--emerald))" radius={[6, 6, 2, 2]} maxBarSize={36} />
      </BarChart>
    </ResponsiveContainer>
  );
}
