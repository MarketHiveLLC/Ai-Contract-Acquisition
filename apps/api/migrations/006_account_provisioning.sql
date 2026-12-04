-- A pre-provisioned account never stores a fabricated Firebase UID. The first
-- verified sign-in binds this request to Firebase's real immutable subject.
CREATE TYPE account_provisioning_state AS ENUM ('PENDING_VERIFICATION', 'ACTIVE', 'REVOKED');

CREATE TABLE account_provisioning (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  requested_role app_user_role NOT NULL,
  state account_provisioning_state NOT NULL DEFAULT 'PENDING_VERIFICATION',
  firebase_uid text UNIQUE,
  requested_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz,
  CHECK ((state = 'ACTIVE') = (firebase_uid IS NOT NULL))
);

CREATE INDEX account_provisioning_pending_email_idx
  ON account_provisioning (lower(email))
  WHERE state = 'PENDING_VERIFICATION';
