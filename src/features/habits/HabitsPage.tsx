import { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, CalendarRange, Flame, MoreHorizontal, Pencil, Plus, Repeat2, Trash2, Trophy } from 'lucide-react';
import { addDays, dayState, describeFrequency } from '@shared/stats-core';
import { PageHeader, EmptyState, ErrorState, ConfirmDialog } from '@/components/shared';
import { HabitIcon } from '@/components/shared/HabitIcon';
import { Button } from '@/components/ui/button';
import { Badge, Card, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Segmented, Skeleton } from '@/components/ui/misc';
import { useAppMutation } from '@/hooks/queries';
import { habitService } from '@/services/habit.service';
import { cn, formatIso, pct } from '@/lib/utils';
import type { Habit } from '@/types';
import { HabitForm } from './HabitForm';
import { HabitRow } from './HabitRow';
import { HabitHistoryDialog } from './HabitHistoryDialog';
import { useHabitViews, type HabitView } from './useHabitData';

type Tab = 'today' | 'all' | 'archived';

export const STATE_CLASS: Record<string, string> = {
  done: 'bg-emerald',
  partial: 'bg-emerald/40',
  skipped: 'bg-line',
  missed: 'bg-danger/25',
  pending: 'bg-mint ring-1 ring-inset ring-emerald/40',
  unscheduled: 'bg-bg',
  future: 'bg-bg ring-1 ring-inset ring-line',
};

function MiniStrip({ view, today }: { view: HabitView; today: string }) {
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  const byDate = new Map(view.logs.map((l) => [l.log_date, l]));
  return (
    <div className="flex gap-[3px]" aria-label="Last 14 days">
      {days.map((d) => {
        const st = dayState(view.habit, byDate.get(d), d, today);
        return <span key={d} title={`${formatIso(d, 'EEE, MMM d')}: ${st}`} className={cn('h-5 flex-1 rounded-[4px]', STATE_CLASS[st])} />;
      })}
    </div>
  );
}

function HabitCard({ view, today, onEdit, onHistory, onDelete }: { view: HabitView; today: string; onEdit: () => void; onHistory: () => void; onDelete: () => void }) {
  const { habit, stats, category } = view;
  const archive = useAppMutation((a: boolean) => habitService.setArchived(habit.id, a), {
    invalidate: ['habits'],
    success: habit.is_active ? 'Habit archived' : 'Habit restored',
  });
  return (
    <Card className="flex flex-col p-4 transition-shadow hover:shadow-lift">
      <div className="flex items-start gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: `${habit.color}14`, color: habit.color }}>
          <HabitIcon name={habit.icon} className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{habit.name}</p>
          <p className="mt-0.5 truncate text-[12px] text-muted">
            {describeFrequency(habit)} · {habit.target_value} {habit.target_unit}
          </p>
        </div>
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${habit.name}`}>
              <MoreHorizontal />
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={onEdit}><Pencil /> Edit</MenuItem>
            <MenuItem onSelect={onHistory}><CalendarRange /> History</MenuItem>
            <MenuItem onSelect={() => archive.mutate(habit.is_active)}>
              {habit.is_active ? <><Archive /> Archive</> : <><ArchiveRestore /> Restore</>}
            </MenuItem>
            <MenuSeparator />
            <MenuItem danger onSelect={onDelete}><Trash2 /> Delete</MenuItem>
          </MenuContent>
        </Menu>
      </div>
      {habit.description && <p className="mt-3 line-clamp-2 text-[13px] text-muted">{habit.description}</p>}
      <div className="mt-4">
        <MiniStrip view={view} today={today} />
      </div>
      <dl className="mt-4 grid grid-cols-4 gap-2 border-t border-line pt-3 text-center">
        {[
          ['Streak', stats.currentStreak, Flame],
          ['Best', stats.longestStreak, Trophy],
          ['Done', stats.totalCompleted, null],
          ['Rate', pct(stats.completionRate), null],
        ].map(([label, value]) => (
          <div key={label as string}>
            <dt className="text-[11px] text-muted">{label as string}</dt>
            <dd className="mt-0.5 text-sm font-semibold tabular-nums">{value as string}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex items-center gap-2">
        {category && <Badge>{category.name}</Badge>}
        {!habit.is_active && <Badge tone="warn">Archived</Badge>}
        {habit.reminder_time && <Badge tone="info">⏰ {habit.reminder_time.slice(0, 5)}</Badge>}
      </div>
    </Card>
  );
}

export default function HabitsPage() {
  const [tab, setTab] = useState<Tab>('today');
  const { views, today, isLoading, error, refetch } = useHabitViews(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Habit | null>(null);
  const [history, setHistory] = useState<HabitView | null>(null);
  const [deleting, setDeleting] = useState<Habit | null>(null);
  const del = useAppMutation((id: string) => habitService.remove(id), { invalidate: ['habits', 'habit-logs'], success: 'Habit deleted' });

  const active = useMemo(() => views.filter((v) => v.habit.is_active), [views]);
  const archived = useMemo(() => views.filter((v) => !v.habit.is_active), [views]);
  const scheduled = active.filter((v) => v.scheduledToday);
  const notToday = active.filter((v) => !v.scheduledToday);
  const done = scheduled.filter((v) => v.doneToday).length;

  const openNew = () => {
    setEditing(null);
    setFormOpen(true);
  };

  return (
    <>
      <PageHeader
        eyebrow="Habit tracker"
        title="Habits"
        subtitle={scheduled.length ? `${done} of ${scheduled.length} scheduled habits done today` : 'Build routines that fit your week.'}
        actions={<Button onClick={openNew}><Plus /> New habit</Button>}
      />

      <Segmented
        label="Habit views"
        value={tab}
        onChange={setTab}
        className="mb-5"
        options={[
          { value: 'today', label: 'Today' },
          { value: 'all', label: `All habits${active.length ? ` · ${active.length}` : ''}` },
          { value: 'archived', label: `Archived${archived.length ? ` · ${archived.length}` : ''}` },
        ]}
      />

      {error ? (
        <Card><ErrorState error={error} onRetry={refetch} /></Card>
      ) : isLoading ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-48" />)}</div>
      ) : tab === 'today' ? (
        active.length === 0 ? (
          <Card>
            <EmptyState icon={<Repeat2 />} title="No habits yet" description="Create your first habit — start small, like reading 10 pages." action={<Button onClick={openNew}><Plus /> New habit</Button>} />
          </Card>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
            <Card className="p-3">
              <p className="eyebrow px-2 pb-1 pt-2">{formatIso(today, 'EEEE, MMMM d')}</p>
              {scheduled.length ? scheduled.map((v) => <HabitRow key={v.habit.id} view={v} date={today} />) : (
                <EmptyState icon={<Repeat2 />} title="Nothing scheduled today" description="Enjoy the rest — unscheduled days never break a streak." />
              )}
            </Card>
            {notToday.length > 0 && (
              <Card className="h-fit p-4">
                <p className="eyebrow mb-2">Not scheduled today</p>
                <ul className="space-y-2">
                  {notToday.map((v) => (
                    <li key={v.habit.id} className="flex items-center gap-2.5 text-sm text-muted">
                      <HabitIcon name={v.habit.icon} className="size-4" />
                      <span className="truncate">{v.habit.name}</span>
                      <span className="ml-auto shrink-0 text-[11px]">{describeFrequency(v.habit)}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        )
      ) : (
        (() => {
          const list = tab === 'all' ? active : archived;
          if (!list.length)
            return (
              <Card>
                <EmptyState icon={<Archive />} title={tab === 'all' ? 'No active habits' : 'No archived habits'} description={tab === 'archived' ? 'Archived habits keep their history and can be restored any time.' : undefined} />
              </Card>
            );
          return (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {list.map((v) => (
                <HabitCard
                  key={v.habit.id}
                  view={v}
                  today={today}
                  onEdit={() => {
                    setEditing(v.habit);
                    setFormOpen(true);
                  }}
                  onHistory={() => setHistory(v)}
                  onDelete={() => setDeleting(v.habit)}
                />
              ))}
            </div>
          );
        })()
      )}

      <HabitForm open={formOpen} onOpenChange={setFormOpen} habit={editing} />
      {history && <HabitHistoryDialog view={views.find((v) => v.habit.id === history.habit.id) ?? history} today={today} onClose={() => setHistory(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete “${deleting?.name}”?`}
        description="This permanently deletes the habit and its entire history. Archive it instead if you might come back to it."
        onConfirm={() => deleting && del.mutateAsync(deleting.id)}
      />
    </>
  );
}
