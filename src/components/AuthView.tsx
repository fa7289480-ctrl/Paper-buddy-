import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  ArrowRight,
  KeyRound,
  Mail,
  User as UserIcon,
  Lock,
  ArrowLeft,
  FileCheck2,
  Languages,
  Printer,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';
import { apiFetch, setSessionToken } from '../lib/api.ts';
import type { SafeUser, UserSettings } from '../types.ts';

type AuthMode = 'login' | 'signup' | 'forgot' | 'reset';

interface AuthViewProps {
  onAuthenticated: (user: SafeUser, settings: UserSettings) => void;
  onNotify: (message: string, tone: 'success' | 'error' | 'info') => void;
}

const AUTH_ANIMATION_CSS = `
@keyframes pb-auth-dot-drift {
  0% { background-position: 0 0; }
  100% { background-position: 24px 24px; }
}
@keyframes pb-auth-glow-pulse {
  0%, 100% { opacity: 0.14; transform: scale(1); }
  50% { opacity: 0.28; transform: scale(1.12); }
}
@keyframes pb-auth-shine {
  0% { background-position: 180% 50%; }
  100% { background-position: -80% 50%; }
}
@keyframes pb-auth-float {
  0%, 100% { transform: rotate(-1.5deg) translateY(0px); }
  50% { transform: rotate(-1deg) translateY(-7px); }
}
@keyframes pb-auth-badge-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.72; transform: scale(0.96); }
}
@keyframes pb-auth-fade-up {
  0% { opacity: 0; transform: translateY(14px); }
  100% { opacity: 1; transform: translateY(0); }
}

.pb-auth-dot-grid {
  background-image: radial-gradient(rgba(255, 255, 255, 0.24) 1px, transparent 1px);
  background-size: 24px 24px;
  animation: pb-auth-dot-drift 10s linear infinite;
}
.pb-auth-glow {
  animation: pb-auth-glow-pulse 5.5s ease-in-out infinite;
}
.pb-auth-shine-text {
  background: linear-gradient(
    110deg,
    #d4d4d4 0%,
    #ffffff 32%,
    #ffffff 48%,
    #737373 56%,
    #ffffff 66%,
    #d4d4d4 100%
  );
  background-size: 260% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  animation: pb-auth-shine 5.5s linear infinite;
}
.pb-auth-float {
  transform: rotate(-1.5deg);
  animation: pb-auth-float 5.5s ease-in-out infinite;
}
.pb-auth-badge-pulse {
  animation: pb-auth-badge-pulse 2.4s ease-in-out infinite;
}
.pb-auth-fade-up {
  opacity: 0;
  animation: pb-auth-fade-up 0.45s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
.pb-auth-delay-1 { animation-delay: 40ms; }
.pb-auth-delay-2 { animation-delay: 100ms; }
.pb-auth-delay-3 { animation-delay: 160ms; }
.pb-auth-delay-4 { animation-delay: 220ms; }
.pb-auth-delay-5 { animation-delay: 280ms; }
.pb-auth-delay-6 { animation-delay: 340ms; }
.pb-auth-delay-7 { animation-delay: 400ms; }

/* Lock strict light-grey + black autofill on AuthView even when .dark is on <html> */
.pb-auth-input:-webkit-autofill,
.pb-auth-input:-webkit-autofill:hover,
.pb-auth-input:-webkit-autofill:focus,
.pb-auth-input:-webkit-autofill:active {
  -webkit-text-fill-color: #000000 !important;
  -webkit-box-shadow: 0 0 0 1000px #f3f4f6 inset !important;
  transition: background-color 9999s ease-in-out 0s;
  caret-color: #000000 !important;
}

@media (prefers-reduced-motion: reduce) {
  .pb-auth-dot-grid,
  .pb-auth-glow,
  .pb-auth-shine-text,
  .pb-auth-float,
  .pb-auth-badge-pulse,
  .pb-auth-fade-up {
    animation: none !important;
    opacity: 1 !important;
  }
  .pb-auth-shine-text {
    color: #ffffff;
    background: none;
  }
  .pb-auth-float {
    transform: rotate(-1.5deg);
  }
  .pb-auth-fade-up {
    transform: none !important;
  }
}
`;

export const AuthView: React.FC<AuthViewProps> = ({ onAuthenticated, onNotify }) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const resetFeedback = () => {
    setError('');
    setInfoMsg('');
  };

  const switchMode = (next: AuthMode) => {
    resetFeedback();
    setMode(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetFeedback();
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<{ token: string; user: SafeUser; settings: UserSettings }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setSessionToken(res.token);
        onNotify(`Welcome back, ${res.user.name}.`, 'success');
        onAuthenticated(res.user, res.settings);
      } else if (mode === 'signup') {
        const res = await apiFetch<{ token: string; user: SafeUser; settings: UserSettings }>('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({ name, email, password }),
        });
        setSessionToken(res.token);
        onNotify(`Account created. Welcome to Paper Buddy, ${res.user.name}.`, 'success');
        onAuthenticated(res.user, res.settings);
      } else if (mode === 'forgot') {
        const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setInfoMsg(res.message);
      } else if (mode === 'reset') {
        const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, newPassword }),
        });
        setResetToken('');
        setNewPassword('');
        setPassword('');
        setMode('login');
        setInfoMsg(res.message);
        onNotify('Password reset successfully.', 'success');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  const inputBase =
    'pb-auth-input w-full min-h-[44px] rounded-xl border border-neutral-300 bg-[#F3F4F6] py-2.5 pl-10 pr-4 text-sm text-black placeholder:text-neutral-500 transition-colors duration-150 focus:border-black focus:bg-white focus:outline-none focus:ring-2 focus:ring-black';

  const iconBase =
    'pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-[17px] w-[17px] text-neutral-500 transition-colors peer-focus:text-black';

  const headingText =
    mode === 'login'
      ? 'Welcome back'
      : mode === 'signup'
        ? 'Create your account'
        : mode === 'forgot'
          ? 'Forgot password?'
          : 'Set a new password';

  const subHeadingText =
    mode === 'login'
      ? 'Sign in to continue to your examination workspace.'
      : mode === 'signup'
        ? 'Create a teacher account to save papers and questions.'
        : mode === 'forgot'
          ? 'Enter your account email to request a password reset.'
          : 'Enter your reset token and choose a new password.';

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#F4F4F5] px-4 py-8 sm:p-6 text-black">
      <style>{AUTH_ANIMATION_CSS}</style>

      <div className="pb-auth-fade-up pb-auth-delay-1 w-full max-w-[1000px] grid grid-cols-1 lg:grid-cols-12 overflow-hidden rounded-2xl border-2 border-black bg-white shadow-[8px_8px_0_#000000]">
        {/* Left brand panel (strict black, hidden on mobile) */}
        <section className="relative lg:col-span-5 hidden lg:flex flex-col justify-between overflow-hidden bg-black p-9 text-white">
          {/* Faint moving dot grid */}
          <div aria-hidden="true" className="pb-auth-dot-grid pointer-events-none absolute inset-0" />
          {/* Soft pulsing white glow */}
          <div
            aria-hidden="true"
            className="pb-auth-glow pointer-events-none -top-24 -right-20 absolute h-72 w-72 rounded-full bg-white blur-3xl"
          />

          <div className="relative z-10 pb-auth-fade-up pb-auth-delay-1">
            <BrandLogo variant="wordmark" tone="dark" size={32} />
          </div>

          <div className="relative z-10 my-8 space-y-7">
            <div className="pb-auth-fade-up pb-auth-delay-2">
              <h2 className="pb-auth-shine-text font-display text-[1.8rem] font-bold leading-[1.18] tracking-tight">
                Examination papers built for Pakistani schools.
              </h2>
              <p className="mt-3 text-[13.5px] leading-relaxed text-neutral-300">
                Draft balanced assessments in English and Urdu, maintain a reusable question bank, and export print-ready A4 papers.
              </p>
            </div>

            {/* Tilted, gently floating exam preview card with 2px white border & hard white offset shadow */}
            <div className="pb-auth-fade-up pb-auth-delay-3 pt-1">
              <div className="pb-auth-float rounded-xl border-2 border-white bg-black p-4 shadow-[6px_6px_0_#FFFFFF] space-y-2.5">
                <div className="flex items-center justify-between border-b border-white/25 pb-2.5">
                  <div>
                    <p className="text-[11px] font-bold tracking-wide text-white">Midterm Examination</p>
                    <p className="text-[10px] text-neutral-300">Class 9 · Physics · A4 Print Ready</p>
                  </div>
                  <span className="pb-auth-badge-pulse rounded-md border border-white bg-white px-2 py-0.5 text-[10px] font-bold text-black tracking-wide">
                    PDF / DOCX
                  </span>
                </div>
                <div className="space-y-1.5 text-[10.5px] text-neutral-300">
                  <div className="flex items-center justify-between">
                    <span>Section A · Objective MCQs</span>
                    <span className="font-mono font-semibold text-white">12 marks</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Section B · Short Questions</span>
                    <span className="font-mono font-semibold text-white">30 marks</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-white/25 pt-1.5" dir="rtl" lang="ur">
                    <span className="font-urdu text-[11px] leading-relaxed text-white">اردو اور انگریزی پرچہ سازی</span>
                    <span className="font-mono text-[10px] text-neutral-300" dir="ltr">RTL + LTR</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="pb-auth-fade-up pb-auth-delay-4 space-y-2.5 pt-1">
              <div className="flex items-center gap-2.5 text-xs text-neutral-200">
                <Languages className="h-4 w-4 shrink-0 text-white" />
                <span>English LTR &amp; Urdu Nastaliq RTL editing</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-neutral-200">
                <FileCheck2 className="h-4 w-4 shrink-0 text-white" />
                <span>Duplicate checks, marks validation &amp; answer keys</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-neutral-200">
                <Printer className="h-4 w-4 shrink-0 text-white" />
                <span>Crisp A4 PDF &amp; editable Word DOCX export</span>
              </div>
            </div>
          </div>

          <p className="relative z-10 text-xs text-neutral-400">
            Paper Buddy · Examination Paper Studio
          </p>
        </section>

        {/* Right authentication form (strict white, same in light & dark mode) */}
        <section className="lg:col-span-7 flex flex-col justify-center bg-white p-6 sm:p-10 lg:px-14 lg:py-12 text-black">
          {/* Mobile-only logo */}
          <div className="mb-6 lg:hidden pb-auth-fade-up pb-auth-delay-1">
            <BrandLogo variant="wordmark" tone="light" size={32} />
          </div>

          <div key={mode} className="w-full">
            <div className="mb-6 pb-auth-fade-up pb-auth-delay-1">
              <h1 className="font-display text-2xl sm:text-[1.85rem] font-bold tracking-tight text-black">
                {headingText}
              </h1>
              <p className="mt-1.5 text-sm text-neutral-600">
                {subHeadingText}
              </p>
            </div>

            {/* Clean monochrome mode switcher for login / signup */}
            {(mode === 'login' || mode === 'signup') && (
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="pb-auth-fade-up pb-auth-delay-2 mb-6 grid grid-cols-2 rounded-xl border-2 border-black bg-[#F3F4F6] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  onClick={() => switchMode('login')}
                  className={`min-h-[38px] rounded-lg text-[13px] font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black ${
                    mode === 'login'
                      ? 'bg-black text-white'
                      : 'text-neutral-700 hover:text-black'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => switchMode('signup')}
                  className={`min-h-[38px] rounded-lg text-[13px] font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black ${
                    mode === 'signup'
                      ? 'bg-black text-white'
                      : 'text-neutral-700 hover:text-black'
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="pb-auth-fade-up pb-auth-delay-2 mb-5 flex items-start gap-2.5 rounded-xl border border-red-600/40 bg-red-50 px-3.5 py-3 text-[13px] font-medium text-red-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            {infoMsg && (
              <div
                role="status"
                className="pb-auth-fade-up pb-auth-delay-2 mb-5 flex items-start gap-2.5 rounded-xl border-2 border-black bg-neutral-100 px-3.5 py-3 text-[13px] font-medium text-black"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-black" />
                <span>{infoMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'signup' && (
                <div className="pb-auth-fade-up pb-auth-delay-3">
                  <label
                    className="mb-1.5 block text-xs font-bold text-black"
                    htmlFor="auth-name"
                  >
                    Full name
                  </label>
                  <div className="relative">
                    <input
                      id="auth-name"
                      type="text"
                      required
                      minLength={2}
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Enter your full name"
                      className={`peer ${inputBase}`}
                    />
                    <UserIcon className={iconBase} />
                  </div>
                </div>
              )}

              {(mode === 'login' || mode === 'signup' || mode === 'forgot') && (
                <div className="pb-auth-fade-up pb-auth-delay-3">
                  <label
                    className="mb-1.5 block text-xs font-bold text-black"
                    htmlFor="auth-email"
                  >
                    Email address
                  </label>
                  <div className="relative">
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="teacher@school.edu.pk"
                      className={`peer ${inputBase}`}
                    />
                    <Mail className={iconBase} />
                  </div>
                </div>
              )}

              {(mode === 'login' || mode === 'signup') && (
                <div className="pb-auth-fade-up pb-auth-delay-4">
                  <div className="mb-1.5 flex items-center justify-between">
                    <label
                      className="text-xs font-bold text-black"
                      htmlFor="auth-password"
                    >
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-xs font-semibold text-black underline underline-offset-2 hover:text-neutral-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black rounded"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      minLength={mode === 'signup' ? 8 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
                      className={`peer ${inputBase} pr-12`}
                    />
                    <Lock className={iconBase} />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-lg text-neutral-600 hover:bg-black/5 hover:text-black transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-black"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="h-[17px] w-[17px]" /> : <Eye className="h-[17px] w-[17px]" />}
                    </button>
                  </div>
                </div>
              )}

              {mode === 'reset' && (
                <>
                  <div className="pb-auth-fade-up pb-auth-delay-3">
                    <label
                      className="mb-1.5 block text-xs font-bold text-black"
                      htmlFor="reset-token"
                    >
                      Reset token
                    </label>
                    <div className="relative">
                      <input
                        id="reset-token"
                        type="text"
                        required
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        placeholder="Paste the token sent to your email"
                        className={`peer ${inputBase} font-mono`}
                      />
                      <KeyRound className={iconBase} />
                    </div>
                  </div>
                  <div className="pb-auth-fade-up pb-auth-delay-4">
                    <label
                      className="mb-1.5 block text-xs font-bold text-black"
                      htmlFor="reset-new-password"
                    >
                      New password
                    </label>
                    <div className="relative">
                      <input
                        id="reset-new-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        className={`peer ${inputBase} pr-12`}
                      />
                      <Lock className={iconBase} />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-lg text-neutral-600 hover:bg-black/5 hover:text-black transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-black"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="h-[17px] w-[17px]" /> : <Eye className="h-[17px] w-[17px]" />}
                      </button>
                    </div>
                  </div>
                </>
              )}

              <div className="pb-auth-fade-up pb-auth-delay-5 pt-1">
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl border-2 border-black bg-black px-5 py-2.5 text-sm font-bold text-white shadow-[0_4px_0_#737373] transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_6px_0_#737373] active:translate-y-1 active:shadow-[0_0px_0_#737373] disabled:opacity-60 disabled:translate-y-0 disabled:shadow-[0_4px_0_#737373] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Please wait...</span>
                    </>
                  ) : (
                    <>
                      <span>
                        {mode === 'login'
                          ? 'Sign In'
                          : mode === 'signup'
                            ? 'Create Account'
                            : mode === 'forgot'
                              ? 'Send Reset Request'
                              : 'Reset Password'}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Dashed "or" divider + Continue with Google (login & signup only) */}
            {(mode === 'login' || mode === 'signup') && (
              <div className="pb-auth-fade-up pb-auth-delay-6 mt-6 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 border-t border-dashed border-neutral-400" />
                  <span className="text-xs font-semibold uppercase tracking-widest text-neutral-500">
                    or
                  </span>
                  <div className="h-px flex-1 border-t border-dashed border-neutral-400" />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setInfoMsg('Google sign-in is not set up yet.');
                  }}
                  className="w-full min-h-[46px] flex items-center justify-center gap-2.5 rounded-xl border-2 border-black bg-white px-5 py-2.5 text-sm font-bold text-black shadow-[4px_4px_0_#000000] transition-all duration-150 hover:-translate-y-0.5 hover:bg-neutral-50 hover:shadow-[5px_5px_0_#000000] active:translate-y-0.5 active:translate-x-0.5 active:shadow-[1px_1px_0_#000000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-black text-xs font-bold leading-none text-black">
                    G
                  </span>
                  <span>Continue with Google</span>
                </button>
              </div>
            )}

            {(mode === 'forgot' || mode === 'reset') && (
              <div className="pb-auth-fade-up pb-auth-delay-6 mt-6 flex flex-col items-center gap-2.5 text-center text-sm">
                {mode === 'forgot' && (
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="text-xs font-semibold text-black underline underline-offset-2 hover:text-neutral-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black rounded"
                  >
                    Already have a reset token?
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-black hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black rounded"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
                </button>
              </div>
            )}
          </div>
        </section>
      </div>

      <p className="pb-auth-fade-up pb-auth-delay-7 mt-6 text-center text-xs text-neutral-600">
        Paper Buddy · English &amp; Urdu Examination Paper Platform
      </p>
    </div>
  );
};
