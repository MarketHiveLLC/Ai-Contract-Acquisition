-- Qualification policy is versioned independently from business identity so a
-- future threshold change is auditable and never changes historical outcomes.
CREATE TABLE qualification_policy (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version integer NOT NULL UNIQUE,
  state config_state NOT NULL DEFAULT 'DRAFT',
  minimum_contract_value numeric(14,2) NOT NULL,
  effective_at timestamptz,
  changed_by uuid REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (minimum_contract_value >= 0)
);

CREATE UNIQUE INDEX qualification_policy_one_active
  ON qualification_policy (state) WHERE state = 'ACTIVE';

-- This preserves the SRS default until the account owner explicitly changes it.
INSERT INTO qualification_policy (version, state, minimum_contract_value, effective_at)
VALUES (1, 'ACTIVE', 15000, now());

ALTER TABLE qualification_result
  ADD COLUMN qualification_policy_version integer NOT NULL DEFAULT 1,
  ADD COLUMN minimum_contract_value numeric(14,2) NOT NULL DEFAULT 15000,
  ADD CONSTRAINT qualification_result_minimum_contract_value_check
    CHECK (minimum_contract_value >= 0);
