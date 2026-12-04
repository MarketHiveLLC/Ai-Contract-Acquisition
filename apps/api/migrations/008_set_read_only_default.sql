-- Keep the app_user primary-role summary aligned with the normalized RBAC roles.
-- USER is retained only for backwards compatibility with the earliest V1 schema.
ALTER TABLE app_user ALTER COLUMN role SET DEFAULT 'READ_ONLY';

UPDATE app_user SET role = 'READ_ONLY' WHERE role = 'USER';
