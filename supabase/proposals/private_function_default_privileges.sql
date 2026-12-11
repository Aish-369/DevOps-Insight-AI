-- Default-deny EXECUTE for all future functions created by postgres.
-- PostgreSQL otherwise grants EXECUTE on newly created functions to PUBLIC.
-- Existing public RPC wrappers must opt in with explicit GRANT statements.
BEGIN;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;

-- Authenticated needs private schema USAGE for the narrowly granted RLS
-- predicates private.is_team_member/is_team_admin. service_role does not.
REVOKE USAGE ON SCHEMA private FROM anon, service_role;
GRANT USAGE ON SCHEMA private TO authenticated;

COMMIT;
