import React, { useEffect, useState } from 'react';
import {
  Sun,
  Moon,
  Monitor,
  Download,
  Trash2,
  Save,
  User as UserIcon,
  Shield,
  Sliders,
  BarChart3,
  GraduationCap,
  Upload,
} from 'lucide-react';
import { apiFetch, setSessionToken } from '../lib/api.ts';
import { BOARDS, CLASSES, SUBJECTS } from '../data/educationData.ts';
import type { ModelDescriptor, SafeUser, UsageSummary, UserSettings } from '../types.ts';
import type { ExamBoard, PaperMedium, SchoolSettings } from '../types/paper.ts';

interface SettingsViewProps {
  user: SafeUser;
  settings: UserSettings;
  schoolSettings: SchoolSettings;
  models: ModelDescriptor[];
  onUserUpdated: (u: SafeUser) => void;
  onSettingsUpdated: (s: UserSettings) => void;
  onSchoolSettingsUpdated: (ss: SchoolSettings) => void;
  onClearedHistory: () => void;
  onAccountDeleted: () => void;
  onNotify: (msg: string, tone: 'success' | 'error' | 'info') => void;
}

const inputCls =
  'w-full min-h-[38px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] px-3 py-2 text-sm text-[#080925] placeholder:text-[#282828]/50 focus:border-[#080925] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#080925] dark:text-white dark:placeholder:text-white/45 dark:focus:border-white';

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  settings,
  schoolSettings,
  models,
  onUserUpdated,
  onSettingsUpdated,
  onSchoolSettingsUpdated,
  onClearedHistory,
  onAccountDeleted,
  onNotify,
}) => {
  const [name, setName] = useState(user.name);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [draft, setDraft] = useState<UserSettings>(settings);
  const [schoolDraft, setSchoolDraft] = useState<SchoolSettings>(schoolSettings);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    setSchoolDraft(schoolSettings);
  }, [schoolSettings]);

  const handleSchoolLogoUpload = (file: File) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onNotify('Logo must be a PNG, JPEG, or WEBP image.', 'error');
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      onNotify('Logo image must be under 1.5 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSchoolDraft((prev) => ({ ...prev, schoolLogoDataUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSchoolDefaults = (e: React.FormEvent) => {
    e.preventDefault();
    onSchoolSettingsUpdated(schoolDraft);
    onNotify('School and paper defaults saved.', 'success');
  };

  useEffect(() => {
    apiFetch<{ usage: UsageSummary }>('/api/usage')
      .then((res) => setUsage(res.usage))
      .catch(() => {});
  }, []);

  const textModels = models.filter((m) => m.category === 'text');

  const saveSettings = async (patch: Partial<UserSettings>) => {
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: UserSettings }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setDraft(res.settings);
      onSettingsUpdated(res.settings);
      onNotify('Preferences saved.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save preferences.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiFetch<{ user: SafeUser; token?: string }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          ...(newPassword ? { currentPassword, newPassword } : {}),
        }),
      });
      if (res.token) setSessionToken(res.token);
      onUserUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      onNotify('Profile updated.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleExport = async () => {
    try {
      const res = await apiFetch<string>('/api/export');
      const blob = new Blob([typeof res === 'string' ? res : JSON.stringify(res, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'paper-buddy-export.json';
      a.click();
      URL.revokeObjectURL(url);
      onNotify('Data export downloaded.', 'success');
    } catch {
      onNotify('Failed to export data.', 'error');
    }
  };

  const handleClearAll = async () => {
    try {
      await apiFetch('/api/conversations', { method: 'DELETE' });
      setConfirmClear(false);
      onClearedHistory();
      onNotify('All conversations cleared.', 'success');
    } catch {
      onNotify('Failed to clear conversations.', 'error');
    }
  };

  const handleDeleteAccount = async () => {
    try {
      await apiFetch('/api/auth/account', { method: 'DELETE' });
      onAccountDeleted();
    } catch {
      onNotify('Failed to delete account.', 'error');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-6 pb-8">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#080925] dark:text-white">
            Settings
          </h1>
          <p className="mt-1 text-sm text-[#282828]/75 dark:text-white/65">
            Manage school header defaults, appearance, chat model preferences, profile security, and privacy controls.
          </p>
        </div>

        {/* School Defaults */}
        <form
          onSubmit={handleSaveSchoolDefaults}
          className="rounded-xl border border-[#080925]/10 bg-white p-6 dark:border-white/10 dark:bg-[#10132C] space-y-4"
        >
          <div className="flex items-center gap-2">
            <GraduationCap className="h-4 w-4 text-[#080925] dark:text-white" />
            <h2 className="font-display text-base font-semibold text-[#080925] dark:text-white">
              Teacher &amp; School Paper Defaults
            </h2>
          </div>

          <div className="flex flex-col sm:flex-row gap-4 items-start">
            <div className="shrink-0 space-y-1.5">
              <label
                className="flex h-20 w-20 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-[#080925]/30 bg-[#F8F8FA] text-[#282828]/70 hover:border-[#080925] dark:border-white/25 dark:bg-[#080925] dark:text-white/65"
                title="Upload school logo"
              >
                {schoolDraft.schoolLogoDataUrl ? (
                  <img
                    src={schoolDraft.schoolLogoDataUrl}
                    alt="School logo preview"
                    className="h-full w-full object-contain p-1"
                  />
                ) : (
                  <div className="flex flex-col items-center text-[10px] font-medium">
                    <Upload className="h-4 w-4 mb-1" />
                    <span>Logo</span>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleSchoolLogoUpload(f);
                  }}
                />
              </label>
              {schoolDraft.schoolLogoDataUrl && (
                <button
                  type="button"
                  onClick={() => setSchoolDraft({ ...schoolDraft, schoolLogoDataUrl: '' })}
                  className="block w-full text-center text-[11px] font-medium text-[#991B1B] hover:underline dark:text-[#FCA5A5]"
                >
                  Remove
                </button>
              )}
            </div>

            <div className="flex-1 w-full grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="school-teacher-name" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1">
                  Teacher Name
                </label>
                <input
                  id="school-teacher-name"
                  type="text"
                  value={schoolDraft.teacherName}
                  onChange={(e) => setSchoolDraft({ ...schoolDraft, teacherName: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="school-name" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1">
                  School Name
                </label>
                <input
                  id="school-name"
                  type="text"
                  value={schoolDraft.schoolName}
                  onChange={(e) => setSchoolDraft({ ...schoolDraft, schoolName: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="school-tagline" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1">
                  School Header Tagline
                </label>
                <input
                  id="school-tagline"
                  type="text"
                  value={schoolDraft.schoolTagline}
                  onChange={(e) => setSchoolDraft({ ...schoolDraft, schoolTagline: e.target.value })}
                  className={inputCls}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            <div>
              <label htmlFor="school-default-class" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1">
                Default Class
              </label>
              <select
                id="school-default-class"
                value={schoolDraft.defaultClass}
                onChange={(e) => setSchoolDraft({ ...schoolDraft, defaultClass: e.target.value })}
                className={inputCls}
              >
                {CLASSES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="school-default-board" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1">
                Default Board
              </label>
              <select
                id="school-default-board"
                value={schoolDraft.defaultBoard}
                onChange={(e) => setSchoolDraft({ ...schoolDraft, defaultBoard: e.target.value as ExamBoard })}
                className={inputCls}
              >
                {BOARDS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="school-default-subject" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1">
                Default Subject
              </label>
              <select
                id="school-default-subject"
                value={schoolDraft.defaultSubject}
                onChange={(e) => setSchoolDraft({ ...schoolDraft, defaultSubject: e.target.value })}
                className={inputCls}
              >
                {SUBJECTS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="school-default-medium" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1">
                Paper Language
              </label>
              <select
                id="school-default-medium"
                value={schoolDraft.defaultMedium}
                onChange={(e) => setSchoolDraft({ ...schoolDraft, defaultMedium: e.target.value as PaperMedium })}
                className={inputCls}
              >
                <option value="English">English</option>
                <option value="Urdu">Urdu (اردو)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs font-medium text-[#080925] dark:text-white cursor-pointer">
              <input
                type="checkbox"
                checked={schoolDraft.includeStudentInfo}
                onChange={(e) => setSchoolDraft({ ...schoolDraft, includeStudentInfo: e.target.checked })}
                className="h-4 w-4 accent-[#080925]"
              />
              Include Student Name / Roll No / Section strip by default
            </label>
            <button
              type="submit"
              className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#080925] px-4 py-2 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
            >
              <Save className="h-3.5 w-3.5" /> Save School Defaults
            </button>
          </div>
        </form>

        {/* Appearance */}
        <section className="rounded-xl border border-[#080925]/10 bg-white p-6 dark:border-white/10 dark:bg-[#10132C] space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[#080925] dark:text-white" />
            <h2 className="font-display text-base font-semibold text-[#080925] dark:text-white">
              Appearance &amp; Reading
            </h2>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {([
              { id: 'light', label: 'Light', icon: <Sun className="h-4 w-4" /> },
              { id: 'dark', label: 'Dark', icon: <Moon className="h-4 w-4" /> },
              { id: 'system', label: 'System', icon: <Monitor className="h-4 w-4" /> },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => void saveSettings({ theme: t.id })}
                className={`min-h-[42px] flex items-center justify-center gap-2 rounded-lg border py-2.5 text-sm font-medium transition-colors ${
                  draft.theme === t.id
                    ? 'border-[#080925] bg-[#080925] text-white dark:border-white dark:bg-white dark:text-[#080925]'
                    : 'border-[#080925]/15 text-[#282828] hover:border-[#080925]/40 dark:border-white/15 dark:text-white/80'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5" htmlFor="pref-lang">
                Preferred language
              </label>
              <select
                id="pref-lang"
                value={draft.language}
                onChange={(e) => void saveSettings({ language: e.target.value })}
                className={inputCls}
              >
                {['English', 'Urdu', 'Arabic', 'Hindi', 'Spanish', 'French', 'German'].map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5" htmlFor="pref-font">
                Chat text size
              </label>
              <select
                id="pref-font"
                value={draft.fontSize}
                onChange={(e) =>
                  void saveSettings({ fontSize: e.target.value as UserSettings['fontSize'] })
                }
                className={inputCls}
              >
                <option value="compact">Compact (14px)</option>
                <option value="default">Default (15px)</option>
                <option value="comfortable">Comfortable (16px)</option>
              </select>
            </div>
          </div>
        </section>

        {/* AI Model & Chat Preferences */}
        <section className="rounded-xl border border-[#080925]/10 bg-white p-6 dark:border-white/10 dark:bg-[#10132C] space-y-4">
          <h2 className="font-display text-base font-semibold text-[#080925] dark:text-white">
            AI Model &amp; Chat Preferences
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5" htmlFor="pref-model">
                Default Gemini model
              </label>
              <select
                id="pref-model"
                value={draft.defaultModel}
                onChange={(e) => setDraft({ ...draft, defaultModel: e.target.value })}
                className={inputCls}
              >
                {textModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} {m.tier === 'advanced' ? '(Paid key)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5" htmlFor="pref-think">
                Reasoning depth
              </label>
              <select
                id="pref-think"
                value={draft.thinkingLevel}
                onChange={(e) =>
                  setDraft({ ...draft, thinkingLevel: e.target.value as UserSettings['thinkingLevel'] })
                }
                className={inputCls}
              >
                <option value="minimal">Minimal (Fastest)</option>
                <option value="low">Low</option>
                <option value="medium">Medium (Balanced)</option>
                <option value="high">High (Deepest)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5" htmlFor="pref-system">
              Custom instructions (optional)
            </label>
            <textarea
              id="pref-system"
              rows={3}
              maxLength={1500}
              value={draft.systemPrompt}
              onChange={(e) => setDraft({ ...draft, systemPrompt: e.target.value })}
              placeholder="e.g. Prefer Punjab Textbook Board terminology and concise marking points."
              className="w-full rounded-lg border border-[#080925]/15 bg-[#F8F8FA] p-3 text-sm text-[#080925] placeholder:text-[#282828]/50 focus:border-[#080925] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#080925] dark:text-white dark:placeholder:text-white/45"
            />
          </div>

          <div className="flex flex-col sm:flex-row gap-4 pt-1">
            <label className="flex items-center gap-2.5 text-sm text-[#080925] dark:text-white cursor-pointer">
              <input
                type="checkbox"
                checked={draft.autoTitle}
                onChange={(e) => setDraft({ ...draft, autoTitle: e.target.checked })}
                className="h-4 w-4 accent-[#080925]"
              />
              Auto-generate chat titles
            </label>
            <label className="flex items-center gap-2.5 text-sm text-[#080925] dark:text-white cursor-pointer">
              <input
                type="checkbox"
                checked={draft.sendOnEnter}
                onChange={(e) => setDraft({ ...draft, sendOnEnter: e.target.checked })}
                className="h-4 w-4 accent-[#080925]"
              />
              Press Enter to send
            </label>
          </div>

          <div className="pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void saveSettings({
                  defaultModel: draft.defaultModel,
                  thinkingLevel: draft.thinkingLevel,
                  systemPrompt: draft.systemPrompt,
                  autoTitle: draft.autoTitle,
                  sendOnEnter: draft.sendOnEnter,
                })
              }
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#080925] px-5 py-2 text-sm font-semibold text-white hover:bg-[#171B45] disabled:opacity-50 dark:bg-white dark:text-[#080925] transition-colors"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </section>

        {/* Profile & Security */}
        <form
          onSubmit={saveProfile}
          className="rounded-xl border border-[#080925]/10 bg-white p-6 dark:border-white/10 dark:bg-[#10132C] space-y-4"
        >
          <div className="flex items-center gap-2">
            <UserIcon className="h-4 w-4 text-[#080925] dark:text-white" />
            <h2 className="font-display text-base font-semibold text-[#080925] dark:text-white">
              Profile &amp; Security
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5" htmlFor="prof-name">
                Display name
              </label>
              <input
                id="prof-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5" htmlFor="prof-email">
                Email
              </label>
              <input
                id="prof-email"
                type="email"
                value={user.email}
                disabled
                className="w-full min-h-[38px] rounded-lg border border-[#080925]/10 bg-[#F8F8FA] px-3 py-2 text-sm text-[#282828]/65 dark:border-white/10 dark:bg-[#080925]/50 dark:text-white/55"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5" htmlFor="prof-cur-pw">
                Current password (to change password)
              </label>
              <input
                id="prof-cur-pw"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Leave blank to keep current"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5" htmlFor="prof-new-pw">
                New password
              </label>
              <input
                id="prof-new-pw"
                type="password"
                minLength={newPassword ? 8 : undefined}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                className={inputCls}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#080925]/18 bg-white px-5 py-2 text-sm font-medium text-[#080925] hover:bg-[#F8F8FA] dark:border-white/18 dark:bg-transparent dark:text-white dark:hover:bg-white/10 transition-colors"
          >
            {savingProfile ? 'Updating...' : 'Update Profile'}
          </button>
        </form>

        {/* Usage Summary */}
        {usage && (
          <section className="rounded-xl border border-[#080925]/10 bg-white p-6 dark:border-white/10 dark:bg-[#10132C] space-y-4">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#080925] dark:text-white" />
              <h2 className="font-display text-base font-semibold text-[#080925] dark:text-white">
                Usage overview
              </h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:divide-x divide-[#080925]/10 dark:divide-white/10">
              <div>
                <p className="text-xs text-[#282828]/65 dark:text-white/55">Total tokens</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#080925] dark:text-white">
                  {usage.totalTokens.toLocaleString()}
                </p>
              </div>
              <div className="sm:pl-4">
                <p className="text-xs text-[#282828]/65 dark:text-white/55">Conversations</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#080925] dark:text-white">
                  {usage.conversations}
                </p>
              </div>
              <div className="sm:pl-4">
                <p className="text-xs text-[#282828]/65 dark:text-white/55">Documents</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#080925] dark:text-white">
                  {usage.filesStored}
                </p>
              </div>
              <div className="sm:pl-4">
                <p className="text-xs text-[#282828]/65 dark:text-white/55">Diagrams created</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#080925] dark:text-white">
                  {usage.imagesStored}
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Data & Privacy */}
        <section className="rounded-xl border border-[#080925]/10 bg-white p-6 dark:border-white/10 dark:bg-[#10132C] space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#080925] dark:text-white" />
            <h2 className="font-display text-base font-semibold text-[#080925] dark:text-white">
              Data &amp; Privacy
            </h2>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void handleExport()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#080925]/18 px-4 py-2 text-sm font-medium text-[#080925] hover:bg-[#F8F8FA] dark:border-white/18 dark:text-white dark:hover:bg-white/10"
            >
              <Download className="h-4 w-4" />
              Export My Data (JSON)
            </button>

            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#080925]/25 px-4 py-2 text-sm font-medium text-[#282828] hover:bg-[#080925]/6 dark:border-white/25 dark:text-white/85 dark:hover:bg-white/10"
              >
                <Trash2 className="h-4 w-4" />
                Clear All Conversations
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleClearAll()}
                  className="min-h-[40px] rounded-lg bg-[#080925] px-4 py-2 text-sm font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[40px] rounded-lg px-3 py-2 text-sm text-[#282828]/80 dark:text-white/75"
                >
                  Cancel
                </button>
              </div>
            )}

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#991B1B]/35 px-4 py-2 text-sm font-medium text-[#991B1B] hover:bg-[#FEF2F2] dark:border-[#FCA5A5]/35 dark:text-[#FCA5A5] dark:hover:bg-[#991B1B]/20"
              >
                Delete Account
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDeleteAccount()}
                  className="min-h-[40px] rounded-lg bg-[#991B1B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#7F1D1D]"
                >
                  Permanently Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[40px] rounded-lg px-3 py-2 text-sm text-[#282828]/80 dark:text-white/75"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
