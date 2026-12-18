CREATE TABLE "finance_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"book" text NOT NULL,
	"actor_id" integer NOT NULL,
	"request_key" text NOT NULL,
	"digest" text NOT NULL,
	"kind" text NOT NULL,
	"day" date NOT NULL,
	"source_key" text,
	"reversal_of" integer,
	"payload" jsonb NOT NULL,
	"legs" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "finance_events" ADD CONSTRAINT "finance_events_actor_id_staff_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_events" ADD CONSTRAINT "finance_events_reversal_of_finance_events_id_fk" FOREIGN KEY ("reversal_of") REFERENCES "public"."finance_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "finance_request" ON "finance_events" USING btree ("book","request_key");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "finance_reverse" ON "finance_events" USING btree ("reversal_of");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "finance_day" ON "finance_events" USING btree ("book","day","id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "finance_actor" ON "finance_events" USING btree ("actor_id");
ALTER TABLE finance_events ADD CONSTRAINT finance_book CHECK(book IN ('PERSONAL','BUSINESS'));
CREATE VIEW crm_scope.finance_events AS SELECT * FROM public.finance_events
 WHERE crm_scope.uid()=1 WITH CASCADED CHECK OPTION;
CREATE FUNCTION crm_scope.check_finance_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE l jsonb; total numeric:=0;
BEGIN
 IF TG_OP <> 'INSERT' OR crm_scope.uid() IS DISTINCT FROM 1 OR NEW.actor_id <> 1 THEN
   RAISE EXCEPTION 'Immutable finance journal' USING ERRCODE='42501';
 END IF;
 IF NEW.book='PERSONAL' AND NEW.payload ?| ARRAY['paymentId','projectId','invoiceId','itemId','companyId'] THEN
   RAISE EXCEPTION 'Personal context';
 END IF;
 IF NEW.reversal_of IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.finance_events WHERE id=NEW.reversal_of AND book=NEW.book AND reversal_of IS NULL) THEN
   RAISE EXCEPTION 'Invalid reversal';
 END IF;
 IF jsonb_typeof(NEW.legs)<>'array' OR (jsonb_array_length(NEW.legs)=0 AND NEW.kind NOT IN ('account','rule','claim','bill','forecast','confirm','close','covered','bounce','archive','grantRead','revokeRead','reverse')) THEN RAISE EXCEPTION 'Missing postings'; END IF;
 FOR l IN SELECT * FROM jsonb_array_elements(NEW.legs) LOOP
   IF coalesce(l->>'account','')='' OR coalesce(l->>'amount','') !~ '^-?[1-9][0-9]*$' THEN RAISE EXCEPTION 'Invalid line'; END IF;
   total:=total+(l->>'amount')::numeric;
 END LOOP;
 IF total<>0 THEN RAISE EXCEPTION 'Unbalanced'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_immutable BEFORE INSERT OR UPDATE OR DELETE ON finance_events FOR EACH ROW EXECUTE FUNCTION crm_scope.check_finance_event();
CREATE FUNCTION crm_scope.protect_finance_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT FROM public.finance_events e WHERE e.source_key=TG_TABLE_NAME||':'||OLD.id
   AND NOT EXISTS (SELECT FROM public.finance_events r WHERE r.reversal_of=e.id)) THEN
  RAISE EXCEPTION 'Reverse finance link first' USING ERRCODE='42501';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_payment_guard BEFORE UPDATE OR DELETE ON payments FOR EACH ROW EXECUTE FUNCTION crm_scope.protect_finance_source();
CREATE TRIGGER finance_item_guard BEFORE UPDATE OR DELETE ON received_items FOR EACH ROW EXECUTE FUNCTION crm_scope.protect_finance_source();
CREATE INDEX IF NOT EXISTS finance_source ON finance_events(source_key) WHERE source_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS finance_project ON finance_events((payload->>'projectId')) WHERE book='BUSINESS';
-- Project grants permit only the approved aggregates, never cash accounts or raw postings.
CREATE VIEW crm_scope.finance_project_access WITH (security_barrier=true) AS
 SELECT DISTINCT ON (e.payload->>'projectId')
 (e.payload->>'projectId')::int AS project_id,e.kind
 FROM public.finance_events e
 WHERE e.book='BUSINESS' AND e.kind IN ('grantRead','revokeRead')
 AND (e.payload->>'memberId')::int=crm_scope.uid()
 AND crm_scope.allowed('projects.read',(e.payload->>'projectId')::int)
 ORDER BY e.payload->>'projectId',e.id DESC;
CREATE VIEW crm_scope.finance_project_totals WITH (security_barrier=true) AS
 SELECT g.project_id,
 -sum(CASE WHEN l->>'account'='revenue:'||g.project_id THEN (l->>'amount')::numeric ELSE 0 END)::bigint AS revenue,
 sum(CASE WHEN l->>'account' IN ('fee:'||g.project_id,'expense:'||g.project_id) THEN (l->>'amount')::numeric ELSE 0 END)::bigint AS cost
 FROM crm_scope.finance_project_access g
 JOIN public.finance_events e ON e.book='BUSINESS' AND e.payload->>'projectId'=g.project_id::text
 LEFT JOIN LATERAL jsonb_array_elements(e.legs) l ON true
 WHERE g.kind='grantRead' AND e.reversal_of IS NULL AND NOT EXISTS (SELECT FROM public.finance_events r WHERE r.reversal_of=e.id)
 GROUP BY g.project_id;
