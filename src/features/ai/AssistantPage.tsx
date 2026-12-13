import { useCallback, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Eraser, MessageSquarePlus, MessagesSquare, MoreHorizontal, PanelLeft, Trash2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { ConfirmDialog } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/misc';
import { useAppMutation, qk } from '@/hooks/queries';
import { aiService } from '@/services/ai.service';
import { cn } from '@/lib/utils';
import { ChatPanel } from './ChatPanel';
import { useChat } from './useChat';

export default function AssistantPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const [listOpen, setListOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ id: string; kind: 'delete' | 'clear' } | null>(null);
  const convQ = useQuery({ queryKey: qk.aiConversations, queryFn: aiService.conversations });
  const onCreated = useCallback((id: string) => navigate(`/assistant/${id}`, { replace: true }), [navigate]);
  const chat = useChat(conversationId ?? null, onCreated, 'assistant');

  const del = useAppMutation((id: string) => aiService.deleteConversation(id), {
    invalidate: ['ai-conversations'],
    success: 'Conversation deleted',
    onSuccess: () => navigate('/assistant'),
  });
  const clear = useAppMutation((id: string) => aiService.clearConversation(id), { invalidate: ['ai-messages'], success: 'Conversation cleared' });

  const current = convQ.data?.find((c) => c.id === conversationId);

  const list = (
    <div className="flex h-full flex-col">
      <div className="p-3">
        <Button className="w-full" variant="soft" onClick={() => { navigate('/assistant'); setListOpen(false); }}>
          <MessageSquarePlus /> New conversation
        </Button>
      </div>
      <nav aria-label="Conversations" className="scrollbar-thin flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
        {convQ.data?.length === 0 && <p className="px-3 py-4 text-[13px] text-muted">No conversations yet.</p>}
        {convQ.data?.map((c) => (
          <div key={c.id} className={cn('group flex items-center rounded-lg hover:bg-mint-light', c.id === conversationId && 'bg-mint-light')}>
            <button onClick={() => { navigate(`/assistant/${c.id}`); setListOpen(false); }} className="min-w-0 flex-1 px-3 py-2 text-left">
              <p className={cn('truncate text-[13px]', c.id === conversationId ? 'font-semibold text-emerald-dark dark:text-emerald' : 'text-ink')}>{c.title}</p>
              <p className="text-[11px] text-muted">{formatDistanceToNow(new Date(c.updated_at), { addSuffix: true })}</p>
            </button>
            <button onClick={() => setConfirm({ id: c.id, kind: 'delete' })} className="mr-1 rounded-md p-1.5 text-muted opacity-0 hover:text-danger group-hover:opacity-100 focus:opacity-100" aria-label={`Delete ${c.title}`}>
              <Trash2 className="size-3.5" />
            </button>
          </div>
        ))}
      </nav>
    </div>
  );

  return (
    <div className="-mb-20 flex h-[calc(100dvh-9.5rem)] gap-5 lg:-mb-6 lg:h-[calc(100dvh-5rem)]">
      <Card className="hidden w-[270px] shrink-0 overflow-hidden lg:block">{list}</Card>

      {listOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button className="absolute inset-0 bg-ink/25" onClick={() => setListOpen(false)} aria-label="Close conversations" />
          <div className="absolute inset-y-0 left-0 w-[85%] max-w-xs bg-card shadow-lift">{list}</div>
        </div>
      )}

      <Card className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex h-14 items-center gap-2 border-b border-line px-3">
          <Button variant="ghost" size="icon-sm" className="lg:hidden" onClick={() => setListOpen(true)} aria-label="Show conversations"><PanelLeft /></Button>
          <MessagesSquare className="hidden size-4 text-emerald lg:block" />
          <h1 className="min-w-0 flex-1 truncate text-[15px] font-semibold">{current?.title ?? 'AI Assistant'}</h1>
          {conversationId && (
            <Menu>
              <MenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Conversation actions"><MoreHorizontal /></Button></MenuTrigger>
              <MenuContent>
                <MenuItem onSelect={() => setConfirm({ id: conversationId, kind: 'clear' })}><Eraser /> Clear messages</MenuItem>
                <MenuItem danger onSelect={() => setConfirm({ id: conversationId, kind: 'delete' })}><Trash2 /> Delete conversation</MenuItem>
              </MenuContent>
            </Menu>
          )}
        </div>
        <div className="min-h-0 flex-1">
          <ChatPanel
            messages={chat.messages}
            executions={chat.executions}
            live={chat.live}
            streaming={chat.streaming}
            loading={chat.loading}
            onSend={chat.send}
            onStop={chat.stop}
            onDecide={chat.decide}
            deciding={chat.deciding}
            contextPage="assistant"
          />
        </div>
      </Card>

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.kind === 'delete' ? 'Delete conversation?' : 'Clear all messages?'}
        description={confirm?.kind === 'delete' ? 'The conversation and its history will be permanently deleted.' : 'All messages in this conversation will be removed.'}
        confirmLabel={confirm?.kind === 'delete' ? 'Delete' : 'Clear'}
        onConfirm={() => confirm && (confirm.kind === 'delete' ? del.mutateAsync(confirm.id) : clear.mutateAsync(confirm.id))}
      />
    </div>
  );
}
