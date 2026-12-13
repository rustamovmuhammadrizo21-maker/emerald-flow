import { useMemo, useState } from 'react';
import { Pause, Play, RotateCcw, Square, Timer, Trash2 } from 'lucide-react';
import { addDays } from '@shared/stats-core';
import { PageHeader, EmptyState, ProgressRing } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { Badge, Card, CardHeader } from '@/components/ui/misc';
import { useAppMutation, useFocusSessions, useToday } from '@/hooks/queries';
import { focusService } from '@/services/focus.service';
import { cn, fmtDate, formatDuration, formatIso } from '@/lib/utils';
import { PRESETS, fmtClock, useFocus } from './FocusProvider';

export default function FocusPage() {
  const today = useToday();
  const { state, remaining, setPreset, setLabel, start, pause, resume, reset, finishEarly } = useFocus();
  const [custom, setCustom] = useState('30');
  const { data: sessions } = useFocusSessions(addDays(today, -6), today);
  const del = useAppMutation((id: string) => focusService.remove(id), { invalidate: ['focus'], success: 'Session removed' });

  const idle = state.status === 'idle';
  const progress = state.plannedSec ? 1 - remaining / state.plannedSec : 0;

  const stats = useMemo(() => {
    const all = sessions ?? [];
    const todays = all.filter((s) => s.session_date === today && s.kind === 'focus');
    const week = all.filter((s) => s.kind === 'focus');
    const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((d) => ({
      d,
      sec: week.filter((s) => s.session_date === d).reduce((a, s) => a + s.actual_seconds, 0),
    }));
    return {
      todaySec: todays.reduce((a, s) => a + s.actual_seconds, 0),
      todayCount: todays.filter((s) => s.completed).length,
      weekSec: week.reduce((a, s) => a + s.actual_seconds, 0),
      days,
      max: Math.max(1, ...days.map((x) => x.sec)),
    };
  }, [sessions, today]);

  return (
    <>
      <PageHeader eyebrow="Focus timer" title="Focus" subtitle="The timer keeps running while you use other pages — even after a reload." />

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <Card className="flex flex-col items-center p-6 sm:p-10">
          <div className="mb-8 flex flex-wrap justify-center gap-2" role="group" aria-label="Presets">
            {PRESETS.map((p) => {
              const active = idle && state.plannedSec === p.minutes * 60 && state.kind === p.kind;
              return (
                <button
                  key={p.id}
                  disabled={!idle}
                  onClick={() => setPreset(p.minutes, p.kind)}
                  aria-pressed={active}
                  className={cn(
                    'rounded-full border border-line px-3.5 py-1.5 text-[13px] font-medium text-muted transition-colors enabled:hover:border-emerald/40 enabled:hover:text-ink disabled:opacity-50',
                    active && 'border-emerald bg-mint-light text-emerald-dark dark:text-emerald',
                  )}
                >
                  {p.label} · {p.minutes}m
                </button>
              );
            })}
          </div>

          <ProgressRing value={progress} size={250} stroke={10} label={`${fmtClock(remaining)} remaining`}>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{state.kind === 'focus' ? 'Focus' : 'Break'}</p>
              <p className="mt-1 font-display text-[56px] font-medium leading-none tabular-nums" aria-live="off">{fmtClock(remaining)}</p>
              <p className="mt-2 text-[12px] text-muted">{state.status === 'paused' ? 'Paused' : state.status === 'running' ? 'In progress' : `${Math.round(state.plannedSec / 60)} min session`}</p>
            </div>
          </ProgressRing>

          <div className="mt-6 w-full max-w-xs">
            <Input value={state.label} onChange={(e) => setLabel(e.target.value)} placeholder="What are you focusing on?" aria-label="Session label" className="text-center" />
          </div>

          <div className="mt-6 flex items-center gap-2">
            {idle && <Button size="lg" onClick={start} className="min-w-[140px]"><Play /> Start</Button>}
            {state.status === 'running' && <Button size="lg" variant="secondary" onClick={pause} className="min-w-[140px]"><Pause /> Pause</Button>}
            {state.status === 'paused' && <Button size="lg" onClick={resume} className="min-w-[140px]"><Play /> Resume</Button>}
            {!idle && (
              <>
                <Button size="lg" variant="secondary" onClick={finishEarly} title="Finish now and save"><Square /> Finish</Button>
                <Button size="icon" variant="ghost" onClick={reset} aria-label="Reset timer" title="Reset (saves progress as incomplete)"><RotateCcw /></Button>
              </>
            )}
          </div>

          {idle && (
            <form
              className="mt-6 flex items-center gap-2 text-sm text-muted"
              onSubmit={(e) => {
                e.preventDefault();
                const m = Number(custom);
                if (m >= 1 && m <= 240) setPreset(m, state.kind);
              }}
            >
              Custom
              <Input type="number" min={1} max={240} value={custom} onChange={(e) => setCustom(e.target.value)} className="h-9 w-20" aria-label="Custom minutes" />
              min
              <Button size="sm" variant="secondary" type="submit">Set</Button>
            </form>
          )}
        </Card>

        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-3">
            <Card className="p-4"><p className="text-[12px] text-muted">Today</p><p className="mt-1 text-xl font-semibold">{formatDuration(stats.todaySec)}</p></Card>
            <Card className="p-4"><p className="text-[12px] text-muted">Sessions</p><p className="mt-1 text-xl font-semibold">{stats.todayCount}</p></Card>
            <Card className="p-4"><p className="text-[12px] text-muted">7 days</p><p className="mt-1 text-xl font-semibold">{formatDuration(stats.weekSec)}</p></Card>
          </div>
          <Card className="p-5">
            <p className="eyebrow mb-3">Daily focus</p>
            <div className="flex h-24 items-end gap-2">
              {stats.days.map(({ d, sec }) => (
                <div key={d} className="flex flex-1 flex-col items-center gap-1">
                  <div className={cn('w-full rounded-md', sec ? 'bg-emerald' : 'bg-mint-light')} style={{ height: Math.max(4, (sec / stats.max) * 80) }} title={`${formatIso(d, 'EEE')}: ${formatDuration(sec)}`} />
                  <span className={cn('text-[10px]', d === today ? 'font-semibold text-emerald' : 'text-muted')}>{formatIso(d, 'EEEEE')}</span>
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <CardHeader title="Session history" subtitle="Last 7 days" />
            <ul className="max-h-[340px] space-y-1 overflow-y-auto p-3 scrollbar-thin">
              {(sessions ?? []).length === 0 ? (
                <EmptyState icon={<Timer />} title="No sessions yet" description="Completed sessions are saved automatically." />
              ) : (
                sessions!.map((s) => (
                  <li key={s.id} className="group flex items-center gap-3 rounded-lg px-2 py-2">
                    <span className={cn('size-2 shrink-0 rounded-full', s.kind === 'focus' ? 'bg-emerald' : 'bg-info')} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{s.label || (s.kind === 'focus' ? 'Focus session' : 'Break')}</p>
                      <p className="text-[11px] text-muted">{fmtDate(s.session_date)} · {new Date(s.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                    {!s.completed && <Badge>Partial</Badge>}
                    <span className="text-[13px] font-medium tabular-nums">{formatDuration(s.actual_seconds)}</span>
                    <button onClick={() => del.mutate(s.id)} className="rounded p-1 text-muted opacity-0 hover:text-danger group-hover:opacity-100 focus:opacity-100" aria-label="Delete session">
                      <Trash2 className="size-3.5" />
                    </button>
                  </li>
                ))
              )}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
