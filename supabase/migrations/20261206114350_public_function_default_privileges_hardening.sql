-- Public-schema functions created by postgres must also opt in explicitly.
-- Supabase's existing public-schema default ACL grants EXECUTE to service_role;
-- user-facing RPCs must grant only the intended role after authorization review.
BEGIN;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
