CREATE TABLE "realm_access" (
	"user_id" text NOT NULL,
	"realm_id" text NOT NULL,
	"how" text NOT NULL,
	"granted_at" bigint NOT NULL,
	CONSTRAINT "realm_access_user_id_realm_id_pk" PRIMARY KEY("user_id","realm_id")
);
--> statement-breakpoint
CREATE TABLE "trial_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"realm_id" text NOT NULL,
	"question_ids" json NOT NULL,
	"expires_at" bigint NOT NULL,
	"finished_at" bigint,
	"passed" boolean
);
--> statement-breakpoint
ALTER TABLE "saves" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "saves" ADD COLUMN "write_id" text;--> statement-breakpoint
ALTER TABLE "realm_access" ADD CONSTRAINT "realm_access_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trial_attempts" ADD CONSTRAINT "trial_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "trial_attempts_running" ON "trial_attempts" USING btree ("user_id","realm_id") WHERE "trial_attempts"."finished_at" is null;