GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "blobs" TO terafolio_app;
--> statement-breakpoint
ALTER TABLE "blobs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "blobs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS blobs_owner ON "blobs";
--> statement-breakpoint
CREATE POLICY blobs_owner ON "blobs"
  USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);
