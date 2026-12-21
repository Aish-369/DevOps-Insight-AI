import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BrainCircuit, Gauge, MessageCircle, RefreshCw, Search, Workflow } from "lucide-react";
import { supabase } from "../lib/supabase";
import { resolveActiveWorkspaceId, saveActiveWorkspaceId } from "../lib/workspaceSelection.js";
import { isIncidentChatEligible } from "../lib/incidentEligibility";
import { createRequestSequence } from "../lib/requestSequence";
import { getWorkflowMissionCopy } from "../lib/missionMessages";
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
  github_updated_at: string | null;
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

type MemoryEntry = {
  id: string;
  github_repo_id: number;
  error_fingerprint: string;
  last_seen_run_id: number;
  category: string;
  root_cause: string;
  fix_steps: string[];
  evidence: string[];
  trust_level: "observed" | "verified" | "rejected";
  occurrence_count: number;
  first_seen_at: string;
  last_seen_at: string;
};

type MemoryContext = {
  fingerprint: string | null;
  current_memory: MemoryEntry | null;
  similar_incidents: MemoryEntry[];
  limitation: string | null;
};

type DeploymentRiskAssessment = {
  id: string;
  github_run_id: number;
  risk_level: "low" | "medium" | "high" | "insufficient_data";
  sample_size: number;
  failure_count: number;
  historical_failure_rate: number | string | null;
  flaky_run_count: number;
  risk_factors: string[];
  changed_files: string[];
  recommended_checks: string[];
  evidence: string[];
  limitation: string | null;
  assessed_at: string;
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

function completedAtForRun(run: Pick<Run, "completed_at" | "github_updated_at">): string | null {
  return run.completed_at ?? run.github_updated_at;
}

function statusClass(run: Run): string {
  if (run.status !== "completed") return "platform-status-running";
  if (run.conclusion === "success") return "platform-status-success";
  if (run.conclusion === "failure") return "platform-status-failure";
  return "platform-status-neutral";
}

type FixVerification = {
  id: string;
  original_run_id: number;
  verification_run_id: number;
  status: "passed_after_change" | "recovered_without_change" | "verification_failed" | "insufficient_data";
  commit_changed: boolean | null;
  evidence: string[];
  limitation: string;
  checked_at: string;
};

export default function WorkflowRunsPage() {
  const advancedIntelligenceEnabled = import.meta.env.VITE_ENABLE_ADVANCED_INTELLIGENCE === "true";
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamId, setTeamId] = useState("");
  const [currentUserId, setCurrentUserId] = useState("");
  const [runs, setRuns] = useState<Run[]>([]);
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [analyses, setAnalyses] = useState<Analysis[]>([]);
  const [rootCauseComparisons, setRootCauseComparisons] = useState<Record<number, RootCauseComparison>>({});
  const [fixValidations, setFixValidations] = useState<Record<number, FixValidation>>({});
  const [memoryByRun, setMemoryByRun] = useState<Record<number, MemoryContext>>({});
  const [riskByRun, setRiskByRun] = useState<Record<number, DeploymentRiskAssessment>>({});
  const [fixVerificationByRun, setFixVerificationByRun] = useState<Record<number, FixVerification>>({});
  const [fixVerifyingRun, setFixVerifyingRun] = useState<number | null>(null);
  const [riskAssessingRun, setRiskAssessingRun] = useState<number | null>(null);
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
        setFixValidations({});
        setMemoryByRun({});
        setRiskByRun({});
        setFixVerificationByRun({});
        if (selectedTeamId) return;
      }
      saveActiveWorkspaceId(authData.user.id, selectedTeamId || null);

      if (!selectedTeamId) {
        setRuns([]);
        setRepositories([]);
        setJobs([]);
        setAnalyses([]);
        setFixValidations({});
        setMemoryByRun({});
        setRiskByRun({});
        setFixVerificationByRun({});
        return;
      }

      const [
        { data: runRows, error: runsError },
        { data: repositoryRows, error: repositoryError },
        { data: jobRows, error: jobsError },
        { data: analysisRows, error: analysisError },
        { data: memoryRows, error: memoryError },
        { data: riskRows, error: riskError },
        { data: fixVerificationRows, error: fixVerificationError },
      ] = await Promise.all([
        supabase.from("workflow_runs").select("github_run_id,team_id,github_repo_id,workflow_name,run_number,run_attempt,head_branch,head_sha,event,status,conclusion,html_url,run_started_at,completed_at,github_updated_at")
          .eq("team_id", selectedTeamId).order("run_started_at", { ascending: false }).limit(100),
        supabase.from("team_repositories").select("github_repo_id,full_name").eq("team_id", selectedTeamId),
        supabase.from("workflow_jobs").select("github_job_id,github_run_id,name,status,conclusion,failed_step_name,started_at,completed_at")
          .eq("team_id", selectedTeamId).order("started_at", { ascending: true }).limit(500),
        supabase.from("failure_analyses").select("id,github_run_id,github_job_id,category,cause,confidence,fix_steps,evidence,fix_validation,created_at")
          .eq("team_id", selectedTeamId).order("created_at", { ascending: false }).limit(100),
        advancedIntelligenceEnabled
          ? supabase.from("troubleshooting_memory").select("id,github_repo_id,error_fingerprint,last_seen_run_id,category,root_cause,fix_steps,evidence,trust_level,occurrence_count,first_seen_at,last_seen_at")
            .eq("team_id", selectedTeamId).order("last_seen_at", { ascending: false }).limit(100)
          : Promise.resolve({ data: [] as MemoryEntry[], error: null }),
        advancedIntelligenceEnabled
          ? supabase.from("deployment_risk_assessments").select("id,github_run_id,risk_level,sample_size,failure_count,historical_failure_rate,flaky_run_count,risk_factors,changed_files,recommended_checks,evidence,limitation,assessed_at")
            .eq("team_id", selectedTeamId).order("assessed_at", { ascending: false }).limit(100)
          : Promise.resolve({ data: [] as DeploymentRiskAssessment[], error: null }),
        advancedIntelligenceEnabled
          ? supabase.from("fix_verifications").select("id,original_run_id,verification_run_id,status,commit_changed,evidence,limitation,checked_at")
            .eq("team_id", selectedTeamId).order("checked_at", { ascending: false }).limit(100)
          : Promise.resolve({ data: [] as FixVerification[], error: null }),
      ]);
      if (runsError) throw runsError;
      if (repositoryError) throw repositoryError;
      if (jobsError) throw jobsError;
      if (analysisError) throw analysisError;
      if (memoryError) throw memoryError;
      if (riskError) throw riskError;
      if (fixVerificationError) throw fixVerificationError;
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
      const restoredMemory: Record<number, MemoryContext> = {};
      const orderedMemory = (memoryRows ?? []) as MemoryEntry[];
      for (const row of orderedMemory) {
        const runId = Number(row.last_seen_run_id);
        if (restoredMemory[runId]) continue;
        const similarIncidents = orderedMemory
          .filter((candidate) =>
            candidate.id !== row.id &&
            candidate.github_repo_id === row.github_repo_id &&
            candidate.category === row.category
          )
          .sort((left, right) => {
            const trustRank = (value: MemoryEntry["trust_level"]) =>
              value === "verified" ? 0 : value === "observed" ? 1 : 2;
            return trustRank(left.trust_level) - trustRank(right.trust_level) ||
              right.occurrence_count - left.occurrence_count;
          })
          .slice(0, 5);
        restoredMemory[runId] = {
          fingerprint: row.error_fingerprint,
          current_memory: row,
          similar_incidents: similarIncidents,
          limitation: row.trust_level === "verified" ||
              similarIncidents.some((entry) => entry.trust_level === "verified")
            ? null
            : "Stored incident pattern is observed history, not a verified fix.",
        };
      }
      setMemoryByRun(restoredMemory);
      const restoredRisk: Record<number, DeploymentRiskAssessment> = {};
      for (const row of riskRows ?? []) {
        const runId = Number(row.github_run_id);
        if (!restoredRisk[runId]) {
          restoredRisk[runId] = row as DeploymentRiskAssessment;
        }
      }
      setRiskByRun(restoredRisk);
      const restoredFixVerifications: Record<number, FixVerification> = {};
      for (const row of fixVerificationRows ?? []) {
        const runId = Number(row.original_run_id);
        if (!restoredFixVerifications[runId]) {
          restoredFixVerifications[runId] = row as FixVerification;
        }
      }
      setFixVerificationByRun(restoredFixVerifications);
    } catch (loadError) {
      if (!isCurrentRequest()) return;
      setRuns([]);
      setRepositories([]);
      setJobs([]);
      setAnalyses([]);
      setFixValidations({});
      setMemoryByRun({});
      setRiskByRun({});
      setFixVerificationByRun({});
      setError(loadError instanceof Error ? loadError.message : "Unable to load workflow history.");
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }, [teamId, advancedIntelligenceEnabled]);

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
      if (advancedIntelligenceEnabled && jobId === undefined && data.troubleshooting_memory) {
        setMemoryByRun((current) => ({
          ...current,
          [runId]: data.troubleshooting_memory as MemoryContext,
        }));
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

  async function verifyFix(originalRunId: number, verificationRunId: number) {
    if (!advancedIntelligenceEnabled) return;
    const requestedTeamId = teamId;
    setFixVerifyingRun(originalRunId);
    setError("");
    setNotice("");
    try {
      const { data, error: requestError } = await supabase.functions.invoke(
        "verify-fix",
        {
          body: {
            team_id: requestedTeamId,
            original_run_id: originalRunId,
            verification_run_id: verificationRunId,
          },
        },
      );
      if (requestError) throw requestError;
      if (activeTeamId.current !== requestedTeamId) return;
      if (!data?.ok || !data.verification) {
        throw new Error("The workflow fix verification did not complete.");
      }
      setFixVerificationByRun((current) => ({
        ...current,
        [originalRunId]: data.verification as FixVerification,
      }));
      setNotice("Workflow verification evidence saved. Review its limitation before accepting the fix.");
    } catch (verificationError) {
      if (activeTeamId.current === requestedTeamId) {
        setError(verificationError instanceof Error
          ? verificationError.message
          : "Unable to verify the workflow fix.");
      }
    } finally {
      if (activeTeamId.current === requestedTeamId) setFixVerifyingRun(null);
    }
  }

  async function assessRisk(runId: number) {
    if (!advancedIntelligenceEnabled) return;
    const requestedTeamId = teamId;
    setRiskAssessingRun(runId);
    setError("");
    setNotice("");
    try {
      const { data, error: requestError } = await supabase.functions.invoke(
        "assess-deployment-risk",
        { body: { team_id: requestedTeamId, run_id: runId } },
      );
      if (requestError) throw requestError;
      if (activeTeamId.current !== requestedTeamId) return;
      if (!data?.ok || !data.assessment) {
        throw new Error("The deployment risk assessment did not complete.");
      }
      setRiskByRun((current) => ({
        ...current,
        [runId]: data.assessment as DeploymentRiskAssessment,
      }));
      setNotice("Deployment risk assessment saved with historical evidence.");
    } catch (assessmentError) {
      setError(assessmentError instanceof Error
        ? assessmentError.message
        : "Unable to assess deployment risk.");
    } finally {
      setRiskAssessingRun(null);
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
      <section className="mission-banner" aria-label="Mission mode encouragement">
        <span className="mission-banner-icon">✦</span>
        <div><strong>MAN ON A MISSION</strong><p>One bug at a time. One clean run at a time. Keep moving.</p></div>
        <span className="mission-banner-tag">MISSION MODE</span>
      </section>
      <section className="platform-card">
        <label htmlFor="workflow-team">Workspace</label>
        <select id="workflow-team" value={teamId} onChange={(event) => { const nextId = event.target.value; activeTeamId.current = nextId; requestSequence.current.invalidate(); setTeamId(nextId); setRuns([]); setRepositories([]); setJobs([]); setAnalyses([]); setRootCauseComparisons({}); setFixValidations({}); setMemoryByRun({}); setRiskByRun({}); setFixVerificationByRun({}); setFixVerifyingRun(null); setAnalyzingKey(null); setError(""); setNotice(""); setLoading(true); saveActiveWorkspaceId(currentUserId, nextId || null); }} disabled={loading || teams.length === 0}>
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
      <section className="platform-card workflow-activity-section">
        <div className="workflow-activity-header">
          <div>
            <p className="platform-eyebrow">LIVE PIPELINE FEED</p>
            <h2><Workflow size={18} /> Recent workflow activity</h2>
            <p className="workflow-activity-description">A clear view of your team's latest runs, outcomes and next actions.</p>
          </div>
          <span className="workflow-activity-count">{runs.length} {runs.length === 1 ? "run" : "runs"}</span>
        </div>
        {loading ? <p role="status">Loading workflow runs…</p> : runs.length === 0 ? (
          <p className="platform-muted">No workflow runs have been received for this workspace yet. Connect a GitHub App installation and configure its webhook. When a workflow fails, use Discuss incident on that run to open its private team chat.</p>
        ) : runs.map((run) => {
          const runAnalysis = analyses.find((item) => item.github_run_id === run.github_run_id && item.github_job_id === null);
          const runJobs = jobs.filter((job) => job.github_run_id === run.github_run_id);
          const runMemory = memoryByRun[run.github_run_id];
          const currentMemory = runMemory?.current_memory;
          const similarMemory = runMemory?.similar_incidents ?? [];
          const runFailed = isIncidentChatEligible(run.status, run.conclusion);
          const missionCopy = getWorkflowMissionCopy(run.status, run.conclusion);
          const runCompletedAt = completedAtForRun(run);
          const verificationCandidate = run.conclusion === "failure" && runCompletedAt
            ? runs
              .filter((candidate) => {
                const candidateCompletedAt = completedAtForRun(candidate);
                return candidate.github_run_id !== run.github_run_id &&
                  candidate.github_repo_id === run.github_repo_id &&
                  candidate.workflow_name === run.workflow_name &&
                  candidate.status === "completed" &&
                  ["success", "failure", "timed_out"].includes(candidate.conclusion ?? "") &&
                  Boolean(candidateCompletedAt) &&
                  Date.parse(candidateCompletedAt ?? "") > Date.parse(runCompletedAt);
              })
              .sort((left, right) =>
                Date.parse(completedAtForRun(right) ?? "") -
                Date.parse(completedAtForRun(left) ?? "")
              )[0]
            : undefined;
          const fixVerification = fixVerificationByRun[run.github_run_id];
          return (
            <article className="platform-run-card workflow-activity-item" key={run.github_run_id}>
              <div className="platform-run-heading workflow-activity-item-heading">
                <div>
                  <strong>{run.workflow_name}</strong>
                  <p>{repositoryNames.get(run.github_repo_id) ?? "Repository " + run.github_repo_id} · #{run.run_number} · {run.head_branch ?? "unknown branch"}</p>
                  <small className="workflow-activity-time">{runCompletedAt ? new Date(runCompletedAt).toLocaleString() : run.run_started_at ? new Date(run.run_started_at).toLocaleString() : "Date unavailable"}</small>
                </div>
                <span className={"platform-status " + statusClass(run)}>{run.conclusion ?? run.status ?? "unknown"}</span>
              </div>
              <p className={"mission-run-message " + (run.conclusion === "failure" ? "mission-run-failure" : run.conclusion === "success" ? "mission-run-success" : "")}>✦ {missionCopy}</p>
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
                  {advancedIntelligenceEnabled && verificationCandidate && (
                    <button
                      type="button"
                      className="platform-secondary"
                      onClick={() => void verifyFix(run.github_run_id, verificationCandidate.github_run_id)}
                      disabled={fixVerifyingRun === run.github_run_id}
                    >
                      {fixVerifyingRun === run.github_run_id
                        ? "Verifying…"
                        : "Verify with run #" + verificationCandidate.run_number}
                    </button>
                  )}
                  </>
                )}
                {advancedIntelligenceEnabled && run.status === "completed" && run.conclusion === "success" && (
                  <button type="button" className="platform-secondary" onClick={() => void assessRisk(run.github_run_id)} disabled={riskAssessingRun === run.github_run_id}>
                    <Gauge size={15} /> {riskAssessingRun === run.github_run_id ? "Assessing…" : riskByRun[run.github_run_id] ? "Refresh risk assessment" : "Assess deployment risk"}
                  </button>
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
                              {jobAnalysis.fix_validation && (
                                <>
                                  <h4>Fix safety validation · {jobAnalysis.fix_validation.status.replace("_", " ")}</h4>
                                  <p>{jobAnalysis.fix_validation.limitation}</p>
                                  {jobAnalysis.fix_validation.review_required_steps.length > 0 && (
                                    <>
                                      <h4>Steps requiring human review</h4>
                                      <ol>{jobAnalysis.fix_validation.review_required_steps.map((item, index) => <li key={index}>{item}</li>)}</ol>
                                    </>
                                  )}
                                  {jobAnalysis.fix_validation.blocked_steps.length > 0 && (
                                    <>
                                      <h4>Blocked recommendations</h4>
                                      <ul>{jobAnalysis.fix_validation.blocked_steps.map((item, index) => <li key={index}>{item}</li>)}</ul>
                                    </>
                                  )}
                                </>
                              )}
                              {!jobAnalysis.fix_validation && jobAnalysis.fix_steps.length > 0 && (
                                <p>Remediation has not passed the safety validator and is hidden. Re-run the analysis before reviewing any suggested action.</p>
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
              {advancedIntelligenceEnabled && fixVerification && (
                <section className="platform-analysis" aria-label="Workflow fix verification">
                  <h3>Workflow fix verification</h3>
                  <span className="platform-status platform-status-neutral">
                    {fixVerification.status === "passed_after_change"
                      ? "Passed after a new commit"
                      : fixVerification.status === "recovered_without_change"
                        ? "Passed on the same commit · retry recovery"
                        : fixVerification.status === "verification_failed"
                          ? "Follow-up workflow still failed"
                          : "Insufficient verification evidence"}
                  </span>
                  <p>{fixVerification.limitation}</p>
                  {fixVerification.evidence.length > 0 && (
                    <>
                      <h4>Verification evidence</h4>
                      <ul>{fixVerification.evidence.map((item, index) => <li key={index}>{item}</li>)}</ul>
                    </>
                  )}
                </section>
              )}
              {advancedIntelligenceEnabled && riskByRun[run.github_run_id] && (
                <section className="platform-analysis" aria-label="Deployment risk assessment">
                  <h3><Gauge size={14} /> Deployment risk · {riskByRun[run.github_run_id].risk_level.replace("_", " ")}</h3>
                  <p>
                    Based on {riskByRun[run.github_run_id].sample_size} earlier completed runs
                    ({riskByRun[run.github_run_id].failure_count} failed, {riskByRun[run.github_run_id].flaky_run_count} flaky);
                    historical failure rate: {riskByRun[run.github_run_id].historical_failure_rate === null
                      ? "unavailable"
                      : (Number(riskByRun[run.github_run_id].historical_failure_rate) * 100).toFixed(1) + "%"}.
                    This is historical data, not a calibrated deployment-failure probability.
                  </p>
                  {riskByRun[run.github_run_id].limitation && <p>{riskByRun[run.github_run_id].limitation}</p>}
                  {riskByRun[run.github_run_id].evidence.length > 0 && (
                    <>
                      <h4>Assessment evidence</h4>
                      <ul>{riskByRun[run.github_run_id].evidence.map((item, index) => <li key={index}>{item}</li>)}</ul>
                    </>
                  )}
                  {riskByRun[run.github_run_id].risk_factors.length > 0 && (
                    <>
                      <h4>Risk factors</h4>
                      <ul>{riskByRun[run.github_run_id].risk_factors.map((item, index) => <li key={index}>{item}</li>)}</ul>
                    </>
                  )}
                  {riskByRun[run.github_run_id].recommended_checks.length > 0 && (
                    <>
                      <h4>Recommended pre-deployment checks</h4>
                      <ul>{riskByRun[run.github_run_id].recommended_checks.map((item, index) => <li key={index}>{item}</li>)}</ul>
                    </>
                  )}
                  {riskByRun[run.github_run_id].changed_files.length > 0 && (
                    <>
                      <h4>Changed files</h4>
                      <ul>{riskByRun[run.github_run_id].changed_files.map((item) => <li key={item}><code>{item}</code></li>)}</ul>
                    </>
                  )}
                </section>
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
              {advancedIntelligenceEnabled && runMemory && (
                <section className="platform-analysis" aria-label="Troubleshooting memory">
                  <h3><BrainCircuit size={14} /> Troubleshooting memory</h3>
                  {currentMemory && (
                    <>
                      <span className="platform-status platform-status-neutral">
                        {currentMemory.trust_level === "verified"
                          ? "Verified historical fix"
                          : "Observed incident · not verified"}
                      </span>
                      <p>{currentMemory.root_cause}</p>
                      <p>Seen {currentMemory.occurrence_count} time(s).</p>
                      {currentMemory.fix_steps.length > 0 && (
                        <ol>{currentMemory.fix_steps.map((item, index) => <li key={index}>{item}</li>)}</ol>
                      )}
                      <h4>Stored log evidence</h4>
                      <ul>{currentMemory.evidence.map((item, index) => <li key={index}><code>{item}</code></li>)}</ul>
                    </>
                  )}
                  {similarMemory.length > 0 && (
                    <>
                      <h4>Similar historical incidents</h4>
                      {similarMemory.map((item) => (
                        <div key={item.id}>
                          <span className="platform-status platform-status-neutral">{item.trust_level}</span>
                          <p>{item.root_cause}</p>
                          {item.fix_steps.length > 0 && (
                            <ol>{item.fix_steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
                          )}
                          <small>Seen {item.occurrence_count} time(s)</small>
                        </div>
                      ))}
                    </>
                  )}
                  {runMemory.limitation && <p>{memoryByRun[run.github_run_id].limitation}</p>}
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
                  {!runAnalysis.fix_validation && runAnalysis.fix_steps.length > 0 && (
                    <p>Remediation has not passed the safety validator and is hidden. Re-run the analysis before reviewing any suggested action.</p>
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
