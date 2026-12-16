CREATE TABLE "ai_budget_policy" (
	"provider" text PRIMARY KEY,
	"user_micros" bigint NOT NULL,
	"operation_micros" bigint NOT NULL,
	"platform_micros" bigint NOT NULL,
	CONSTRAINT "ai_budget_provider" CHECK ("provider" in ('bedrock', 'simulated')),
	CONSTRAINT "ai_budget_limits" CHECK ((("operation_micros" > 0) and ("operation_micros" <= "user_micros") and ("user_micros" <= "platform_micros") and ("platform_micros" <= 9007199254740991)))
);
--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"operation_id" uuid NOT NULL,
	"user_id" uuid,
	"provider" text NOT NULL,
	"stage" text NOT NULL,
	"model" text,
	"region" text,
	"reserved_micros" bigint NOT NULL,
	"amount_micros" bigint NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	CONSTRAINT "ai_usage_stage" CHECK ("stage" in ('hold', 'seed', 'extract', 'write', 'omissions', 'check')),
	CONSTRAINT "ai_usage_amount" CHECK ((("reserved_micros" > 0) and ("amount_micros" >= 0) and ("input_tokens" >= 0) and ("output_tokens" >= 0))),
	CONSTRAINT "ai_usage_kind" CHECK ((((("stage" = 'hold') and ("id" = "operation_id") and (("expires_at" is not null)) and (("model" is null)) and (("region" is null)) and (("input_tokens" is null)) and (("output_tokens" is null)))) or ((("stage" <> 'hold') and ("id" <> "operation_id") and (("expires_at" is null)) and (("model" is not null)) and (("region" is not null))))))
);
--> statement-breakpoint
CREATE INDEX "ai_usage_personal" ON "ai_usage" ("provider","user_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_usage_platform" ON "ai_usage" ("provider","created_at");--> statement-breakpoint
CREATE INDEX "ai_usage_operation" ON "ai_usage" ("operation_id");--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_provider_ai_budget_policy_provider_fkey" FOREIGN KEY ("provider") REFERENCES "ai_budget_policy"("provider");--> statement-breakpoint
ALTER TABLE "mapping_generation" DROP CONSTRAINT "mapping_generation_failure_check", ADD CONSTRAINT "mapping_generation_failure_check" CHECK ("failure" in ('provider_unavailable', 'invalid_output', 'input_too_large', 'budget_exhausted', 'allowance_exceeded', 'platform_limit', 'provider_configuration', 'selection_unavailable'));