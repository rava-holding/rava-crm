ALTER TABLE "received_items" ADD COLUMN "status_history" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
-- Refresh the scoped view because PostgreSQL expands SELECT * at creation time.
CREATE OR REPLACE VIEW crm_scope.received_items AS SELECT * FROM public.received_items WHERE crm_scope.allowed('finance.read',project_id,company_id);
