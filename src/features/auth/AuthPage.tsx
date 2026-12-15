import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CheckCircle2, Flame, LineChart, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Logo } from '@/components/shared';
import { OwnerLink } from '@/components/shared/OwnerLink';
import { ParticleBackground } from '@/components/layout/ParticleBackground';
import { errorMessage } from '@/lib/utils';

type Mode = 'login' | 'signup' | 'forgot';

const email = z.string().trim().email('Enter a valid email');
const schemas = {
  login: z.object({ email, password: z.string().min(1, 'Enter your password') }),
  signup: z.object({
    display_name: z.string().trim().min(1, 'Tell us your name').max(80),
    email,
    password: z.string().min(8, 'Use at least 8 characters'),
  }),
  forgot: z.object({ email }),
};

type FormValues = { email: string; password?: string; display_name?: string };

export default function AuthPage({ mode }: { mode: Mode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const form = useForm<FormValues>({ resolver: zodResolver(schemas[mode] as never), defaultValues: { email: '', password: '', display_name: '' } });
  const { register, handleSubmit, formState } = form;
  const errs = formState.errors;

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    setNotice(null);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email: v.email, password: v.password! });
        if (error) throw error;
        navigate((location.state as { from?: string } | null)?.from ?? '/', { replace: true });
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: v.email,
          password: v.password!,
          options: {
            emailRedirectTo: `${window.location.origin}/`,
            data: { display_name: v.display_name, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
          },
        });
        if (error) throw error;
        if (data.session) navigate('/', { replace: true });
        else setNotice('Check your inbox to confirm your email, then log in.');
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(v.email, { redirectTo: `${window.location.origin}/reset-password` });
        if (error) throw error;
        setNotice('If an account exists for that email, a reset link is on its way.');
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  const title = mode === 'login' ? 'Welcome back' : mode === 'signup' ? 'Create your account' : 'Reset your password';
  const subtitle =
    mode === 'login'
      ? 'Log in to continue your flow.'
      : mode === 'signup'
        ? 'Build habits, plan your days and grow — calmly.'
        : "We'll email you a secure link to choose a new password.";

  return (
    <div className="relative grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <ParticleBackground enabled dark={document.documentElement.classList.contains('dark')} />
      <section className="relative hidden flex-col justify-between p-12 lg:flex">
        <Logo />
        <div className="max-w-md">
          <emerald-logo size={132} aria-hidden className="-ml-3 mb-6 block" />
          <p className="eyebrow mb-4">Personal productivity, refined</p>
          <h2 className="font-display text-[40px] font-semibold leading-[1.1]">
            Less clutter.
            <br />
            More clarity.
            <br />
            <span className="text-emerald">Better consistency.</span>
          </h2>
          <ul className="mt-8 space-y-3 text-[15px] text-muted">
            {[
              [Flame, 'Accurate streaks that respect your schedule'],
              [CheckCircle2, 'Tasks, goals and focus sessions in one place'],
              [LineChart, 'Analytics built only from your real data'],
              [Sparkles, 'An AI assistant that asks before it changes anything'],
            ].map(([Icon, text], i) => {
              const I = Icon as typeof Flame;
              return (
                <li key={i} className="flex items-center gap-3">
                  <span className="grid size-8 place-items-center rounded-lg bg-card text-emerald shadow-card ring-1 ring-line">
                    <I className="size-4" />
                  </span>
                  {text as string}
                </li>
              );
            })}
          </ul>
        </div>
        <p className="text-xs text-muted">© {new Date().getFullYear()} Emerald Flow</p>
      </section>

      <section className="flex items-center justify-center p-5 sm:p-10">
        <div className="card w-full max-w-[420px] p-6 sm:p-8">
          <div className="mb-6 lg:hidden">
            <Logo />
          </div>
          <h1 className="font-display text-2xl font-semibold">{title}</h1>
          <p className="mt-1 text-sm text-muted">{subtitle}</p>

          <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
            {mode === 'signup' && (
              <Field label="Name" error={errs.display_name?.message}>
                {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errs.display_name} autoComplete="name" {...register('display_name')} />}
              </Field>
            )}
            <Field label="Email" error={errs.email?.message}>
              {(id, d) => <Input id={id} type="email" aria-describedby={d} aria-invalid={!!errs.email} autoComplete="email" {...register('email')} />}
            </Field>
            {mode !== 'forgot' && (
              <Field label="Password" error={errs.password?.message} hint={mode === 'signup' ? 'At least 8 characters' : undefined}>
                {(id, d) => (
                  <Input
                    id={id}
                    type="password"
                    aria-describedby={d}
                    aria-invalid={!!errs.password}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    {...register('password')}
                  />
                )}
              </Field>
            )}
            {mode === 'login' && (
              <div className="-mt-1 text-right">
                <Link to="/forgot-password" className="text-[13px] text-emerald hover:underline">
                  Forgot password?
                </Link>
              </div>
            )}
            {error && <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
            {notice && <p role="status" className="rounded-lg bg-mint-light px-3 py-2 text-sm text-emerald-dark dark:text-emerald">{notice}</p>}
            <Button type="submit" className="w-full" size="lg" loading={formState.isSubmitting}>
              {mode === 'login' ? 'Log in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted">
            {mode === 'login' ? (
              <>
                New here? <Link to="/signup" className="font-medium text-emerald hover:underline">Create an account</Link>
              </>
            ) : (
              <>
                Already have an account? <Link to="/login" className="font-medium text-emerald hover:underline">Log in</Link>
              </>
            )}
          </p>
          <div className="mt-5 flex justify-center">
            <OwnerLink />
          </div>
        </div>
      </section>
    </div>
  );
}
