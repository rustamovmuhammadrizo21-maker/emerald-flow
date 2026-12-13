import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { HABIT_ICONS } from '@/components/shared/HabitIcon';
import { habitInputSchema, habitService, type HabitInput } from '@/services/habit.service';
import { categoryService } from '@/services/settings.service';
import { useAppMutation, useCategories, useGoals, useToday } from '@/hooks/queries';
import { cn } from '@/lib/utils';
import type { Habit } from '@/types';

const COLORS = ['#07875B', '#0E9F6E', '#0F766E', '#2563A0', '#7C5CC4', '#C2410C', '#B45309', '#BE185D', '#4D7C0F', '#475569'];
const DAYS = [1, 2, 3, 4, 5, 6, 0];
const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const UNITS = ['times', 'minutes', 'pages', 'hours', 'sessions', 'glasses', 'steps', 'km'];

export function HabitForm({ open, onOpenChange, habit }: { open: boolean; onOpenChange: (o: boolean) => void; habit?: Habit | null }) {
  const today = useToday();
  const { data: categories } = useCategories();
  const { data: goals } = useGoals();
  const [newCat, setNewCat] = useState('');
  const defaults: HabitInput = {
    name: '',
    description: '',
    icon: 'sparkles',
    color: '#07875B',
    category_id: null,
    goal_id: null,
    frequency_type: 'daily',
    frequency_days: [],
    interval_days: 2,
    target_value: 1,
    target_unit: 'times',
    start_date: today,
    reminder_time: null,
  };
  const form = useForm<HabitInput>({ resolver: zodResolver(habitInputSchema), defaultValues: defaults });
  const { register, handleSubmit, watch, control, setValue, reset, formState } = form;
  const errs = formState.errors;

  useEffect(() => {
    if (!open) return;
    reset(
      habit
        ? {
            name: habit.name,
            description: habit.description ?? '',
            icon: habit.icon,
            color: habit.color,
            category_id: habit.category_id,
            goal_id: habit.goal_id,
            frequency_type: habit.frequency_type,
            frequency_days: habit.frequency_days,
            interval_days: habit.interval_days ?? 2,
            target_value: Number(habit.target_value),
            target_unit: habit.target_unit,
            start_date: habit.start_date,
            reminder_time: habit.reminder_time?.slice(0, 5) ?? null,
          }
        : defaults,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, habit]);

  const save = useAppMutation((v: HabitInput) => (habit ? habitService.update(habit.id, v) : habitService.create(v)), {
    invalidate: ['habits', 'habit-logs'],
    success: habit ? 'Habit updated' : 'Habit created',
    onSuccess: () => onOpenChange(false),
  });
  const addCat = useAppMutation((name: string) => categoryService.create({ name, color: '#07875B' }), {
    invalidate: ['categories'],
    onSuccess: (c) => {
      setValue('category_id', c.id);
      setNewCat('');
    },
  });

  const freq = watch('frequency_type');
  const icon = watch('icon');
  const color = watch('color');

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={habit ? 'Edit habit' : 'New habit'}
      description="Small, specific and scheduled habits are easiest to keep."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleSubmit((v) => save.mutate(v))} loading={save.isPending}>
            {habit ? 'Save changes' : 'Create habit'}
          </Button>
        </>
      }
    >
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
        <Field label="Name" error={errs.name?.message} className="sm:col-span-2">
          {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errs.name} placeholder="e.g. Read" autoFocus {...register('name')} />}
        </Field>

        <div className="sm:col-span-2">
          <p className="mb-1.5 text-[13px] font-medium">Icon & color</p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Icon">
            {Object.entries(HABIT_ICONS).map(([key, I]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={icon === key}
                aria-label={key}
                onClick={() => setValue('icon', key)}
                className={cn('grid size-9 place-items-center rounded-lg border border-line text-muted hover:border-emerald/40', icon === key && 'border-emerald bg-mint-light')}
                style={icon === key ? { color } : undefined}
              >
                <I className="size-4" />
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Color">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={c}
                onClick={() => setValue('color', c)}
                className={cn('size-6 rounded-full ring-offset-2 ring-offset-card', color === c && 'ring-2 ring-ink/40')}
                style={{ background: c }}
              />
            ))}
          </div>
        </div>

        <Field label="Category">
          {(id) => (
            <div className="space-y-2">
              <Select id={id} {...register('category_id', { setValueAs: (v) => v || null })}>
                <option value="">No category</option>
                {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <div className="flex gap-1.5">
                <Input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="New category" className="h-8 text-[13px]" aria-label="New category name" />
                <Button type="button" size="sm" variant="soft" disabled={!newCat.trim()} loading={addCat.isPending} onClick={() => addCat.mutate(newCat)}>
                  <Plus /> Add
                </Button>
              </div>
            </div>
          )}
        </Field>

        <Field label="Linked goal" hint="Optional — shows this habit on the goal">
          {(id, d) => (
            <Select id={id} aria-describedby={d} {...register('goal_id', { setValueAs: (v) => v || null })}>
              <option value="">None</option>
              {goals?.filter((g) => g.status === 'active' || g.id === habit?.goal_id).map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
            </Select>
          )}
        </Field>

        <Field label="Frequency" className="sm:col-span-2">
          {(id) => (
            <div className="space-y-2">
              <Select id={id} {...register('frequency_type')}>
                <option value="daily">Every day</option>
                <option value="weekdays">Weekdays (Mon–Fri)</option>
                <option value="weekends">Weekends (Sat–Sun)</option>
                <option value="specific_days">Specific days of the week</option>
                <option value="interval">Custom — every N days</option>
              </Select>
              {freq === 'specific_days' && (
                <Controller
                  control={control}
                  name="frequency_days"
                  render={({ field }) => (
                    <div className="flex gap-1.5" role="group" aria-label="Days of week">
                      {DAYS.map((d) => {
                        const on = field.value?.includes(d);
                        return (
                          <button
                            type="button"
                            key={d}
                            aria-pressed={on}
                            onClick={() => field.onChange(on ? field.value!.filter((x) => x !== d) : [...(field.value ?? []), d])}
                            className={cn('size-9 rounded-full border border-line text-[13px] font-medium text-muted', on && 'border-emerald bg-emerald text-white dark:text-[#0b1712]')}
                          >
                            {DAY_LABELS[d]}
                          </button>
                        );
                      })}
                    </div>
                  )}
                />
              )}
              {errs.frequency_days && <p className="text-xs text-danger">{errs.frequency_days.message}</p>}
              {freq === 'interval' && (
                <div className="flex items-center gap-2 text-sm text-muted">
                  Every <Input type="number" min={2} max={365} className="h-9 w-20" aria-label="Interval in days" {...register('interval_days', { valueAsNumber: true })} /> days, counted from the start date
                </div>
              )}
              {errs.interval_days && <p className="text-xs text-danger">{errs.interval_days.message}</p>}
            </div>
          )}
        </Field>

        <Field label="Daily target" error={errs.target_value?.message}>
          {(id, d) => (
            <div className="flex gap-2">
              <Input id={id} aria-describedby={d} type="number" min={1} step="any" className="w-24" {...register('target_value')} />
              <Select aria-label="Unit" {...register('target_unit')}>
                {Array.from(new Set([...UNITS, watch('target_unit') || 'times'])).map((u) => <option key={u} value={u}>{u}</option>)}
              </Select>
            </div>
          )}
        </Field>

        <Field label="Reminder" hint="Notifies you while Emerald Flow is open">
          {(id, d) => <Input id={id} aria-describedby={d} type="time" {...register('reminder_time', { setValueAs: (v) => v || null })} />}
        </Field>

        <Field label="Start date" error={errs.start_date?.message}>
          {(id) => <Input id={id} type="date" {...register('start_date')} />}
        </Field>

        <Field label="Description" className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={2} placeholder="Why does this habit matter to you?" {...register('description')} />}
        </Field>
      </form>
    </Dialog>
  );
}
