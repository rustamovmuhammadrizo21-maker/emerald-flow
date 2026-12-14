import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronsLeft, ChevronsRight, LogOut, Menu as MenuIcon, Timer, X } from 'lucide-react';
import { Logo, ErrorBoundary, PageLoader } from '@/components/shared';
import { NAV } from '@/routes/nav';
import { OwnerLink } from '@/components/shared/OwnerLink';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/AuthProvider';
import { useProfile, useSettings } from '@/hooks/queries';
import { useFocus, fmtClock } from '@/features/focus/FocusProvider';
import { ParticleBackground } from './ParticleBackground';
import { StatusBanners } from './StatusBanners';
import { FloatingAssistant } from '@/features/ai/FloatingAssistant';
import { useReminders } from '@/hooks/useReminders';

function Avatar({ name, url, size = 32 }: { name: string; url?: string | null; size?: number }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return url ? (
    <img src={url} alt="" className="shrink-0 rounded-full object-cover ring-1 ring-line" style={{ width: size, height: size }} />
  ) : (
    <span className="grid shrink-0 place-items-center rounded-full bg-mint text-xs font-semibold text-emerald-dark dark:text-emerald" style={{ width: size, height: size }} aria-hidden>
      {initials || 'U'}
    </span>
  );
}

function FocusPill({ collapsed }: { collapsed?: boolean }) {
  const { state, remaining } = useFocus();
  if (state.status === 'idle') return null;
  return (
    <NavLink
      to="/focus"
      className={cn(
        'mx-3 mb-2 flex items-center gap-2 rounded-lg bg-mint-light px-3 py-2 text-[13px] font-medium text-emerald-dark dark:text-emerald',
        collapsed && 'mx-2 justify-center px-0',
      )}
      title="Focus timer"
    >
      <Timer className={cn('size-4', state.status === 'running' && 'animate-pulse')} />
      {!collapsed && (
        <>
          <span className="tabular-nums">{fmtClock(remaining)}</span>
          <span className="ml-auto text-[11px] font-normal text-muted">{state.status === 'paused' ? 'Paused' : state.kind === 'focus' ? 'Focus' : 'Break'}</span>
        </>
      )}
    </NavLink>
  );
}

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { user, signOut } = useAuth();
  const { data: profile } = useProfile();
  const name = profile?.display_name || user?.email?.split('@')[0] || 'You';
  return (
    <aside
      className={cn(
        'sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-card/80 backdrop-blur-sm transition-[width] duration-200 lg:flex',
        collapsed ? 'w-[72px]' : 'w-[232px]',
      )}
    >
      <div className={cn('flex h-16 items-center', collapsed ? 'justify-center' : 'px-5')}>
        <NavLink to="/" aria-label="Emerald Flow home">
          <Logo withText={!collapsed} />
        </NavLink>
      </div>
      <nav aria-label="Main" className="scrollbar-thin flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            title={collapsed ? item.label : undefined}
            className={({ isActive }) =>
              cn(
                'group relative flex h-10 items-center gap-3 rounded-lg px-3 text-[13.5px] font-medium text-muted transition-colors hover:bg-mint-light hover:text-ink',
                collapsed && 'justify-center px-0',
                isActive && 'bg-mint-light text-emerald-dark dark:text-emerald',
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive && <motion.span layoutId="nav-indicator" className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-emerald" />}
                <item.icon className="size-[18px] shrink-0" aria-hidden />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <FocusPill collapsed={collapsed} />
      <div className="border-t border-line p-3">
        <OwnerLink collapsed={collapsed} className="mb-2 flex w-full py-2" />
        <div className={cn('flex items-center gap-2.5 rounded-lg p-1.5', collapsed && 'flex-col')}>
          <NavLink to="/settings" className="flex min-w-0 flex-1 items-center gap-2.5" title="Profile settings">
            <Avatar name={name} url={profile?.avatar_url} />
            {!collapsed && (
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold">{name}</span>
                <span className="block truncate text-[11px] text-muted">{user?.email}</span>
              </span>
            )}
          </NavLink>
          <button onClick={() => void signOut()} className="rounded-md p-1.5 text-muted hover:bg-mint-light hover:text-ink" aria-label="Log out" title="Log out">
            <LogOut className="size-4" />
          </button>
        </div>
        <button
          onClick={onToggle}
          className="mt-1 flex w-full items-center justify-center gap-2 rounded-lg py-1.5 text-[12px] text-muted hover:bg-mint-light hover:text-ink"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronsRight className="size-4" /> : (<><ChevronsLeft className="size-4" /> Collapse</>)}
        </button>
      </div>
    </aside>
  );
}

function MobileChrome() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const { signOut } = useAuth();
  const { state, remaining } = useFocus();
  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <>
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-card/85 px-4 backdrop-blur-md lg:hidden">
        <NavLink to="/" aria-label="Emerald Flow home">
          <Logo />
        </NavLink>
        <div className="flex items-center gap-1">
          {state.status !== 'idle' && (
            <NavLink to="/focus" className="rounded-md bg-mint-light px-2 py-1 text-xs font-semibold tabular-nums text-emerald-dark dark:text-emerald">
              {fmtClock(remaining)}
            </NavLink>
          )}
          <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-ink hover:bg-mint-light" aria-label="Open menu" aria-expanded={open}>
            <MenuIcon className="size-5" />
          </button>
        </div>
      </header>

      <AnimatePresence>
        {open && (
          <motion.div className="fixed inset-0 z-50 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <button className="absolute inset-0 bg-ink/25" onClick={() => setOpen(false)} aria-label="Close menu" />
            <motion.nav
              aria-label="All sections"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 320 }}
              className="absolute inset-x-0 bottom-0 rounded-t-2xl border-t border-line bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
            >
              <div className="mb-3 flex items-center justify-between">
                <p className="eyebrow">All sections</p>
                <button onClick={() => setOpen(false)} className="rounded-md p-1.5 text-muted hover:bg-mint-light" aria-label="Close menu">
                  <X className="size-4" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {NAV.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    className={({ isActive }) =>
                      cn(
                        'flex flex-col items-center gap-1.5 rounded-xl border border-line px-2 py-3 text-[12px] font-medium text-muted',
                        isActive && 'border-emerald/30 bg-mint-light text-emerald-dark dark:text-emerald',
                      )
                    }
                  >
                    <item.icon className="size-5" />
                    {item.label}
                  </NavLink>
                ))}
              </div>
              <OwnerLink className="mt-3 flex w-full justify-center py-2.5 text-sm" />
              <button onClick={() => void signOut()} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm text-muted hover:bg-mint-light">
                <LogOut className="size-4" /> Log out
              </button>
            </motion.nav>
          </motion.div>
        )}
      </AnimatePresence>

      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        {NAV.filter((n) => n.mobilePrimary).map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              cn('flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted', isActive && 'text-emerald')
            }
          >
            <item.icon className="size-5" aria-hidden />
            {item.label}
          </NavLink>
        ))}
        <button onClick={() => setOpen(true)} className="flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted">
          <MenuIcon className="size-5" aria-hidden />
          More
        </button>
      </nav>
    </>
  );
}

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('ef-sidebar') === '1');
  const { data: settings } = useSettings();
  const location = useLocation();
  const dark = document.documentElement.classList.contains('dark');
  useReminders();

  useEffect(() => {
    localStorage.setItem('ef-sidebar', collapsed ? '1' : '0');
  }, [collapsed]);

  return (
    <div className="flex min-h-dvh">
      <ParticleBackground enabled={(settings?.show_particles ?? true) && !settings?.reduce_motion} dark={dark} />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileChrome />
        <StatusBanners />
        <main id="main" className="mx-auto w-full max-w-[1240px] flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-12 lg:pt-10">
          <ErrorBoundary key={location.pathname}>
            <Suspense fallback={<PageLoader />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      {!location.pathname.startsWith('/assistant') && <FloatingAssistant />}
    </div>
  );
}
