import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { taskInputSchema, taskService, type TaskInput } from '@/services/task.service';
import { useAppMutation, useCategories, useGoals } from '@/hooks/queries';
import type { Task } from '@/types';

export function TaskForm({
  open,
  onOpenChange,
  task,
  defaultDate,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  task?: Task | null;
  defaultDate?: string | null;
}) {
  const { data: categories } = useCategories();
  const { data: goals } = useGoals();
  const form = useForm<TaskInput>({ resolver: zodResolver(taskInputSchema) });
  const { register, handleSubmit, reset, formState } = form;
  const errs = formState.errors;

  useEffect(() => {
    if (!open) return;
    reset({
      title: task?.title ?? '',
      description: task?.description ?? '',
      priority: task?.priority ?? 'medium',
      category_id: task?.category_id ?? '',
      goal_id: task?.goal_id ?? '',
      due_date: task?.due_date ?? defaultDate ?? '',
      due_time: task?.due_time?.slice(0, 5) ?? '',
      is_event: task?.is_event ?? false,
    });
  }, [open, task, defaultDate, reset]);

  const save = useAppMutation((v: TaskInput) => (task ? taskService.update(task.id, v) : taskService.create(v)), {
    invalidate: ['tasks'],
    success: task ? 'Task updated' : 'Task added',
    onSuccess: () => onOpenChange(false),
  });
  const submit = handleSubmit((v) => save.mutate(v));

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={task ? 'Edit task' : 'New task'}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} loading={save.isPending}>{task ? 'Save changes' : 'Add task'}</Button>
        </>
      }
    >
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit} noValidate>
        <Field label="Title" error={errs.title?.message} className="sm:col-span-2">
          {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errs.title} autoFocus placeholder="What needs to be done?" {...register('title')} />}
        </Field>
        <Field label="Priority">
          {(id) => (
            <Select id={id} {...register('priority')}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </Select>
          )}
        </Field>
        <Field label="Category">
          {(id) => (
            <Select id={id} {...register('category_id')}>
              <option value="">No category</option>
              {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          )}
        </Field>
        <Field label="Due date" error={errs.due_date?.message}>
          {(id) => <Input id={id} type="date" {...register('due_date')} />}
        </Field>
        <Field label="Time" error={errs.due_time?.message}>
          {(id) => <Input id={id} type="time" {...register('due_time')} />}
        </Field>
        <Field label="Linked goal" className="sm:col-span-2">
          {(id) => (
            <Select id={id} {...register('goal_id')}>
              <option value="">None</option>
              {goals?.filter((g) => g.status === 'active' || g.id === task?.goal_id).map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
            </Select>
          )}
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={3} placeholder="Details, links, context…" {...register('description')} />}
        </Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="size-4 accent-[rgb(var(--emerald))]" {...register('is_event')} />
          Mark as an important event (highlighted in the calendar)
        </label>
      </form>
    </Dialog>
  );
}
