CREATE TYPE "public"."account_type" AS ENUM('bank', 'credit_card', 'wallet', 'cash', 'loan', 'investment');--> statement-breakpoint
CREATE TYPE "public"."anomaly_type" AS ENUM('spike', 'duplicate', 'new_merchant', 'price_hike');--> statement-breakpoint
CREATE TYPE "public"."category_kind" AS ENUM('expense', 'income', 'transfer');--> statement-breakpoint
CREATE TYPE "public"."category_source" AS ENUM('rule', 'user_rule', 'ml', 'llm', 'user');--> statement-breakpoint
CREATE TYPE "public"."chat_role" AS ENUM('user', 'assistant', 'tool');--> statement-breakpoint
CREATE TYPE "public"."ingestion_row_status" AS ENUM('pending', 'accepted', 'rejected', 'duplicate');--> statement-breakpoint
CREATE TYPE "public"."ingestion_status" AS ENUM('queued', 'parsing', 'categorizing', 'review', 'committed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."recurring_kind" AS ENUM('subscription', 'bill', 'emi', 'salary');--> statement-breakpoint
CREATE TYPE "public"."recurring_status" AS ENUM('detected', 'confirmed', 'dismissed', 'ended');--> statement-breakpoint
CREATE TABLE "user_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"monthly_income_minor" bigint,
	"currency" text DEFAULT 'INR' NOT NULL,
	"locale" text,
	"timezone" text,
	"risk_profile" text,
	"tax_regime" text,
	"mask_amounts" boolean DEFAULT false NOT NULL,
	"notification_prefs" jsonb
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" "citext" NOT NULL,
	"password_hash" text,
	"full_name" text,
	"google_sub" text,
	"email_verified_at" timestamp with time zone,
	"is_demo" boolean DEFAULT false NOT NULL,
	"role" text NOT NULL,
	"totp_secret_enc" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_google_sub_unique" UNIQUE("google_sub")
);
--> statement-breakpoint
CREATE TABLE "refresh_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"family_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"user_agent" text,
	"ip" text
);
--> statement-breakpoint
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;