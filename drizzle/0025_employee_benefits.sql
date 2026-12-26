CREATE TABLE IF NOT EXISTS "benefit_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL CONSTRAINT "benefit_entries_user_id_staff_id_fk" REFERENCES public.staff(id),
	"actor_id" integer NOT NULL CONSTRAINT "benefit_entries_actor_id_staff_id_fk" REFERENCES public.staff(id),
	"source" text NOT NULL,
	"kind" text NOT NULL,
	"amount" bigint NOT NULL,
	"day" date NOT NULL,
	"description" text NOT NULL,
	"request_key" text NOT NULL,
	"reversal_of" integer CONSTRAINT "benefit_entries_reversal_of_benefit_entries_id_fk" REFERENCES public.benefit_entries(id),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "benefit_amount_positive" CHECK ("benefit_entries"."amount" > 0 AND "benefit_entries"."amount" <= 999999999999999999),
	CONSTRAINT "benefit_kind" CHECK ("benefit_entries"."kind" IN ('grant','spend'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "benefit_request_key" ON "benefit_entries" USING btree ("request_key");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "benefit_reversal" ON "benefit_entries" USING btree ("reversal_of");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "benefit_user_history" ON "benefit_entries" USING btree ("user_id","id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "benefit_user_source" ON "benefit_entries" USING btree ("user_id","source");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "benefit_actor" ON "benefit_entries" USING btree ("actor_id");
--> statement-breakpoint
CREATE OR REPLACE VIEW crm_scope.benefit_entries WITH (security_barrier=true) AS
 SELECT * FROM public.benefit_entries
 WHERE crm_scope.uid()=1 OR user_id=crm_scope.uid()
 WITH CASCADED CHECK OPTION;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION crm_scope.check_benefit_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original public.benefit_entries%ROWTYPE; balance numeric;
BEGIN
 IF TG_OP <> 'INSERT' OR crm_scope.uid() IS DISTINCT FROM 1 OR NEW.actor_id <> 1 THEN
   RAISE EXCEPTION 'Immutable benefit journal' USING ERRCODE='42501';
 END IF;
 -- Serialize writes per beneficiary. The same lock is acquired by the service
 -- before checking the request key, so retries and competing debits are safe.
 PERFORM pg_advisory_xact_lock(174263, NEW.user_id);
 IF NEW.reversal_of IS NOT NULL THEN
   SELECT * INTO original FROM public.benefit_entries WHERE id=NEW.reversal_of;
   IF NOT FOUND OR original.reversal_of IS NOT NULL OR original.user_id<>NEW.user_id
      OR original.source<>NEW.source OR original.amount<>NEW.amount OR original.kind=NEW.kind THEN
     RAISE EXCEPTION 'Invalid benefit reversal' USING ERRCODE='23514';
   END IF;
 ELSIF NOT EXISTS (SELECT 1 FROM public.staff WHERE id=NEW.user_id AND status='active') THEN
   RAISE EXCEPTION 'Inactive beneficiary' USING ERRCODE='23514';
 END IF;
 SELECT coalesce(sum(CASE WHEN kind='grant' THEN amount ELSE -amount END),0)
 INTO balance FROM public.benefit_entries WHERE user_id=NEW.user_id AND source=NEW.source;
 IF NEW.kind='spend' AND NEW.amount>balance THEN
   RAISE EXCEPTION 'Insufficient benefit credit' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS benefit_immutable ON public.benefit_entries;
CREATE TRIGGER benefit_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.benefit_entries
 FOR EACH ROW EXECUTE FUNCTION crm_scope.check_benefit_entry();
