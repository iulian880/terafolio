CREATE TABLE "site_experiments" (
	"id" smallint PRIMARY KEY NOT NULL,
	"revision" integer NOT NULL,
	"feedback_percent" smallint NOT NULL,
	"line_chart" boolean NOT NULL,
	CONSTRAINT "site_experiments_singleton" CHECK ("site_experiments"."id" = 1),
	CONSTRAINT "site_experiments_revision" CHECK ("site_experiments"."revision" > 0),
	CONSTRAINT "site_experiments_percent" CHECK ("site_experiments"."feedback_percent" between 0 and 100)
);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE site_experiments TO terafolio_app;
