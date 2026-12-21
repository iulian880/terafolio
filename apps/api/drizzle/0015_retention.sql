ALTER TABLE "users" ADD COLUMN "first_visible_day" date;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_visible_day" date;
--> statement-breakpoint
INSERT INTO site_totals(day,metric,total)
  VALUES ((now() AT TIME ZONE 'Europe/Bucharest')::date, 'usage_started', 1);
