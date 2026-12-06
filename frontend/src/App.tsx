import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import ProtectedRoute from "./components/auth/ProtectedRoute";

// Load route pages on demand so the initial application bundle stays small.
const LoginPage = lazy(() => import("./pages/LoginPage"));
const SignupPage = lazy(() => import("./pages/SignupPage"));
const ForgotPasswordPage = lazy(() => import("./pages/ForgotPasswordPage"));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage"));
const AuthCallbackPage = lazy(() => import("./pages/AuthCallbackPage"));
const AccountSettingsPage = lazy(() => import("./pages/AccountSettingsPage"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const RepositoriesPage = lazy(() => import("./pages/RepositoriesPage"));
const ExploreRepositoriesPage = lazy(() =>
  import("./pages/ExploreRepositoriesPage")
);
const PipelinesPage = lazy(() => import("./pages/PipelinesPage"));
const ActivityAuditPage = lazy(() => import("./pages/ActivityAuditPage"));
const TeamsPage = lazy(() => import("./pages/TeamsPage"));
const AcceptInvitationPage = lazy(() => import("./pages/AcceptInvitationPage"));
const IntegrationsPage = lazy(() => import("./pages/IntegrationsPage"));
const GithubInstallationCallbackPage = lazy(() =>
  import("./pages/GithubInstallationCallbackPage")
);
const WorkflowRunsPage = lazy(() => import("./pages/WorkflowRunsPage"));
const AlertsSettingsPage = lazy(() => import("./pages/AlertsSettingsPage"));
const IncidentChatPage = lazy(() => import("./pages/IncidentChatPage"));
const TeamChatPage = lazy(() => import("./pages/TeamChatPage"));

export default function App() {
  return (
    <Suspense
      fallback={
        <div
          className="flex min-h-screen items-center justify-center text-sm text-slate-500"
          role="status"
          aria-live="polite"
        >
          Loading page…
        </div>
      }
    >
      <Routes>
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/accept-invitation" element={<AcceptInvitationPage />} />

        <Route
          path="/integrations"
          element={
            <ProtectedRoute>
              <IntegrationsPage />
            </ProtectedRoute>
          }
        />
        {/* GitHub must return here before the app checks the existing session.
            The callback page preserves its query string and asks the user to sign in if needed. */}
        <Route
          path="/integrations/github/callback"
          element={<GithubInstallationCallbackPage />}
        />

        <Route
          path="/workflow-runs"
          element={
            <ProtectedRoute>
              <WorkflowRunsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/team-chat"
          element={
            <ProtectedRoute>
              <TeamChatPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/incident-chat/:teamId/:runId"
          element={
            <ProtectedRoute>
              <IncidentChatPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/alerts"
          element={
            <ProtectedRoute>
              <AlertsSettingsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/account"
          element={
            <ProtectedRoute>
              <AccountSettingsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/repositories"
          element={
            <ProtectedRoute>
              <RepositoriesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/explore-repositories"
          element={
            <ProtectedRoute>
              <ExploreRepositoriesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/pipelines"
          element={
            <ProtectedRoute>
              <PipelinesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/activity"
          element={
            <ProtectedRoute>
              <ActivityAuditPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/teams"
          element={
            <ProtectedRoute>
              <TeamsPage />
            </ProtectedRoute>
          }
        />

        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </Suspense>
  );
}
