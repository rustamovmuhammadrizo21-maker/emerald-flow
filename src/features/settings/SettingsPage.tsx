import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bell, Bot, Camera, CheckCircle2, Database, Download, KeyRound, Loader2, Palette, Plus, SlidersHorizontal, Tags, Trash2, User, XCircle } from 'lucide-react';
import { PageHeader, ConfirmDialog } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/form';
import { Badge, Card, Segmented, Switch } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/dialog';
import { useAppMutation, useCategories, useProfile, useSettings, qk } from '@/hooks/queries';
import { categoryService, exportAllData, settingsService, uploadAvatar } from '@/services/settings.service';
import { aiService } from '@/services/ai.service';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/features/auth/AuthProvider';
import { cn, downloadJson, errorMessage, formatIso } from '@/lib/utils';
import type { ThemePref, UserSettings } from '@/types';

function Section({ id, icon, title, description, children }: { id: string; icon: ReactNode; title: string; description?: string; children: ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-24 p-5 sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-mint-light text-emerald [&_svg]:size-[18px]">{icon}</span>
        <div>
          <h2 className="font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
        </div>
      </div>
      {children}
    </Card>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div>
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="text-[12px] text-muted">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

const SECTIONS = [
  ['profile', 'Profile', User],
  ['appearance', 'Appearance', Palette],
  ['preferences', 'Preferences', SlidersHorizontal],
  ['notifications', 'Notifications', Bell],
  ['categories', 'Categories', Tags],
  ['ai', 'AI configuration', Bot],
  ['data', 'Data', Database],
] as const;

const NON_CHAT_MODEL = /(tts|embed|embedding|image|imagen|veo|audio|speech|whisper|transcri|dall-e|moderation|realtime|live|aqa|lyria)/i;

function AISection() {
  const qc = useQueryClient();
  const statusQ = useQuery({ queryKey: qk.aiSettings, queryFn: aiService.status, retry: 1 });
  const s = statusQ.data?.settings;
  const presets = statusQ.data?.presets ?? {};
  const [provider, setProvider] = useState('openai');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState<null | 'save' | 'test' | 'models' | 'toggle'>(null);

  useEffect(() => {
    if (!s) return;
    setProvider(s.provider);
    setBaseUrl(s.base_url ?? '');
    setModel(s.model ?? '');
  }, [s]);

  const preset = presets[provider];
  const run = async (kind: typeof busy, fn: () => Promise<void>) => {
    setBusy(kind);
    try {
      await fn();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const save = (extra: { enabled?: boolean; clear_key?: boolean } = {}) =>
    run(extra.enabled !== undefined ? 'toggle' : 'save', async () => {
      const r = await aiService.saveConfig({ provider, base_url: baseUrl.trim() || null, model: model.trim() || null, api_key: apiKey.trim() || undefined, ...extra });
      setApiKey('');
      qc.setQueryData(qk.aiSettings, { ...statusQ.data!, settings: r.settings });
      toast.success(extra.clear_key ? 'API key removed' : extra.enabled !== undefined ? (extra.enabled ? 'Assistant enabled' : 'Assistant disabled') : 'AI configuration saved');
    });

  if (statusQ.isLoading) return <div className="flex items-center gap-2 text-sm text-muted"><Loader2 className="size-4 animate-spin" /> Loading configuration…</div>;
  if (statusQ.error)
    return (
      <div className="rounded-lg bg-warn/10 p-3 text-[13px] text-warn">
        Couldn't reach the AI configuration service: {errorMessage(statusQ.error)}. Make sure the <code>ai-config</code> Edge Function is deployed.
      </div>
    );

  const connected = s?.last_test_ok === true;
  const server = statusQ.data?.server ?? null;
  const usingOwnKey = !!s?.api_key_hint;
  return (
    <div className="space-y-4">
      {server && (
        <div className="flex items-start gap-3 rounded-xl border border-emerald/25 bg-mint-light p-4">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald" />
          <div className="text-sm">
            <p className="font-semibold text-emerald-dark dark:text-emerald">AI is ready — no setup needed</p>
            <p className="mt-0.5 text-[13px] text-muted">
              The assistant is powered for everyone by {server.label} · <span className="font-medium text-ink">{server.model}</span>, configured securely on the server.
              {usingOwnKey && ' You are currently using your own key instead — remove it below to use the shared one.'}
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-bg p-3">
        <div className="flex items-center gap-2 text-sm">
          {s?.last_test_ok == null ? (
            <Badge>Not tested</Badge>
          ) : connected ? (
            <Badge tone="emerald"><CheckCircle2 className="size-3" /> Connected</Badge>
          ) : (
            <Badge tone="danger"><XCircle className="size-3" /> Connection failed</Badge>
          )}
          <span className="text-[12px] text-muted">
            {usingOwnKey ? `Your key ${s?.api_key_hint}` : server ? 'Shared server key' : 'No key configured'}
            {s?.last_tested_at && ` · tested ${formatIso(s.last_tested_at.slice(0, 10), 'MMM d')}`}
          </span>
          <Button
            size="sm"
            variant="ghost"
            loading={busy === 'test'}
            onClick={() =>
              run('test', async () => {
                const r = await aiService.testConnection();
                qc.setQueryData(qk.aiSettings, { ...statusQ.data!, settings: r.settings });
                (r.ok ? toast.success : toast.error)(r.message);
              })
            }
          >
            Test
          </Button>
        </div>
        <div className="flex items-center gap-2 text-sm">
          Assistant enabled
          <Switch label="Enable assistant" checked={!!s?.enabled} disabled={busy === 'toggle'} onCheckedChange={(v) => save({ enabled: v })} />
        </div>
      </div>
      {s?.last_test_message && <p className={cn('text-[12px]', connected ? 'text-emerald' : 'text-danger')}>{s.last_test_message}</p>}

      <details className="group rounded-xl border border-line" open={!server || usingOwnKey}>
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium marker:hidden">
          {server ? 'Use your own API key instead (optional)' : 'Connect an AI provider'}
          <span className="ml-1 text-muted group-open:hidden">›</span>
        </summary>
        <div className="space-y-4 border-t border-line p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Provider">
          {(id) => (
            <Select
              id={id}
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value);
                setModels([]);
                setBaseUrl('');
                setModel(presets[e.target.value]?.defaultModel ?? '');
              }}
            >
              {Object.entries(presets).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
            </Select>
          )}
        </Field>
        <Field label="API endpoint" hint={provider === 'custom' ? 'Required — any OpenAI-compatible https endpoint' : `Default: ${preset?.baseUrl}`}>
          {(id, d) => <Input id={id} aria-describedby={d} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={preset?.baseUrl || 'https://…/v1'} />}
        </Field>
        <Field label="API key" hint={s?.api_key_hint ? `Saved (${s.api_key_hint}). Leave blank to keep it.` : 'Encrypted on the server. Never shown again.'}>
          {(id, d) => (
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input id={id} aria-describedby={d} type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={s?.api_key_hint ? '••••••••' : 'sk-…'} className="pl-9" />
            </div>
          )}
        </Field>
        <Field label="Model" error={NON_CHAT_MODEL.test(model) ? 'This looks like an audio/image/embedding model — pick a text chat model' : undefined}>
          {(id) => (
            <div className="flex gap-2">
              <Input id={id} list="ef-models" value={model} onChange={(e) => setModel(e.target.value)} placeholder={preset?.defaultModel || 'model-name'} />
              <datalist id="ef-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
              <Button
                type="button"
                variant="secondary"
                loading={busy === 'models'}
                onClick={() =>
                  run('models', async () => {
                    const r = await aiService.listModels({ provider, base_url: baseUrl.trim() || null, api_key: apiKey.trim() || undefined });
                    const chat = r.models.filter((m) => !NON_CHAT_MODEL.test(m));
                    setModels(chat);
                    toast.success(`${chat.length} chat models found`);
                  })
                }
              >
                Load
              </Button>
            </div>
          )}
        </Field>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => save()} loading={busy === 'save'}>Save configuration</Button>
        {s?.api_key_hint && <Button variant="danger-ghost" onClick={() => save({ clear_key: true })}>Remove key</Button>}
      </div>
        </div>
      </details>
      <p className="text-[12px] leading-relaxed text-muted">
        Your key is sent once over HTTPS to a Supabase Edge Function, encrypted with AES-256-GCM and stored server-side. It is never returned to the browser, stored in local storage, or written to logs. Save before testing.
      </p>
    </div>
  );
}

export default function SettingsPage() {
  const location = useLocation();
  const { user, signOut } = useAuth();
  const { data: profile } = useProfile();
  const { data: settings } = useSettings();
  const { data: categories } = useCategories();
  const [name, setName] = useState('');
  const [newCat, setNewCat] = useState({ name: '', color: '#07875B' });
  const [delCat, setDelCat] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [pw, setPw] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [perm, setPerm] = useState(() => ('Notification' in window ? Notification.permission : 'unsupported'));

  useEffect(() => setName(profile?.display_name ?? ''), [profile?.display_name]);
  useEffect(() => {
    if (location.hash) setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }), 150);
  }, [location.hash]);

  const zones = useMemo(() => {
    try {
      return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone');
    } catch {
      return ['UTC', 'Asia/Tashkent', 'Europe/London', 'America/New_York'];
    }
  }, []);

  const saveProfile = useAppMutation((p: { display_name?: string; avatar_url?: string }) => settingsService.updateProfile(p), { invalidate: ['profile'], success: 'Profile updated' });
  const saveSettings = useAppMutation((p: Partial<UserSettings>) => settingsService.updateSettings(p), { invalidate: ['settings', 'habit-logs'], success: 'Preferences saved' });
  const addCat = useAppMutation(() => categoryService.create(newCat), { invalidate: ['categories'], success: 'Category added', onSuccess: () => setNewCat({ name: '', color: '#07875B' }) });
  const removeCat = useAppMutation((id: string) => categoryService.remove(id), { invalidate: ['categories', 'habits', 'tasks'], success: 'Category deleted' });
  const set = (p: Partial<UserSettings>) => saveSettings.mutate(p);

  return (
    <>
      <PageHeader eyebrow="Settings" title="Settings" subtitle="Personalize Emerald Flow." />
      <div className="grid gap-6 lg:grid-cols-[200px_1fr]">
        <nav aria-label="Settings sections" className="hidden lg:block">
          <ul className="sticky top-8 space-y-0.5">
            {SECTIONS.map(([id, label, Icon]) => (
              <li key={id}>
                <a href={`#${id}`} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] text-muted hover:bg-mint-light hover:text-ink">
                  <Icon className="size-4" /> {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 space-y-5">
          <Section id="profile" icon={<User />} title="Profile">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
              <div className="flex flex-col items-center gap-2">
                <button onClick={() => fileRef.current?.click()} className="group relative size-20 overflow-hidden rounded-full bg-mint ring-1 ring-line" aria-label="Change avatar">
                  {profile?.avatar_url ? <img src={profile.avatar_url} alt="" className="size-full object-cover" /> : <span className="grid size-full place-items-center text-xl font-semibold text-emerald-dark">{(name || user?.email || 'U')[0].toUpperCase()}</span>}
                  <span className="absolute inset-0 grid place-items-center bg-ink/40 text-white opacity-0 transition-opacity group-hover:opacity-100"><Camera className="size-5" /></span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  hidden
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    try {
                      const url = await uploadAvatar(f);
                      saveProfile.mutate({ avatar_url: url });
                    } catch (err) {
                      toast.error(errorMessage(err));
                    }
                  }}
                />
                {profile?.avatar_url && <button className="text-[12px] text-muted hover:text-danger" onClick={() => saveProfile.mutate({ avatar_url: null as unknown as string })}>Remove</button>}
              </div>
              <form className="grid flex-1 gap-4" onSubmit={(e) => { e.preventDefault(); saveProfile.mutate({ display_name: name.trim() }); }}>
                <Field label="Display name">{(id) => <Input id={id} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}</Field>
                <Field label="Email" hint="Your sign-in email">{(id, d) => <Input id={id} aria-describedby={d} value={user?.email ?? ''} disabled />}</Field>
                <div><Button type="submit" loading={saveProfile.isPending} disabled={!name.trim() || name === profile?.display_name}>Save profile</Button></div>
              </form>
            </div>
          </Section>

          <Section id="appearance" icon={<Palette />} title="Appearance" description="Light is the primary Emerald Flow experience.">
            <Row label="Theme">
              <Segmented label="Theme" value={(settings?.theme ?? 'light') as ThemePref} onChange={(v) => set({ theme: v })} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} />
            </Row>
            <Row label="Background particles" hint="Subtle animated emerald network">
              <Switch label="Background particles" checked={settings?.show_particles ?? true} onCheckedChange={(v) => set({ show_particles: v })} />
            </Row>
            <Row label="Reduce motion" hint="Minimize animations across the app">
              <Switch label="Reduce motion" checked={settings?.reduce_motion ?? false} onCheckedChange={(v) => set({ reduce_motion: v })} />
            </Row>
          </Section>

          <Section id="preferences" icon={<SlidersHorizontal />} title="Preferences" description="Your timezone decides when a day starts and ends for streaks.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Timezone">
                {(id) => (
                  <Select id={id} value={settings?.timezone ?? 'UTC'} onChange={(e) => set({ timezone: e.target.value })}>
                    {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
                  </Select>
                )}
              </Field>
              <Field label="Week starts on">
                {(id) => (
                  <Select id={id} value={settings?.week_start ?? 1} onChange={(e) => set({ week_start: Number(e.target.value) })}>
                    <option value={1}>Monday</option>
                    <option value={0}>Sunday</option>
                    <option value={6}>Saturday</option>
                  </Select>
                )}
              </Field>
              <Field label="Date format">
                {(id) => (
                  <Select id={id} value={settings?.date_format ?? 'MMM d, yyyy'} onChange={(e) => set({ date_format: e.target.value })}>
                    {['MMM d, yyyy', 'd MMM yyyy', 'dd.MM.yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd'].map((f) => (
                      <option key={f} value={f}>{formatIso('2026-12-13', f)}</option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Assistant language" hint="The AI assistant replies in this language">
                {(id, d) => (
                  <Select id={id} aria-describedby={d} value={settings?.language ?? 'en'} onChange={(e) => set({ language: e.target.value })}>
                    <option value="en">English</option>
                    <option value="uz">O‘zbekcha</option>
                    <option value="ru">Русский</option>
                    <option value="tr">Türkçe</option>
                    <option value="de">Deutsch</option>
                    <option value="fr">Français</option>
                    <option value="es">Español</option>
                  </Select>
                )}
              </Field>
            </div>
          </Section>

          <Section id="notifications" icon={<Bell />} title="Notifications" description="Reminders fire while Emerald Flow is open in a tab or as an installed app.">
            <Row label="Habit reminders" hint="At each habit's reminder time, if not done yet">
              <Switch label="Habit reminders" checked={settings?.habit_reminders ?? true} onCheckedChange={(v) => set({ habit_reminders: v })} />
            </Row>
            <Row label="Task reminders" hint="At a task's due time">
              <Switch label="Task reminders" checked={settings?.task_reminders ?? true} onCheckedChange={(v) => set({ task_reminders: v })} />
            </Row>
            <Row label="Browser notifications" hint={perm === 'granted' ? 'Allowed' : perm === 'denied' ? 'Blocked in browser settings' : perm === 'unsupported' ? 'Not supported in this browser' : 'Not yet allowed — in-app toasts are used'}>
              {perm === 'default' && (
                <Button size="sm" variant="secondary" onClick={async () => setPerm(await Notification.requestPermission())}>Allow</Button>
              )}
              {perm === 'granted' && <Badge tone="emerald">On</Badge>}
            </Row>
          </Section>

          <Section id="categories" icon={<Tags />} title="Categories" description="Used for habits, tasks and goals.">
            <div className="flex flex-wrap gap-2">
              {categories?.map((c) => (
                <span key={c.id} className="group inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-[13px]">
                  <span className="size-2 rounded-full" style={{ background: c.color }} />
                  {c.name}
                  <button onClick={() => setDelCat(c.id)} className="text-muted hover:text-danger" aria-label={`Delete category ${c.name}`}><XCircle className="size-3.5" /></button>
                </span>
              ))}
            </div>
            <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newCat.name.trim()) addCat.mutate(undefined); }}>
              <input type="color" value={newCat.color} onChange={(e) => setNewCat((c) => ({ ...c, color: e.target.value }))} className="h-10 w-12 cursor-pointer rounded-lg border border-line bg-card p-1" aria-label="Category color" />
              <Input value={newCat.name} onChange={(e) => setNewCat((c) => ({ ...c, name: e.target.value }))} placeholder="New category" maxLength={40} aria-label="New category name" className="max-w-xs" />
              <Button type="submit" variant="soft" loading={addCat.isPending} disabled={!newCat.name.trim()}><Plus /> Add</Button>
            </form>
          </Section>

          <Section id="ai" icon={<Bot />} title="AI configuration" description="The assistant works out of the box with the app's shared AI key. Optionally use your own provider: OpenAI, Anthropic, Gemini, OpenRouter, Groq, DeepSeek, Mistral or any OpenAI-compatible API.">
            <AISection />
          </Section>

          <Section id="data" icon={<Database />} title="Data & account">
            <Row label="Export data" hint="Download everything you've stored as JSON">
              <Button
                size="sm"
                variant="secondary"
                loading={exporting}
                onClick={async () => {
                  setExporting(true);
                  try {
                    downloadJson(`emerald-flow-export-${new Date().toISOString().slice(0, 10)}.json`, await exportAllData());
                  } catch (e) {
                    toast.error(errorMessage(e));
                  } finally {
                    setExporting(false);
                  }
                }}
              >
                <Download /> Export
              </Button>
            </Row>
            <form
              className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              onSubmit={async (e) => {
                e.preventDefault();
                if (pw.length < 8) return toast.error('Use at least 8 characters');
                const { error } = await supabase.auth.updateUser({ password: pw });
                if (error) toast.error(error.message);
                else {
                  toast.success('Password changed');
                  setPw('');
                }
              }}
            >
              <div>
                <p className="text-sm font-medium">Change password</p>
                <p className="text-[12px] text-muted">At least 8 characters</p>
              </div>
              <div className="flex gap-2">
                <Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password" aria-label="New password" className="sm:w-52" />
                <Button type="submit" size="md" variant="secondary" disabled={!pw}>Update</Button>
              </div>
            </form>
            <Row label="Log out" hint="Sign out on this device">
              <Button size="sm" variant="secondary" onClick={() => void signOut()}>Log out</Button>
            </Row>
            <div className="mt-3 rounded-xl border border-danger/25 bg-danger/5 p-4">
              <p className="text-sm font-semibold text-danger">Delete account</p>
              <p className="mt-1 text-[13px] text-muted">Permanently deletes your account and all habits, logs, tasks, goals, journal entries, focus sessions and AI conversations. This cannot be undone.</p>
              <Button size="sm" variant="danger" className="mt-3" onClick={() => setDeleteOpen(true)}><Trash2 /> Delete my account</Button>
            </div>
          </Section>
        </div>
      </div>

      <ConfirmDialog
        open={!!delCat}
        onOpenChange={(o) => !o && setDelCat(null)}
        title="Delete category?"
        description="Habits, tasks and goals in this category will become uncategorized."
        onConfirm={() => delCat && removeCat.mutateAsync(delCat)}
      />
      <Dialog
        open={deleteOpen}
        onOpenChange={(o) => { setDeleteOpen(o); setDeleteText(''); }}
        title="Delete your account?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={deleteText !== 'DELETE'}
              loading={deleting}
              onClick={async () => {
                setDeleting(true);
                try {
                  await aiService.deleteAccount();
                  toast.success('Your account was deleted');
                  await supabase.auth.signOut();
                } catch (e) {
                  toast.error(errorMessage(e));
                } finally {
                  setDeleting(false);
                }
              }}
            >
              Delete permanently
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">Type <strong className="text-ink">DELETE</strong> to confirm. All your data will be erased immediately.</p>
        <Input className="mt-3" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} aria-label="Type DELETE to confirm" />
      </Dialog>
    </>
  );
}
