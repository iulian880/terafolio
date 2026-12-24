CREATE TABLE "site_totals" (
  "day" date NOT NULL,
  "metric" text NOT NULL CHECK ("metric" ~ '^[a-z0-9_]{1,48}$'),
  "total" bigint NOT NULL CHECK ("total" >= 0),
  PRIMARY KEY ("day", "metric")
);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "site_totals" TO terafolio_app;
--> statement-breakpoint
-- Historical accounts are counted once. No user fields or audit logs are copied.
INSERT INTO site_totals(day,metric,total)
  SELECT (now() AT TIME ZONE 'Europe/Bucharest')::date, 'tracking_started', 1
  UNION ALL
  SELECT (created_at AT TIME ZONE 'Europe/Bucharest')::date, 'registered', count(*) FROM users GROUP BY 1
  UNION ALL
  SELECT (email_verified_at AT TIME ZONE 'Europe/Bucharest')::date, 'verified', count(*) FROM users
  WHERE email_verified_at IS NOT NULL GROUP BY 1;
--> statement-breakpoint
-- After 90 days keep just one running count per route, without a date.
CREATE TABLE site_flow_history (
  metric text PRIMARY KEY CHECK (metric ~ '^flow_[a-q]{2,6}$'),
  total bigint NOT NULL CHECK (total >= 0)
);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE site_flow_history TO terafolio_app;
