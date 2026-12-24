CREATE TABLE "patient_portals" (
	"user_id" uuid NOT NULL,
	"record_id" uuid NOT NULL,
	"locator" text NOT NULL,
	"proof_hash" "bytea" NOT NULL,
	"wrap" jsonb NOT NULL,
	"page" jsonb NOT NULL,
	"reply" jsonb,
	"revision" integer DEFAULT 1 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "patient_portals_user_id_record_id_pk" PRIMARY KEY("user_id","record_id"),
	CONSTRAINT "patient_portals_locator_unique" UNIQUE("locator"),
	CONSTRAINT "patient_portals_locator" CHECK ("patient_portals"."locator" ~ '^[A-Za-z0-9_-]{43}$'),
	CONSTRAINT "patient_portals_proof" CHECK (octet_length("patient_portals"."proof_hash") = 32),
	CONSTRAINT "patient_portals_revision" CHECK ("patient_portals"."revision" > 0),
	CONSTRAINT "patient_portals_wrap" CHECK (octet_length("patient_portals"."wrap"->>'ct') between 22 and 2048),
	CONSTRAINT "patient_portals_page" CHECK (octet_length("patient_portals"."page"->>'ct') between 22 and 65536),
	CONSTRAINT "patient_portals_reply" CHECK (octet_length("patient_portals"."reply"->>'ct') between 22 and 32768)
);
--> statement-breakpoint
ALTER TABLE "patient_portals" ADD CONSTRAINT "patient_portals_user_id_record_id_records_user_id_id_fk" FOREIGN KEY ("user_id","record_id") REFERENCES "public"."records"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "patient_portals_expiry_idx" ON "patient_portals" USING btree ("user_id","expires_at");
--> statement-breakpoint
-- Remove the broad default grant from 0001. No application query needs to
-- return the verifier. Credentials and expiration cannot be edited in place.
REVOKE ALL ON TABLE patient_portals FROM terafolio_app;
--> statement-breakpoint
GRANT SELECT (user_id, record_id, locator, wrap, page, reply, revision, expires_at),
  INSERT, UPDATE (page, reply, revision), DELETE ON TABLE patient_portals TO terafolio_app;
--> statement-breakpoint
ALTER TABLE patient_portals ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE patient_portals FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY portal_owner ON patient_portals TO terafolio_app
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY portal_active_record ON patient_portals AS RESTRICTIVE FOR INSERT TO terafolio_app
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.records r JOIN public.users u ON u.id = r.user_id
      WHERE r.user_id = patient_portals.user_id AND r.id = patient_portals.record_id
        AND NOT r.deleted AND r.envelope IS NOT NULL
        AND u.disabled_at IS NULL AND u.email_verified_at IS NOT NULL
    )
  );
--> statement-breakpoint
CREATE POLICY portal_guest_read ON patient_portals FOR SELECT TO terafolio_app
  USING (locator = current_setting('app.portal_locator', true));
--> statement-breakpoint
CREATE POLICY portal_guest_reply ON patient_portals FOR UPDATE TO terafolio_app
  USING (locator = current_setting('app.portal_locator', true));
--> statement-breakpoint
-- All guest operations require both components. A supplied locator alone
-- never grants access. Maintenance runs in the owner's scope after expiry.
CREATE POLICY portal_access ON patient_portals AS RESTRICTIVE TO terafolio_app
  USING (
    user_id = nullif(current_setting('app.user_id', true), '')::uuid
    OR (
      nullif(current_setting('app.user_id', true), '') IS NULL
      AND locator = current_setting('app.portal_locator', true)
      AND encode(proof_hash, 'hex') = current_setting('app.portal_hash', true)
      AND expires_at > statement_timestamp()
      AND EXISTS (
        SELECT 1 FROM public.users u WHERE u.id = patient_portals.user_id
          AND u.disabled_at IS NULL AND u.email_verified_at IS NOT NULL
      )
    )
  );
--> statement-breakpoint
CREATE FUNCTION public.portal_check_edit() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.revision <> OLD.revision + 1
    OR (CASE WHEN OLD.user_id = nullif(current_setting('app.user_id', true), '')::uuid
          THEN NEW.reply IS DISTINCT FROM OLD.reply
          ELSE NEW.page IS DISTINCT FROM OLD.page END)
  THEN
    RAISE EXCEPTION 'invalid portal update' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER portal_check_edit BEFORE UPDATE ON patient_portals
  FOR EACH ROW EXECUTE FUNCTION public.portal_check_edit();
--> statement-breakpoint
-- Sync uses tombstones instead of physical deletes. Invalidate the link in
-- the same transaction, including when a later push restores this record.
CREATE FUNCTION public.portal_remove_link() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  DELETE FROM public.patient_portals WHERE user_id = NEW.user_id AND record_id = NEW.id;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER portal_remove_link AFTER UPDATE OF deleted, envelope ON records
  FOR EACH ROW WHEN (NEW.deleted OR NEW.envelope IS NULL)
  EXECUTE FUNCTION public.portal_remove_link();
