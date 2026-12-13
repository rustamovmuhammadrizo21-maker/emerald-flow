import { useEffect, useState } from 'react';
import { Download, RefreshCw, WifiOff, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useIsFetching } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

export function StatusBanners() {
  const online = useOnline();
  const fetching = useIsFetching();
  const [wasOffline, setWasOffline] = useState(false);
  const [installEvt, setInstallEvt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState(() => localStorage.getItem('ef-install-dismissed') === '1');

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  useEffect(() => {
    if (!online) setWasOffline(true);
    else if (wasOffline && fetching === 0) {
      const t = setTimeout(() => setWasOffline(false), 2500);
      return () => clearTimeout(t);
    }
  }, [online, fetching, wasOffline]);

  useEffect(() => {
    const fn = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', fn);
    return () => window.removeEventListener('beforeinstallprompt', fn);
  }, []);

  return (
    <div aria-live="polite" className="sticky top-14 z-20 lg:top-0">
      {!online && (
        <div className="flex items-center justify-center gap-2 bg-warn/10 px-4 py-2 text-center text-[13px] text-warn backdrop-blur">
          <WifiOff className="size-4 shrink-0" />
          You're offline — showing previously loaded data. Changes are disabled until you reconnect.
        </div>
      )}
      {online && wasOffline && (
        <div className="flex items-center justify-center gap-2 bg-mint-light px-4 py-2 text-[13px] text-emerald-dark dark:text-emerald">
          <RefreshCw className={fetching ? 'size-4 animate-spin' : 'size-4'} />
          {fetching ? 'Back online — syncing latest data…' : 'Back online — everything is up to date.'}
        </div>
      )}
      {needRefresh && (
        <div className="flex items-center justify-center gap-3 bg-card/95 px-4 py-2 text-[13px] shadow-card">
          A new version of Emerald Flow is ready.
          <Button size="sm" onClick={() => updateServiceWorker(true)}>Reload</Button>
          <button className="text-muted hover:text-ink" onClick={() => setNeedRefresh(false)} aria-label="Dismiss">
            <X className="size-4" />
          </button>
        </div>
      )}
      {installEvt && !installDismissed && (
        <div className="hidden items-center justify-center gap-3 bg-card/95 px-4 py-2 text-[13px] shadow-card sm:flex">
          <Download className="size-4 text-emerald" /> Install Emerald Flow for quick access and offline viewing.
          <Button
            size="sm"
            variant="soft"
            onClick={async () => {
              await installEvt.prompt();
              setInstallEvt(null);
            }}
          >
            Install
          </Button>
          <button
            className="text-muted hover:text-ink"
            onClick={() => {
              setInstallDismissed(true);
              localStorage.setItem('ef-install-dismissed', '1');
            }}
            aria-label="Dismiss install prompt"
          >
            <X className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
