-- Internal accounts never authenticate as client_users. Account 1 keeps the existing
-- owner password and recovery channel. No production identities in seed data.
CREATE TABLE staff (
 id serial PRIMARY KEY, name text NOT NULL, email text UNIQUE,
 status text NOT NULL CHECK (status IN ('active','invited','disabled')),
 password_hash text, api_hash text UNIQUE, reset_hash text UNIQUE, reset_until timestamp,
 created_at timestamp NOT NULL DEFAULT now(),
 CHECK (id <> 1 OR (status = 'active' AND email IS NULL))
);
INSERT INTO staff(name,status) VALUES ('مدیر اجرایی','active');
DELETE FROM auth_sessions WHERE kind='admin';
CREATE TABLE team_roles (
 id serial PRIMARY KEY, name text UNIQUE NOT NULL, permissions text[] NOT NULL,
 builtin boolean NOT NULL DEFAULT false
);
INSERT INTO team_roles(name,permissions,builtin) VALUES
 ('مدیر کل',ARRAY['projects.read','projects.create','projects.edit','projects.delete','companies.read','companies.create','companies.edit','companies.delete','contacts.read','contacts.create','contacts.edit','contacts.delete','tasks.self','tasks.read','tasks.create','tasks.edit','tasks.delete','tasks.comment','tasks.share','time.self','time.read','time.edit','time.delete','files.read','files.download','files.create','files.delete','contracts.read','contracts.edit','finance.read','finance.edit','finance.delete','payments.edit','reports.read','reports.export','finance.export','reports.send','clients.manage','team.manage'],true),
 ('مدیر پروژه',ARRAY['projects.read','projects.edit','companies.read','contacts.read','contacts.create','contacts.edit','tasks.read','tasks.create','tasks.edit','tasks.comment','time.self','time.read','files.read','files.download','files.create'],true),
 ('همکار',ARRAY['projects.read','tasks.read','tasks.self','tasks.comment','time.self','files.read','files.download'],true),
 ('مشاهده‌گر',ARRAY['projects.read','tasks.read'],true);
CREATE TABLE team_grants (
 id serial PRIMARY KEY, user_id int NOT NULL REFERENCES staff, role_id int NOT NULL REFERENCES team_roles,
 project_id int REFERENCES projects ON DELETE CASCADE, company_id int REFERENCES companies ON DELETE CASCADE,
 CONSTRAINT team_grant_scope CHECK (num_nonnulls(project_id,company_id) <= 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS team_grant_target ON team_grants(user_id,coalesce(project_id,0),coalesce(company_id,0));
CREATE TABLE team_audit (
 id serial PRIMARY KEY, actor_id int NOT NULL, source text NOT NULL, action text NOT NULL, target_id int NOT NULL,
 at timestamp NOT NULL DEFAULT now()
);

ALTER TABLE workspace_notes ADD owner_id int NOT NULL DEFAULT 1 REFERENCES staff;
ALTER TABLE personal_categories ADD owner_id int NOT NULL DEFAULT 1 REFERENCES staff;
ALTER TABLE note_categories ADD owner_id int NOT NULL DEFAULT 1 REFERENCES staff;
DROP INDEX personal_categories_name;
DROP INDEX note_categories_name;
CREATE UNIQUE INDEX IF NOT EXISTS personal_categories_name ON personal_categories(owner_id,name);
CREATE UNIQUE INDEX IF NOT EXISTS note_categories_name ON note_categories(owner_id,name);
CREATE TABLE note_shares (
 note_id int NOT NULL REFERENCES workspace_notes ON DELETE CASCADE, user_id int NOT NULL REFERENCES staff
);
CREATE UNIQUE INDEX IF NOT EXISTS note_share_pair ON note_shares(note_id,user_id);
CREATE INDEX IF NOT EXISTS note_recipient ON note_shares(user_id);
ALTER TABLE activities ADD owner_review boolean NOT NULL DEFAULT false;
-- No artificial activity or notification fan-out while migrating legacy records.
ALTER TABLE activities DISABLE TRIGGER owner_activity_capture;
ALTER TABLE companies DISABLE TRIGGER owner_activity_capture;
ALTER TABLE workspace_notes DISABLE TRIGGER owner_activity_capture;
ALTER TABLE followups DISABLE TRIGGER owner_activity_capture;
-- Preserve old free text privately until the owner explicitly republishes it.
UPDATE activities SET owner_review=true WHERE kind='یادداشت';
INSERT INTO workspace_notes(title,body,category,company_id)
 SELECT name,notes,'یادداشت قبلی شرکت',id FROM companies WHERE trim(notes)<>'' AND deleted_at IS NULL;
UPDATE companies SET notes='' WHERE trim(notes)<>'' AND deleted_at IS NULL;
ALTER TABLE followups ADD created_by int REFERENCES staff, ADD assigned_by int REFERENCES staff, ADD assignee_id int REFERENCES staff;
UPDATE followups SET created_by=1 WHERE workspace_type='PERSONAL';
ALTER TABLE activities ENABLE TRIGGER owner_activity_capture;
ALTER TABLE companies ENABLE TRIGGER owner_activity_capture;
ALTER TABLE workspace_notes ENABLE TRIGGER owner_activity_capture;
ALTER TABLE followups ENABLE TRIGGER owner_activity_capture;
CREATE INDEX IF NOT EXISTS followups_assignee ON followups(assignee_id) WHERE deleted_at IS NULL;
ALTER TABLE followup_comments ADD author_id int REFERENCES staff;
ALTER TABLE time_entries ADD user_id int REFERENCES staff, ADD created_by int REFERENCES staff, ADD internal_note text NOT NULL DEFAULT '';
ALTER TABLE owner_activity_log ADD actor_id int;
ALTER TABLE audit_log ADD staff_actor int;
CREATE TABLE task_preferences (
 task_id int NOT NULL REFERENCES followups ON DELETE CASCADE, user_id int NOT NULL REFERENCES staff,
 my_day_on text NOT NULL DEFAULT '', snoozed_until timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS task_preferences_pair ON task_preferences(task_id,user_id);
INSERT INTO task_preferences(task_id,user_id,my_day_on,snoozed_until)
 SELECT id,1,my_day_on,snoozed_until FROM followups WHERE my_day_on<>'' OR snoozed_until IS NOT NULL;
CREATE TABLE notifications (
 id serial PRIMARY KEY, task_id int NOT NULL REFERENCES followups ON DELETE CASCADE,
 actor_id int NOT NULL REFERENCES staff, recipient_id int NOT NULL REFERENCES staff,
 kind text NOT NULL CHECK(kind IN ('assigned','completed')), event_id int NOT NULL,
 created_at timestamp NOT NULL DEFAULT now(), read_at timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS notify_event_recipient ON notifications(event_id,recipient_id);
CREATE INDEX IF NOT EXISTS notify_inbox ON notifications(recipient_id,id DESC);
CREATE SEQUENCE notification_event;
CREATE INDEX IF NOT EXISTS team_grants_role_idx ON team_grants(role_id);
CREATE INDEX IF NOT EXISTS team_grants_project_idx ON team_grants(project_id);
CREATE INDEX IF NOT EXISTS team_grants_company_idx ON team_grants(company_id);
CREATE INDEX IF NOT EXISTS notify_task_idx ON notifications(task_id);
CREATE INDEX IF NOT EXISTS notify_actor_idx ON notifications(actor_id);
CREATE INDEX IF NOT EXISTS prefs_user_idx ON task_preferences(user_id);
CREATE INDEX IF NOT EXISTS followups_creator_idx ON followups(created_by);
CREATE INDEX IF NOT EXISTS followups_assigner_idx ON followups(assigned_by);
CREATE INDEX IF NOT EXISTS comment_author_idx ON followup_comments(author_id);
CREATE INDEX IF NOT EXISTS notes_owner_idx ON workspace_notes(owner_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS time_entries_user_idx ON time_entries(user_id);
CREATE INDEX IF NOT EXISTS time_entries_creator_idx ON time_entries(created_by);
--> statement-breakpoint
-- All internal reads use this transaction-local search path, including ORM joins,
-- subqueries and the lazy endpoints. The client portal uses its own public tables.
CREATE SCHEMA crm_scope;
CREATE FUNCTION crm_scope.uid() RETURNS int LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('rava.actor',true),'')::int
$$;
CREATE FUNCTION crm_scope.allowed(perm text, p int DEFAULT NULL, c int DEFAULT NULL, who int DEFAULT crm_scope.uid())
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN who=1 THEN true ELSE coalesce((
   SELECT perm=ANY(r.permissions) FROM public.team_grants g
   JOIN public.team_roles r ON r.id=g.role_id JOIN public.staff s ON s.id=g.user_id
   WHERE g.user_id=who AND s.status='active' AND (
     g.project_id=p OR
     g.company_id=CASE WHEN p IS NULL THEN c ELSE coalesce((SELECT company_id FROM public.projects WHERE id=p),c) END OR
     (g.project_id IS NULL AND g.company_id IS NULL)
   ) ORDER BY (g.project_id IS NOT NULL) DESC,(g.company_id IS NOT NULL) DESC LIMIT 1
 ),false) END
$$;
CREATE FUNCTION crm_scope.can_report(c int) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT crm_scope.allowed('reports.read',NULL,c) AND NOT EXISTS (
   SELECT 1 FROM public.projects WHERE company_id=c AND deleted_at IS NULL AND
    NOT (crm_scope.allowed('projects.read',id) AND crm_scope.allowed('time.read',id) AND crm_scope.allowed('reports.read',id))
 )
$$;
CREATE FUNCTION crm_scope.time_locked(entry int, month_key text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
   SELECT 1 FROM public.time_entries t JOIN public.projects p ON p.id=t.project_id
   WHERE t.id=entry AND (
     EXISTS(SELECT 1 FROM public.report_approvals a WHERE a.company_id=p.company_id AND a.month=month_key)
     OR EXISTS(SELECT 1 FROM public.report_emails e WHERE e.company_id=p.company_id AND t.work_date BETWEEN e.week_start AND e.week_end)
   )
 )
$$;
CREATE FUNCTION crm_scope.task_visible(f public.followups, u int) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN f.workspace_type='PERSONAL' THEN f.created_by=u
 ELSE crm_scope.allowed('tasks.read',f.project_id,f.company_id,u)
 OR ((f.assignee_id=u OR f.created_by=u) AND crm_scope.allowed('tasks.self',f.project_id,f.company_id,u)) END
$$;
CREATE VIEW crm_scope.companies AS SELECT * FROM public.companies c
 WHERE crm_scope.allowed('companies.read',NULL,c.id);
-- Write-only targets for inserts (Drizzle explicitly supplies DEFAULT for computed columns).
CREATE VIEW crm_scope.project_input AS SELECT * FROM public.projects;
CREATE VIEW crm_scope.task_input AS SELECT * FROM public.followups;
CREATE VIEW crm_scope.projects AS
 SELECT id,company_id,name,client,description,status,progress,due_date,color,deleted_at,created_at,
 CASE WHEN crm_scope.allowed('contracts.read',id) THEN contract_amount END AS contract_amount,
 CASE WHEN crm_scope.allowed('contracts.read',id) THEN contract_title ELSE '' END AS contract_title
 FROM public.projects WHERE crm_scope.allowed('projects.read',id,company_id);
CREATE VIEW crm_scope.contacts AS SELECT * FROM public.contacts WHERE crm_scope.allowed('contacts.read',project_id,company_id);
CREATE VIEW crm_scope.activities AS SELECT * FROM public.activities
 WHERE crm_scope.allowed('projects.read',project_id) AND (NOT owner_review OR crm_scope.uid()=1);
CREATE VIEW crm_scope.followups AS
 SELECT f.id,f.project_id,f.company_id,f.parent_id,f.title,f.status,f.due_date,f.priority,f.is_done,
 f.owner_side,f.assignee,f.shared_with_client,f.workspace_type,f.personal_category,f.personal_amount_rial,
 f.personal_finance_note,f.recurrence_rule_id,f.done_by_client_user_id,f.deleted_at,f.completed_at,f.created_at,
 f.created_by,f.assignee_id,f.assigned_by,
 coalesce((SELECT my_day_on FROM public.task_preferences WHERE task_id=f.id AND user_id=crm_scope.uid()),'') my_day_on,
 (SELECT snoozed_until FROM public.task_preferences WHERE task_id=f.id AND user_id=crm_scope.uid()) snoozed_until
 FROM public.followups f WHERE crm_scope.task_visible(f,crm_scope.uid());
CREATE VIEW crm_scope.followup_comments AS SELECT * FROM public.followup_comments c WHERE
 EXISTS(SELECT 1 FROM crm_scope.followups f WHERE f.id=c.followup_id AND f.deleted_at IS NULL);
CREATE VIEW crm_scope.followup_recurrence AS SELECT * FROM public.followup_recurrence r WHERE
 EXISTS(SELECT 1 FROM crm_scope.followups f WHERE f.id=r.template_followup_id AND f.deleted_at IS NULL);
CREATE VIEW crm_scope.personal_categories AS SELECT * FROM public.personal_categories WHERE owner_id=crm_scope.uid();
CREATE VIEW crm_scope.note_categories AS SELECT * FROM public.note_categories WHERE owner_id=crm_scope.uid();
CREATE VIEW crm_scope.workspace_notes AS SELECT * FROM public.workspace_notes n WHERE
 (n.owner_id=crm_scope.uid() OR EXISTS (SELECT 1 FROM public.note_shares s WHERE s.note_id=n.id AND s.user_id=crm_scope.uid()))
 AND (n.project_id IS NULL OR crm_scope.allowed('projects.read',n.project_id))
 AND (n.company_id IS NULL OR n.project_id IS NOT NULL OR crm_scope.allowed('companies.read',NULL,n.company_id));
CREATE VIEW crm_scope.files AS SELECT * FROM public.files WHERE crm_scope.allowed('files.read',project_id)
 AND (category<>'قرارداد' OR crm_scope.allowed('contracts.read',project_id));
CREATE VIEW crm_scope.time_entries AS SELECT * FROM public.time_entries WHERE crm_scope.allowed('time.read',project_id)
 OR (user_id=crm_scope.uid() AND crm_scope.allowed('time.self',project_id));
CREATE VIEW crm_scope.client_users AS SELECT * FROM public.client_users WHERE crm_scope.allowed('clients.manage',NULL,company_id) OR crm_scope.can_report(company_id);
CREATE VIEW crm_scope.report_comments AS SELECT * FROM public.report_comments WHERE crm_scope.can_report(company_id);
CREATE VIEW crm_scope.report_approvals AS SELECT * FROM public.report_approvals WHERE crm_scope.can_report(company_id);
CREATE VIEW crm_scope.report_emails AS SELECT * FROM public.report_emails WHERE crm_scope.can_report(company_id);
CREATE VIEW crm_scope.invoices AS SELECT * FROM public.invoices WHERE crm_scope.allowed('finance.read',project_id,company_id);
CREATE VIEW crm_scope.payment_milestones AS SELECT * FROM public.payment_milestones WHERE crm_scope.allowed('contracts.read',project_id);
CREATE VIEW crm_scope.invoice_lines AS SELECT * FROM public.invoice_lines WHERE invoice_id IN (SELECT id FROM crm_scope.invoices);
CREATE VIEW crm_scope.invoice_deductions AS SELECT * FROM public.invoice_deductions WHERE invoice_id IN (SELECT id FROM crm_scope.invoices);
CREATE VIEW crm_scope.payments AS SELECT * FROM public.payments WHERE crm_scope.allowed('finance.read',project_id,company_id);
CREATE VIEW crm_scope.received_items AS SELECT * FROM public.received_items WHERE crm_scope.allowed('finance.read',project_id,company_id);
CREATE VIEW crm_scope.seller_profile AS SELECT * FROM public.seller_profile WHERE crm_scope.allowed('finance.read');
CREATE VIEW crm_scope.audit_log AS SELECT * FROM public.audit_log WHERE coalesce(staff_actor,1)=crm_scope.uid();
CREATE VIEW crm_scope.owner_activity_log AS SELECT * FROM public.owner_activity_log l WHERE
 CASE WHEN entity='workspace_notes' THEN EXISTS (SELECT 1 FROM crm_scope.workspace_notes n WHERE n.id=l.entity_id AND n.owner_id=crm_scope.uid())
 WHEN entity IN ('followups','followup_comments') THEN EXISTS (SELECT 1 FROM crm_scope.followups f WHERE f.id=CASE WHEN entity='followups' THEN l.entity_id ELSE (l.details->>'followupId')::int END
 AND (l.workspace_type='BUSINESS' OR f.created_by=crm_scope.uid()))
 WHEN workspace_type='PERSONAL' THEN false
 WHEN entity='activities' THEN EXISTS (SELECT 1 FROM crm_scope.activities a WHERE a.id=l.entity_id)
 WHEN entity='time_entries' THEN EXISTS (SELECT 1 FROM crm_scope.time_entries t WHERE t.id=l.entity_id)
 WHEN entity='files' THEN EXISTS (SELECT 1 FROM crm_scope.files f WHERE f.id=l.entity_id)
 WHEN entity IN ('payments','invoices','received_items','payment_milestones') THEN crm_scope.allowed('finance.read',project_id,company_id)
 WHEN entity='companies' THEN crm_scope.allowed('companies.read',NULL,company_id)
 WHEN entity='projects' THEN crm_scope.allowed('projects.read',project_id,company_id)
 WHEN entity='contacts' THEN crm_scope.allowed('contacts.read',project_id,company_id)
 ELSE crm_scope.can_report(company_id) END;
ALTER FUNCTION public.capture_owner_activity() SET search_path=public,pg_catalog;
ALTER TABLE owner_activity_log ALTER COLUMN actor_id SET DEFAULT crm_scope.uid();
ALTER TABLE audit_log ALTER COLUMN staff_actor SET DEFAULT crm_scope.uid();

--> statement-breakpoint
-- Check the old AND new target. Reading a row never implies permission to change it.
CREATE FUNCTION crm_scope.enforce_writes() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_catalog AS $$
DECLARE
 u int:=crm_scope.uid(); oldval jsonb; newval jsonb; v jsonb; p int; c int; target int;
 mode text; perm text; f followups%ROWTYPE; ok boolean; item_id int;
BEGIN
 -- Trusted non-staff paths (client-specific endpoints, migrations and jobs) do not set a staff identity.
 IF u IS NULL THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
 IF TG_OP <> 'INSERT' THEN oldval:=to_jsonb(OLD); END IF;
 IF TG_OP <> 'DELETE' THEN
   IF TG_TABLE_NAME='followups' THEN
     IF TG_OP='INSERT' AND NEW.recurrence_rule_id IS NULL THEN NEW.created_by:=u; END IF;
     IF NEW.workspace_type='PERSONAL' THEN
       IF TG_OP='UPDATE' AND OLD.workspace_type='BUSINESS' THEN NEW.created_by:=u; END IF;
       NEW.assignee_id:=NULL; NEW.assigned_by:=NULL; NEW.assignee:='';
     ELSIF NEW.owner_side='client' THEN
       NEW.assignee_id:=NULL; NEW.assigned_by:=NULL;
     ELSIF NEW.assignee_id IS NOT NULL AND
       (TG_OP='INSERT' OR OLD.assignee_id IS DISTINCT FROM NEW.assignee_id OR OLD.project_id IS DISTINCT FROM NEW.project_id OR OLD.company_id IS DISTINCT FROM NEW.company_id) THEN
       IF NOT EXISTS(SELECT 1 FROM staff WHERE id=NEW.assignee_id AND status='active')
          OR NOT coalesce(crm_scope.task_visible(NEW,NEW.assignee_id),false) THEN
         IF TG_OP='INSERT' AND NEW.recurrence_rule_id IS NOT NULL THEN
           -- An inactive assignee must not block expansion of the rest of the calendar.
           NEW.assignee_id:=NULL; NEW.assigned_by:=NULL; NEW.assignee:='';
         ELSE
           RAISE EXCEPTION 'Invalid assignee' USING ERRCODE='42501';
         END IF;
       END IF;
       IF (NEW.recurrence_rule_id IS NULL OR TG_OP='UPDATE') AND current_setting('rava.reconcile',true) IS DISTINCT FROM 'on' THEN NEW.assigned_by:=u; END IF;
     END IF;
     IF NEW.parent_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM crm_scope.followups WHERE id=NEW.parent_id AND deleted_at IS NULL AND workspace_type=NEW.workspace_type) THEN
       RAISE EXCEPTION 'Parent unavailable' USING ERRCODE='42501';
     END IF;
   ELSIF TG_TABLE_NAME='time_entries' AND TG_OP='INSERT' THEN NEW.created_by:=u;
   ELSIF TG_TABLE_NAME='followup_comments' AND TG_OP='INSERT' THEN NEW.author_id:=u;
   ELSIF TG_TABLE_NAME IN ('workspace_notes','personal_categories','note_categories') AND TG_OP='INSERT' THEN NEW.owner_id:=u;
   END IF;
   newval:=to_jsonb(NEW);
 END IF;
 mode:=CASE WHEN TG_OP='DELETE' OR (newval->>'deleted_at' IS NOT NULL AND oldval->>'deleted_at' IS NULL) THEN 'delete'
            WHEN TG_OP='INSERT' THEN 'create' ELSE 'edit' END;
 -- Staff-facing plans can only count visible children. Preserve the existing
 -- no-cascade and approved-period rules even if a related row is hidden.
 IF mode='delete' THEN
   item_id:=(oldval->>'id')::int;
   CASE TG_TABLE_NAME
   WHEN 'companies' THEN
     ok:=NOT EXISTS(SELECT 1 FROM projects WHERE company_id=item_id AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM contacts WHERE company_id=item_id AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM invoices WHERE company_id=item_id AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM payments WHERE company_id=item_id AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM received_items WHERE company_id=item_id AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM followups WHERE company_id=item_id AND project_id IS NULL AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM workspace_notes WHERE company_id=item_id AND deleted_at IS NULL);
   WHEN 'projects' THEN
     ok:=NOT EXISTS(SELECT 1 FROM activities WHERE project_id=item_id AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM contacts WHERE project_id=item_id AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM files WHERE project_id=item_id AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM time_entries WHERE project_id=item_id AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM invoices WHERE project_id=item_id AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM payments WHERE project_id=item_id AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM received_items WHERE project_id=item_id AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM followups WHERE project_id=item_id AND deleted_at IS NULL)
       AND NOT EXISTS(SELECT 1 FROM workspace_notes WHERE project_id=item_id AND deleted_at IS NULL);
   WHEN 'followups' THEN ok:=NOT EXISTS(SELECT 1 FROM followups WHERE parent_id=item_id AND deleted_at IS NULL);
   WHEN 'invoices' THEN ok:=NOT EXISTS(SELECT 1 FROM payments WHERE invoice_id=item_id AND deleted_at IS NULL);
   ELSE ok:=true;
   END CASE;
   IF NOT ok THEN RAISE EXCEPTION 'Cannot remove record' USING ERRCODE='42501'; END IF;
 END IF;
 FOREACH v IN ARRAY ARRAY[oldval,newval] LOOP
   CONTINUE WHEN v IS NULL;
   p:=(v->>'project_id')::int; c:=(v->>'company_id')::int; item_id:=(v->>'id')::int;
   ok:=false; perm:=NULL;
   CASE TG_TABLE_NAME
   WHEN 'workspace_notes','personal_categories','note_categories' THEN
     ok:=(v->>'owner_id')::int=u AND (p IS NULL OR crm_scope.allowed('projects.read',p))
       AND (p IS NOT NULL OR c IS NULL OR crm_scope.allowed('companies.read',NULL,c));
   WHEN 'projects' THEN
     IF mode<>'create' THEN p:=item_id; END IF;
     IF mode='edit' AND (newval-'contract_title'-'contract_amount')=(oldval-'contract_title'-'contract_amount') THEN
       ok:=crm_scope.allowed('contracts.edit',p,c) OR newval=oldval;
     ELSE
       perm:='projects.'||mode;
       IF mode='edit' AND oldval->>'company_id' IS DISTINCT FROM newval->>'company_id' AND NOT crm_scope.allowed('projects.edit',NULL,c) THEN
         RAISE EXCEPTION 'Invalid company transfer' USING ERRCODE='42501';
       END IF;
     END IF;
   WHEN 'companies' THEN c:=CASE WHEN mode<>'create' THEN item_id END; perm:='companies.'||mode;
   WHEN 'activities' THEN perm:=CASE WHEN mode='delete' THEN 'projects.delete' ELSE 'projects.edit' END;
   WHEN 'contacts' THEN perm:='contacts.'||mode;
   WHEN 'followups' THEN
     IF v->>'workspace_type'='PERSONAL' THEN ok:=(v->>'created_by')::int=u;
     ELSIF mode='create' AND v->>'recurrence_rule_id' IS NOT NULL THEN
       ok:=EXISTS(SELECT 1 FROM crm_scope.followup_recurrence WHERE id=(v->>'recurrence_rule_id')::int);
     ELSE
       ok:=crm_scope.allowed('tasks.'||mode,p,c) OR (mode='edit' AND (v->>'assignee_id')::int=u
         AND crm_scope.allowed('tasks.self',p,c) AND
         (oldval-ARRAY['status','is_done','completed_at','done_by_client_user_id'])=(newval-ARRAY['status','is_done','completed_at','done_by_client_user_id']));
       IF (v->>'shared_with_client')::boolean AND NOT crm_scope.allowed('tasks.share',p,c)
         AND (mode<>'edit' OR (oldval->>'shared_with_client',oldval->>'title',oldval->>'owner_side',oldval->>'assignee') IS DISTINCT FROM
         (newval->>'shared_with_client',newval->>'title',newval->>'owner_side',newval->>'assignee')) THEN ok:=false; END IF;
     END IF;
   WHEN 'followup_comments','followup_recurrence' THEN
     target:=coalesce(v->>'followup_id',v->>'template_followup_id')::int;
     SELECT * INTO f FROM public.followups WHERE id=target AND deleted_at IS NULL;
     ok:=FOUND AND crm_scope.task_visible(f,u) AND
       (f.workspace_type='PERSONAL' OR crm_scope.allowed('tasks.edit',f.project_id,f.company_id) OR
       (TG_TABLE_NAME='followup_comments' AND crm_scope.allowed('tasks.comment',f.project_id,f.company_id)
        AND (mode='create' OR (v->>'author_id')::int=u)) OR
       (TG_TABLE_NAME='followup_recurrence' AND mode='edit' AND oldval-'last_expanded_on'=newval-'last_expanded_on'));
   WHEN 'time_entries' THEN
     ok:=CASE WHEN mode='delete' THEN crm_scope.allowed('time.delete',p)
        ELSE crm_scope.allowed('time.edit',p) OR (crm_scope.allowed('time.self',p) AND (v->>'user_id')::int=u) END;
   WHEN 'files' THEN ok:=crm_scope.allowed('files.'||mode,p) AND (v->>'category'<>'قرارداد' OR crm_scope.allowed('contracts.edit',p));
   WHEN 'invoices','received_items','seller_profile' THEN perm:=CASE WHEN mode='delete' THEN 'finance.delete' ELSE 'finance.edit' END;
   WHEN 'payments' THEN perm:=CASE WHEN mode='delete' THEN 'finance.delete' ELSE 'payments.edit' END;
   WHEN 'payment_milestones' THEN perm:='contracts.edit';
   WHEN 'invoice_lines','invoice_deductions' THEN
     SELECT project_id,company_id INTO p,c FROM public.invoices WHERE id=(v->>'invoice_id')::int;
     ok:=FOUND AND crm_scope.allowed('finance.edit',p,c);
   WHEN 'client_users' THEN perm:='clients.manage';
   WHEN 'report_comments','report_emails' THEN ok:=crm_scope.can_report(c) AND crm_scope.allowed('reports.send',NULL,c);
   END CASE;
   IF perm IS NOT NULL THEN ok:=crm_scope.allowed(perm,p,c); END IF;
   IF NOT coalesce(ok,false) THEN RAISE EXCEPTION 'Operation not allowed' USING ERRCODE='42501'; END IF;
 END LOOP;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['projects','companies','contacts','activities','followups','workspace_notes',
 'personal_categories','note_categories','followup_comments','followup_recurrence','files','time_entries',
 'seller_profile','invoices','invoice_lines','invoice_deductions','received_items','payments',
 'payment_milestones','client_users','report_comments','report_emails'] LOOP
   EXECUTE format('CREATE TRIGGER enforce_staff BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION crm_scope.enforce_writes()',t);
 END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION crm_scope.notify_task() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_catalog AS $$
DECLARE u int:=crm_scope.uid(); recipient int; kind text;
BEGIN
 IF current_setting('rava.reconcile',true)='on' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND (NEW.deleted_at IS NOT NULL OR NEW.workspace_type='PERSONAL' OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id) THEN
   DELETE FROM notifications WHERE task_id=NEW.id;
 END IF;
 IF NEW.is_done THEN DELETE FROM task_preferences WHERE task_id=NEW.id; END IF;
 IF u IS NULL OR NEW.deleted_at IS NOT NULL OR NEW.workspace_type<>'BUSINESS'
   OR (TG_OP='INSERT' AND NEW.recurrence_rule_id IS NOT NULL) THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.status='انجام‌شده' AND OLD.status IS DISTINCT FROM NEW.status THEN
   recipient:=coalesce(NEW.assigned_by,NEW.created_by); kind:='completed';
 ELSIF NEW.assignee_id IS NOT NULL AND NOT NEW.is_done AND (TG_OP='INSERT' OR OLD.assignee_id IS DISTINCT FROM NEW.assignee_id) THEN
   recipient:=NEW.assignee_id; kind:='assigned';
 END IF;
 IF recipient<>u AND crm_scope.task_visible(NEW,recipient) AND EXISTS(SELECT 1 FROM staff WHERE id=recipient AND status='active') THEN
   INSERT INTO notifications(task_id,actor_id,recipient_id,kind,event_id) VALUES(NEW.id,u,recipient,kind,nextval('notification_event'));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER task_inbox AFTER INSERT OR UPDATE ON followups FOR EACH ROW EXECUTE FUNCTION crm_scope.notify_task();
