import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { Toaster } from 'sonner';
import { MotionConfig } from 'framer-motion';
import { TooltipProvider } from '@radix-ui/react-tooltip';
import { persister, queryClient } from '@/lib/queryClient';
import { supabaseConfigured } from '@/lib/supabase';
import { AuthProvider, useAuth } from '@/features/auth/AuthProvider';
import { FocusProvider } from '@/features/focus/FocusProvider';
import { AppLayout } from '@/components/layout/AppLayout';
import { ErrorBoundary, Logo, PageLoader } from '@/components/shared';
import { useSettings } from '@/hooks/queries';
import { setDisplayDateFormat } from '@/lib/utils';

const AuthPage = lazy(() => import('@/features/auth/AuthPage'));
const ResetPasswordPage = lazy(() => import('@/features/auth/ResetPasswordPage'));
const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage'));
const HabitsPage = lazy(() => import('@/features/habits/HabitsPage'));
const TasksPage = lazy(() => import('@/features/tasks/TasksPage'));
const CalendarPage = lazy(() => import('@/features/calendar/CalendarPage'));
const AnalyticsPage = lazy(() => import('@/features/analytics/AnalyticsPage'));
const GoalsPage = lazy(() => import('@/features/goals/GoalsPage'));
const FocusPage = lazy(() => import('@/features/focus/FocusPage'));
const JournalPage = lazy(() => import('@/features/journal/JournalPage'));
const AssistantPage = lazy(() => import('@/features/ai/AssistantPage'));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'));

function Protected({ children }: { children: ReactNode }) {
  const { session, loading, recovering } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader />;
  if (recovering) return <Navigate to="/reset-password" replace />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) return <PageLoader />;
  if (session) return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** Applies theme + reduced-motion preferences from user settings. */
function Appearance({ children }: { children: ReactNode }) {
  const { data } = useSettings();
  const theme = data?.theme ?? (localStorage.getItem('ef-theme') as 'light' | 'dark' | 'system' | null) ?? 'light';
  useEffect(() => {
    localStorage.setItem('ef-theme', theme);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0C1410' : '#F4FAF7');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', !!data?.reduce_motion);
  }, [data?.reduce_motion]);
  setDisplayDateFormat(data?.date_format ?? 'MMM d, yyyy');
  return <MotionConfig reducedMotion={data?.reduce_motion ? 'always' : 'user'}>{children}</MotionConfig>;
}

function MissingConfig() {
  return (
    <div className="grid min-h-dvh place-items-center p-6">
      <div className="card max-w-md p-6">
        <Logo />
        <h1 className="mt-5 text-lg font-semibold">Supabase is not configured</h1>
        <p className="mt-2 text-sm text-muted">
          Copy <code>.env.example</code> to <code>.env</code> and set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>, then restart the dev server.
        </p>
      </div>
    </div>
  );
}

export default function App() {
  if (!supabaseConfigured) return <MissingConfig />;
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{ persister, maxAge: 1000 * 60 * 60 * 24 * 7, buster: 'v1' }}
    >
      <BrowserRouter>
        <AuthProvider>
          <Appearance>
            <TooltipProvider delayDuration={300}>
              <ErrorBoundary>
                <Suspense fallback={<PageLoader />}>
                  <Routes>
                    <Route path="/login" element={<PublicOnly><AuthPage mode="login" /></PublicOnly>} />
                    <Route path="/signup" element={<PublicOnly><AuthPage mode="signup" /></PublicOnly>} />
                    <Route path="/forgot-password" element={<PublicOnly><AuthPage mode="forgot" /></PublicOnly>} />
                    <Route path="/reset-password" element={<ResetPasswordPage />} />
                    <Route
                      element={
                        <Protected>
                          <FocusProvider>
                            <AppLayout />
                          </FocusProvider>
                        </Protected>
                      }
                    >
                      <Route index element={<DashboardPage />} />
                      <Route path="habits" element={<HabitsPage />} />
                      <Route path="tasks" element={<TasksPage />} />
                      <Route path="calendar" element={<CalendarPage />} />
                      <Route path="analytics" element={<AnalyticsPage />} />
                      <Route path="goals" element={<GoalsPage />} />
                      <Route path="focus" element={<FocusPage />} />
                      <Route path="journal" element={<JournalPage />} />
                      {/* One optional-param route: creating a conversation must not remount the page (that aborted the stream). */}
                      <Route path="assistant/:conversationId?" element={<AssistantPage />} />
                      <Route path="settings" element={<SettingsPage />} />
                    </Route>
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Suspense>
              </ErrorBoundary>
              <Toaster
                position="top-center"
                toastOptions={{
                  classNames: {
                    toast: '!rounded-xl !border-line !bg-card !text-ink !shadow-lift',
                    description: '!text-muted',
                  },
                }}
              />
            </TooltipProvider>
          </Appearance>
        </AuthProvider>
      </BrowserRouter>
    </PersistQueryClientProvider>
  );
}
