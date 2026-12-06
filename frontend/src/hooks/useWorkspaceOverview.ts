import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import {
  resolveActiveWorkspaceId,
  saveActiveWorkspaceId,
} from "../lib/workspaceSelection.js";

export type WorkspaceTeam = { id: string; name: string; role: string };

export type WorkspaceRepository = {
  github_repo_id: number;
  full_name: string;
  default_branch: string | null;
  is_private: boolean;
  archived: boolean;
  active: boolean;
  last_synced_at: string | null;
};

export type WorkspaceInstallation = {
  installation_id: number;
  account_login: string;
  account_type: string;
  repository_selection: string;
  suspended_at: string | null;
  deleted_at: string | null;
  last_reconciled_at: string | null;
};

export type WorkspaceRun = {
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

export type WorkspaceAnalysis = {
  id: string;
  github_run_id: number;
  category: string | null;
  cause: string | null;
  confidence: "high" | "medium" | "low" | null;
  created_at: string;
};

export type WorkspaceAlert = {
  id: string;
  kind: string;
  status: string;
  created_at: string;
  github_run_id: number;
};

type WorkspaceData = {
  repositories: WorkspaceRepository[];
  installations: WorkspaceInstallation[];
  runs: WorkspaceRun[];
  analyses: WorkspaceAnalysis[];
  alerts: WorkspaceAlert[];
  totalRepositories: number;
  activeRepositoryCount: number;
  totalRuns: number;
  completedRuns: number;
  successfulRuns: number;
  failedRuns: number;
  activeAlerts: number;
  averageDurationMs: number | null;
};

const EMPTY_DATA: WorkspaceData = {
  repositories: [],
  installations: [],
  runs: [],
  analyses: [],
  alerts: [],
  totalRepositories: 0,
  activeRepositoryCount: 0,
  totalRuns: 0,
  completedRuns: 0,
  successfulRuns: 0,
  failedRuns: 0,
  activeAlerts: 0,
  averageDurationMs: null,
};

export function useWorkspaceOverview() {
  const [teams, setTeams] = useState<WorkspaceTeam[]>([]);
  const [teamId, setTeamId] = useState("");
  const [currentUserId, setCurrentUserId] = useState("");
  const [data, setData] = useState<WorkspaceData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [runLimit, setRunLimit] = useState(100);
  const [repositoryLimit, setRepositoryLimit] = useState(100);
  const requestSequence = useRef(0);
  const loadedTeamId = useRef<string | null>(null);

  const loadData = useCallback(async () => {
    const requestId = ++requestSequence.current;
    const isCurrent = () => requestSequence.current === requestId;
    setLoading(true);
    setError("");

    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) {
        setTeams([]);
        setData(EMPTY_DATA);
        loadedTeamId.current = null;
        throw new Error("Your sign-in session has expired. Please sign in again.");
      }
      if (!isCurrent()) return;
      setCurrentUserId(authData.user.id);

      const [teamResult, membershipResult] = await Promise.all([
        supabase.from("teams").select("id,name").order("created_at", { ascending: true }),
        supabase.from("team_members").select("team_id,role").eq("user_id", authData.user.id),
      ]);
      if (teamResult.error) throw teamResult.error;
      if (membershipResult.error) throw membershipResult.error;
      if (!isCurrent()) return;

      const roles = new Map(
        (membershipResult.data ?? []).map((membership) => [
          membership.team_id,
          String(membership.role),
        ]),
      );
      const loadedTeams = (teamResult.data ?? []).map((team) => ({
        id: team.id,
        name: team.name,
        role: roles.get(team.id) ?? "member",
      }));
      setTeams(loadedTeams);

      const selectedTeamId = resolveActiveWorkspaceId(
        authData.user.id,
        teamId,
        loadedTeams,
      ) ?? "";
      if (selectedTeamId !== teamId) setTeamId(selectedTeamId);
      saveActiveWorkspaceId(authData.user.id, selectedTeamId || null);
      if (loadedTeamId.current !== selectedTeamId) {
        loadedTeamId.current = selectedTeamId || null;
        setData(EMPTY_DATA);
      }

      if (!selectedTeamId) {
        setData(EMPTY_DATA);
        return;
      }

      const [
        repositoryResult,
        activeRepositoryCountResult,
        installationResult,
        runResult,
        totalRunResult,
        completedRunResult,
        successfulRunResult,
        failedRunResult,
        activeAlertResult,
        alertResult,
        analysisResult,
      ] = await Promise.all([
        supabase.from("team_repositories")
          .select("github_repo_id,full_name,default_branch,is_private,archived,active,last_synced_at", { count: "exact" })
          .eq("team_id", selectedTeamId)
          .order("full_name", { ascending: true })
          .limit(repositoryLimit),
        supabase.from("team_repositories")
          .select("github_repo_id", { count: "exact", head: true })
          .eq("team_id", selectedTeamId)
          .eq("active", true)
          .eq("archived", false),
        supabase.from("github_installations")
          .select("installation_id,account_login,account_type,repository_selection,suspended_at,deleted_at,last_reconciled_at")
          .eq("team_id", selectedTeamId)
          .is("deleted_at", null)
          .order("created_at", { ascending: false }),
        supabase.from("workflow_runs")
          .select("github_run_id,team_id,github_repo_id,workflow_name,run_number,run_attempt,head_branch,head_sha,event,status,conclusion,html_url,run_started_at,completed_at")
          .eq("team_id", selectedTeamId)
          .order("github_updated_at", { ascending: false, nullsFirst: false })
          .limit(runLimit),
        supabase.from("workflow_runs")
          .select("github_run_id", { count: "exact", head: true })
          .eq("team_id", selectedTeamId),
        supabase.from("workflow_runs")
          .select("github_run_id", { count: "exact", head: true })
          .eq("team_id", selectedTeamId)
          .eq("status", "completed"),
        supabase.from("workflow_runs")
          .select("github_run_id", { count: "exact", head: true })
          .eq("team_id", selectedTeamId)
          .eq("status", "completed")
          .eq("conclusion", "success"),
        supabase.from("workflow_runs")
          .select("github_run_id", { count: "exact", head: true })
          .eq("team_id", selectedTeamId)
          .eq("status", "completed")
          .eq("conclusion", "failure"),
        supabase.from("alerts_sent")
          .select("id", { count: "exact", head: true })
          .eq("team_id", selectedTeamId)
          .in("status", ["pending", "processing", "sending", "failed", "delivery_unknown"]),
        supabase.from("alerts_sent")
          .select("id,kind,status,created_at,github_run_id")
          .eq("team_id", selectedTeamId)
          .order("created_at", { ascending: false })
          .limit(10),
        supabase.from("failure_analyses")
          .select("id,github_run_id,category,cause,confidence,created_at")
          .eq("team_id", selectedTeamId)
          .order("created_at", { ascending: false })
          .limit(5),
      ]);

      const queryError = [
        repositoryResult.error,
        activeRepositoryCountResult.error,
        installationResult.error,
        runResult.error,
        totalRunResult.error,
        completedRunResult.error,
        successfulRunResult.error,
        failedRunResult.error,
        activeAlertResult.error,
        alertResult.error,
        analysisResult.error,
      ].find(Boolean);
      if (queryError) throw queryError;
      if (!isCurrent()) return;

      const runs = (runResult.data ?? []) as WorkspaceRun[];
      const durations = runs.flatMap((run) => {
        if (!run.run_started_at || !run.completed_at) return [];
        const start = Date.parse(run.run_started_at);
        const end = Date.parse(run.completed_at);
        return Number.isFinite(start) && Number.isFinite(end) && end >= start
          ? [end - start]
          : [];
      });

      setData({
        repositories: (repositoryResult.data ?? []) as WorkspaceRepository[],
        totalRepositories: repositoryResult.count ?? 0,
        activeRepositoryCount: activeRepositoryCountResult.count ?? 0,
        installations: (installationResult.data ?? []) as WorkspaceInstallation[],
        runs,
        analyses: (analysisResult.data ?? []) as WorkspaceAnalysis[],
        alerts: (alertResult.data ?? []) as WorkspaceAlert[],
        totalRuns: totalRunResult.count ?? 0,
        completedRuns: completedRunResult.count ?? 0,
        successfulRuns: successfulRunResult.count ?? 0,
        failedRuns: failedRunResult.count ?? 0,
        activeAlerts: activeAlertResult.count ?? 0,
        averageDurationMs: durations.length
          ? Math.round(durations.reduce((total, duration) => total + duration, 0) / durations.length)
          : null,
      });
    } catch (loadError) {
      if (!isCurrent()) return;
      setData(EMPTY_DATA);
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load workspace monitoring data.",
      );
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [teamId, runLimit, repositoryLimit]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void loadData();
    });
    return () => {
      active = false;
      requestSequence.current += 1;
    };
  }, [loadData]);

  const selectWorkspace = useCallback((nextTeamId: string) => {
    setTeamId(nextTeamId);
    setRunLimit(100);
    setRepositoryLimit(100);
    saveActiveWorkspaceId(currentUserId, nextTeamId || null);
  }, [currentUserId]);

  const refresh = useCallback(() => {
    void loadData();
  }, [loadData]);

  const loadMoreRuns = useCallback(() => {
    setRunLimit((value) => Math.min(value + 100, 1000));
  }, []);

  const loadMoreRepositories = useCallback(() => {
    setRepositoryLimit((value) => Math.min(value + 100, 1000));
  }, []);

  const selectedTeam = teams.find((team) => team.id === teamId) ?? null;
  const activeRepositories = data.repositories.filter((repository) =>
    repository.active && !repository.archived
  );
  const activeInstallations = data.installations.filter((installation) =>
    !installation.suspended_at && !installation.deleted_at
  );
  const successRate = data.completedRuns > 0
    ? Math.round((data.successfulRuns / data.completedRuns) * 1000) / 10
    : null;

  return {
    teams,
    teamId,
    currentUserId,
    selectedTeam,
    selectWorkspace,
    refresh,
    loading,
    error,
    repositories: data.repositories,
    totalRepositories: data.totalRepositories,
    activeRepositoryCount: data.activeRepositoryCount,
    loadMoreRepositories,
    hasMoreRepositories: data.repositories.length < data.totalRepositories && repositoryLimit < 1000,
    activeRepositories,
    installations: data.installations,
    activeInstallations,
    runs: data.runs,
    loadMoreRuns,
    hasMoreRuns: data.runs.length < data.totalRuns && runLimit < 1000,
    analyses: data.analyses,
    alerts: data.alerts,
    totalRuns: data.totalRuns,
    completedRuns: data.completedRuns,
    successfulRuns: data.successfulRuns,
    failedRuns: data.failedRuns,
    activeAlerts: data.activeAlerts,
    successRate,
    averageDurationMs: data.averageDurationMs,
  };
}
