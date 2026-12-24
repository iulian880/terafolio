CREATE TABLE "deleted_sessions" (
	"id" "bytea" PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON TABLE "deleted_sessions" TO terafolio_app;
