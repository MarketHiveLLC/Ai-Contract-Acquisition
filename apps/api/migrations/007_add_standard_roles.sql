-- Add the future roles in their own transaction. PostgreSQL requires a new
-- enum value to be committed before any statement may use it.
ALTER TYPE app_user_role ADD VALUE IF NOT EXISTS 'SALES_OWNER';
ALTER TYPE app_user_role ADD VALUE IF NOT EXISTS 'READ_ONLY';
