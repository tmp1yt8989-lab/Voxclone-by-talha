import { FormEvent, useState } from "react";
import { GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from "lucide-react";
import { auth, googleProvider, syncVerifiedUserProfileToFirestore } from "../firebase";
import { AuthUser } from "../types";
import { apiFetch } from "../utils/authSession";

type AuthMode = "signin" | "signup" | "google-setup" | "recover";

interface AuthGateProps {
  onAuthenticated: (user: AuthUser, token: string) => void;
}

function GoogleLogo() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function formatFirebasePopupError(err: unknown): string {
  const code = (err as { code?: string })?.code || "";
  if (code === "auth/popup-closed-by-user") {
    return "Google sign-in window was closed before completing.";
  }
  if (code === "auth/popup-blocked") {
    return "Pop-up was blocked by your browser. Please allow pop-ups for this site and try again.";
  }
  if (code === "auth/network-request-failed") {
    return "Network error while contacting Google Sign-In. Please check your connection.";
  }
  return err instanceof Error ? err.message : "Google Sign-In failed.";
}

const SAVED_LOGIN_ID_KEY = "harclone_saved_login_id";

function loadSavedLoginId(): string {
  try {
    return localStorage.getItem(SAVED_LOGIN_ID_KEY) || "";
  } catch {
    return "";
  }
}

export default function AuthGate({ onAuthenticated }: AuthGateProps) {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sign In fields (accepts Username OR Gmail + Password)
  const [loginIdentifier, setLoginIdentifier] = useState<string>(() => loadSavedLoginId());
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState<boolean>(true);

  // Sign Up fields (first-time Gmail + Password + Username)
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupUsername, setSignupUsername] = useState("");
  const [showSignupPassword, setShowSignupPassword] = useState(false);

  // First-time Google setup state
  const [googleSetupToken, setGoogleSetupToken] = useState("");
  const [googleIdToken, setGoogleIdToken] = useState("");
  const [googleEmail, setGoogleEmail] = useState("");
  const [googleDisplayName, setGoogleDisplayName] = useState("");
  const [googleUsername, setGoogleUsername] = useState("");
  const [googlePassword, setGooglePassword] = useState("");
  const [showGooglePassword, setShowGooglePassword] = useState(false);

  // Forgot Username / Password recovery state
  const [recoverEmail, setRecoverEmail] = useState("");
  const [recoveredUsername, setRecoveredUsername] = useState("");
  const [recoveredEmailConfirmed, setRecoveredEmailConfirmed] = useState("");
  const [recoveryToken, setRecoveryToken] = useState("");
  const [recoveryGoogleIdToken, setRecoveryGoogleIdToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [copiedUsername, setCopiedUsername] = useState(false);

  const persistRememberedIdentifier = (identifierValue: string) => {
    try {
      if (rememberMe && identifierValue.trim()) {
        localStorage.setItem(SAVED_LOGIN_ID_KEY, identifierValue.trim());
      } else if (!rememberMe) {
        localStorage.removeItem(SAVED_LOGIN_ID_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  };

  const switchMode = (nextMode: AuthMode) => {
    setError(null);
    setMode(nextMode);
  };

  const handleGoogleContinue = async () => {
    setError(null);
    setIsBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const idToken = await cred.user.getIdToken();

      const res = await apiFetch("/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken, rememberMe }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Google authentication failed.");
      }

      if (data.authenticated && data.user && data.token) {
        persistRememberedIdentifier(data.user.email || data.user.username || "");
        void syncVerifiedUserProfileToFirestore({
          username: data.user.username,
          displayName: data.user.displayName,
          authProvider: data.user.authProvider,
        }).catch(() => undefined);
        onAuthenticated(data.user, data.token);
        return;
      }

      if (data.needsSetup && data.setupToken) {
        setGoogleSetupToken(data.setupToken);
        setGoogleIdToken(idToken);
        setGoogleEmail(data.email || cred.user.email || "");
        setGoogleDisplayName(data.displayName || cred.user.displayName || "");
        setGoogleUsername(data.suggestedUsername || "");
        setGooglePassword("");
        setMode("google-setup");
        return;
      }

      throw new Error("Unexpected response from Google authentication.");
    } catch (err) {
      setError(formatFirebasePopupError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleSignInSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedId = loginIdentifier.trim();
    if (!trimmedId || !loginPassword) {
      setError("Please enter your username or Gmail and your password.");
      return;
    }

    setIsBusy(true);
    try {
      const res = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: trimmedId,
          password: loginPassword,
          rememberMe,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.user || !data.token) {
        throw new Error(data.error || "Sign in failed.");
      }
      persistRememberedIdentifier(trimmedId);
      onAuthenticated(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleSignUpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const email = signupEmail.trim();
    const username = signupUsername.trim();
    if (!email || !signupPassword || !username) {
      setError("Gmail, password, and username are all required.");
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
      setError("Username must be 3-24 characters using only letters, numbers, and underscores (_).");
      return;
    }
    if (signupPassword.length < 6) {
      setError("Password must be at least 6 characters long.");
      return;
    }

    setIsBusy(true);
    try {
      const res = await apiFetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password: signupPassword,
          username,
          rememberMe,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.user || !data.token) {
        throw new Error(data.error || "Account creation failed.");
      }
      persistRememberedIdentifier(email);
      onAuthenticated(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create account.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleGoogleSetupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const username = googleUsername.trim();
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
      setError("Username must be 3-24 characters using only letters, numbers, and underscores (_).");
      return;
    }
    if (googlePassword.length < 6) {
      setError("Please set a password of at least 6 characters so you can log in from any device.");
      return;
    }

    setIsBusy(true);
    try {
      const res = await apiFetch("/api/auth/complete-google-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          setupToken: googleSetupToken,
          idToken: googleIdToken,
          username,
          password: googlePassword,
          rememberMe,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.user || !data.token) {
        throw new Error(data.error || "Could not finish Google account setup.");
      }
      persistRememberedIdentifier(data.user.email || username);
      void syncVerifiedUserProfileToFirestore({
        username: data.user.username,
        displayName: data.user.displayName || googleDisplayName,
        authProvider: "google",
      }).catch(() => undefined);
      onAuthenticated(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to complete account setup.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleVerifyGmailForRecovery = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = recoverEmail.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("Please enter the Gmail address linked to your account.");
      return;
    }

    setIsBusy(true);
    try {
      const hintedProvider = new GoogleAuthProvider();
      hintedProvider.setCustomParameters({
        prompt: "select_account",
        login_hint: trimmedEmail,
      });
      const cred = await signInWithPopup(auth, hintedProvider);
      const idToken = await cred.user.getIdToken();

      const res = await apiFetch("/api/auth/recover-with-google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idToken,
          expectedEmail: trimmedEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not verify account ownership.");
      }
      setRecoveredUsername(data.username || "");
      setRecoveredEmailConfirmed(data.email || trimmedEmail);
      setRecoveryToken(data.recoveryToken || "");
      setRecoveryGoogleIdToken(idToken);
      setNewPassword("");
    } catch (err) {
      setError(formatFirebasePopupError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleCompletePasswordReset = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 6) {
      setError("New password must be at least 6 characters long.");
      return;
    }

    setIsBusy(true);
    try {
      const res = await apiFetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recoveryToken,
          idToken: recoveryGoogleIdToken,
          newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.user || !data.token) {
        throw new Error(data.error || "Could not reset password.");
      }
      persistRememberedIdentifier(data.user.email || recoveredEmailConfirmed || "");
      onAuthenticated(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Password reset failed.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleCopyUsername = async () => {
    if (!recoveredUsername) return;
    try {
      await navigator.clipboard.writeText(recoveredUsername);
      setCopiedUsername(true);
      setTimeout(() => setCopiedUsername(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-3 px-4 sm:px-6 py-3 sm:py-3.5">
          <div className="inline-flex items-baseline gap-2 min-w-0">
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
              Harclone Studio
            </span>
            <span className="hidden sm:inline text-[11px] font-medium text-slate-400 select-none whitespace-nowrap">
              · Tashfiq Ahsan Talha
            </span>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 shrink-0">
            <ShieldCheck className="h-4 w-4 text-blue-600 shrink-0" />
            <span className="sm:hidden">Sign in required</span>
            <span className="hidden sm:inline">Sign in required to access Studio</span>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-3.5 sm:px-6 py-6 sm:py-10">
        <div className="mx-auto w-full max-w-[1040px] grid grid-cols-1 lg:grid-cols-[1fr_440px] items-center gap-8 lg:gap-12">
          <section className="order-2 lg:order-1 flex flex-col gap-5 text-left">
            <div className="space-y-3">
              <p className="font-mono-num text-xs font-semibold uppercase tracking-wider text-blue-600">
                Harclone Studio · Herclone Voice Engine
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-tight">
                Clone vocal styles from any video and narrate in seconds.
              </h2>
              <p className="text-sm sm:text-base leading-relaxed text-slate-600 max-w-xl">
                Harclone Studio (Herclone Studio) extracts speaker pace, pitch, and vocal
                timbre from uploaded clips or public YouTube links so you can generate
                expressive Bangla, Hindi, English, and multilingual voiceovers with synced
                Shorts subtitles.
              </p>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
              <div className="rounded-xl border border-slate-200/90 bg-white p-4">
                <dt className="text-xs font-semibold text-slate-900">
                  Reference Video &amp; YouTube Cloning
                </dt>
                <dd className="mt-1 text-xs leading-relaxed text-slate-500">
                  Upload MP4/MP3/WAV clips or paste a YouTube URL to build custom vocal
                  profiles with noise reduction.
                </dd>
              </div>
              <div className="rounded-xl border border-slate-200/90 bg-white p-4">
                <dt className="text-xs font-semibold text-slate-900">
                  Bangla, Horror, Cartoon &amp; Celebrity Voices
                </dt>
                <dd className="mt-1 text-xs leading-relaxed text-slate-500">
                  Built-in Bangla Horror narration, multilingual creators, cartoon, and
                  public figure styles labeled by language.
                </dd>
              </div>
              <div className="rounded-xl border border-slate-200/90 bg-white p-4">
                <dt className="text-xs font-semibold text-slate-900">
                  Batch Script Queue &amp; ZIP Export
                </dt>
                <dd className="mt-1 text-xs leading-relaxed text-slate-500">
                  Import CSV/TXT scripts, track overall progress in real time, and download
                  all generated takes at once.
                </dd>
              </div>
              <div className="rounded-xl border border-slate-200/90 bg-white p-4">
                <dt className="text-xs font-semibold text-slate-900">
                  Waveform Trimmer &amp; Shorts Subtitles
                </dt>
                <dd className="mt-1 text-xs leading-relaxed text-slate-500">
                  Trim audio directly on the waveform and export word-by-word .SRT and .ASS
                  subtitles for Reels and Shorts.
                </dd>
              </div>
            </dl>
          </section>

          <div className="order-1 lg:order-2 w-full max-w-[440px] mx-auto">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-8 shadow-sm">
            {mode === "signin" && (
              <>
                <div className="mb-5 sm:mb-6">
                  <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                    Sign in to Harclone Studio
                  </h1>
                  <p className="mt-1.5 text-sm text-slate-500">
                    Access your voice models, YouTube cloning, and narration studio.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleGoogleContinue}
                  disabled={isBusy}
                  className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                >
                  {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleLogo />}
                  <span>Continue with Google</span>
                </button>

                <div className="relative my-5">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-white px-3 text-slate-400 font-medium">
                      or sign in with username or Gmail
                    </span>
                  </div>
                </div>

                {error && (
                  <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleSignInSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-identifier"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Username or Gmail
                    </label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="login-identifier"
                        name="username"
                        type="text"
                        autoComplete="username"
                        value={loginIdentifier}
                        onChange={(e) => setLoginIdentifier(e.target.value)}
                        placeholder="username or name@gmail.com"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1 mb-1.5">
                      <label
                        htmlFor="login-password"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setRecoverEmail(
                            loginIdentifier.includes("@") ? loginIdentifier.trim() : ""
                          );
                          setRecoveredUsername("");
                          setRecoveryToken("");
                          switchMode("recover");
                        }}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                      >
                        Forgot username or password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="login-password"
                        name="password"
                        type={showLoginPassword ? "text" : "password"}
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((v) => !v)}
                        aria-label={showLoginPassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showLoginPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setRememberMe(checked);
                        if (!checked) {
                          try {
                            localStorage.removeItem(SAVED_LOGIN_ID_KEY);
                          } catch {
                            // Ignore
                          }
                        }
                      }}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>Remember my sign-in info</span>
                  </label>

                  <button
                    type="submit"
                    disabled={isBusy}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    {isBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>Sign In</span>
                  </button>
                </form>

                <p className="mt-5 text-center text-xs text-slate-500">
                  First time visiting with Gmail?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("signup")}
                    className="font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    Create account
                  </button>
                </p>
              </>
            )}

            {mode === "signup" && (
              <>
                <div className="mb-6">
                  <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                    Create your account
                  </h1>
                  <p className="mt-1.5 text-sm text-slate-500">
                    First-time Gmail registration requires Gmail, password, and a unique username.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleGoogleContinue}
                  disabled={isBusy}
                  className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                >
                  {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleLogo />}
                  <span>Continue with Google</span>
                </button>

                <div className="relative my-5">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-white px-3 text-slate-400 font-medium">
                      or register with Gmail
                    </span>
                  </div>
                </div>

                {error && (
                  <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleSignUpSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="signup-email"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Gmail Address
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="signup-email"
                        type="email"
                        autoComplete="email"
                        value={signupEmail}
                        onChange={(e) => setSignupEmail(e.target.value)}
                        placeholder="yourname@gmail.com"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="signup-password"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="signup-password"
                        type={showSignupPassword ? "text" : "password"}
                        autoComplete="new-password"
                        value={signupPassword}
                        onChange={(e) => setSignupPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSignupPassword((v) => !v)}
                        aria-label={showSignupPassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showSignupPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="signup-username"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Username
                    </label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="signup-username"
                        type="text"
                        autoComplete="username"
                        value={signupUsername}
                        onChange={(e) => setSignupUsername(e.target.value)}
                        placeholder="e.g. tashfiq_studio"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      3–24 letters, numbers, or underscores. Next time, sign in with just username + password or Gmail.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={isBusy}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    {isBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>Create Account &amp; Enter Studio</span>
                  </button>
                </form>

                <p className="mt-5 text-center text-xs text-slate-500">
                  Already registered?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("signin")}
                    className="font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    Sign in
                  </button>
                </p>
              </>
            )}

            {mode === "google-setup" && (
              <>
                <button
                  type="button"
                  onClick={() => switchMode("signin")}
                  className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to Sign In</span>
                </button>

                <div className="mb-5">
                  <div className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 mb-3">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Google verified: {googleEmail}</span>
                  </div>
                  <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
                    Set your Username &amp; Password
                  </h1>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Finish setting up your profile so you can log in from any device with Google, Gmail, or just your username and password.
                  </p>
                </div>

                {error && (
                  <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleGoogleSetupSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="google-username"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Choose Username
                    </label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="google-username"
                        type="text"
                        value={googleUsername}
                        onChange={(e) => setGoogleUsername(e.target.value)}
                        placeholder="e.g. alex_voice"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="google-password"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Set Password
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="google-password"
                        type={showGooglePassword ? "text" : "password"}
                        autoComplete="new-password"
                        value={googlePassword}
                        onChange={(e) => setGooglePassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowGooglePassword((v) => !v)}
                        aria-label={showGooglePassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showGooglePassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isBusy}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    {isBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>Complete Setup &amp; Enter Studio</span>
                  </button>
                </form>
              </>
            )}

            {mode === "recover" && (
              <>
                <button
                  type="button"
                  onClick={() => switchMode("signin")}
                  className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to Sign In</span>
                </button>

                <div className="mb-5">
                  <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 mb-3">
                    <KeyRound className="h-4.5 w-4.5" />
                  </div>
                  <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
                    Recover Username or Password
                  </h1>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Enter your registered Gmail and verify ownership with Google to recover your username and set a new password.
                  </p>
                </div>

                {error && (
                  <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {!recoveryToken ? (
                  <form onSubmit={handleVerifyGmailForRecovery} className="space-y-4">
                    <div>
                      <label
                        htmlFor="recover-email"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Registered Gmail Address
                      </label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          id="recover-email"
                          type="email"
                          value={recoverEmail}
                          onChange={(e) => setRecoverEmail(e.target.value)}
                          placeholder="yourname@gmail.com"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isBusy}
                      className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                    >
                      {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleLogo />}
                      <span>Verify Gmail with Google</span>
                    </button>
                  </form>
                ) : (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-medium text-emerald-700 truncate">
                            Account found for {recoveredEmailConfirmed}
                          </div>
                          <div className="mt-1 text-sm font-bold text-slate-900 truncate">
                            Username: <span className="font-mono">@{recoveredUsername}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyUsername}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100/60 cursor-pointer"
                        >
                          {copiedUsername ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <form onSubmit={handleCompletePasswordReset} className="space-y-4">
                      <div>
                        <label
                          htmlFor="reset-new-password"
                          className="block text-xs font-semibold text-slate-700 mb-1.5"
                        >
                          New Password
                        </label>
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input
                            id="reset-new-password"
                            type={showNewPassword ? "text" : "password"}
                            autoComplete="new-password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Enter new password (min 6 chars)"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPassword((v) => !v)}
                            aria-label={showNewPassword ? "Hide password" : "Show password"}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {showNewPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={isBusy}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                      >
                        {isBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                        <span>Update Password &amp; Sign In</span>
                      </button>
                    </form>
                  </div>
                )}
              </>
            )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
