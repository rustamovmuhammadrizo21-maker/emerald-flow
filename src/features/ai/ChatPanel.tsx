import { memo, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AlertTriangle, ArrowUp, Bot, Check, CheckCircle2, Loader2, Settings2, Square, Wrench, X, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { AIMessage, AIProposalItem } from '@/types';
import type { LiveTurn } from './useChat';

const SUGGESTIONS: Record<string, string[]> = {
  dashboard: ['Summarize my progress today', 'What should I focus on next?', 'Which tasks are overdue?'],
  habits: ['Analyze my habit consistency', 'Suggest one habit to improve my mornings', 'Add English for 30 minutes, Reading for 20 minutes and Coding for one hour as daily habits'],
  tasks: ['Plan my day tomorrow', 'Prioritize my open tasks', 'Which tasks can I batch together?'],
  calendar: ['What does my week look like?', 'Find a free day for deep work'],
  analytics: ['Analyze my productivity this week', 'Where are my weak and strong areas?', 'Compare this week with last week'],
  goals: ['How am I doing on my goals?', 'Break my main goal into weekly tasks'],
  focus: ['How much did I focus this week?', 'Suggest a focus schedule for tomorrow'],
  journal: ['Help me reflect on today', 'What themes appear in my recent entries?'],
  assistant: ['Analyze my productivity this week', 'Plan my day tomorrow', 'Add English for 30 minutes, Reading for 20 minutes and Coding for one hour as daily habits'],
};

const TOOL_LABEL: Record<string, string> = {
  get_habits: 'Reading habits',
  get_tasks: 'Reading tasks',
  get_goals: 'Reading goals',
  get_journal_entries: 'Reading journal',
  get_weekly_statistics: 'Calculating weekly stats',
  get_monthly_statistics: 'Calculating monthly stats',
  get_habit_consistency: 'Checking consistency',
};

const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="prose-chat text-[14px] leading-relaxed">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ node: _n, ...p }) => <a {...p} target="_blank" rel="noreferrer noopener" /> }}>
        {text}
      </ReactMarkdown>
    </div>
  );
});

export function ProposalGroup({
  items,
  onDecide,
  deciding,
}: {
  items: AIProposalItem[];
  onDecide: (ids: string[], d: 'confirm' | 'reject') => void;
  deciding: string[];
}) {
  const pending = items.filter((i) => i.status === 'proposed');
  const busy = items.some((i) => deciding.includes(i.id));
  const destructive = pending.some((i) => i.preview?.destructive);
  return (
    <div className={cn('mt-2 overflow-hidden rounded-xl border bg-card', destructive ? 'border-danger/30' : 'border-emerald/25')}>
      <div className={cn('flex items-center gap-2 px-3.5 py-2 text-[12px] font-semibold', destructive ? 'bg-danger/5 text-danger' : 'bg-mint-light text-emerald-dark dark:text-emerald')}>
        {destructive ? <AlertTriangle className="size-3.5" /> : <Wrench className="size-3.5" />}
        {pending.length ? `${pending.length} proposed change${pending.length > 1 ? 's' : ''} — review before saving` : 'Proposed changes'}
      </div>
      <ul className="divide-y divide-line">
        {items.map((p) => (
          <li key={p.id} className="flex items-start gap-3 px-3.5 py-2.5">
            <span className="mt-0.5">
              {p.status === 'executed' ? (
                <CheckCircle2 className="size-4 text-emerald" />
              ) : p.status === 'failed' ? (
                <AlertTriangle className="size-4 text-danger" />
              ) : p.status === 'rejected' ? (
                <XCircle className="size-4 text-muted" />
              ) : (
                <span className={cn('block size-4 rounded-full border-2', p.preview?.destructive ? 'border-danger/60' : 'border-emerald/50')} />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn('text-[13px] font-medium', p.status === 'rejected' && 'text-muted line-through')}>{p.preview?.title ?? p.tool_name}</p>
              {p.preview?.lines?.map((l, i) => (
                <p key={i} className="text-[12px] text-muted">{l}</p>
              ))}
              {p.status === 'executed' && !!p.result && typeof p.result === 'object' && 'summary' in (p.result as object) && (
                <p className="mt-0.5 text-[12px] text-emerald">Saved · {(p.result as { summary: string }).summary}</p>
              )}
              {p.status === 'failed' && p.error && <p className="mt-0.5 text-[12px] text-danger">Failed: {p.error}</p>}
            </div>
            {p.status === 'proposed' && items.length > 1 && (
              <div className="flex shrink-0 gap-1">
                <button disabled={busy} onClick={() => onDecide([p.id], 'reject')} className="rounded-md p-1 text-muted hover:bg-bg hover:text-ink disabled:opacity-40" aria-label={`Reject: ${p.preview?.title}`}>
                  <X className="size-3.5" />
                </button>
                <button disabled={busy} onClick={() => onDecide([p.id], 'confirm')} className="rounded-md p-1 text-emerald hover:bg-mint-light disabled:opacity-40" aria-label={`Confirm: ${p.preview?.title}`}>
                  <Check className="size-3.5" />
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {pending.length > 0 && (
        <div className="flex justify-end gap-2 border-t border-line px-3.5 py-2">
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDecide(pending.map((p) => p.id), 'reject')}>Cancel</Button>
          <Button size="sm" variant={destructive ? 'danger' : 'primary'} loading={busy} onClick={() => onDecide(pending.map((p) => p.id), 'confirm')}>
            {destructive ? 'Confirm & apply' : pending.length > 1 ? `Confirm all (${pending.length})` : 'Confirm'}
          </Button>
        </div>
      )}
    </div>
  );
}

function Bubble({ role, children, error }: { role: 'user' | 'assistant'; children: React.ReactNode; error?: boolean }) {
  if (role === 'user')
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-emerald px-3.5 py-2.5 text-[14px] text-white dark:text-[#0b1712]">{children}</div>
      </div>
    );
  return (
    <div className="flex gap-2.5">
      <span className={cn('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full', error ? 'bg-danger/10 text-danger' : 'bg-mint-light text-emerald')}>
        <Bot className="size-4" />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function ChatPanel({
  messages,
  executions,
  live,
  streaming,
  loading,
  onSend,
  onStop,
  onDecide,
  deciding,
  contextPage,
  compact,
}: {
  messages: AIMessage[];
  executions: AIProposalItem[];
  live: LiveTurn | null;
  streaming: boolean;
  loading: boolean;
  onSend: (t: string) => void;
  onStop: () => void;
  onDecide: (ids: string[], d: 'confirm' | 'reject') => void;
  deciding: string[];
  contextPage: string;
  compact?: boolean;
}) {
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const execById = new Map(executions.map((e) => [e.id, e]));

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: streaming ? 'auto' : 'smooth' });
  }, [messages.length, live?.assistantText, live?.proposals.length, streaming]);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
  }, [input]);

  const submit = (t = input) => {
    if (!t.trim() || streaming) return;
    onSend(t);
    setInput('');
  };

  const empty = !loading && messages.length === 0 && !live;
  const notConfigured = messages.some((m) => m.metadata?.error && m.content.includes('Settings'));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={scrollRef} className="scrollbar-thin min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5" aria-live="polite">
        {loading && <div className="grid h-full place-items-center"><Loader2 className="size-5 animate-spin text-emerald" /></div>}
        {empty && (
          <div className={cn('mx-auto flex max-w-md flex-col items-center text-center', compact ? 'pt-4' : 'pt-10')}>
            <span className="grid size-12 place-items-center rounded-2xl bg-mint-light text-emerald"><Bot className="size-6" /></span>
            <p className="mt-3 font-display text-xl font-semibold">How can I help?</p>
            <p className="mt-1 text-[13px] text-muted">I can read your habits, tasks, goals and stats, and propose changes — nothing is saved until you confirm.</p>
            <div className="mt-5 flex w-full flex-col gap-2">
              {(SUGGESTIONS[contextPage] ?? SUGGESTIONS.assistant).map((s) => (
                <button key={s} onClick={() => submit(s)} className="rounded-xl border border-line bg-card px-3.5 py-2.5 text-left text-[13px] text-ink transition-colors hover:border-emerald/40 hover:bg-mint-light">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => {
          if (m.role === 'user') return <Bubble key={m.id} role="user">{m.content}</Bubble>;
          if (m.role !== 'assistant') return null;
          const proposals = ((m.metadata as { proposal_ids?: string[] }).proposal_ids ?? []).map((id) => execById.get(id)).filter(Boolean) as AIProposalItem[];
          const isResult = m.metadata?.kind === 'action_result';
          return (
            <Bubble key={m.id} role="assistant" error={m.metadata?.error}>
              {isResult ? (
                <div className="rounded-xl bg-bg px-3 py-2 text-[13px]"><Markdown text={m.content.replace(/\n/g, '  \n')} /></div>
              ) : (
                <Markdown text={m.content} />
              )}
              {proposals.length > 0 && <ProposalGroup items={proposals} onDecide={onDecide} deciding={deciding} />}
            </Bubble>
          );
        })}

        {live && (
          <>
            {!messages.some((m) => m.role === 'user' && m.content === live.userText && !streaming) && <Bubble role="user">{live.userText}</Bubble>}
            <Bubble role="assistant" error={!!live.error}>
              {live.tools.length > 0 && (
                <div className="mb-1.5 flex flex-wrap gap-1.5">
                  {live.tools.map((t, i) => (
                    <span key={i} className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]', t.phase === 'error' ? 'bg-danger/10 text-danger' : 'bg-bg text-muted')}>
                      {t.phase === 'start' ? <Loader2 className="size-3 animate-spin" /> : t.phase === 'done' ? <Check className="size-3 text-emerald" /> : <AlertTriangle className="size-3" />}
                      {TOOL_LABEL[t.name] ?? t.name.replace(/_/g, ' ')}
                    </span>
                  ))}
                </div>
              )}
              {live.assistantText ? <Markdown text={live.assistantText} /> : streaming && (
                <span className="inline-flex gap-1 py-2" aria-label="Assistant is thinking">
                  {[0, 1, 2].map((i) => <span key={i} className="size-1.5 animate-bounce rounded-full bg-emerald/60" style={{ animationDelay: `${i * 120}ms` }} />)}
                </span>
              )}
              {live.proposals.length > 0 && <ProposalGroup items={live.proposals} onDecide={onDecide} deciding={streaming ? live.proposals.map((p) => p.id) : deciding} />}
              {live.error && <p className="mt-1 rounded-lg bg-danger/10 px-3 py-2 text-[13px] text-danger">{live.error}</p>}
            </Bubble>
          </>
        )}
        {notConfigured && !streaming && (
          <div className="flex justify-center">
            <Button variant="soft" size="sm" asChild><Link to="/settings#ai"><Settings2 /> Open AI configuration</Link></Button>
          </div>
        )}
      </div>

      <form
        className="border-t border-line bg-card/80 p-3 backdrop-blur"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex items-end gap-2 rounded-xl border border-line bg-card p-1.5 pl-3 focus-within:border-emerald focus-within:ring-2 focus-within:ring-emerald/15">
          <textarea
            ref={taRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            rows={1}
            placeholder="Ask about your habits, tasks, goals…"
            aria-label="Message the assistant"
            className="max-h-40 min-h-[36px] flex-1 resize-none bg-transparent py-2 text-[14px] outline-none placeholder:text-muted/70"
          />
          {streaming ? (
            <Button type="button" size="icon" variant="secondary" onClick={onStop} aria-label="Stop generating"><Square className="!size-3.5" /></Button>
          ) : (
            <Button type="submit" size="icon" disabled={!input.trim()} aria-label="Send"><ArrowUp /></Button>
          )}
        </div>
        <p className="mt-1.5 px-1 text-[11px] text-muted">Changes always need your confirmation. AI can make mistakes — check important details.</p>
      </form>
    </div>
  );
}
