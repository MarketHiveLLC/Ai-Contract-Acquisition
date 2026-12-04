-- Versioned query terms remain an internal configuration record. Saving a
-- profile does not activate a crawl, scheduler, source connector, or AI call.
CREATE TABLE search_profile (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version integer NOT NULL UNIQUE,
  state config_state NOT NULL DEFAULT 'DRAFT',
  terms jsonb NOT NULL DEFAULT '[]'::jsonb,
  effective_at timestamptz,
  changed_by uuid REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX search_profile_one_active
  ON search_profile (state) WHERE state = 'ACTIVE';
