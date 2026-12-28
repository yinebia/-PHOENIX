import React, { useEffect, useState } from 'react';
import {
  X,
  ShieldCheck,
  Mail,
  Lock,
  User as UserIcon,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  KeyRound,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

interface AuthAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenPrivacy: () => void;
  missionCount: number;
}

type AuthTab = 'signin' | 'register' | 'reset';

export const AuthAccountModal: React.FC<AuthAccountModalProps> = ({
  isOpen,
  onClose,
  onOpenPrivacy,
  missionCount,
}) => {
  const {
    user,
    authError,
    authPromptReason,
    clearAuthError,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshUserStatus,
    userPreferences,
    savePreferences,
    logout,
  } = useAuth();

  const [tab, setTab] = useState<AuthTab>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [prefPersona, setPrefPersona] = useState(userPreferences?.defaultPersona || 'Apex Growth');
  const [prefDepth, setPrefDepth] = useState(userPreferences?.defaultDepth || 'Standard DAG');

  useEffect(() => {
    if (userPreferences?.defaultPersona) setPrefPersona(userPreferences.defaultPersona);
    if (userPreferences?.defaultDepth) setPrefDepth(userPreferences.defaultDepth);
  }, [userPreferences?.defaultPersona, userPreferences?.defaultDepth]);

  if (!isOpen) return null;

  const handleGoogle = async () => {
    setBusy(true);
    setStatusNotice(null);
    try {
      await signInWithGoogle();
    } catch {
      // Error surfaced via authError
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatusNotice(null);
    clearAuthError();
    try {
      if (tab === 'signin') {
        await signInWithEmail({ email, password });
      } else if (tab === 'register') {
        await registerWithEmail({ email, password, displayName });
        setStatusNotice(
          'Account created. A verification email has been sent to activate Cloud Firestore sync.'
        );
      } else {
        await sendPasswordReset(email);
        setStatusNotice(
          'Password reset instructions sent if an account exists for that address.'
        );
      }
    } catch {
      // Error surfaced via authError
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    setBusy(true);
    setStatusNotice(null);
    try {
      await resendVerificationEmail();
      setStatusNotice(
        'Verification email sent. Check your inbox and spam folder, then click "I Verified My Email".'
      );
    } catch {
      // Error surfaced via authError
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshVerified = async () => {
    setBusy(true);
    setStatusNotice(null);
    try {
      const verified = await refreshUserStatus();
      setStatusNotice(
        verified
          ? 'Email verified! Your private Cloud Firestore workspace sync is now active.'
          : 'Email is not yet verified. Please click the verification link sent to your inbox first.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSavePrefs = async () => {
    setBusy(true);
    setStatusNotice(null);
    try {
      await savePreferences({
        defaultPersona: prefPersona,
        defaultDepth: prefDepth,
      });
      setStatusNotice('Workspace preferences saved to your private profile.');
    } catch (err: any) {
      setStatusNotice(err?.message || 'Unable to update preferences right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      await logout();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/45 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white border border-neutral-200 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 border-b border-neutral-200 flex items-center justify-between bg-white">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#C89B2B]/12 border border-[#C89B2B]/35 text-[#8B6608]">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-editorial font-bold text-base text-neutral-950">
                {user ? 'Private Workspace Account' : 'Save Your Work — Free Account'}
              </h2>
              <p className="text-xs text-neutral-500">
                {user ? 'Isolated multi-device workspace' : 'Free private workspace sync'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 cursor-pointer"
            aria-label="Close account modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto bg-white">
          {authPromptReason && !user && (
            <div className="p-3 rounded-xl bg-amber-50 border border-[#C89B2B]/40 text-xs text-neutral-800 leading-relaxed">
              {authPromptReason}
            </div>
          )}

          {authError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {statusNotice && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{statusNotice}</span>
            </div>
          )}

          {user ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-neutral-950 truncate">
                    {user.displayName || user.email?.split('@')[0] || 'Operator'}
                  </span>
                  {user.emailVerified ? (
                    <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-medium">
                      Email verified
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-medium">
                      Verify email
                    </span>
                  )}
                </div>
                <p className="text-xs text-neutral-600 truncate">{user.email}</p>
                <p className="text-xs font-medium text-[#8B6608]">
                  {missionCount} private mission(s) in your workspace
                </p>
              </div>

              {!user.emailVerified && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5 text-xs text-neutral-800">
                  <p>
                    Your account works with server-isolated storage now. Verify your email address to activate Cloud Firestore multi-device sync.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleResendVerification}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-900 font-medium text-xs cursor-pointer"
                    >
                      Resend Verification Email
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRefreshVerified}
                      className="px-3 py-1.5 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white font-medium text-xs flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3 text-[#D4AF37]" />
                      <span>I Verified My Email</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-neutral-800">
                  Your Experience Preferences
                </div>
                <div className="space-y-2.5 text-xs">
                  <label className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-white border border-neutral-200 cursor-pointer">
                    <span className="text-neutral-800">Show Advanced Technical Mode</span>
                    <input
                      type="checkbox"
                      checked={Boolean(userPreferences?.advancedMode)}
                      onChange={(e) => {
                        void savePreferences({ advancedMode: e.target.checked });
                      }}
                      className="accent-[#B48418] w-4 h-4"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-white border border-neutral-200 cursor-pointer">
                    <span className="text-neutral-800">Celebration Effects</span>
                    <input
                      type="checkbox"
                      checked={userPreferences?.animationsEnabled !== false}
                      onChange={(e) => {
                        void savePreferences({ animationsEnabled: e.target.checked });
                      }}
                      className="accent-[#B48418] w-4 h-4"
                    />
                  </label>
                  <label className="block text-xs text-neutral-600 pt-1">
                    Default Focus Style
                    <select
                      value={prefPersona}
                      onChange={(e) => setPrefPersona(e.target.value)}
                      className="mt-1 w-full bg-white border border-neutral-300 rounded-lg px-3 py-2 text-xs text-neutral-900"
                    >
                      <option value="Vanguard Architect">Vanguard (Websites &amp; Products)</option>
                      <option value="Apex Growth">Apex (Business &amp; Research)</option>
                      <option value="Chronos Ops">Chronos (Math &amp; Workflows)</option>
                      <option value="Cyber Sentinel">Sentinel (Safety &amp; Audits)</option>
                    </select>
                  </label>
                  <label className="block text-xs text-neutral-600">
                    Default Thoroughness
                    <select
                      value={prefDepth}
                      onChange={(e) => setPrefDepth(e.target.value)}
                      className="mt-1 w-full bg-white border border-neutral-300 rounded-lg px-3 py-2 text-xs text-neutral-900"
                    >
                      <option value="Rapid Sprint">Quick &amp; concise</option>
                      <option value="Standard DAG">Balanced (Recommended)</option>
                      <option value="Deep Rigor">Thorough &amp; detailed</option>
                    </select>
                  </label>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSavePrefs}
                  className="min-h-[42px] w-full py-2 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Save Preferences
                </button>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-neutral-200">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPrivacy();
                  }}
                  className="text-xs text-neutral-600 hover:text-neutral-950 underline cursor-pointer"
                >
                  Privacy &amp; Retention Policy
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleLogout}
                  className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogle}
                className="w-full py-3 px-4 rounded-xl bg-neutral-50 hover:bg-neutral-100 border border-neutral-300 text-neutral-950 font-semibold text-sm flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4 text-[#B48418]" />
                <span>Continue with Google (Free)</span>
              </button>

              <div className="relative flex items-center justify-center">
                <span className="h-px w-full bg-neutral-200" />
                <span className="px-3 bg-white text-[11px] text-neutral-500 uppercase tracking-wider shrink-0">
                  Or Email &amp; Password
                </span>
                <span className="h-px w-full bg-neutral-200" />
              </div>

              <div className="grid grid-cols-3 gap-1 bg-neutral-100 p-1 rounded-xl border border-neutral-200 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setTab('signin');
                    clearAuthError();
                    setStatusNotice(null);
                  }}
                  className={`py-1.5 rounded-lg cursor-pointer transition-colors ${
                    tab === 'signin'
                      ? 'bg-white text-neutral-950 font-semibold shadow-xs border border-neutral-200'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('register');
                    clearAuthError();
                    setStatusNotice(null);
                  }}
                  className={`py-1.5 rounded-lg cursor-pointer transition-colors ${
                    tab === 'register'
                      ? 'bg-white text-neutral-950 font-semibold shadow-xs border border-neutral-200'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  Create Free
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('reset');
                    clearAuthError();
                    setStatusNotice(null);
                  }}
                  className={`py-1.5 rounded-lg cursor-pointer transition-colors ${
                    tab === 'reset'
                      ? 'bg-white text-neutral-950 font-semibold shadow-xs border border-neutral-200'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  Recovery
                </button>
              </div>

              <form onSubmit={handleEmailSubmit} className="space-y-3">
                {tab === 'register' && (
                  <label className="block space-y-1">
                    <span className="text-xs text-neutral-600 flex items-center gap-1.5">
                      <UserIcon className="w-3.5 h-3.5 text-[#B48418]" />
                      <span>Display Name</span>
                    </span>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      required
                      placeholder="Your name or team"
                      className="w-full bg-white border border-neutral-300 rounded-xl px-3.5 py-2.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B]"
                    />
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-xs text-neutral-600 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-[#B48418]" />
                    <span>Email Address</span>
                  </span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    placeholder="you@example.com"
                    className="w-full bg-white border border-neutral-300 rounded-xl px-3.5 py-2.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B]"
                  />
                </label>

                {tab !== 'reset' && (
                  <label className="block space-y-1">
                    <span className="text-xs text-neutral-600 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-[#B48418]" />
                      <span>Password</span>
                    </span>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={6}
                      placeholder="At least 6 characters"
                      className="w-full bg-white border border-neutral-300 rounded-xl px-3.5 py-2.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B]"
                    />
                  </label>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <KeyRound className="w-4 h-4 text-[#D4AF37]" />
                  <span>
                    {tab === 'signin'
                      ? 'Sign In to Workspace'
                      : tab === 'register'
                      ? 'Create Free Account'
                      : 'Send Password Reset Email'}
                  </span>
                </button>
              </form>

              <div className="pt-2 border-t border-neutral-200 flex items-center justify-between text-xs text-neutral-500">
                <span>Your missions stay strictly private.</span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPrivacy();
                  }}
                  className="text-neutral-800 hover:text-[#8B6608] underline cursor-pointer"
                >
                  Privacy Policy
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
