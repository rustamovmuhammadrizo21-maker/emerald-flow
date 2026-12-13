import { useMemo, useState } from 'react';
import { CheckSquare, Plus, Search } from 'lucide-react';
import { addDays } from '@shared/stats-core';
import { PageHeader, EmptyState, ErrorState, ConfirmDialog } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form';
import { Card, Segmented, Skeleton } from '@/components/ui/misc';
import { useAppMutation, useCategories, useTasks, useToday } from '@/hooks/queries';
import { taskService } from '@/services/task.service';
import type { Priority, Task } from '@/types';
import { TaskForm } from './TaskForm';
import { PRIORITY, TaskItem, useTaskToggle } from './TaskItem';

type View = 'today' | 'upcoming' | 'completed' | 'all';

export default function TasksPage() {
  const today = useToday();
  const { data: tasks, isLoading, error, refetch } = useTasks();
  const { data: categories } = useCategories();
  const [view, setView] = useState<View>('today');
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState<'' | Priority>('');
  const [category, setCategory] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const toggle = useTaskToggle();
  const del = useAppMutation((id: string) => taskService.remove(id), { invalidate: ['tasks'], success: 'Task deleted' });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = (tasks ?? []).filter((t) => {
      if (priority && t.priority !== priority) return false;
      if (category && t.category_id !== category) return false;
      if (q && !`${t.title} ${t.description ?? ''}`.toLowerCase().includes(q)) return false;
      switch (view) {
        case 'today':
          return t.status === 'todo' && !!t.due_date && t.due_date <= today;
        case 'upcoming':
          return t.status === 'todo' && (!t.due_date || t.due_date > today);
        case 'completed':
          return t.status === 'done';
        default:
          return true;
      }
    });
    list = [...list].sort((a, b) => {
      if (view === 'completed') return (b.completed_at ?? '').localeCompare(a.completed_at ?? '');
      if (a.status !== b.status) return a.status === 'todo' ? -1 : 1;
      const da = a.due_date ?? '9999', db = b.due_date ?? '9999';
      if (da !== db) return da.localeCompare(db);
      return PRIORITY[a.priority].rank - PRIORITY[b.priority].rank;
    });
    return list;
  }, [tasks, view, search, priority, category, today]);

  const groups = useMemo(() => {
    if (view !== 'upcoming') return [{ label: null as string | null, items: filtered }];
    const week = addDays(today, 7);
    const buckets: Record<string, Task[]> = { 'Tomorrow': [], 'Next 7 days': [], 'Later': [], 'No date': [] };
    for (const t of filtered) {
      if (!t.due_date) buckets['No date'].push(t);
      else if (t.due_date === addDays(today, 1)) buckets['Tomorrow'].push(t);
      else if (t.due_date <= week) buckets['Next 7 days'].push(t);
      else buckets['Later'].push(t);
    }
    return Object.entries(buckets).filter(([, v]) => v.length).map(([label, items]) => ({ label, items }));
  }, [filtered, view, today]);

  const counts = useMemo(() => {
    const t = tasks ?? [];
    return {
      today: t.filter((x) => x.status === 'todo' && x.due_date && x.due_date <= today).length,
      upcoming: t.filter((x) => x.status === 'todo' && (!x.due_date || x.due_date > today)).length,
    };
  }, [tasks, today]);

  return (
    <>
      <PageHeader
        eyebrow="Task manager"
        title="Tasks"
        subtitle={`${counts.today} due today or overdue · ${counts.upcoming} upcoming`}
        actions={<Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> New task</Button>}
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <Segmented
          label="Task views"
          value={view}
          onChange={setView}
          className="w-full overflow-x-auto lg:w-auto"
          options={[
            { value: 'today', label: `Today${counts.today ? ` · ${counts.today}` : ''}` },
            { value: 'upcoming', label: 'Upcoming' },
            { value: 'completed', label: 'Completed' },
            { value: 'all', label: 'All' },
          ]}
        />
        <div className="flex flex-1 flex-wrap gap-2 lg:justify-end">
          <div className="relative min-w-[180px] flex-1 lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks" className="pl-9" aria-label="Search tasks" />
          </div>
          <div className="w-[130px]">
            <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority | '')} aria-label="Filter by priority">
              <option value="">Any priority</option>
              {(Object.keys(PRIORITY) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY[p].label}</option>)}
            </Select>
          </div>
          <div className="w-[150px]">
            <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter by category">
              <option value="">All categories</option>
              {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
        </div>
      </div>

      <Card className="p-3">
        {error ? (
          <ErrorState error={error} onRetry={refetch} />
        ) : isLoading ? (
          <div className="space-y-2 p-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<CheckSquare />}
            title={search || priority || category ? 'No tasks match your filters' : view === 'today' ? "You're clear for today" : view === 'completed' ? 'Nothing completed yet' : 'No tasks here'}
            description={view === 'today' && !search ? 'Add a task with a due date to see it here.' : undefined}
            action={!search && view !== 'completed' ? <Button variant="soft" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> Add task</Button> : undefined}
          />
        ) : (
          groups.map((g) => (
            <div key={g.label ?? 'all'} className="mb-1">
              {g.label && <p className="eyebrow px-2 pb-1 pt-3">{g.label}</p>}
              {g.items.map((t) => (
                <TaskItem
                  key={t.id}
                  task={t}
                  today={today}
                  category={categories?.find((c) => c.id === t.category_id)}
                  onToggle={() => toggle.mutate(t)}
                  onEdit={() => { setEditing(t); setFormOpen(true); }}
                  onDelete={() => setDeleting(t)}
                />
              ))}
            </div>
          ))
        )}
      </Card>

      <TaskForm open={formOpen} onOpenChange={setFormOpen} task={editing} defaultDate={view === 'today' ? today : null} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete task?"
        description={`“${deleting?.title}” will be permanently deleted.`}
        onConfirm={() => deleting && del.mutateAsync(deleting.id)}
      />
    </>
  );
}
