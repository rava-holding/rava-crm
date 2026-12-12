-- Owner-only operation history. In the same transaction as the original mutation;
-- no credentials, contact details, binary files or full row snapshots are persisted.
CREATE TABLE IF NOT EXISTS owner_activity_log (
  id serial PRIMARY KEY,
  at timestamp NOT NULL DEFAULT (clock_timestamp() AT TIME ZONE 'UTC'),
  entity text NOT NULL,
  entity_id integer NOT NULL,
  action text NOT NULL,
  workspace_type text NOT NULL CHECK (workspace_type IN ('BUSINESS', 'PERSONAL')),
  project_id integer,
  company_id integer,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  changed_fields text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS owner_activity_log_at_idx ON owner_activity_log (at DESC, id DESC);
CREATE INDEX IF NOT EXISTS owner_activity_log_workspace_at_idx ON owner_activity_log (workspace_type, at DESC, id DESC);
CREATE INDEX IF NOT EXISTS owner_activity_log_project_idx ON owner_activity_log (project_id);
CREATE INDEX IF NOT EXISTS owner_activity_log_company_idx ON owner_activity_log (company_id);

CREATE OR REPLACE FUNCTION capture_owner_activity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_row jsonb := '{}'::jsonb;
  new_row jsonb := '{}'::jsonb;
  row_data jsonb;
  fields text[] := '{}';
  event_action text;
  ws text := 'BUSINESS';
  pid integer;
  cid integer;
  parent_row jsonb;
  summary jsonb;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_row := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN new_row := to_jsonb(NEW); END IF;
  row_data := CASE WHEN TG_OP = 'DELETE' THEN old_row ELSE new_row END;
  IF TG_OP = 'UPDATE' THEN
    SELECT coalesce(array_agg(k ORDER BY k), '{}'::text[]) INTO fields
    FROM jsonb_object_keys(new_row) AS keys(k)
    WHERE k NOT IN ('updated_at') AND new_row->k IS DISTINCT FROM old_row->k;
    IF cardinality(fields) = 0 THEN RETURN NEW; END IF;
    event_action := CASE
      WHEN old_row->>'deleted_at' IS NULL AND new_row->>'deleted_at' IS NOT NULL THEN 'deleted'
      WHEN old_row->>'deleted_at' IS NOT NULL AND new_row->>'deleted_at' IS NULL THEN 'restored'
      WHEN TG_TABLE_NAME = 'followups' AND new_row->>'status' = 'انجام‌شده' AND old_row->>'status' IS DISTINCT FROM new_row->>'status' THEN 'completed'
      WHEN TG_TABLE_NAME = 'followups' AND new_row->>'status' = 'لغوشده' AND old_row->>'status' IS DISTINCT FROM new_row->>'status' THEN 'cancelled'
      ELSE 'updated' END;
  ELSE
    event_action := CASE WHEN TG_OP = 'INSERT' THEN 'created' ELSE 'deleted' END;
  END IF;

  -- Recurrence materialization is not a human accomplishment; mark it explicitly.
  IF TG_TABLE_NAME = 'followups' AND TG_OP = 'INSERT' AND row_data->>'recurrence_rule_id' IS NOT NULL THEN
    event_action := 'generated';
  END IF;
  IF TG_TABLE_NAME = 'followup_comments' THEN
    SELECT to_jsonb(f) INTO parent_row FROM followups f WHERE f.id = (row_data->>'followup_id')::integer;
    -- During a cascading hard delete the parent may no longer be visible. Fail closed.
    IF parent_row IS NULL THEN
      IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
    END IF;
  ELSE
    parent_row := row_data;
  END IF;
  IF parent_row->>'workspace_type' = 'PERSONAL' OR old_row->>'workspace_type' = 'PERSONAL' THEN ws := 'PERSONAL'; END IF;
  IF ws = 'BUSINESS' THEN
    pid := (parent_row->>'project_id')::integer;
    cid := (parent_row->>'company_id')::integer;
    IF TG_TABLE_NAME = 'projects' THEN pid := (row_data->>'id')::integer; END IF;
    IF TG_TABLE_NAME = 'companies' THEN cid := (row_data->>'id')::integer; END IF;
    IF cid IS NULL AND pid IS NOT NULL THEN SELECT company_id INTO cid FROM projects WHERE id = pid; END IF;
  END IF;
  -- Allowlisted metadata only. Free-form note bodies, financial references,
  -- contact identifiers, file names/data, invoice snapshots and email addresses stay in the source.
  summary := jsonb_strip_nulls(jsonb_build_object(
    'title', CASE WHEN TG_TABLE_NAME IN ('followups','workspace_notes','activities','received_items','payment_milestones','invoices') THEN left(row_data->>'title', 500)
                  WHEN TG_TABLE_NAME IN ('projects','companies') THEN left(row_data->>'name', 500) ELSE NULL END,
    'status', row_data->>'status',
    'previousStatus', CASE WHEN TG_OP = 'UPDATE' AND 'status' = ANY(fields) THEN old_row->>'status' END,
    'dueDate', row_data->>'due_date',
    'previousDueDate', CASE WHEN TG_OP = 'UPDATE' AND 'due_date' = ANY(fields) THEN old_row->>'due_date' END,
    'ownerSide', row_data->>'owner_side',
    'kind', row_data->>'kind',
    'category', CASE WHEN TG_TABLE_NAME = 'workspace_notes' THEN row_data->>'category' END,
    'authorSource', row_data->>'author_source',
    'workDate', row_data->>'work_date',
    'minutes', row_data->'minutes',
    'paidOn', row_data->>'paid_on',
    'receivedOn', row_data->>'received_on',
    'issueDate', row_data->>'issue_date',
    'amountRial', CASE WHEN TG_TABLE_NAME IN ('payments','payment_milestones') THEN row_data->'amount' END,
    'unitPriceRial', row_data->'unit_price',
    'quantity', row_data->'quantity',
    'followupId', row_data->'followup_id',
    'doneByClient', CASE WHEN TG_TABLE_NAME = 'followups' THEN to_jsonb(row_data->>'done_by_client_user_id' IS NOT NULL) END,
    'authorKind', row_data->>'author_kind',
    'month', row_data->>'month',
    'periodStart', row_data->>'week_start',
    'periodEnd', row_data->>'week_end'
  ));
  INSERT INTO owner_activity_log(entity, entity_id, action, workspace_type, project_id, company_id, details, changed_fields)
    VALUES (TG_TABLE_NAME, (row_data->>'id')::integer, event_action, ws, pid, cid, summary, fields);
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['companies','projects','contacts','activities','followups','followup_comments','workspace_notes','time_entries','files','invoices','payments','received_items','payment_milestones','report_emails','report_approvals','report_comments'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS owner_activity_capture ON %I', t);
    EXECUTE format('CREATE TRIGGER owner_activity_capture AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION capture_owner_activity()', t);
  END LOOP;
END;
$$;
