-- Amounts are in millionths of a US dollar. Preserve operator-set limits.
INSERT INTO ai_budget_policy (provider, operation_micros, user_micros, platform_micros)
VALUES ('bedrock', 2000000, 5000000, 100000000)
ON CONFLICT (provider) DO NOTHING;
