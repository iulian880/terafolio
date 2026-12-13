CREATE TABLE "counters" (
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"value" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "counters_user_id_name_pk" PRIMARY KEY("user_id","name"),
	CONSTRAINT "counters_name_check" CHECK ("counters"."name" in ('client', 'protocol'))
);
--> statement-breakpoint
ALTER TABLE "counters" ADD CONSTRAINT "counters_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;