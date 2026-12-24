GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "counters" TO terafolio_app;
--> statement-breakpoint
ALTER TABLE "counters" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "counters" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS user_isolation ON "counters";
--> statement-breakpoint
CREATE POLICY user_isolation ON "counters"
  USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);
