BEGIN;

DO $fk_index_coverage$
DECLARE
  required_index text;
  index_definition text;
  index_predicate text;
  required_indexes text[] := ARRAY[
    'incident_messages_sender_id_idx',
    'team_message_reactions_team_id_idx',
    'team_message_reactions_user_id_idx',
    'team_message_reads_user_id_idx',
    'team_messages_pinned_by_idx',
    'team_messages_reply_to_message_id_idx',
    'team_messages_sender_id_idx'
  ];
BEGIN
  FOREACH required_index IN ARRAY required_indexes LOOP
    IF to_regclass(format('public.%I', required_index)) IS NULL THEN
      RAISE EXCEPTION 'Required FK index is missing: %', required_index;
    END IF;
    SELECT pg_get_indexdef(i.indexrelid), pg_get_expr(i.indpred, i.indrelid)
      INTO index_definition, index_predicate
    FROM pg_index i
    WHERE i.indexrelid = to_regclass(format('public.%I', required_index));

    IF index_definition NOT LIKE '%USING btree%' THEN
      RAISE EXCEPTION 'Index % is not a btree index: %', required_index, index_definition;
    END IF;

    IF required_index = 'team_messages_pinned_by_idx'
       AND coalesce(index_predicate, '') NOT LIKE '%pinned_by IS NOT NULL%' THEN
      RAISE EXCEPTION 'pinned_by index must be partial on non-NULL values: %', index_predicate;
    END IF;
    IF required_index = 'team_messages_reply_to_message_id_idx'
       AND coalesce(index_predicate, '') NOT LIKE '%reply_to_message_id IS NOT NULL%' THEN
      RAISE EXCEPTION 'reply_to_message_id index must be partial on non-NULL values: %', index_predicate;
    END IF;
  END LOOP;

  -- The existing index covers the incident_messages composite FK and its
  -- application query (both equality predicates); do not add a duplicate.
  IF to_regclass('public.incident_messages_team_run_created_idx') IS NULL THEN
    RAISE EXCEPTION 'Existing incident_messages composite index is missing';
  END IF;
  SELECT pg_get_indexdef('public.incident_messages_team_run_created_idx'::regclass)
    INTO index_definition;
  IF index_definition NOT LIKE '%(team_id, github_run_id, created_at, id)%' THEN
    RAISE EXCEPTION 'Unexpected incident_messages composite index definition: %', index_definition;
  END IF;
END
$fk_index_coverage$;

ROLLBACK;
