import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CalendarClock, CheckCircle2, Link2, Minus, MoreHorizontal, Pencil, Plus, Target, Trash2 } from 'lucide-react';
import { diffDays } from '@shared/stats-core';
import { PageHeader, EmptyState, ErrorState, ConfirmDialog } from '@/components/shared';
import { HabitIcon } from '@/components/shared/HabitIcon';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Badge, Card, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, ProgressBar, Segmented, Skeleton } from '@/components/ui/misc';
import { useAppMutation, useCategories, useGoals, useHabits, useTasks, useToday } from '@/hooks/queries';
import { goalInputSchema, goalService, type GoalInput } from '@/services/goal.service';
import { fmtDate, formatIso, pct } from '@/lib/utils';
import type { Goal, GoalPeriod } from '@/types';

const PERIODS: GoalPeriod[] = ['daily', 'weekly', 'monthly', 'yearly'];
const STATUS_TONE = { active: 'emerald', completed: 'info', paused: 'warn', abandoned: 'neutral' } as const;

function GoalForm({ open, onOpenChange, goal }: { open: boolean; onOpenChange: (o: boolean) => void; goal: Goal | null }) {
  const today = useToday();
  const { data: categories } = useCategories();
  const form = useForm<GoalInput>({ resolver: zodResolver(goalInputSchema) });
  const { register, handleSubmit, reset, formState } = form;
  const errs = formState.errors;
  useEffect(() => {
    if (!open) return;
    reset({
      title: goal?.title ?? '',
      description: goal?.description ?? '',
      category_id: goal?.category_id ?? '',
      period: goal?.period ?? 'monthly',
      target_value: goal?.target_value ?? 10,
      current_value: goal?.current_value ?? 0,
      unit: goal?.unit ?? 'times',
      start_date: goal?.start_date ?? today,
      deadline: goal?.deadline ?? '',
      status: goal?.status ?? 'active',
    });
  }, [open, goal, today, reset]);
  const save = useAppMutation((v: GoalInput) => (goal ? goalService.update(goal.id, v) : goalService.create(v)), {
    invalidate: ['goals'],
    success: goal ? 'Goal updated' : 'Goal created',
    onSuccess: () => onOpenChange(false),
  });
  const submit = handleSubmit((v) => save.mutate(v));
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={goal ? 'Edit goal' : 'New goal'}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={submit} loading={save.isPending}>{goal ? 'Save' : 'Create goal'}</Button></>}
    >
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit} noValidate>
        <Field label="Title" error={errs.title?.message} className="sm:col-span-2">
          {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errs.title} autoFocus placeholder="e.g. Read 12 books" {...register('title')} />}
        </Field>
        <Field label="Period">{(id) => <Select id={id} {...register('period')}>{PERIODS.map((p) => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}</Select>}</Field>
        <Field label="Category">
          {(id) => (
            <Select id={id} {...register('category_id')}>
              <option value="">No category</option>
              {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          )}
        </Field>
        <Field label="Target" error={errs.target_value?.message}>
          {(id) => (
            <div className="flex gap-2">
              <Input id={id} type="number" min={0} step="any" className="w-28" {...register('target_value')} />
              <Input aria-label="Unit" placeholder="unit" {...register('unit')} />
            </div>
          )}
        </Field>
        <Field label="Current progress" error={errs.current_value?.message}>{(id) => <Input id={id} type="number" min={0} step="any" {...register('current_value')} />}</Field>
        <Field label="Start date">{(id) => <Input id={id} type="date" {...register('start_date')} />}</Field>
        <Field label="Deadline" error={errs.deadline?.message}>{(id) => <Input id={id} type="date" {...register('deadline')} />}</Field>
        <Field label="Status">
          {(id) => (
            <Select id={id} {...register('status')}>
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="paused">Paused</option>
              <option value="abandoned">Abandoned</option>
            </Select>
          )}
        </Field>
        <Field label="Description" className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} {...register('description')} />}</Field>
        <p className="flex items-start gap-1.5 text-[12px] text-muted sm:col-span-2">
          <Link2 className="mt-0.5 size-3.5 shrink-0" /> Link habits and tasks to this goal from their own edit forms.
        </p>
      </form>
    </Dialog>
  );
}

export default function GoalsPage() {
  const today = useToday();
  const { data: goals, isLoading, error, refetch } = useGoals();
  const { data: habits } = useHabits();
  const { data: tasks } = useTasks();
  const { data: categories } = useCategories();
  const [filter, setFilter] = useState<'active' | 'all' | GoalPeriod>('active');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Goal | null>(null);
  const [deleting, setDeleting] = useState<Goal | null>(null);
  const progress = useAppMutation((v: { goal: Goal; value: number }) => goalService.setProgress(v.goal, v.value), {
    invalidate: ['goals'],
    success: (g) => (g.status === 'completed' ? `🎉 Goal reached: ${g.title}` : 'Progress updated'),
  });
  const del = useAppMutation((id: string) => goalService.remove(id), { invalidate: ['goals', 'habits', 'tasks'], success: 'Goal deleted' });

  const list = useMemo(
    () => (goals ?? []).filter((g) => (filter === 'active' ? g.status === 'active' : filter === 'all' ? true : g.period === filter)),
    [goals, filter],
  );

  return (
    <>
      <PageHeader
        eyebrow="Goals"
        title="Goals"
        subtitle="Daily, weekly, monthly and yearly targets — linked to the habits and tasks that move them."
        actions={<Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> New goal</Button>}
      />
      <Segmented
        label="Goal filter"
        value={filter}
        onChange={setFilter}
        className="mb-5 max-w-full overflow-x-auto"
        options={[{ value: 'active', label: 'Active' }, ...PERIODS.map((p) => ({ value: p, label: p[0].toUpperCase() + p.slice(1) })), { value: 'all', label: 'All' }]}
      />

      {error ? (
        <Card><ErrorState error={error} onRetry={refetch} /></Card>
      ) : isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-44" />)}</div>
      ) : list.length === 0 ? (
        <Card>
          <EmptyState icon={<Target />} title="No goals here yet" description="Set a clear, measurable target with a deadline." action={<Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> New goal</Button>} />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {list.map((g) => {
            const ratio = g.current_value / g.target_value;
            const linkedHabits = (habits ?? []).filter((h) => h.goal_id === g.id);
            const linkedTasks = (tasks ?? []).filter((t) => t.goal_id === g.id);
            const doneTasks = linkedTasks.filter((t) => t.status === 'done').length;
            const daysLeft = g.deadline ? diffDays(g.deadline, today) : null;
            const step = g.target_value >= 50 ? 5 : 1;
            return (
              <Card key={g.id} className="flex flex-col p-5">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <Badge tone={STATUS_TONE[g.status]}>{g.status}</Badge>
                      <Badge>{g.period}</Badge>
                      {categories?.find((c) => c.id === g.category_id) && <Badge>{categories.find((c) => c.id === g.category_id)!.name}</Badge>}
                    </div>
                    <p className="font-semibold">{g.title}</p>
                    {g.description && <p className="mt-0.5 line-clamp-2 text-[13px] text-muted">{g.description}</p>}
                  </div>
                  <Menu>
                    <MenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${g.title}`}><MoreHorizontal /></Button></MenuTrigger>
                    <MenuContent>
                      <MenuItem onSelect={() => { setEditing(g); setFormOpen(true); }}><Pencil /> Edit</MenuItem>
                      {g.status !== 'completed' && <MenuItem onSelect={() => progress.mutate({ goal: g, value: g.target_value })}><CheckCircle2 /> Mark complete</MenuItem>}
                      <MenuSeparator />
                      <MenuItem danger onSelect={() => setDeleting(g)}><Trash2 /> Delete</MenuItem>
                    </MenuContent>
                  </Menu>
                </div>
                <div className="mt-4 flex items-end justify-between">
                  <p className="text-2xl font-semibold tabular-nums">
                    {g.current_value}<span className="text-sm font-normal text-muted"> / {g.target_value} {g.unit}</span>
                  </p>
                  <p className="text-sm font-semibold text-emerald">{pct(Math.min(1, ratio))}</p>
                </div>
                <ProgressBar value={ratio} className="mt-2 h-2" />
                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[12px] text-muted">
                    <CalendarClock className="size-3.5" />
                    {g.deadline ? (daysLeft! < 0 ? `Ended ${formatIso(g.deadline, 'MMM d')}` : daysLeft === 0 ? 'Due today' : `${daysLeft} days left · ${fmtDate(g.deadline)}`) : 'No deadline'}
                  </span>
                  {g.status === 'active' && (
                    <div className="flex items-center gap-1">
                      <Button size="icon-sm" variant="secondary" aria-label="Decrease progress" disabled={g.current_value <= 0 || progress.isPending} onClick={() => progress.mutate({ goal: g, value: g.current_value - step })}><Minus /></Button>
                      <Button size="sm" variant="soft" disabled={progress.isPending} onClick={() => progress.mutate({ goal: g, value: g.current_value + step })}><Plus /> {step}</Button>
                    </div>
                  )}
                </div>
                {(linkedHabits.length > 0 || linkedTasks.length > 0) && (
                  <div className="mt-4 border-t border-line pt-3">
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">Linked</p>
                    <div className="flex flex-wrap gap-1.5">
                      {linkedHabits.map((h) => (
                        <span key={h.id} className="inline-flex items-center gap-1 rounded-md bg-mint-light px-2 py-0.5 text-[12px] text-emerald-dark dark:text-emerald">
                          <HabitIcon name={h.icon} className="size-3" /> {h.name}
                        </span>
                      ))}
                      {linkedTasks.length > 0 && <Badge tone="info">{doneTasks}/{linkedTasks.length} tasks done</Badge>}
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <GoalForm open={formOpen} onOpenChange={setFormOpen} goal={editing} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete goal?"
        description={`“${deleting?.title}” will be deleted. Linked habits and tasks are kept and simply unlinked.`}
        onConfirm={() => deleting && del.mutateAsync(deleting.id)}
      />
    </>
  );
}
