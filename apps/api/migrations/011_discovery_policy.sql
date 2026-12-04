-- Discovery remains manual-only until each source, cost ceiling, credential,
-- and schedule has separately passed review. Policy versions preserve the
-- decision context without creating a scheduler or making an external call.
CREATE TABLE discovery_policy (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version integer NOT NULL UNIQUE,
  state config_state NOT NULL DEFAULT 'DRAFT',
  intended_cadence text NOT NULL DEFAULT 'TWICE_DAILY' CHECK (intended_cadence = 'TWICE_DAILY'),
  monthly_cost_ceiling_usd numeric(14,2),
  source_plans jsonb NOT NULL DEFAULT '[]'::jsonb,
  effective_at timestamptz,
  changed_by uuid REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (monthly_cost_ceiling_usd IS NULL OR monthly_cost_ceiling_usd >= 0)
);

CREATE UNIQUE INDEX discovery_policy_one_active
  ON discovery_policy (state) WHERE state = 'ACTIVE';

INSERT INTO discovery_policy (version, state, intended_cadence, source_plans, effective_at)
VALUES (1, 'ACTIVE', 'TWICE_DAILY', '[]'::jsonb, now());
