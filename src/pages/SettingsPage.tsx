import { LogOut, Save, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { useToast } from '../hooks/useToast';
import type { DocumentRecord, ThemePreference } from '../types';
import { formatBytes, formatDateShort } from '../utils/exportUtils';

interface SettingsPageProps {
  documents: DocumentRecord[];
}

export function SettingsPage({ documents }: SettingsPageProps) {
  const { profile, firebaseUser, updateProfileState, logout } = useAuth();
  const { preference, setThemePreference } = useTheme();
  const { notify } = useToast();

  const [name, setName] = useState(profile?.name || firebaseUser?.displayName || '');
  const [chunkSizeTokens, setChunkSizeTokens] = useState(profile?.chunkSizeTokens || 800);
  const [chunkOverlapTokens, setChunkOverlapTokens] = useState(profile?.chunkOverlapTokens ?? 150);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      setName(profile.name);
      setChunkSizeTokens(profile.chunkSizeTokens);
      setChunkOverlapTokens(profile.chunkOverlapTokens);
    }
  }, [profile]);

  const totalStorageBytes = documents.reduce((sum, d) => sum + (d.fileSize || 0), 0);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const safeChunkSize = Number.isFinite(chunkSizeTokens)
      ? Math.min(2000, Math.max(200, Math.round(chunkSizeTokens)))
      : 800;
    const safeOverlap = Number.isFinite(chunkOverlapTokens)
      ? Math.min(500, Math.floor(safeChunkSize * 0.5), Math.max(0, Math.round(chunkOverlapTokens)))
      : 150;
    setChunkSizeTokens(safeChunkSize);
    setChunkOverlapTokens(safeOverlap);
    setSaving(true);
    try {
      await updateProfileState({
        name: name.trim() || 'Researcher',
        themePreference: preference,
        chunkSizeTokens: safeChunkSize,
        chunkOverlapTokens: safeOverlap,
      });
      notify('success', 'Settings saved');
    } catch (err) {
      notify('error', 'Failed to save settings', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Settings
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Manage your profile, workspace appearance, and document indexing preferences.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Profile */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            User Profile & Account
          </h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="settings-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Display Name
              </label>
              <input
                id="settings-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="settings-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Email Address
              </label>
              <input
                id="settings-email"
                type="email"
                disabled
                value={profile?.email || firebaseUser?.email || ''}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/60 px-3.5 py-2 text-sm text-slate-500 cursor-not-allowed"
              />
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
              <ShieldCheck className="w-3.5 h-3.5" />
              Verified Account
            </span>
            <span>·</span>
            <span>User ID: <code className="font-mono">{firebaseUser?.uid.slice(0, 12)}...</code></span>
            {profile?.createdAt && (
              <>
                <span>·</span>
                <span>Joined {formatDateShort(profile.createdAt)}</span>
              </>
            )}
          </div>
        </section>

        {/* Theme */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Appearance
          </h2>
          <div className="grid grid-cols-3 gap-3 max-w-md">
            {(['light', 'dark', 'system'] as ThemePreference[]).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setThemePreference(opt)}
                className={`py-2.5 px-4 rounded-lg border text-sm font-medium capitalize transition-colors ${
                  preference === opt
                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </section>

        {/* AI & Chunking */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              AI & Document Indexing Preferences
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Applied to future document uploads and RAG context retrieval.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="chunk-size" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Chunk Size (tokens: 200–2000)
              </label>
              <input
                id="chunk-size"
                type="number"
                min={200}
                max={2000}
                step={50}
                value={chunkSizeTokens}
                onChange={(e) => setChunkSizeTokens(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="chunk-overlap" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Chunk Overlap (tokens: 0–500)
              </label>
              <input
                id="chunk-overlap"
                type="number"
                min={0}
                max={500}
                step={25}
                value={chunkOverlapTokens}
                onChange={(e) => setChunkOverlapTokens(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </section>
      </form>

      {/* Data Management & Session */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Workspace Storage & Session
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {documents.length} documents stored · {formatBytes(totalStorageBytes)} total uploaded
          </p>
        </div>
        <button
          type="button"
          onClick={logout}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </section>
    </div>
  );
}
