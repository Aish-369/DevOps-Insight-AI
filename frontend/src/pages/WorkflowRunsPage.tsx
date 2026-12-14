import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { MessageCircle, RefreshCw, Search, Workflow } from "lucide-react";
import { supabase } from "../lib/supabase";
import { resolveActiveWorkspaceId, saveActiveWorkspaceId } from "../lib/workspaceSelection.js";
import { createRequestSequence } from "../lib/requestSequence";
import "./PlatformPages.css";

type Team = { id: string; name: string; role: string };
type Run = {
  github_run_id: number;
  team_id: string;
  github_repo_id: number;
  workflow_name: string;
  run_number: number;
  run_attempt: number;
  head_branch: string | null;
  head_sha: string | null;
  event: string | null;
  status: string | null;
  conclusion: string | null;
  html_url: string | null;
  run_started_at: string | null;
  completed_at: string | null;
};
type Repository = { github_repo_id: number; full_name: string };
type Job = {
  github_job_id: number;
  github_run_id: number;
  name: string;
  status: string | null;
  conclusion: string | null;
  failed_step_name: string | null;
  started_at: string | null;
  completed_at: string | null;
};
type Analysis = {
  id: string;
  github_run_id: number;
  github_job_id: number | null;
  category: string | null;
  cause: string | null;
  confidence: "high" | "medium" | "low" | null;
  fix_steps: string[];
  evidence: string[];
  fix_validation: FixValidation | null;
  created_at: string;
};

type FixValidation = {
  status: "blocked" | "review_required" | "no_recommendation";
  evidence_verified: string[];
  blocked_steps: string[];
  review_required_steps: string[];
  limitation: string;
};

type RootCauseComparison = {
  current_run_id: number;
  previous_successful_run_id: number | null;
  comparable_baseline: boolean;
  changed_commit: boolean | null;
  changed_files: string[];
  error_evidence: string[];
  hypotheses: Array<{
    hypothesis: string;
    supporting_evidence: string[];
    contradicting_evidence: string[];
    commit_sha: string | null;
    changed_files: string[];
    confidence: "low" | "medium";
    recommended_next_investigation: string;
  }>;
  limitation: string | null;
};

function statusClass(run: Run): string {
  if (run.status !== "completed") return "platform-status-running";
  if (run.conclusion === "success") return "platform-status-success";
  if (run.conclusion === "failure") return "platform-status-failure";
  return "platform-status-neutral";
}

export default function WorkflowRunsPage() {
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamId, setTeamId] = useState("");
  const [currentUserId, setCurrentUserId] = useState("");
  const [runs, setRuns] = useState<Run[]>([]);
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [analyses, setAnalyses] = useState<Analysis[]>([]);
  const [rootCauseComparisons, setRootCauseComparisons] = useState<Record<number, RootCauseComparison>>({});
  const [fixValidations, setFixValidations] = useState<Record<number, FixValidation>>({});
  const [loading, setLoading] = useState(true);
  const [analyzingKey, setAnalyzingKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const requestSequence = useRef(createRequestSequence());
  const activeTeamId = useRef(teamId);
  const repositoryNames = useMemo(
    () => new Map(repositories.map((repository) => [repository.github_repo_id, repository.full_name])),
    [repositories],
  );

  const loadData = useCallback(async () => {
    const requestId = requestSequence.current.start();
    const isCurrentRequest = () => requestSequence.current.isCurrent(requestId);
    setLoading(true);
    setError("");
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (!isCurrentRequest()) return;
      if (authError || !authData.user) throw new Error("Your sign-in session has expired.");
      setCurrentUserId(authData.user.id);

      const [{ data: teamRows, error: teamsError }, { data: membershipRows, error: membershipError }] = await Promise.all([
        supabase.from("teams").select("id,name").order("created_at", { ascending: true }),
        supabase.from("team_members").select("team_id,role").eq("user_id", authData.user.id),
      ]);
      if (teamsError) throw teamsError;
      if (membershipError) throw membershipError;
      if (!isCurrentRequest()) return;
      const roleByTeam = new Map((membershipRows ?? []).map((row) => [row.team_id, row.role]));
      const loadedTeams = (teamRows ?? []).map((team) => ({
        id: team.id,
        name: team.name,
        role: String(roleByTeam.get(team.id) ?? "member"),
      }));
      setTeams(loadedTeams);
      const selectedTeamId = resolveActiveWorkspaceId(authData.user.id, teamId, loadedTeams) ?? "";
      if (selectedTeamId !== activeTeamId.current) {
        activeTeamId.current = selectedTeamId;
        setTeamId(selectedTeamId);
        setRuns([]);
        setRepositories([]);
        setJobs([]);
        setAnalyses([]);
        if (selectedTeamId) return;
      }
      saveActiveWorkspaceId(authData.user.id, selectedTeamId || null);

      if (!selectedTeamId) {
        setRuns([]);
        setRepositories([]);
        setJobs([]);
        setAnalyses([]);
        return;
      }

      const [
        { data: runRows, error: runsError },
        { data: repositoryRows, error: repositoryError },
        { data: jobRows, error: jobsError },
        { data: analysisRows, error: analysisError },
      ] = await Promise.all([
        supabase.from("workflow_runs").select("github_run_id,team_id,github_repo_id,workflow_name,run_number,run_attempt,head_branch,head_sha,event,status,conclusion,html_url,run_started_at,completed_at")
          .eq("team_id", selectedTeamId).order("run_started_at", { ascending: false }).limit(100),
        supabase.from("team_repositories").select("github_repo_id,full_name").eq("team_id", selectedTeamId),
        supabase.from("workflow_jobs").select("github_job_id,github_run_id,name,status,conclusion,failed_step_name,started_at,completed_at")
          .eq("team_id", selectedTeamId).order("started_at", { ascending: true }).limit(500),
        supabase.from("failure_analyses").select("id,github_run_id,github_job_id,category,cause,confidence,fix_steps,evidence,fix_validation,created_at")
          .eq("team_id", selectedTeamId).order("created_at", { ascending: false }).limit(100),
      ]);
      if (runsError) throw runsError;
      if (repositoryError) throw repositoryError;
      if (jobsError) throw jobsError;
      if (analysisError) throw analysisError;
      if (!isCurrentRequest()) return;
      setRuns((runRows ?? []) as Run[]);
      setRepositories((repositoryRows ?? []) as Repository[]);
      setJobs((jobRows ?? []) as Job[]);
      setAnalyses((analysisRows ?? []) as Analysis[]);
      const restoredFixValidations: Record<number, FixValidation> = {};
      const seenRunIds = new Set<number>();
      for (const row of analysisRows ?? []) {
        if (row.github_job_id !== null) continue;
        const runId = Number(row.github_run_id);
        if (seenRunIds.has(runId)) continue;
        seenRunIds.add(runId);
        if (row.fix_validation) {
          restoredFixValidations[runId] = row.fix_validation as FixValidation;
        }
      }
      setFixValidations(restoredFixValidations);
    } catch (loadError) {
      if (!isCurrentRequest()) return;
      setRuns([]);
      setRepositories([]);
      setJobs([]);
      setAnalyses([]);
      setError(loadError instanceof Error ? loadError.message : "Unable to load workflow history.");
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    let active = true;
    const sequence = requestSequence.current;
    queueMicrotask(() => {
      if (active) void loadData();
    });
    return () => {
      active = false;
      sequence.invalidate();
    };
  }, [loadData]);

  async function analyze(runId: number, jobId?: number) {
    const requestedTeamId = teamId;
    const requestKey = jobId === undefined ? "run:" + runId : "job:" + jobId;
    setAnalyzingKey(requestKey);
    setError("");
    setNotice("");
    try {
      const { data, error: requestError } = await supabase.functions.invoke("analyze-failed-run", {
        body: { team_id: requestedTeamId, run_id: runId, ...(jobId === undefined ? {} : { job_id: jobId }) },
      });
      if (requestError) throw requestError;
      if (activeTeamId.current !== requestedTeamId) return;
      if (!data?.ok || !data.analysis) throw new Error("The analysis did not complete.");
      if (jobId === undefined && data.fix_validation) {
        setFixValidations((current) => ({ ...current, [runId]: data.fix_validation as FixValidation }));
      }
      if (data.root_cause_comparison) {
        setRootCauseComparisons((current) => ({
          ...current,
          [runId]: data.root_cause_comparison as RootCauseComparison,
        }));
      }
      setNotice(data.reused
        ? "An existing analysis was reused."
        : jobId === undefined
          ? "Workflow failure diagnostics completed."
          : "Job-specific failure diagnostics completed.");
      await loadData();
    } catch (requestError) {
      if (activeTeamId.current === requestedTeamId) {
        setError(requestError instanceof Error ? requestError.message : "Failure diagnostics are not available.");
      }
    } finally {
      if (activeTeamId.current === requestedTeamId) setAnalyzingKey(null);
    }
  }

  return (
    <main className="platform-page platform-wide">
      <header className="platform-header">
        <div>
          <p className="platform-eyebrow">DEVOPS INSIGHT AI / MONITORING</p>
          <h1>Workflow runs</h1>
          <p>Team-scoped GitHub Actions history, job outcomes and evidence-based failure analysis.</p>
        </div>
        <Link to="/dashboard">Back to workspace</Link>
      </header>
      <section className="platform-card">
        <label htmlFor="workflow-team">Workspace</label>
        <select id="workflow-team" value={teamId} onChange={(event) => { const nextId = event.target.value; activeTeamId.current = nextId; requestSequence.current.invalidate(); setTeamId(nextId); setRuns([]); setRepositories([]); setJobs([]); setAnalyses([]); setRootCauseComparisons({}); setFixValidations({}); setAnalyzingKey(null); setError(""); setNotice(""); setLoading(true); saveActiveWorkspaceId(currentUserId, nextId || null); }} disabled={loading || teams.length === 0}>
          {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
        </select>
        <div className="platform-actions">
          <button type="button" className="platform-secondary" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw size={16} /> Refresh
          </button>
        </div>
        {error && <p className="platform-error" role="alert">{error}</p>}
        {notice && <p className="platform-success" role="status">{notice}</p>}
      </section>
      <section className="platform-card">
        <h2><Workflow size={18} /> Recent workflow activity</h2>
        {loading ? <p role="status">Loading workflow runs…</p> : runs.length === 0 ? (
          <p className="platform-muted">No workflow runs have been received for this workspace yet. Connect a GitHub App installation and configure its webhook. When a workflow fails, use Discuss incident on that run to open its private team chat.</p>
        ) : runs.map((run) => {
          const runAnalysis = analyses.find((item) => item.github_run_id === run.github_run_id && item.github_job_id === null);
          const runJobs = jobs.filter((job) => job.github_run_id === run.github_run_id);
          const runFailed = run.status === "completed" && run.conclusion !== "success";
          return (
            <article className="platform-run-card" key={run.github_run_id}>
              <div className="platform-run-heading">
                <div>
                  <strong>{run.workflow_name}</strong>
                  <p>{repositoryNames.get(run.github_repo_id) ?? "Repository " + run.github_repo_id} · #{run.run_number} · {run.head_branch ?? "unknown branch"}</p>
                  <small>{run.completed_at ? new Date(run.completed_at).toLocaleString() : run.run_started_at ? new Date(run.run_started_at).toLocaleString() : "Date unavailable"}</small>
                </div>
                <span className={"platform-status " + statusClass(run)}>{run.conclusion ?? run.status ?? "unknown"}</span>
              </div>
              <div className="platform-actions">
                {run.html_url && <a href={run.html_url} target="_blank" rel="noreferrer">Open run ↗</a>}
                {runFailed && (
                  <>
                  <Link className="platform-chat-link" to={"/incident-chat/" + run.team_id + "/" + run.github_run_id}>
                    <MessageCircle size={15} /> Discuss incident
                  </Link>
                  <button type="button" onClick={() => void analyze(run.github_run_id)} disabled={analyzingKey === "run:" + run.github_run_id}>
                    <Search size={15} /> {analyzingKey === "run:" + run.github_run_id ? "Analyzing…" : runAnalysis ? "Re-analyze workflow" : "Analyze workflow"}
                  </button>
                  </>
                )}
              </div>
              {runJobs.length > 0 && (
                <div className="platform-job-list">
                  <h3>Workflow jobs</h3>
                  {runJobs.map((job) => {
                    const jobAnalysis = analyses.find((item) =>
                      item.github_run_id === run.github_run_id && item.github_job_id === job.github_job_id
                    );
                    const jobFailed = job.conclusion === "failure";
                    const jobKey = "job:" + job.github_job_id;
                    return (
                      <div className="platform-list-row" key={job.github_job_id}>
                        <div>
                          <strong>{job.name}</strong>
                          <p>
                            {job.conclusion ?? job.status ?? "unknown"}
                            {job.failed_step_name ? " · Failed step: " + job.failed_step_name : ""}
                          </p>
                          {jobAnalysis && (
                            <div className="platform-analysis">
                              <strong>{jobAnalysis.category ?? "Failure analysis"}</strong>
                              <span className="platform-status platform-status-neutral">{jobAnalysis.confidence ?? "unknown"} confidence</span>
                              <p>{jobAnalysis.cause}</p>
                              {jobAnalysis.evidence?.length > 0 && (
                                <>
                                  <h4>Exact log evidence</h4>
                                  <ul>{jobAnalysis.evidence.map((item, index) => <li key={index}><code>{item}</code></li>)}</ul>
                                </>
                              )}
                              {jobAnalysis.fix_steps?.length > 0 && (
                                <>
                                  <h4>How to fix</h4>
                                  <ol>{jobAnalysis.fix_steps.map((item, index) => <li key={index}>{item}</li>)}</ol>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                        {jobFailed && (
                          <button type="button" onClick={() => void analyze(run.github_run_id, job.github_job_id)} disabled={analyzingKey === jobKey}>
                            <Search size={14} /> {analyzingKey === jobKey ? "Analyzing…" : jobAnalysis ? "Re-analyze job" : "Diagnose job"}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {fixValidations[run.github_run_id] && (
                <section className="platform-analysis" aria-label="AI fix validation">
                  <h3>Fix safety validation</h3>
                  <span className="platform-status platform-status-neutral">
                    {fixValidations[run.github_run_id].status === "blocked" ? "Blocked — unsafe or unsupported" : fixValidations[run.github_run_id].status === "no_recommendation" ? "No safe fix proposed" : "Human review required"}
                  </span>
                  <p>{fixValidations[run.github_run_id].limitation}</p>
                  {fixValidations[run.github_run_id].evidence_verified.length > 0 && (
                    <>
                      <h4>Verified source-log evidence</h4>
                      <ul>{fixValidations[run.github_run_id].evidence_verified.map((item, index) => <li key={index}><code>{item}</code></li>)}</ul>
                    </>
                  )}
                  {fixValidations[run.github_run_id].review_required_steps.length > 0 && (
                    <>
                      <h4>Steps requiring human review</h4>
                      <ol>{fixValidations[run.github_run_id].review_required_steps.map((item, index) => <li key={index}>{item}</li>)}</ol>
                    </>
                  )}
                  {fixValidations[run.github_run_id].blocked_steps.length > 0 && (
                    <>
                      <h4>Blocked recommendations</h4>
                      <ul>{fixValidations[run.github_run_id].blocked_steps.map((item, index) => <li key={index}>{item}</li>)}</ul>
                    </>
                  )}
                </section>
              )}
              {rootCauseComparisons[run.github_run_id] && (
                <section className="platform-analysis" aria-label="Root cause comparison">
                  <h3>Root cause evidence comparison</h3>
                  <p>
                    {rootCauseComparisons[run.github_run_id].previous_successful_run_id
                      ? "Compared with successful run #" + rootCauseComparisons[run.github_run_id].previous_successful_run_id
                      : "No comparable successful baseline was available."}
                  </p>
                  {rootCauseComparisons[run.github_run_id].limitation && (
                    <p>{rootCauseComparisons[run.github_run_id].limitation}</p>
                  )}
                  {rootCauseComparisons[run.github_run_id].hypotheses.map((hypothesis, index) => (
                    <div key={index}>
                      <span className="platform-status platform-status-neutral">
                        {hypothesis.confidence} confidence · hypothesis, not verified cause
                      </span>
                      <p>{hypothesis.hypothesis}</p>
                      <h4>Supporting evidence</h4>
                      <ul>{hypothesis.supporting_evidence.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</ul>
                      <h4>What this does not prove</h4>
                      <ul>{hypothesis.contradicting_evidence.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</ul>
                      <h4>Recommended investigation</h4>
                      <p>{hypothesis.recommended_next_investigation}</p>
                    </div>
                  ))}
                  {rootCauseComparisons[run.github_run_id].changed_files.length > 0 && (
                    <>
                      <h4>Changed files to inspect</h4>
                      <ul>{rootCauseComparisons[run.github_run_id].changed_files.map((path) => <li key={path}><code>{path}</code></li>)}</ul>
                    </>
                  )}
                </section>
              )}
              {runAnalysis && (
                <div className="platform-analysis">
                  <div className="platform-run-heading">
                    <strong>{runAnalysis.category ?? "Failure analysis"}</strong>
                    <span className="platform-status platform-status-neutral">{runAnalysis.confidence ?? "unknown"} confidence</span>
                  </div>
                  <p>{runAnalysis.cause}</p>
                  {runAnalysis.evidence?.length > 0 && (
                    <>
                      <h3>Evidence</h3>
                      <ul>{runAnalysis.evidence.map((item, index) => <li key={index}>{item}</li>)}</ul>
                    </>
                  )}
                  {runAnalysis.fix_steps?.length > 0 && (
                    <>
                      <h3>Suggested next steps</h3>
                      <ol>{runAnalysis.fix_steps.map((item, index) => <li key={index}>{item}</li>)}</ol>
                    </>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </section>
      <p className="platform-muted">Diagnostics use deterministic log signatures, not a hosted AI model. Treat suggestions as hypotheses and review the linked logs and evidence before acting.</p>
    </main>
  );
}
