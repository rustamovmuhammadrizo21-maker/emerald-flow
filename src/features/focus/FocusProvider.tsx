import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { todayInTz } from '@shared/stats-core';
import { focusService } from '@/services/focus.service';
import { useTimezone } from '@/hooks/queries';
import { errorMessage } from '@/lib/utils';

export type FocusKind = 'focus' | 'break';
export type FocusStatus = 'idle' | 'running' | 'paused';

interface PersistedTimer {
  status: FocusStatus;
  kind: FocusKind;
  label: string;
  plannedSec: number;
  startedAt: string | null; // first start of this session
  endAt: number | null; // epoch ms when running
  remainingSec: number; // authoritative while paused / idle
}

export const PRESETS = [
  { id: 'pomodoro', label: 'Focus', minutes: 25, kind: 'focus' as const },
  { id: 'short', label: 'Break', minutes: 5, kind: 'break' as const },
  { id: 'deep', label: 'Deep work', minutes: 50, kind: 'focus' as const },
  { id: 'long', label: 'Long break', minutes: 10, kind: 'break' as const },
];

const KEY = 'ef-focus-timer';
const initial: PersistedTimer = { status: 'idle', kind: 'focus', label: '', plannedSec: 25 * 60, startedAt: null, endAt: null, remainingSec: 25 * 60 };

function load(): PersistedTimer {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...initial, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return initial;
}

interface FocusApi {
  state: PersistedTimer;
  remaining: number;
  setPreset: (minutes: number, kind: FocusKind) => void;
  setLabel: (label: string) => void;
  start: () => void;
  pause: () => void;
  resume: () => void;
  reset: () => void;
  finishEarly: () => void;
}

const Ctx = createContext<FocusApi | null>(null);

function chime() {
  try {
    const ctx = new AudioContext();
    [0, 0.22].forEach((t, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = i ? 880 : 660;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.55);
    });
  } catch {
    /* audio not available */
  }
}

/**
 * Timer state lives in localStorage with an absolute end timestamp, so the
 * countdown stays accurate across page changes, reloads and background tabs.
 */
export function FocusProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PersistedTimer>(load);
  const [now, setNow] = useState(Date.now());
  const tz = useTimezone();
  const qc = useQueryClient();
  const savingRef = useRef<string | null>(null);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state));
  }, [state]);

  // Sync across tabs
  useEffect(() => {
    const fn = (e: StorageEvent) => e.key === KEY && e.newValue && setState(JSON.parse(e.newValue));
    window.addEventListener('storage', fn);
    return () => window.removeEventListener('storage', fn);
  }, []);

  useEffect(() => {
    if (state.status !== 'running') return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [state.status]);

  const remaining =
    state.status === 'running' && state.endAt ? Math.max(0, Math.round((state.endAt - now) / 1000)) : state.remainingSec;

  const save = useCallback(
    async (s: PersistedTimer, actualSec: number, completed: boolean) => {
      if (!s.startedAt || actualSec < 30) return;
      if (savingRef.current === s.startedAt) return;
      savingRef.current = s.startedAt;
      try {
        await focusService.create({
          kind: s.kind,
          label: s.label.trim() || null,
          planned_seconds: s.plannedSec,
          actual_seconds: actualSec,
          started_at: s.startedAt,
          ended_at: new Date().toISOString(),
          session_date: todayInTz(tz),
          completed,
        });
        qc.invalidateQueries({ queryKey: ['focus'] });
      } catch (e) {
        toast.error(`Focus session not saved: ${errorMessage(e)}`);
      }
    },
    [qc, tz],
  );

  // Completion
  useEffect(() => {
    if (state.status === 'running' && remaining <= 0) {
      const done = state;
      setState((s) => ({ ...s, status: 'idle', endAt: null, startedAt: null, remainingSec: s.plannedSec }));
      void save(done, done.plannedSec, true);
      chime();
      const msg = done.kind === 'focus' ? 'Focus session complete — time for a break.' : 'Break over — ready to focus?';
      toast.success(msg);
      if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
        new Notification('Emerald Flow', { body: msg, icon: '/icons/icon-192.png' });
      }
    }
  }, [remaining, state, save]);

  const api = useMemo<FocusApi>(
    () => ({
      state,
      remaining,
      setPreset: (minutes, kind) =>
        setState((s) => (s.status === 'idle' ? { ...s, kind, plannedSec: Math.round(minutes * 60), remainingSec: Math.round(minutes * 60) } : s)),
      setLabel: (label) => setState((s) => ({ ...s, label })),
      start: () => {
        if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
        setState((s) => ({ ...s, status: 'running', startedAt: new Date().toISOString(), endAt: Date.now() + s.remainingSec * 1000 }));
        setNow(Date.now());
      },
      pause: () =>
        setState((s) =>
          s.status === 'running' && s.endAt ? { ...s, status: 'paused', remainingSec: Math.max(0, Math.round((s.endAt - Date.now()) / 1000)), endAt: null } : s,
        ),
      resume: () => {
        setState((s) => (s.status === 'paused' ? { ...s, status: 'running', endAt: Date.now() + s.remainingSec * 1000 } : s));
        setNow(Date.now());
      },
      reset: () => {
        setState((s) => {
          const elapsed = s.plannedSec - (s.status === 'running' && s.endAt ? Math.round((s.endAt - Date.now()) / 1000) : s.remainingSec);
          if (s.status !== 'idle') void save(s, Math.max(0, elapsed), false);
          return { ...s, status: 'idle', startedAt: null, endAt: null, remainingSec: s.plannedSec };
        });
      },
      finishEarly: () => {
        setState((s) => {
          const elapsed = s.plannedSec - (s.status === 'running' && s.endAt ? Math.round((s.endAt - Date.now()) / 1000) : s.remainingSec);
          if (s.status !== 'idle') void save(s, Math.max(0, elapsed), true);
          return { ...s, status: 'idle', startedAt: null, endAt: null, remainingSec: s.plannedSec };
        });
      },
    }),
    [state, remaining, save],
  );

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useFocus() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useFocus must be used inside FocusProvider');
  return c;
}

export function fmtClock(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
