import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, NotebookPen, Plus, Search, Tag, Trash2 } from 'lucide-react';
import { PageHeader, EmptyState, ErrorState, ConfirmDialog } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { Card, Skeleton } from '@/components/ui/misc';
import { useAppMutation, useJournal, useToday } from '@/hooks/queries';
import { journalService } from '@/services/journal.service';
import { cn, formatIso } from '@/lib/utils';
import type { JournalEntry } from '@/types';

const MOODS = [
  { v: 1, e: '😞', l: 'Rough' },
  { v: 2, e: '😕', l: 'Low' },
  { v: 3, e: '😐', l: 'Okay' },
  { v: 4, e: '🙂', l: 'Good' },
  { v: 5, e: '😄', l: 'Great' },
];

interface Draft {
  id: string | null;
  entry_date: string;
  title: string;
  content: string;
  tags: string[];
  mood: number | null;
}

function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

export default function JournalPage() {
  const today = useToday();
  const [search, setSearch] = useState('');
  const q = useDebounced(search, 300);
  const { data: entries, isLoading, error, refetch } = useJournal(q);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [tagInput, setTagInput] = useState('');
  const [deleting, setDeleting] = useState<JournalEntry | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const dirty = useRef(false);

  const save = useAppMutation(
    (d: Draft) => {
      const payload = { entry_date: d.entry_date, title: d.title, content: d.content, tags: d.tags, mood: d.mood };
      return d.id ? journalService.update(d.id, payload) : journalService.create(payload);
    },
    {
      invalidate: ['journal'],
      onSuccess: (e) => {
        dirty.current = false;
        setSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        setDraft((d) => (d && !d.id ? { ...d, id: e.id } : d));
      },
    },
  );
  const del = useAppMutation((id: string) => journalService.remove(id), {
    invalidate: ['journal'],
    success: 'Entry deleted',
    onSuccess: () => setDraft(null),
  });

  // Autosave 1.2s after typing stops
  const debouncedDraft = useDebounced(draft, 1200);
  useEffect(() => {
    if (!debouncedDraft || !dirty.current || save.isPending) return;
    if (!debouncedDraft.title.trim() && !debouncedDraft.content.trim()) return;
    save.mutate(debouncedDraft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedDraft]);

  const update = (patch: Partial<Draft>) => {
    dirty.current = true;
    setDraft((d) => (d ? { ...d, ...patch } : d));
  };

  const grouped = useMemo(() => {
    const m = new Map<string, JournalEntry[]>();
    for (const e of entries ?? []) {
      const k = e.entry_date.slice(0, 7);
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return [...m.entries()];
  }, [entries]);

  const open = (e: JournalEntry) => {
    dirty.current = false;
    setSavedAt(null);
    setDraft({ id: e.id, entry_date: e.entry_date, title: e.title, content: e.content, tags: e.tags, mood: e.mood });
  };
  const newEntry = () => {
    dirty.current = false;
    setSavedAt(null);
    setDraft({ id: null, entry_date: today, title: '', content: '', tags: [], mood: null });
  };

  if (draft) {
    const words = draft.content.trim() ? draft.content.trim().split(/\s+/).length : 0;
    return (
      <div className="mx-auto max-w-3xl">
        <div className="mb-5 flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              if (dirty.current && (draft.title.trim() || draft.content.trim())) save.mutate(draft);
              setDraft(null);
            }}
          >
            <ArrowLeft /> All entries
          </Button>
          <div className="flex items-center gap-2 text-[12px] text-muted">
            <span aria-live="polite">{save.isPending ? 'Saving…' : savedAt ? `Saved ${savedAt}` : draft.id ? '' : 'Not saved yet'}</span>
            <Button size="sm" onClick={() => save.mutate(draft)} loading={save.isPending} disabled={!draft.title.trim() && !draft.content.trim()}>Save</Button>
            {draft.id && (
              <Button size="icon-sm" variant="danger-ghost" aria-label="Delete entry" onClick={() => setDeleting(entries?.find((e) => e.id === draft.id) ?? null)}>
                <Trash2 />
              </Button>
            )}
          </div>
        </div>
        <Card className="p-6 sm:p-10">
          <div className="flex flex-wrap items-center gap-3">
            <Input type="date" value={draft.entry_date} onChange={(e) => update({ entry_date: e.target.value })} className="h-8 w-auto text-[13px]" aria-label="Entry date" />
            <div className="flex gap-1" role="radiogroup" aria-label="Mood">
              {MOODS.map((m) => (
                <button
                  key={m.v}
                  role="radio"
                  aria-checked={draft.mood === m.v}
                  title={m.l}
                  aria-label={m.l}
                  onClick={() => update({ mood: draft.mood === m.v ? null : m.v })}
                  className={cn('grid size-8 place-items-center rounded-full text-lg grayscale transition', draft.mood === m.v ? 'bg-mint-light grayscale-0' : 'opacity-60 hover:opacity-100 hover:grayscale-0')}
                >
                  {m.e}
                </button>
              ))}
            </div>
          </div>
          <input
            value={draft.title}
            onChange={(e) => update({ title: e.target.value })}
            placeholder="Title"
            aria-label="Title"
            maxLength={160}
            className="mt-6 w-full bg-transparent font-display text-[28px] font-semibold outline-none placeholder:text-muted/50"
          />
          <textarea
            value={draft.content}
            onChange={(e) => update({ content: e.target.value })}
            placeholder="Write freely. What happened today? What did you learn? What are you grateful for?"
            aria-label="Journal content"
            autoFocus
            className="mt-4 min-h-[48vh] w-full resize-none bg-transparent text-[16px] leading-[1.8] outline-none placeholder:text-muted/50"
          />
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <Tag className="size-4 text-muted" />
            {draft.tags.map((t) => (
              <button key={t} onClick={() => update({ tags: draft.tags.filter((x) => x !== t) })} className="rounded-md bg-mint-light px-2 py-0.5 text-[12px] text-emerald-dark hover:line-through dark:text-emerald" aria-label={`Remove tag ${t}`}>
                #{t}
              </button>
            ))}
            <input
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ',') && tagInput.trim()) {
                  e.preventDefault();
                  const t = tagInput.trim().replace(/^#/, '').slice(0, 30);
                  if (!draft.tags.includes(t) && draft.tags.length < 12) update({ tags: [...draft.tags, t] });
                  setTagInput('');
                }
              }}
              placeholder="Add tag + Enter"
              aria-label="Add tag"
              className="min-w-[120px] flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted/60"
            />
            <span className="text-[11px] text-muted">{words} words</span>
          </div>
        </Card>
        <ConfirmDialog
          open={!!deleting}
          onOpenChange={(o) => !o && setDeleting(null)}
          title="Delete this entry?"
          description="This journal entry will be permanently deleted."
          onConfirm={() => deleting && del.mutateAsync(deleting.id)}
        />
      </div>
    );
  }

  return (
    <>
      <PageHeader eyebrow="Journal" title="Journal" subtitle="A quiet place to reflect." actions={<Button onClick={newEntry}><Plus /> New entry</Button>} />
      <div className="relative mb-5 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search entries" className="pl-9" aria-label="Search journal" />
      </div>
      {error ? (
        <Card><ErrorState error={error} onRetry={refetch} /></Card>
      ) : isLoading ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : !entries?.length ? (
        <Card>
          <EmptyState icon={<NotebookPen />} title={q ? 'No entries match your search' : 'Your journal is empty'} description={q ? undefined : 'A few sentences a day is enough.'} action={!q ? <Button onClick={newEntry}><Plus /> Write today’s entry</Button> : undefined} />
        </Card>
      ) : (
        <div className="space-y-6">
          {grouped.map(([month, list]) => (
            <section key={month}>
              <p className="eyebrow mb-2">{formatIso(`${month}-01`, 'MMMM yyyy')}</p>
              <div className="grid gap-3 md:grid-cols-2">
                {list.map((e) => (
                  <button key={e.id} onClick={() => open(e)} className="card group p-4 text-left transition-shadow hover:shadow-lift">
                    <div className="flex items-center gap-2 text-[12px] text-muted">
                      <span>{formatIso(e.entry_date, 'EEE, MMM d')}</span>
                      {e.mood && <span title={MOODS[e.mood - 1].l}>{MOODS[e.mood - 1].e}</span>}
                    </div>
                    <p className="mt-1 truncate font-semibold group-hover:text-emerald">{e.title || 'Untitled'}</p>
                    <p className="mt-1 line-clamp-2 text-[13px] text-muted">{e.content || '—'}</p>
                    {e.tags.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {e.tags.map((t) => <span key={t} className="text-[11px] text-emerald">#{t}</span>)}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
