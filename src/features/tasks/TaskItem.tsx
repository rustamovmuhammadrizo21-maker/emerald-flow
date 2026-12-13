import { Check, CalendarClock, MoreHorizontal, Pencil, Star, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/misc';
import { cn, formatIso, formatTime } from '@/lib/utils';
import type { Category, Priority, Task } from '@/types';
import { useAppMutation } from '@/hooks/queries';
import { taskService } from '@/services/task.service';

export function useTaskToggle() {
  return useAppMutation((t: Task) => taskService.setDone(t.id, t.status !== 'done'), {
    invalidate: ['tasks'],
    success: (t) => (t.status === 'done' ? 'Task completed' : 'Task reopened'),
  });
}


export const PRIORITY: Record<Priority, { label: string; tone: 'neutral' | 'info' | 'warn' | 'danger'; rank: number }> = {
  urgent: { label: 'Urgent', tone: 'danger', rank: 0 },
  high: { label: 'High', tone: 'warn', rank: 1 },
  medium: { label: 'Medium', tone: 'info', rank: 2 },
  low: { label: 'Low', tone: 'neutral', rank: 3 },
};

export function dueLabel(task: Task, today: string): { text: string; overdue: boolean } | null {
  if (!task.due_date) return null;
  const overdue = task.status === 'todo' && task.due_date < today;
  const tomorrow = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
  const day = task.due_date === today ? 'Today' : task.due_date === tomorrow ? 'Tomorrow' : formatIso(task.due_date, 'EEE, MMM d');
  return { text: `${day}${task.due_time ? ` · ${formatTime(task.due_time)}` : ''}`, overdue };
}

export function TaskItem({
  task,
  today,
  category,
  onToggle,
  onEdit,
  onDelete,
  compact,
}: {
  task: Task;
  today: string;
  category?: Category;
  onToggle: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  compact?: boolean;
}) {
  const done = task.status === 'done';
  const due = dueLabel(task, today);
  return (
    <div className="group flex items-start gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-bg/60">
      <button
        onClick={onToggle}
        aria-pressed={done}
        aria-label={done ? `Mark “${task.title}” as not done` : `Complete “${task.title}”`}
        className={cn(
          'mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border-2 transition-colors',
          done ? 'border-emerald bg-emerald text-white dark:text-[#0b1712]' : 'border-line hover:border-emerald/60',
        )}
      >
        {done && <Check className="size-3.5" strokeWidth={3} />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-medium leading-snug', done && 'text-muted line-through decoration-muted/40')}>
          {task.is_event && <Star className="mr-1 inline size-3.5 -translate-y-px fill-warn text-warn" aria-label="Important event" />}
          {task.title}
        </p>
        {!compact && task.description && <p className="mt-0.5 line-clamp-1 text-[12px] text-muted">{task.description}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {!done && <Badge tone={PRIORITY[task.priority].tone}>{PRIORITY[task.priority].label}</Badge>}
          {due && (
            <span className={cn('inline-flex items-center gap-1 text-[12px]', due.overdue ? 'font-medium text-danger' : 'text-muted')}>
              <CalendarClock className="size-3.5" /> {due.overdue ? `Overdue · ${due.text}` : due.text}
            </span>
          )}
          {!compact && category && <Badge>{category.name}</Badge>}
        </div>
      </div>
      {(onEdit || onDelete) && (
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="opacity-60 group-hover:opacity-100" aria-label={`Actions for ${task.title}`}>
              <MoreHorizontal />
            </Button>
          </MenuTrigger>
          <MenuContent>
            {onEdit && <MenuItem onSelect={onEdit}><Pencil /> Edit</MenuItem>}
            {onDelete && (
              <>
                <MenuSeparator />
                <MenuItem danger onSelect={onDelete}><Trash2 /> Delete</MenuItem>
              </>
            )}
          </MenuContent>
        </Menu>
      )}
    </div>
  );
}
