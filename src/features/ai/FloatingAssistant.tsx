import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Bot, Maximize2, MessageSquarePlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageLoader } from '@/components/shared';
import { contextForPath, NAV } from '@/routes/nav';
import { useChat } from './useChat';

const ChatPanel = lazy(() => import('./ChatPanel').then((m) => ({ default: m.ChatPanel })));
const KEY = 'ef-floating-conversation';

function FloatingChat({ onClose }: { onClose: () => void }) {
  const location = useLocation();
  const page = contextForPath(location.pathname);
  const [conv, setConv] = useState<string | null>(() => sessionStorage.getItem(KEY));
  const onCreated = useCallback((id: string) => {
    sessionStorage.setItem(KEY, id);
    setConv(id);
  }, []);
  const chat = useChat(conv, onCreated, page);
  const label = NAV.find((n) => n.context === page)?.label ?? 'Dashboard';

  useEffect(() => {
    const fn = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [onClose]);

  return (
    <motion.div
      role="dialog"
      aria-label="AI assistant"
      initial={{ opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 16, scale: 0.98 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-x-2 bottom-2 top-16 z-50 flex flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-lift sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(640px,calc(100dvh-6rem))] sm:w-[420px]"
    >
      <div className="flex h-12 items-center gap-2 border-b border-line px-3">
        <span className="grid size-7 place-items-center rounded-full bg-mint-light text-emerald"><Bot className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold leading-tight">Assistant</p>
          <p className="text-[11px] leading-tight text-muted">Context: {label}</p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="New conversation"
          title="New conversation"
          onClick={() => {
            sessionStorage.removeItem(KEY);
            setConv(null);
          }}
        >
          <MessageSquarePlus />
        </Button>
        <Button variant="ghost" size="icon-sm" asChild aria-label="Open full page" title="Open full page">
          <Link to={conv ? `/assistant/${conv}` : '/assistant'} onClick={onClose}><Maximize2 /></Link>
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close assistant"><X /></Button>
      </div>
      <div className="min-h-0 flex-1">
        <Suspense fallback={<PageLoader />}>
          <ChatPanel
            compact
            messages={chat.messages}
            executions={chat.executions}
            live={chat.live}
            streaming={chat.streaming}
            loading={chat.loading}
            onSend={chat.send}
            onStop={chat.stop}
            onDecide={chat.decide}
            deciding={chat.deciding}
            contextPage={page}
          />
        </Suspense>
      </div>
    </motion.div>
  );
}

export function FloatingAssistant() {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <AnimatePresence>{open && <FloatingChat onClose={close} />}</AnimatePresence>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="fixed bottom-20 right-4 z-30 grid size-12 place-items-center rounded-full bg-emerald text-white shadow-lift transition-transform hover:scale-105 hover:bg-emerald-dark dark:text-[#0b1712] lg:bottom-6 lg:right-6 lg:size-13"
          aria-label="Open AI assistant"
          title="AI assistant"
        >
          <Bot className="size-5" />
        </button>
      )}
    </>
  );
}
