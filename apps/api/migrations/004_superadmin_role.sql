-- V1 has one independent salesperson. The configured Firebase owner is the
-- superadmin and is provisioned only after a verified identity token is seen.
CREATE TYPE app_user_role AS ENUM ('SUPERADMIN', 'USER');

ALTER TABLE app_user
  ADD COLUMN role app_user_role NOT NULL DEFAULT 'USER';
