BEGIN;

-- Validate the nine additive FK indexes and pre-existing index coverage.
-- The incident_messages composite FK declares (github_run_id, team_id), while
-- its existing query index begins (team_id, github_run_id). Both FK columns
-- are equality-constrained, so that leading pair covers the FK probe in either
-- order; the benchmark records the exact FOR KEY SHARE plan. This runs only in
-- disposable PostgreSQL CI.
DO $fk_index_coverage$
DECLARE
  expected record;
  actual_index oid;
  actual_table oid;
  actual_method text;
  actual_unique boolean;
  actual_valid boolean;
  actual_ready boolean;
  actual_predicate text;
  actual_columns text[];
  duplicate_count integer;
  normalized_actual_predicate text;
  normalized_expected_predicate text;
BEGIN
  FOR expected IN
    SELECT * FROM (VALUES
      ('incident_messages_sender_id_idx', 'incident_messages', ARRAY['sender_id']::text[], NULL::text, false),
      ('incident_messages_workflow_run_team_idx', 'incident_messages', ARRAY['github_run_id','team_id']::text[], NULL::text, false),
      ('webhook_replay_requests_requested_by_idx', 'webhook_replay_requests', ARRAY['requested_by']::text[], NULL::text, false),
      ('team_message_reactions_team_id_idx', 'team_message_reactions', ARRAY['team_id']::text[], NULL::text, false),
      ('team_message_reactions_user_id_idx', 'team_message_reactions', ARRAY['user_id']::text[], NULL::text, false),
      ('team_message_reads_user_id_idx', 'team_message_reads', ARRAY['user_id']::text[], NULL::text, false),
      ('team_messages_pinned_by_idx', 'team_messages', ARRAY['pinned_by']::text[], 'pinned_by IS NOT NULL'::text, false),
      ('team_messages_reply_to_message_id_idx', 'team_messages', ARRAY['reply_to_message_id']::text[], 'reply_to_message_id IS NOT NULL'::text, false),
      ('team_messages_sender_id_idx', 'team_messages', ARRAY['sender_id']::text[], NULL::text, false),

      -- Preserve the existing query/FK-supporting indexes.
      ('incident_messages_team_run_created_idx', 'incident_messages', ARRAY['team_id','github_run_id','created_at','id']::text[], NULL::text, false),
      ('team_message_reactions_message_idx', 'team_message_reactions', ARRAY['message_id']::text[], NULL::text, false),
      ('team_message_reactions_unique', 'team_message_reactions', ARRAY['message_id','user_id','emoji']::text[], NULL::text, true),
      ('team_message_reads_pkey', 'team_message_reads', ARRAY['team_id','user_id']::text[], NULL::text, true),
      ('team_messages_team_created_idx', 'team_messages', ARRAY['team_id','created_at','id']::text[], NULL::text, false)
    ) AS required(index_name, table_name, columns, predicate, is_unique)
  LOOP
    SELECT ix.indexrelid, ix.indrelid, am.amname, ix.indisunique,
           ix.indisvalid, ix.indisready, pg_get_expr(ix.indpred, ix.indrelid)
      INTO actual_index, actual_table, actual_method, actual_unique,
           actual_valid, actual_ready, actual_predicate
    FROM pg_index ix
    JOIN pg_class idx ON idx.oid = ix.indexrelid
    JOIN pg_namespace idx_ns ON idx_ns.oid = idx.relnamespace
    JOIN pg_am am ON am.oid = idx.relam
    WHERE idx_ns.nspname = 'public'
      AND idx.relname = expected.index_name;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Required index is missing: public.%', expected.index_name;
    END IF;

    IF actual_table <> to_regclass(format('public.%I', expected.table_name)) THEN
      RAISE EXCEPTION 'Index % is attached to the wrong table', expected.index_name;
    END IF;
    IF actual_method <> 'btree' THEN
      RAISE EXCEPTION 'Index % must use btree, found %', expected.index_name, actual_method;
    END IF;
    IF NOT actual_valid OR NOT actual_ready THEN
      RAISE EXCEPTION 'Index % is not valid and ready (valid %, ready %)',
        expected.index_name, actual_valid, actual_ready;
    END IF;
    IF actual_unique IS DISTINCT FROM expected.is_unique THEN
      RAISE EXCEPTION 'Index % uniqueness mismatch: expected %, found %',
        expected.index_name, expected.is_unique, actual_unique;
    END IF;

    SELECT array_agg(a.attname::text ORDER BY key_column.ordinality)
      INTO actual_columns
    FROM pg_index ix
    CROSS JOIN LATERAL unnest(ix.indkey) WITH ORDINALITY AS key_column(attnum, ordinality)
    JOIN pg_attribute a
      ON a.attrelid = ix.indrelid
     AND a.attnum = key_column.attnum
    WHERE ix.indexrelid = actual_index
      AND key_column.ordinality <= ix.indnkeyatts;

    IF actual_columns IS DISTINCT FROM expected.columns THEN
      RAISE EXCEPTION 'Index % column order mismatch: expected %, found %',
        expected.index_name, expected.columns, actual_columns;
    END IF;

    normalized_actual_predicate :=
      regexp_replace(lower(coalesce(actual_predicate, '')), '[()[:space:]]', '', 'g');
    normalized_expected_predicate :=
      regexp_replace(lower(coalesce(expected.predicate, '')), '[()[:space:]]', '', 'g');
    IF normalized_actual_predicate IS DISTINCT FROM normalized_expected_predicate THEN
      RAISE EXCEPTION 'Index % predicate mismatch: expected %, found %',
        expected.index_name, expected.predicate, actual_predicate;
    END IF;

    SELECT count(*) INTO duplicate_count
    FROM pg_index other_ix
    JOIN pg_class other_idx ON other_idx.oid = other_ix.indexrelid
    JOIN pg_am other_am ON other_am.oid = other_idx.relam
    WHERE other_ix.indrelid = actual_table
      AND other_ix.indexrelid <> actual_index
      AND other_ix.indisvalid
      AND other_ix.indisready
      AND other_ix.indisunique = expected.is_unique
      AND other_ix.indnkeyatts = cardinality(expected.columns)
      AND other_am.amname = 'btree'
      AND (
        SELECT array_agg(a.attname::text ORDER BY key_column.ordinality)
        FROM unnest(other_ix.indkey) WITH ORDINALITY AS key_column(attnum, ordinality)
        JOIN pg_attribute a
          ON a.attrelid = other_ix.indrelid
         AND a.attnum = key_column.attnum
        WHERE key_column.ordinality <= other_ix.indnkeyatts
      ) = expected.columns
      AND regexp_replace(
        lower(coalesce(pg_get_expr(other_ix.indpred, other_ix.indrelid), '')),
        '[()[:space:]]', '', 'g'
      ) = normalized_expected_predicate;

    IF duplicate_count > 0 THEN
      RAISE EXCEPTION 'Index % has % equivalent duplicate index(es)',
        expected.index_name, duplicate_count;
    END IF;
  END LOOP;
END
$fk_index_coverage$;


-- The FK's declared column order differs from the existing index order.
-- Verify that both referenced columns are present in the index's first two
-- key positions; the benchmark below separately confirms the planner uses it
-- for the exact key-share lookup performed by a parent-row delete.
DO $composite_fk_coverage$
DECLARE
  fk_columns text[];
  index_columns text[];
BEGIN
  SELECT array_agg(a.attname::text ORDER BY key_column.ordinality)
    INTO fk_columns
  FROM pg_constraint con
  CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY
    AS key_column(attnum, ordinality)
  JOIN pg_attribute a
    ON a.attrelid = con.conrelid
   AND a.attnum = key_column.attnum
  WHERE con.conrelid = 'public.incident_messages'::regclass
    AND con.conname = 'incident_messages_workflow_run_fkey';

  SELECT array_agg(a.attname::text ORDER BY key_column.ordinality)
    INTO index_columns
  FROM pg_index ix
  JOIN pg_class idx ON idx.oid = ix.indexrelid
  CROSS JOIN LATERAL unnest(ix.indkey) WITH ORDINALITY
    AS key_column(attnum, ordinality)
  JOIN pg_attribute a
    ON a.attrelid = ix.indrelid
   AND a.attnum = key_column.attnum
  WHERE idx.oid = to_regclass('public.incident_messages_team_run_created_idx')
    AND key_column.ordinality <= ix.indnkeyatts;

  IF fk_columns IS DISTINCT FROM ARRAY['github_run_id','team_id']::text[] THEN
    RAISE EXCEPTION 'Unexpected incident_messages workflow FK columns: %', fk_columns;
  END IF;
  IF index_columns IS NULL
     OR NOT (
       index_columns[1:2] @> fk_columns
       AND fk_columns @> index_columns[1:2]
     ) THEN
    RAISE EXCEPTION
      'Existing incident_messages composite index does not cover FK columns: index %, FK %',
      index_columns, fk_columns;
  END IF;
END
$composite_fk_coverage$;

ROLLBACK;
