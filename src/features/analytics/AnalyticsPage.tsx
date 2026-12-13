import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3 } from 'lucide-react';
import {
  addDays,
  computeHabitStats,
  dailyAggregates,
  diffDays,
  isLogComplete,
  startOfWeek,
  summarizePeriod,
} from '@shared/stats-core';
import { PageHeader, EmptyState, ErrorState, ProgressRing } from '@/components/shared';
import { Card, CardHeader, Segmented, Skeleton } from '@/components/ui/misc';
import { useCategories, useHabitLogs, useHabits, useSettings, useTasks, useToday, useFocusSessions } from '@/hooks/queries';
import { cn, fmtDate, formatDuration, formatIso, pct } from '@/lib/utils';
import { ChartTooltip } from './ChartTooltip';
import { Heatmap } from './Heatmap';

type Range = '7' | '30' | '90' | '365';
const axis = { tickLine: false, axisLine: false, tick: { fill: 'rgb(var(--muted))', fontSize: 12 } } as const;
const PALETTE = ['#07875B', '#0F766E', '#4D9E7C', '#8CC9AE', '#066B49', '#B7DCCB', '#2F7F66', '#74847B'];

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <Card className="p-4">
      <p className="text-[12px] text-muted">{label}</p>
      <p className="mt-1.5 truncate text-[22px] font-semibold tabular-nums leading-tight">{value}</p>
      {sub && <p className="mt-0.5 truncate text-[11px] text-muted">{sub}</p>}
    </Card>
  );
}

export default function AnalyticsPage() {
  const today = useToday();
  const { data: settings } = useSettings();
  const [range, setRange] = useState<Range>('30');
  const from = addDays(today, -(Number(range) - 1));
  const heatFrom = startOfWeek(addDays(today, -Math.max(Number(range), 7 * 17) + 1), settings?.week_start ?? 1);
  const statsFrom = addDays(today, -400);

  const habitsQ = useHabits(true);
  const logsQ = useHabitLogs(statsFrom < heatFrom ? statsFrom : heatFrom, today);
  const { data: tasks } = useTasks();
  const { data: categories } = useCategories();
  const { data: focus } = useFocusSessions(from, today);

  const d = useMemo(() => {
    const habits = (habitsQ.data ?? []).map((h) => ({ ...h, target_value: Number(h.target_value) }));
    const logs = logsQ.data ?? [];
    const inRange = logs.filter((l) => l.log_date >= from && l.log_date <= today);
    const summary = summarizePeriod(habits, inRange, from, today, today);
    const days = dailyAggregates(habits, inRange, from, today, today);

    // Trend: daily for ≤ 30 days, weekly otherwise
    let trend: { date: string; label: string; rate: number | null; completed: number; scheduled: number }[];
    if (Number(range) <= 30) {
      trend = days.map((x) => ({ date: x.date, label: formatIso(x.date, 'MMM d'), rate: x.rate == null ? null : Math.round(x.rate * 100), completed: x.completed, scheduled: x.scheduled }));
    } else {
      const buckets = new Map<string, { c: number; s: number }>();
      for (const x of days) {
        if (x.date === today && x.completed < x.scheduled) continue;
        const k = startOfWeek(x.date, settings?.week_start ?? 1);
        const b = buckets.get(k) ?? { c: 0, s: 0 };
        b.c += x.completed;
        b.s += x.scheduled;
        buckets.set(k, b);
      }
      trend = [...buckets.entries()].map(([k, b]) => ({ date: k, label: formatIso(k, 'MMM d'), rate: b.s ? Math.round((b.c / b.s) * 100) : null, completed: b.c, scheduled: b.s }));
    }

    // Weekday activity: completions per weekday across the range
    const weekdayOrder = Array.from({ length: 7 }, (_, i) => ((settings?.week_start ?? 1) + i) % 7);
    const byDow = new Map<number, number>();
    for (const x of days) {
      const dow = new Date(Date.parse(x.date)).getUTCDay();
      byDow.set(dow, (byDow.get(dow) ?? 0) + x.completed);
    }
    const weekday = weekdayOrder.map((dow) => ({ name: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dow], completed: byDow.get(dow) ?? 0 }));

    // Category distribution: completed habit logs + completed tasks in range
    const catCount = new Map<string, number>();
    const habitById = new Map(habits.map((h) => [h.id, h]));
    for (const l of inRange) {
      const h = habitById.get(l.habit_id);
      if (!h || !isLogComplete(h, l)) continue;
      const k = h.category_id ?? 'none';
      catCount.set(k, (catCount.get(k) ?? 0) + 1);
    }
    for (const t of tasks ?? []) {
      if (t.status !== 'done' || !t.completed_at) continue;
      const day = t.completed_at.slice(0, 10);
      if (day < from || day > today) continue;
      const k = t.category_id ?? 'none';
      catCount.set(k, (catCount.get(k) ?? 0) + 1);
    }
    const categoriesData = [...catCount.entries()]
      .map(([k, v]) => ({ name: categories?.find((c) => c.id === k)?.name ?? 'Uncategorized', value: v }))
      .sort((a, b) => b.value - a.value);

    // Streak stats across all habits (full history window)
    const perHabitStats = habits
      .filter((h) => h.is_active)
      .map((h) => ({ h, s: computeHabitStats(h, logs.filter((l) => l.habit_id === h.id), today) }));
    const currentStreak = perHabitStats.reduce((m, x) => Math.max(m, x.s.currentStreak), 0);
    const longestStreak = perHabitStats.reduce((m, x) => Math.max(m, x.s.longestStreak), 0);
    const best = summary.perHabit.filter((p) => p.scheduled >= 3).sort((a, b) => b.rate - a.rate || b.completed - a.completed)[0];

    // Weekly consistency = share of the last 7 days where ≥ 1 habit was done; monthly progress = this month's completion rate
    const last7 = dailyAggregates(habits, logs, addDays(today, -6), today, today);
    const weeklyConsistency = last7.filter((x) => x.completed > 0).length / 7;
    const monthStart = `${today.slice(0, 7)}-01`;
    const month = summarizePeriod(habits, logs.filter((l) => l.log_date >= monthStart), monthStart, today, today);

    const todayAgg = dailyAggregates(habits, logs, today, today, today)[0];

    return { habits, logs, summary, trend, weekday, categoriesData, currentStreak, longestStreak, best, weeklyConsistency, month, todayAgg };
  }, [habitsQ.data, logsQ.data, tasks, categories, from, today, range, settings?.week_start]);

  const focusSeconds = (focus ?? []).filter((f) => f.kind === 'focus').reduce((s, f) => s + f.actual_seconds, 0);
  const loading = habitsQ.isLoading || logsQ.isLoading;
  const error = habitsQ.error ?? logsQ.error;
  const activeCount = d.habits.filter((h) => h.is_active).length;
  const todayRate = d.todayAgg && d.todayAgg.scheduled ? d.todayAgg.completed / d.todayAgg.scheduled : 0;

  return (
    <>
      <PageHeader
        eyebrow="Analytics"
        title="Your patterns"
        subtitle={`${fmtDate(from)} – ${fmtDate(today)} · calculated from your real logs`}
        actions={
          <Segmented
            label="Date range"
            value={range}
            onChange={setRange}
            options={[
              { value: '7', label: '7 days' },
              { value: '30', label: '30 days' },
              { value: '90', label: '90 days' },
              { value: '365', label: '1 year' },
            ]}
          />
        }
      />

      {error ? (
        <Card><ErrorState error={error} /></Card>
      ) : loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : d.habits.length === 0 ? (
        <Card>
          <EmptyState icon={<BarChart3 />} title="No data yet" description="Create habits and log a few days — your analytics will build up from real activity only." />
        </Card>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Active habits" value={activeCount} sub={`${d.habits.length - activeCount} archived`} />
            <Stat label="Completed" value={d.summary.completed} sub={`of ${d.summary.scheduled} scheduled`} />
            <Stat label="Avg. completion" value={pct(d.summary.completionRate)} sub="selected range" />
            <Stat label="Current streak" value={`${d.currentStreak} d`} sub={`Longest: ${d.longestStreak} d`} />
            <Stat label="Best habit" value={d.best?.name ?? '—'} sub={d.best ? `${pct(d.best.rate)} completion` : 'Needs 3+ scheduled days'} />
            <Stat label="Weekly consistency" value={pct(d.weeklyConsistency)} sub="active days, last 7" />
            <Stat label="This month" value={pct(d.month.completionRate)} sub={`${d.month.completed} completions`} />
            <Stat label="Focus time" value={formatDuration(focusSeconds)} sub="selected range" />
          </div>

          <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
            <Card className="flex flex-col items-center justify-center p-6">
              <p className="eyebrow mb-4 self-start">Daily progress</p>
              <ProgressRing value={todayRate} size={168} stroke={12} label={`Today ${pct(todayRate)}`}>
                <div>
                  <p className="text-3xl font-semibold tabular-nums">{pct(todayRate)}</p>
                  <p className="text-[12px] text-muted">{d.todayAgg?.completed ?? 0} / {d.todayAgg?.scheduled ?? 0} today</p>
                </div>
              </ProgressRing>
            </Card>
            <Card>
              <CardHeader title="Productivity trend" subtitle={Number(range) <= 30 ? 'Daily completion rate' : 'Weekly completion rate'} />
              <div className="h-[240px] px-2 pb-3 pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={d.trend} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="rgb(var(--line))" />
                    <XAxis dataKey="label" {...axis} minTickGap={24} />
                    <YAxis domain={[0, 100]} {...axis} tickFormatter={(v) => `${v}%`} />
                    <Tooltip content={<ChartTooltip render={(p) => (p.rate == null ? 'Nothing scheduled' : `${p.rate}% · ${p.completed}/${p.scheduled}`)} />} />
                    <Line type="monotone" dataKey="rate" stroke="rgb(var(--emerald))" strokeWidth={2.2} dot={Number(range) <= 30 ? { r: 2.5, fill: 'rgb(var(--emerald))' } : false} connectNulls activeDot={{ r: 5 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader title="Consistency" subtitle="Daily habit completion — darker is more complete" />
            <div className="p-5 pt-4">
              <Heatmap habits={d.habits} logs={d.logs} from={heatFrom} today={today} weekStart={settings?.week_start ?? 1} />
            </div>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="Weekly activity" subtitle="Completed habits by weekday" />
              <div className="h-[240px] px-2 pb-3 pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={d.weekday} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="rgb(var(--line))" />
                    <XAxis dataKey="name" {...axis} />
                    <YAxis allowDecimals={false} {...axis} />
                    <Tooltip cursor={{ fill: 'rgb(var(--mint-light))' }} content={<ChartTooltip render={(p) => `${p.completed} completed`} />} />
                    <Bar dataKey="completed" fill="rgb(var(--emerald))" radius={[6, 6, 2, 2]} maxBarSize={38} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card>
              <CardHeader title="By category" subtitle="Completed habits and tasks" />
              {d.categoriesData.length === 0 ? (
                <EmptyState icon={<BarChart3 />} title="No completions in this range" />
              ) : (
                <div className="flex flex-col items-center gap-4 p-5 sm:flex-row">
                  <div className="h-[200px] w-[200px] shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={d.categoriesData} dataKey="value" nameKey="name" innerRadius={62} outerRadius={92} paddingAngle={2} stroke="none">
                          {d.categoriesData.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
                        </Pie>
                        <Tooltip content={<ChartTooltip render={(p) => `${p.value} completed`} />} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="w-full space-y-2">
                    {d.categoriesData.map((c, i) => {
                      const total = d.categoriesData.reduce((s, x) => s + x.value, 0);
                      return (
                        <li key={c.name} className="flex items-center gap-2 text-sm">
                          <span className="size-2.5 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                          <span className="flex-1 truncate">{c.name}</span>
                          <span className="tabular-nums text-muted">{c.value}</span>
                          <span className="w-10 text-right text-[12px] tabular-nums text-muted">{pct(c.value / total)}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </Card>
          </div>

          <Card>
            <CardHeader title="Habit breakdown" subtitle="Completion rate per habit in the selected range" />
            <ul className="divide-y divide-line px-5 pb-3 pt-2">
              {d.summary.perHabit
                .filter((p) => p.scheduled > 0)
                .sort((a, b) => b.rate - a.rate)
                .map((p) => (
                  <li key={p.id} className="flex items-center gap-4 py-2.5">
                    <span className="w-40 truncate text-sm sm:w-56">{p.name}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-mint-light">
                      <div className={cn('h-full rounded-full', p.rate >= 0.8 ? 'bg-emerald' : p.rate >= 0.5 ? 'bg-emerald/70' : 'bg-emerald/40')} style={{ width: `${p.rate * 100}%` }} />
                    </div>
                    <span className="w-24 text-right text-[12px] tabular-nums text-muted">{p.completed}/{p.scheduled} · {pct(p.rate)}</span>
                  </li>
                ))}
              {d.summary.perHabit.every((p) => p.scheduled === 0) && <li className="py-4 text-[13px] text-muted">No scheduled days in this range yet.</li>}
            </ul>
          </Card>
          <p className="text-center text-[11px] text-muted">Range covers {diffDays(today, from) + 1} days. Skipped and unscheduled days are excluded; today counts only once completed.</p>
        </div>
      )}
    </>
  );
}
