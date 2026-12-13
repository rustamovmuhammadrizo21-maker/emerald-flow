import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Logo } from '@/components/shared';
import { useAuth } from './AuthProvider';
import { errorMessage } from '@/lib/utils';

export default function ResetPasswordPage() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (pw.length < 8) return setError('Use at least 8 characters');
    if (pw !== pw2) return setError('Passwords do not match');
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pw });
      if (error) throw error;
      // Leave recovery mode cleanly
      await supabase.auth.refreshSession();
      navigate('/', { replace: true });
      window.location.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-dvh place-items-center p-5">
      <div className="card w-full max-w-[420px] p-6 sm:p-8">
        <Logo />
        <h1 className="mt-6 font-display text-2xl font-semibold">Choose a new password</h1>
        {!loading && !session ? (
          <p className="mt-3 text-sm text-muted">
            This reset link is invalid or has expired. <Link to="/forgot-password" className="text-emerald hover:underline">Request a new one</Link>.
          </p>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-4">
            <Field label="New password">{(id) => <Input id={id} type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />}</Field>
            <Field label="Confirm password">{(id) => <Input id={id} type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />}</Field>
            {error && <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
            <Button type="submit" size="lg" className="w-full" loading={busy}>Update password</Button>
          </form>
        )}
      </div>
    </div>
  );
}
