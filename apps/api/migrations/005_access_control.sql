-- Normalized RBAC model. V1 assigns only the configured owner as SUPERADMIN;
-- the additional roles and permissions make a later multi-user rollout explicit.
CREATE TABLE access_role (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL,
  system_managed boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (code IN ('SUPERADMIN', 'SALES_OWNER', 'READ_ONLY'))
);

CREATE TABLE access_permission (
  code text PRIMARY KEY,
  description text NOT NULL
);

CREATE TABLE access_role_permission (
  role_id uuid NOT NULL REFERENCES access_role(id) ON DELETE CASCADE,
  permission_code text NOT NULL REFERENCES access_permission(code) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_code)
);

CREATE TABLE app_user_role_assignment (
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES access_role(id) ON DELETE RESTRICT,
  granted_by uuid REFERENCES app_user(id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);

INSERT INTO access_role (code, name, description) VALUES
  ('SUPERADMIN', 'Super administrator', 'Full application, security, integration, and configuration control.'),
  ('SALES_OWNER', 'Sales owner', 'Manage CRM records, opportunities, pipeline, and proposals.'),
  ('READ_ONLY', 'Read only', 'View non-sensitive workspace records without making changes.');

INSERT INTO access_permission (code, description) VALUES
  ('WORKSPACE_READ', 'View workspace records.'),
  ('WORKSPACE_WRITE', 'Create and modify CRM, pipeline, and proposal records.'),
  ('SETTINGS_MANAGE', 'Manage business, sourcing, scoring, and notification settings.'),
  ('INTEGRATIONS_MANAGE', 'Connect, disconnect, and recover integrations.'),
  ('SECURITY_MANAGE', 'Manage access control and security settings.'),
  ('AUDIT_READ', 'View audit history.'),
  ('USER_MANAGE', 'Assign and revoke application roles.');

INSERT INTO access_role_permission (role_id, permission_code)
SELECT role.id, permission.code
FROM access_role role CROSS JOIN access_permission permission
WHERE role.code = 'SUPERADMIN';

INSERT INTO access_role_permission (role_id, permission_code)
SELECT role.id, permission.code
FROM access_role role
JOIN access_permission permission ON permission.code IN ('WORKSPACE_READ', 'WORKSPACE_WRITE')
WHERE role.code = 'SALES_OWNER';

INSERT INTO access_role_permission (role_id, permission_code)
SELECT role.id, permission.code
FROM access_role role
JOIN access_permission permission ON permission.code = 'WORKSPACE_READ'
WHERE role.code = 'READ_ONLY';

INSERT INTO app_user_role_assignment (user_id, role_id)
SELECT user_record.id, role.id
FROM app_user user_record
JOIN access_role role ON role.code = 'SUPERADMIN'
WHERE user_record.role = 'SUPERADMIN'
ON CONFLICT DO NOTHING;
