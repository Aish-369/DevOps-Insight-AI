import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Activity,
  Bell,
  GitBranch,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  RefreshCw,
  Settings,
  ShieldCheck,
  Users,
  Workflow,
} from "lucide-react";

import { supabase } from "../lib/supabase";
import { useWorkspaceOverview } from "../hooks/useWorkspaceOverview";
import "../styles/DashboardPage.css";

function formatDate(value: string | null): string {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
}

function formatDuration(value: number | null): string {
  if (value === null) return "—";
  const seconds = Math.round(value / 1000);
  if (seconds < 60) return seconds + "s";
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return minutes + "m " + remainingSeconds + "s";
}

function statusLabel(status: string | null, conclusion: string | null): string {
  if (conclusion) return conclusion.replaceAll("_", " ");
  return (status ?? "unknown").replaceAll("_", " ");
}

function statusClass(status: string | null, conclusion: string | null): string {
  if (status !== "completed") return "running";
  if (conclusion === "success") return "success";
  if (conclusion === "failure") return "failure";
  return "neutral";
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const [userName, setUserName] = useState("Developer");
  const [logoutError, setLogoutError] = useState("");

  const {
    teams,
    teamId,
    selectedTeam,
    selectWorkspace,
    refresh,
    loading,
    error,
    activeRepositories,
    activeRepositoryCount,
    totalRepositories,
    repositories,
    activeInstallations,
    runs,
    analyses,
    alerts,
    totalRuns,
    successRate,
    activeAlerts,
    averageDurationMs,
  } = useWorkspaceOverview();

  const repositoryNames = useMemo(
    () => new Map(repositories.map((repository) => [
      repository.github_repo_id,
      repository.full_name,
    ])),
    [repositories],
  );

  const recentRuns = runs.slice(0, 5);
  const recentFailures = runs.filter((run) =>
    run.status === "completed" && run.conclusion === "failure"
  ).slice(0, 5);

  useEffect(() => {
    let active = true;
    async function loadUser() {
      const { data, error: userError } = await supabase.auth.getUser();
      if (userError || !data.user || !active) return;
      const fullName = data.user.user_metadata?.full_name;
      const emailName = data.user.email?.split("@")[0];
      setUserName(fullName || emailName || "Developer");
    }
    void loadUser();
    return () => {
      active = false;
    };
  }, []);

  async function handleLogout() {
    setLogoutError("");
    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;
      navigate("/login", { replace: true });
    } catch (signOutError: unknown) {
      setLogoutError(
        signOutError instanceof Error
          ? signOutError.message
          : "Unable to sign out. Please try again.",
      );
    }
  }

  const stats = [
    { label: "Active repositories", value: loading ? "…" : error ? "—" : String(activeRepositoryCount), icon: GitBranch },
    { label: "Workflow runs", value: loading ? "…" : error ? "—" : String(totalRuns), icon: Workflow },
    { label: "Success rate", value: loading ? "…" : error ? "—" : successRate === null ? "—" : successRate.toFixed(1) + "%", icon: Activity },
    { label: "Active alerts", value: loading ? "…" : error ? "—" : String(activeAlerts), icon: Bell },
  ];

  return (
    <div className="dashboard-layout">
      <aside className="dashboard-sidebar">
        <h2 className="dashboard-brand">DevOps Insight AI</h2>
        <nav className="dashboard-nav" aria-label="Main navigation">
          <Link to="/dashboard" className="dashboard-nav-item active">
            <LayoutDashboard size={19} /><span>Overview</span>
          </Link>
          <Link to="/repositories" className="dashboard-nav-item">
            <GitBranch size={19} /><span>Repositories</span>
          </Link>
          <Link to="/pipelines" className="dashboard-nav-item">
            <Workflow size={19} /><span>Pipelines</span>
          </Link>
          <Link to="/activity" className="dashboard-nav-item">
            <Activity size={19} /><span>Activity Audit</span>
          </Link>
          <Link to="/teams" className="dashboard-nav-item">
            <Users size={19} /><span>Teams</span>
          </Link>
          <Link to="/integrations" className="dashboard-nav-item">
            <GitBranch size={19} /><span>GitHub App</span>
          </Link>
          <Link to="/workflow-runs" className="dashboard-nav-item">
            <Workflow size={19} /><span>Workflow Runs</span>
          </Link>
          <Link to="/team-chat" className="dashboard-nav-item">
            <MessageCircle size={19} /><span>Team Chat</span>
          </Link>
          <Link to="/settings/alerts" className="dashboard-nav-item">
            <Bell size={19} /><span>Alerts</span>
          </Link>
          <Link to="/settings/account" className="dashboard-nav-item">
            <Settings size={19} /><span>Account settings</span>
          </Link>
        </nav>
        <button type="button" className="dashboard-logout" onClick={handleLogout}>
          <LogOut size={19} />Sign out
        </button>
        {logoutError && <p role="alert" className="signup-error">{logoutError}</p>}
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-header">
          <div className="dashboard-header-row">
            <div>
              <p className="dashboard-eyebrow">WORKSPACE OVERVIEW</p>
              <h1 className="dashboard-title">Welcome back, {userName}!</h1>
              <p className="dashboard-description">
                Real GitHub App activity, workflow health and diagnostics for your selected workspace.
              </p>
            </div>
            <div className="dashboard-workspace-controls">
              <label htmlFor="dashboard-workspace">Workspace</label>
              <select
                id="dashboard-workspace"
                value={teamId}
                onChange={(event) => selectWorkspace(event.target.value)}
                disabled={loading || teams.length === 0}
              >
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>{team.name}</option>
                ))}
              </select>
              <button type="button" onClick={refresh} disabled={loading} aria-label="Refresh workspace dashboard">
                <RefreshCw size={17} className={loading ? "activity-spinning" : ""} />
              </button>
            </div>
          </div>
          {selectedTeam && (
            <p className="dashboard-description">
              Your role: <strong>{selectedTeam.role}</strong>
            </p>
          )}
        </header>

        {error && <p className="dashboard-error" role="alert">{error}</p>}

        {!loading && !error && teams.length === 0 && (
          <section className="dashboard-panel">
            <div className="dashboard-empty-icon"><Users size={26} /></div>
            <h2 className="dashboard-panel-title">Create your first workspace</h2>
            <p className="dashboard-panel-text">
              Workspace repositories, workflow history and diagnostics will appear here after you create a workspace and connect GitHub.
            </p>
            <Link to="/teams" className="dashboard-github-link">Create workspace</Link>
          </section>
        )}

        {teams.length > 0 && (
          <>
            <section className="dashboard-stats" aria-label="Workspace metrics">
              {stats.map((stat) => {
                const Icon = stat.icon;
                return (
                  <article className="dashboard-stat-card" key={stat.label}>
                    <div className="dashboard-stat-icon"><Icon size={22} /></div>
                    <p className="dashboard-stat-label">{stat.label}</p>
                    <p className="dashboard-stat-value">{stat.value}</p>
                  </article>
                );
              })}
            </section>

            <section className="dashboard-panel">
              <div className="dashboard-empty-icon"><GitBranch size={26} /></div>
              <h2 className="dashboard-panel-title">Connected GitHub repositories</h2>
              {loading ? (
                <p className="dashboard-panel-text" role="status">Loading workspace repositories…</p>
              ) : activeInstallations.length === 0 ? (
                <>
                  <p className="dashboard-panel-text">
                    No GitHub App installation is connected to this workspace. Public GitHub username lookups are not counted as connected repositories.
                  </p>
                  <Link to="/integrations" className="dashboard-github-link">Connect GitHub App</Link>
                </>
              ) : (
                <>
                  <p className="dashboard-panel-text">
                    {activeRepositoryCount} active repositories across {activeInstallations.length} active GitHub installation{activeInstallations.length === 1 ? "" : "s"}.
                    {totalRepositories > activeRepositoryCount ? " Inactive or archived repository records are excluded from this count." : ""}
                  </p>
                  <div className="dashboard-activity-list">
                    {activeRepositories.slice(0, 5).map((repository) => (
                      <article className="dashboard-activity-item" key={repository.github_repo_id}>
                        <div className="dashboard-activity-icon"><GitBranch size={18} /></div>
                        <div className="dashboard-activity-content">
                          <p className="dashboard-activity-message">{repository.full_name}</p>
                          <p className="dashboard-activity-meta">
                            {repository.is_private ? "Private" : "Public"} · {repository.default_branch ?? "Default branch unavailable"}
                          </p>
                        </div>
                      </article>
                    ))}
                  </div>
                  <Link to="/repositories" className="dashboard-github-link">View connected repositories</Link>
                </>
              )}
            </section>

            <section className="dashboard-panel">
              <div className="dashboard-activity-heading">
                <div>
                  <h2 className="dashboard-panel-title">Recent workflow activity</h2>
                  <p className="dashboard-panel-text">Latest persisted GitHub Actions runs for this workspace.</p>
                </div>
                <Workflow size={20} />
              </div>
              {loading ? (
                <p className="dashboard-panel-text" role="status">Loading workflow activity…</p>
              ) : recentRuns.length === 0 ? (
                <p className="dashboard-panel-text">
                  No workflow runs have been received yet. Verify the GitHub App installation and webhook configuration.
                </p>
              ) : (
                <div className="dashboard-activity-list">
                  {recentRuns.map((run) => (
                    <article className="dashboard-activity-item" key={run.github_run_id}>
                      <div className="dashboard-activity-icon"><Workflow size={18} /></div>
                      <div className="dashboard-activity-content">
                        <p className="dashboard-activity-message">{run.workflow_name} · {repositoryNames.get(run.github_repo_id) ?? "Repository " + run.github_repo_id}</p>
                        <p className="dashboard-activity-meta">
                          #{run.run_number} · {run.head_branch ?? "Unknown branch"} · {formatDate(run.completed_at ?? run.run_started_at)}
                        </p>
                        <span className={"dashboard-run-status " + statusClass(run.status, run.conclusion)}>
                          {statusLabel(run.status, run.conclusion)}
                        </span>
                        {run.html_url && (
                          <a className="dashboard-commit-link" href={run.html_url} target="_blank" rel="noreferrer">
                            Open workflow run
                          </a>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
              <Link to="/workflow-runs" className="dashboard-github-link">View all workflow runs</Link>
            </section>

            <section className="dashboard-panel">
              <div className="dashboard-activity-heading">
                <div>
                  <h2 className="dashboard-panel-title">Recent failures</h2>
                  <p className="dashboard-panel-text">Only completed failures persisted by the GitHub webhook pipeline.</p>
                </div>
                <Activity size={20} />
              </div>
              {loading ? (
                <p className="dashboard-panel-text" role="status">Loading failures…</p>
              ) : recentFailures.length === 0 ? (
                <p className="dashboard-panel-text">No failed workflow runs are recorded in the latest 100 runs.</p>
              ) : (
                <div className="dashboard-activity-list">
                  {recentFailures.map((run) => (
                    <article className="dashboard-activity-item" key={run.github_run_id}>
                      <div className="dashboard-activity-icon"><Activity size={18} /></div>
                      <div className="dashboard-activity-content">
                        <p className="dashboard-activity-message">{run.workflow_name}</p>
                        <p className="dashboard-activity-meta">
                          {repositoryNames.get(run.github_repo_id) ?? "Repository " + run.github_repo_id} · {run.head_branch ?? "Unknown branch"} · {formatDate(run.completed_at)}
                        </p>
                        <Link className="dashboard-commit-link" to="/workflow-runs">Review failure and diagnostics</Link>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="dashboard-panel">
              <div className="dashboard-activity-heading">
                <div>
                  <h2 className="dashboard-panel-title">Latest diagnoses</h2>
                  <p className="dashboard-panel-text">Stored analysis results linked to actual workflow runs.</p>
                </div>
                <ShieldCheck size={20} />
              </div>
              {loading ? (
                <p className="dashboard-panel-text" role="status">Loading diagnoses…</p>
              ) : analyses.length === 0 ? (
                <p className="dashboard-panel-text">No failure diagnoses have been recorded for this workspace.</p>
              ) : (
                <div className="dashboard-activity-list">
                  {analyses.map((analysis) => (
                    <article className="dashboard-activity-item" key={analysis.id}>
                      <div className="dashboard-activity-icon"><ShieldCheck size={18} /></div>
                      <div className="dashboard-activity-content">
                        <p className="dashboard-activity-message">{analysis.category ?? "Failure analysis"} · Run #{analysis.github_run_id}</p>
                        <p className="dashboard-activity-meta">{analysis.confidence ?? "Unknown"} confidence · {formatDate(analysis.created_at)}</p>
                        <p className="dashboard-panel-text">{analysis.cause ?? "No root-cause summary was stored."}</p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
              <Link to="/workflow-runs" className="dashboard-github-link">Open diagnostics</Link>
            </section>

            <section className="dashboard-panel">
              <div className="dashboard-activity-heading">
                <div>
                  <h2 className="dashboard-panel-title">Notification status</h2>
                  <p className="dashboard-panel-text">
                    {activeAlerts} queued, processing, failed or uncertain deliveries. Average run duration across the latest 100 runs: {formatDuration(averageDurationMs)}.
                  </p>
                </div>
                <Bell size={20} />
              </div>
              {loading ? (
                <p className="dashboard-panel-text" role="status">Loading notification status…</p>
              ) : alerts.length === 0 ? (
                <p className="dashboard-panel-text">No alert delivery records are available for this workspace.</p>
              ) : (
                <div className="dashboard-activity-list">
                  {alerts.slice(0, 5).map((alert) => (
                    <article className="dashboard-activity-item" key={alert.id}>
                      <div className="dashboard-activity-icon"><Bell size={18} /></div>
                      <div className="dashboard-activity-content">
                        <p className="dashboard-activity-message">{alert.kind} alert · Run #{alert.github_run_id}</p>
                        <p className="dashboard-activity-meta">{alert.status.replaceAll("_", " ")} · {formatDate(alert.created_at)}</p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
              <Link to="/settings/alerts" className="dashboard-github-link">Manage alerts</Link>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
