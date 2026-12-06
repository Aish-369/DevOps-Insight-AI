import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, RefreshCw, Search, Workflow, XCircle } from "lucide-react";
import { useWorkspaceOverview } from "../hooks/useWorkspaceOverview";
import "./PlatformPages.css";

function runStatus(run: { status: string | null; conclusion: string | null }) {
  if (run.status !== "completed") {
    return { label: (run.status ?? "running").replaceAll("_", " "), className: "platform-status-running" };
  }
  if (run.conclusion === "success") return { label: "Success", className: "platform-status-success" };
  if (run.conclusion === "failure") return { label: "Failed", className: "platform-status-failure" };
  return { label: (run.conclusion ?? "Unknown").replaceAll("_", " "), className: "platform-status-neutral" };
}

function formatDate(value: string | null): string {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
}

export default function PipelinesPage() {
  const {
    teams,
    teamId,
    selectWorkspace,
    repositories,
    runs,
    totalRuns,
    successfulRuns,
    failedRuns,
    successRate,
    loading,
    error,
    refresh,
    loadMoreRuns,
    hasMoreRuns,
  } = useWorkspaceOverview();
  const [repositoryFilter, setRepositoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");

  const repositoryNames = useMemo(
    () => new Map(repositories.map((repository) => [
      repository.github_repo_id,
      repository.full_name,
    ])),
    [repositories],
  );

  const filteredRuns = useMemo(() => {
    const query = search.trim().toLowerCase();
    return runs.filter((run) => {
      const repositoryName = repositoryNames.get(run.github_repo_id) ?? "repository " + run.github_repo_id;
      const matchesRepository = repositoryFilter === "all" ||
        String(run.github_repo_id) === repositoryFilter;
      const matchesSearch = !query ||
        run.workflow_name.toLowerCase().includes(query) ||
        repositoryName.toLowerCase().includes(query) ||
        (run.head_branch ?? "").toLowerCase().includes(query);
      const status = runStatus(run);
      const matchesStatus = statusFilter === "all" ||
        (statusFilter === "success" && status.className === "platform-status-success") ||
        (statusFilter === "failure" && status.className === "platform-status-failure") ||
        (statusFilter === "running" && status.className === "platform-status-running") ||
        (statusFilter === "other" && status.className === "platform-status-neutral");
      return matchesRepository && matchesSearch && matchesStatus;
    });
  }, [runs, repositoryNames, repositoryFilter, statusFilter, search]);

  const latestRunning = runs.filter((run) => run.status !== "completed").length;

  return (
    <main className="platform-page platform-wide">
      <header className="platform-header">
        <div>
          <p className="platform-eyebrow">DEVOPS INSIGHT AI / CI-CD MONITORING</p>
          <h1>Pipelines</h1>
          <p>Workspace-scoped GitHub Actions runs synchronized by your GitHub App installation. Public username lookups are not used as workflow data.</p>
        </div>
        <Link to="/dashboard">Back to dashboard</Link>
      </header>

      <section className="platform-card">
        <label htmlFor="pipelines-team">Workspace</label>
        <select
          id="pipelines-team"
          value={teamId}
          onChange={(event) => {
            selectWorkspace(event.target.value);
            setRepositoryFilter("all");
            setStatusFilter("all");
            setSearch("");
          }}
          disabled={loading || teams.length === 0}
        >
          {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
        </select>
        <div className="platform-actions">
          <button type="button" className="platform-secondary" onClick={refresh} disabled={loading}>
            <RefreshCw size={16} /> Refresh
          </button>
          <Link to="/workflow-runs">Open workflow details and diagnostics</Link>
        </div>
        {error && <p className="platform-error" role="alert">{error}</p>}
      </section>

      {teams.length === 0 && !loading ? (
        <section className="platform-card">
          <h2>No workspace available</h2>
          <p className="platform-muted">Create or join a workspace to monitor its GitHub Actions pipelines.</p>
          <Link to="/teams">Open workspaces</Link>
        </section>
      ) : (
        <>
          <section className="platform-metric-grid" aria-label="Pipeline metrics">
            <article className="platform-metric-card">
              <Workflow size={20} />
              <span>Total workflow runs</span>
              <strong>{loading ? "…" : totalRuns}</strong>
            </article>
            <article className="platform-metric-card">
              <CheckCircle2 size={20} />
              <span>Successful runs</span>
              <strong>{loading ? "…" : successfulRuns}</strong>
            </article>
            <article className="platform-metric-card">
              <XCircle size={20} />
              <span>Failed runs</span>
              <strong>{loading ? "…" : failedRuns}</strong>
            </article>
            <article className="platform-metric-card">
              <RefreshCw size={20} />
              <span>Success rate</span>
              <strong>{loading ? "…" : successRate === null ? "—" : successRate.toFixed(1) + "%"}</strong>
            </article>
          </section>

          <section className="platform-card">
            <div className="platform-run-heading">
              <div>
                <h2>Workflow history</h2>
                <p className="platform-muted">
                  Showing {runs.length} of {totalRuns} stored runs. {latestRunning} of the loaded runs are not completed.
                </p>
              </div>
            </div>
            <div className="platform-filter-grid">
              <label>
                Search workflows
                <span className="platform-search">
                  <Search size={16} />
                  <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Workflow, repository or branch" />
                </span>
              </label>
              <label>
                Repository
                <select value={repositoryFilter} onChange={(event) => setRepositoryFilter(event.target.value)}>
                  <option value="all">All repositories</option>
                  {[...new Set(runs.map((run) => run.github_repo_id))].sort((a, b) => a - b).map((repositoryId) => (
                    <option key={repositoryId} value={String(repositoryId)}>
                      {repositoryNames.get(repositoryId) ?? "Repository " + repositoryId}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Status
                <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                  <option value="all">All statuses</option>
                  <option value="success">Successful</option>
                  <option value="failure">Failed</option>
                  <option value="running">In progress</option>
                  <option value="other">Other / cancelled</option>
                </select>
              </label>
            </div>

            {loading ? (
              <p className="platform-muted" role="status">Loading workspace workflow runs…</p>
            ) : filteredRuns.length === 0 ? (
              <div className="platform-empty-state">
                <Workflow size={24} />
                <h3>{runs.length === 0 ? "No workflow runs received" : "No matching workflow runs"}</h3>
                <p className="platform-muted">
                  {runs.length === 0
                    ? "Connect a GitHub App installation and verify its webhook configuration. Runs will appear after GitHub sends workflow events."
                    : "Change the search or filters to see other runs."}
                </p>
                {runs.length === 0 && <Link to="/integrations">Check GitHub integration</Link>}
              </div>
            ) : (
              <div className="platform-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Workflow</th>
                      <th>Repository</th>
                      <th>Branch</th>
                      <th>Run</th>
                      <th>Status</th>
                      <th>Updated</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRuns.map((run) => {
                      const status = runStatus(run);
                      return (
                        <tr key={run.github_run_id}>
                          <td><strong>{run.workflow_name}</strong></td>
                          <td>{repositoryNames.get(run.github_repo_id) ?? "Repository " + run.github_repo_id}</td>
                          <td>{run.head_branch ?? "—"}</td>
                          <td>#{run.run_number} · attempt {run.run_attempt}</td>
                          <td><span className={"platform-status " + status.className}>{status.label}</span></td>
                          <td>{formatDate(run.completed_at ?? run.run_started_at)}</td>
                          <td>
                            {run.html_url
                              ? <a href={run.html_url} target="_blank" rel="noreferrer">Open ↗</a>
                              : <Link to="/workflow-runs">Details</Link>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {hasMoreRuns && (
              <div className="platform-actions">
                <button type="button" className="platform-secondary" onClick={loadMoreRuns} disabled={loading}>
                  Load 100 more runs
                </button>
              </div>
            )}
            {!hasMoreRuns && totalRuns > runs.length && (
              <p className="platform-muted">The display limit of 1,000 runs has been reached. Use repository and status filters to narrow the loaded history.</p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
