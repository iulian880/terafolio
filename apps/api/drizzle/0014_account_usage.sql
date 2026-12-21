ALTER TABLE "users" ADD COLUMN "login_count" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "visible_ms" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- Count only retained successful login events, under each account's normal RLS scope.
-- No session lengths, audit details or page history are copied.
DO $$
DECLARE
  account_id uuid;
BEGIN
  FOR account_id IN SELECT id FROM users LOOP
    PERFORM set_config('app.user_id', account_id::text, true);
    UPDATE users SET login_count = (
      SELECT count(*) FROM audit_events WHERE user_id = account_id AND type = 'login'
    ) WHERE id = account_id;
  END LOOP;
  PERFORM set_config('app.user_id', '', true);
END $$;
--> statement-breakpoint
INSERT INTO site_totals(day,metric,total)
  VALUES ((now() AT TIME ZONE 'Europe/Bucharest')::date, 'app_time_started', 1);
