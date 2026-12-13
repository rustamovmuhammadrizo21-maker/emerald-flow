import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { aiService, type ChatEvent } from '@/services/ai.service';
import { qk } from '@/hooks/queries';
import { errorMessage } from '@/lib/utils';
import type { AIProposalItem } from '@/types';

export interface LiveTurn {
  userText: string;
  assistantText: string;
  tools: { name: string; phase: 'start' | 'done' | 'error' }[];
  proposals: AIProposalItem[];
  error?: string;
}

const DATA_KEYS = ['habits', 'habit-logs', 'tasks', 'goals', 'journal', 'focus'];

export function useChat(conversationId: string | null, onConversationCreated: (id: string) => void, contextPage: string) {
  const qc = useQueryClient();
  const [live, setLive] = useState<LiveTurn | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [deciding, setDeciding] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const messagesQ = useQuery({
    queryKey: qk.aiMessages(conversationId ?? 'none'),
    queryFn: () => aiService.messages(conversationId!),
    enabled: !!conversationId,
  });
  const execQ = useQuery({
    queryKey: ['ai-exec', conversationId ?? 'none'],
    queryFn: () => aiService.executions(conversationId!),
    enabled: !!conversationId,
  });

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    if (!streaming) setLive(null);
  }, [conversationId]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = useCallback(
    async (text: string) => {
      const message = text.trim();
      if (!message || streaming) return;
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setStreaming(true);
      setLive({ userText: message, assistantText: '', tools: [], proposals: [] });
      let convId = conversationId;
      try {
        await aiService.stream({
          conversationId,
          message,
          contextPage,
          signal: ctrl.signal,
          onEvent: (e: ChatEvent) => {
            switch (e.type) {
              case 'meta':
                if (!convId) {
                  convId = e.conversation_id;
                  onConversationCreated(e.conversation_id);
                }
                break;
              case 'text':
                setLive((l) => (l ? { ...l, assistantText: l.assistantText + e.delta } : l));
                break;
              case 'tool':
                setLive((l) => (l ? { ...l, tools: [...l.tools.filter((t) => !(t.name === e.name && t.phase === 'start')), { name: e.name, phase: e.phase }] } : l));
                break;
              case 'proposal':
                setLive((l) => (l ? { ...l, proposals: [...l.proposals, ...e.items] } : l));
                break;
              case 'error':
                setLive((l) => (l ? { ...l, error: e.message } : l));
                break;
            }
          },
        });
      } catch (e) {
        if ((e as Error).name !== 'AbortError') {
          setLive((l) => (l ? { ...l, error: errorMessage(e) } : l));
          toast.error(errorMessage(e));
        }
      } finally {
        setStreaming(false);
        abortRef.current = null;
        if (convId) {
          await Promise.all([
            qc.invalidateQueries({ queryKey: qk.aiMessages(convId) }),
            qc.invalidateQueries({ queryKey: ['ai-exec', convId] }),
          ]);
        }
        qc.invalidateQueries({ queryKey: qk.aiConversations });
        setLive((l) => (l?.error ? l : null));
      }
    },
    [conversationId, contextPage, onConversationCreated, qc, streaming],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const decide = useCallback(
    async (ids: string[], decision: 'confirm' | 'reject') => {
      setDeciding(ids);
      try {
        const { results } = await aiService.decide(ids, decision);
        const failed = results.filter((r) => r.status === 'failed');
        const done = results.filter((r) => r.status === 'executed' && r.result);
        if (decision === 'confirm') {
          if (done.length) toast.success(done.length === 1 ? done[0].result!.summary : `${done.length} changes saved`);
          if (failed.length) toast.error(failed.map((f) => f.error).join('; '));
          DATA_KEYS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
        } else toast('Proposal cancelled');
      } catch (e) {
        toast.error(errorMessage(e));
      } finally {
        setDeciding([]);
        if (conversationId) {
          qc.invalidateQueries({ queryKey: qk.aiMessages(conversationId) });
          qc.invalidateQueries({ queryKey: ['ai-exec', conversationId] });
        }
      }
    },
    [conversationId, qc],
  );

  return {
    messages: messagesQ.data ?? [],
    executions: execQ.data ?? [],
    loading: messagesQ.isLoading && !!conversationId,
    error: messagesQ.error,
    live,
    streaming,
    send,
    stop,
    decide,
    deciding,
    dismissError: () => setLive(null),
  };
}
