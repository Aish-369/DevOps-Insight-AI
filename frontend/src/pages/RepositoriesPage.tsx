import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { GitBranch, RefreshCw, Search } from "lucide-react";
import { useWorkspaceOverview } from "../hooks/useWorkspaceOverview";
import "./PlatformPages.css";

function formatDate(value: string | null): string {
  if (!value) return "Not synced";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
}

export default function RepositoriesPage() {
  const {
    teams,
    teamId,
    selectWorkspace,
    repositories,
    activeRepositories,
    activeRepositoryCount,
    totalRepositories,
    loadMoreRepositories,
    hasMoreRepositories,
    loading,
    error,
    refresh,
  } = useWorkspaceOverview();
  const [search, setSearch] = useState("");
  const [visibility, setVisibility] = useState("all");
  const [status, setStatus] = useState("active");

  const filteredRepositories = useMemo(() => {
    const query = search.trim().toLowerCase();
    return repositories.filter((repository) => {
      const matchesSearch = !query ||
        repository.full_name.toLowerCase().includes(query) ||
        (repository.default_branch ?? "").toLowerCase().includes(query);
      const matchesVisibility = visibility === "all" ||
        (visibility === "private" && repository.is_private) ||
        (visibility === "public" && !repository.is_private);
      const isActive = repository.active && !repository.archived;
      const matchesStatus = status === "all" ||
        (status === "active" && isActive) ||
        (status === "inactive" && !isActive);
      return matchesSearch && matchesVisibility && matchesStatus;
    });
  }, [repositories, search, visibility, status]);

  return (
    <main className="platform-page platform-wide">
      <header className="platform-header">
        <div>
          <p className="platform-eyebrow">DEVOPS INSIGHT AI / SOURCE CONTROL</p>
          <h1>Connected repositories</h1>
          <p>Repositories granted to this workspace through its GitHub App installation. Private and public repositories use the same authorized source of truth.</p>
        </div>
        <Link to="/dashboard">Back to dashboard</Link>
      </header>

      <section className="platform-card">
        <label htmlFor="repositories-team">Workspace</label>
        <select
          id="repositories-team"
          value={teamId}
          onChange={(event) => selectWorkspace(event.target.value)}
          disabled={loading || teams.length === 0}
        >
          {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
        </select>
        <div className="platform-actions">
          <button type="button" className="platform-secondary" onClick={refresh} disabled={loading}>
            <RefreshCw size={16} /> Refresh
          </button>
          <Link to="/integrations">Manage GitHub installation</Link>
          <Link to="/explore-repositories">Explore public repositories</Link>
        </div>
        {error && <p className="platform-error" role="alert">{error}</p>}
      </section>

      {teams.length === 0 && !loading ? (
        <section className="platform-card">
          <h2>No workspace available</h2>
          <p className="platform-muted">Create or join a workspace before connecting repositories.</p>
          <Link to="/teams">Open workspaces</Link>
        </section>
      ) : (
        <section className="platform-card">
          <div className="platform-run-heading">
            <div>
              <h2>Workspace repository inventory</h2>
              <p className="platform-muted">
                {loading ? "Loading repository inventory…" : activeRepositoryCount + " active of " + totalRepositories + " stored repository records"}
              </p>
            </div>
          </div>

          <div className="platform-actions">
            <label className="platform-search">
              <Search size={16} />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search repository or branch"
                aria-label="Search connected repositories"
              />
            </label>
            <label>
              <span className="platform-sr-only">Visibility</span>
              <select value={visibility} onChange={(event) => setVisibility(event.target.value)} aria-label="Filter by visibility">
                <option value="all">All visibility</option>
                <option value="private">Private</option>
                <option value="public">Public</option>
              </select>
            </label>
            <label>
              <span className="platform-sr-only">Repository status</span>
              <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by repository status">
                <option value="active">Active</option>
                <option value="inactive">Inactive / archived</option>
                <option value="all">All statuses</option>
              </select>
            </label>
          </div>

          {loading ? (
            <p className="platform-muted" role="status">Loading connected repositories…</p>
          ) : filteredRepositories.length === 0 ? (
            <div className="platform-empty-state">
              <GitBranch size={24} />
              <h3>{repositories.length === 0 ? "No connected repositories" : "No matching repositories"}</h3>
              <p className="platform-muted">
                {repositories.length === 0
                  ? "Connect a GitHub App installation and synchronize its repository inventory. Public username lookups do not create workspace connections."
                  : "Change the search or filters to see other repository records."}
              </p>
              {repositories.length === 0 && <Link to="/integrations">Connect GitHub App</Link>}
            </div>
          ) : (
            <div className="platform-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Repository</th>
                    <th>Visibility</th>
                    <th>Default branch</th>
                    <th>Status</th>
                    <th>Last synchronized</th>
                    <th>GitHub</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRepositories.map((repository) => {
                    const isActive = repository.active && !repository.archived;
                    return (
                      <tr key={repository.github_repo_id}>
                        <td><strong>{repository.full_name}</strong></td>
                        <td>{repository.is_private ? "Private" : "Public"}</td>
                        <td>{repository.default_branch ?? "—"}</td>
                        <td>
                          <span className={"platform-status " + (isActive ? "platform-status-success" : "platform-status-neutral")}>
                            {repository.archived ? "Archived" : isActive ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td>{formatDate(repository.last_synced_at)}</td>
                        <td><a href={"https://github.com/" + repository.full_name} target="_blank" rel="noreferrer">Open ↗</a></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {hasMoreRepositories && (
            <div className="platform-actions">
              <button type="button" className="platform-secondary" onClick={loadMoreRepositories} disabled={loading}>
                Load 100 more repositories
              </button>
            </div>
          )}
          {!hasMoreRepositories && totalRepositories > repositories.length && (
            <p className="platform-muted">The 1,000-repository display limit has been reached. Use search and filters to narrow the loaded inventory.</p>
          )}
          <p className="platform-muted">Repository visibility and status come from the synchronized GitHub App installation. This page does not infer access from a public GitHub username.</p>
        </section>
      )}
    </main>
  );
}
