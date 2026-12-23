
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
// Import icons supported by lucide-react.
import { Eye, EyeOff, ArrowRight } from "lucide-react";
import { getErrorMessage } from "../lib/errorMessage";
import { getSafeInternalPath } from "../lib/getSafeInternalPath";
import { supabase } from "../lib/supabase";
import { useAuthState } from "../components/auth/AuthContext";

export default function LoginPage() {
  // Store the form values and UI states.
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [error, setError] = useState("");
  const [checkingSession, setCheckingSession] = useState(true);

  const navigate = useNavigate();
  const { setSession } = useAuthState();
  const [searchParams] = useSearchParams();
  const nextPath = getSafeInternalPath(searchParams.get("next"), window.location.origin);

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (!sessionError && data.session) {
        navigate(nextPath, { replace: true });
        return;
      }
      setCheckingSession(false);
    }).catch(() => {
      if (active) setCheckingSession(false);
    });
    return () => { active = false; };
  }, [navigate, nextPath]);

  if (checkingSession) {
    return (
      <main className="login-screen">
        <section className="login-card">
          <div className="login-form-panel">
            <p role="status" aria-live="polite">Checking your session…</p>
          </div>
        </section>
      </main>
    );
  }

  // Sign in with the user's Supabase account.
  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const { data: loginData, error: loginError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (loginError) throw loginError;
      if (!loginData.session) throw new Error('Sign-in completed without an active session. Please try again.');
      // Publish the confirmed session before navigating so ProtectedRoute never
      // evaluates the destination against the previous signed-out snapshot.
      setSession(loginData.session);
      navigate(nextPath, { replace: true });
    } catch (loginError: unknown) {
      setError(getErrorMessage(loginError, "Unable to sign in. Please try again."));
    } finally {
      setLoading(false);
    }
  }

  // Sign in using a GitHub account.
  async function handleGithubLogin() {
    setError("");
    setOauthLoading(true);

    try {
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "github",
        options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}` },
      });
      if (oauthError) throw oauthError;
    } catch (oauthError: unknown) {
      setError(getErrorMessage(oauthError, "Unable to start GitHub sign-in. Please try again."));
    } finally {
      setOauthLoading(false);
    }
  }

  return (
    <main className="login-screen">
      <section className="login-card">
        {/* Left side: soft illustration and minimal branding. */}
        <div className="login-visual">
          <div className="visual-glow visual-glow-one" />
          <div className="visual-glow visual-glow-two" />

          <Link to="/login" className="brand">
            <span className="brand-icon">D</span>
            <span>DevOps Insight</span>
          </Link>

          <div className="visual-content">
            <div className="illustration">
              <div className="orbit orbit-one" />
              <div className="orbit orbit-two" />

              <div className="cloud-shape">
                <div className="cloud-dot dot-one" />
                <div className="cloud-dot dot-two" />
                <div className="cloud-dot dot-three" />
              </div>

              <div className="floating-tile tile-code">
                <span>{"</>"}</span>
              </div>

              <div className="floating-tile tile-check">
                <span>✓</span>
              </div>

              <div className="floating-tile tile-branch">
                <svg
                  width={22}
                  height={22}
                  viewBox="0 0 16 16"
                  fill="currentColor"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
                </svg>
              </div>

              <div className="base-platform">
                <div className="platform-line" />
                <div className="platform-line short-line" />
                <div className="platform-status">
                  <span />
                  All systems ready
                </div>
              </div>
            </div>

            <div className="visual-caption">
              <h1>Everything in one place.</h1>
              <p>One simple space for your development workflow.</p>
            </div>
          </div>

          <div className="visual-footer">
            <span className="footer-dot" />
            Built for teams that build
          </div>
        </div>

        {/* Right side: simple login form. */}
        <div className="login-form-panel">
          <div className="mobile-brand">
            <span className="brand-icon">D</span>
            <span>DevOps Insight</span>
          </div>

          <div className="form-heading">
            <span className="welcome-label">WELCOME BACK</span>
            <h2>Sign in</h2>
            <p>Enter your details to continue.</p>
          </div>

          <form onSubmit={handleLogin} className="login-form">
            <label htmlFor="email">Email address</label>
            <input
              id="email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />

            <div className="password-label-row">
              <label htmlFor="password">Password</label>
              <Link to="/signup">Create account</Link>
            </div>

            <div className="password-input-wrap">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                placeholder="Enter your password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />

              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>

            <p className="forgot-password-row">
              <Link className="forgot-password-link" to="/forgot-password">Forgot password?</Link>
            </p>
            {error && <p className="login-error" role="alert">{error}</p>}

            <button type="submit" className="sign-in-button" disabled={loading || oauthLoading}>
              {loading ? "Signing in..." : "Sign in"}
              {!loading && <ArrowRight size={18} />}
            </button>
          </form>

          <div className="form-divider">
            <span />
            <p>or continue with</p>
            <span />
          </div>

          <button
            type="button"
            className="github-button"
            onClick={handleGithubLogin}
            disabled={loading || oauthLoading}
            aria-busy={oauthLoading}
          >
            <svg
                  width={18}
                  height={18}
                  viewBox="0 0 16 16"
                  fill="currentColor"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
                </svg>
            {oauthLoading ? "Connecting…" : "Continue with GitHub"}
          </button>

          <p className="signup-note">
            New here? <Link to="/signup">Create an account</Link>
          </p>

          <p className="privacy-note">
            Secure sign-in · Your workspace awaits
          </p>
        </div>
      </section>
    </main>
  );
}
