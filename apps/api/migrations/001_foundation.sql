CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE contract_type AS ENUM ('REFERRAL', 'DIRECT_PRIVATE', 'PRIVATE_RFP', 'MARKETPLACE', 'SUBCONTRACT', 'GOVERNMENT', 'STAFFING');
CREATE TYPE opportunity_status AS ENUM ('NEW', 'RESEARCHING', 'QUALIFIED', 'NURTURE', 'REJECTED', 'DISQUALIFIED');
CREATE TYPE pursuit_stage AS ENUM ('QUALIFIED', 'CONTACT_READY', 'CONTACTED', 'ENGAGED', 'DISCOVERY_SCHEDULED', 'DISCOVERY_COMPLETE', 'PROPOSAL_DRAFT', 'PROPOSAL_SENT', 'NEGOTIATION', 'SIGNED', 'LOST', 'NURTURE', 'NO_RESPONSE', 'WITHDRAWN', 'DISQUALIFIED');
CREATE TYPE source_type AS ENUM ('REFERRAL', 'MANUAL', 'FILE_IMPORT', 'CONNECTOR', 'MARKETPLACE', 'RFP', 'GOVERNMENT', 'EMAIL');
CREATE TYPE config_state AS ENUM ('DRAFT', 'ACTIVE', 'RETIRED');

CREATE TABLE app_user (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), identity_provider text NOT NULL, identity_subject text UNIQUE NOT NULL, email text UNIQUE NOT NULL, display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE business_profile (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), version integer NOT NULL, state config_state NOT NULL DEFAULT 'DRAFT', legal_name text NOT NULL,
  default_currency char(3) NOT NULL DEFAULT 'USD', minimum_contract_value numeric(14,2) NOT NULL DEFAULT 15000,
  internal_hourly_rate numeric(10,2) NOT NULL DEFAULT 200, target_margin numeric(5,4) NOT NULL DEFAULT .50,
  margin_floor numeric(5,4) NOT NULL DEFAULT .35, effective_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (minimum_contract_value >= 0), CHECK (internal_hourly_rate >= 0), UNIQUE (version)
);
CREATE UNIQUE INDEX business_profile_one_active ON business_profile (state) WHERE state = 'ACTIVE';
CREATE TABLE source_record (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_type source_type NOT NULL, provider_key text, external_id text,
  raw_payload jsonb NOT NULL DEFAULT '{}', received_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (provider_key, external_id)
);
CREATE TABLE evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_record_id uuid NOT NULL REFERENCES source_record(id), excerpt text NOT NULL,
  source_url text, captured_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE client (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), canonical_name text NOT NULL, legal_name text, website text, country_code char(2),
  industry text, verification_status text NOT NULL DEFAULT 'UNVERIFIED', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE client_identifier (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES client(id) ON DELETE CASCADE,
  identifier_type text NOT NULL, identifier_value text NOT NULL, UNIQUE (identifier_type, identifier_value)
);
CREATE TABLE contact (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES client(id), full_name text NOT NULL, role_title text,
  country_code char(2), verification_status text NOT NULL DEFAULT 'UNVERIFIED', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE contact_point (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contact_id uuid NOT NULL REFERENCES contact(id) ON DELETE CASCADE, channel text NOT NULL,
  value text NOT NULL, permission_status text NOT NULL DEFAULT 'PENDING', source_record_id uuid REFERENCES source_record(id), UNIQUE (channel, value)
);
CREATE TABLE referral (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_record_id uuid NOT NULL REFERENCES source_record(id), referrer_name text NOT NULL,
  referrer_organization text, relationship_strength text NOT NULL, client_id uuid NOT NULL REFERENCES client(id), contact_id uuid REFERENCES contact(id),
  introduction_status text NOT NULL, direct_contact_authorized_by text, direct_contact_authorized_at timestamptz,
  relationship_notes text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE opportunity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_record_id uuid NOT NULL REFERENCES source_record(id), client_id uuid NOT NULL REFERENCES client(id),
  title text NOT NULL, need_summary text NOT NULL, contract_type contract_type NOT NULL, estimated_value numeric(14,2),
  value_lower_bound numeric(14,2), jurisdiction text, status opportunity_status NOT NULL DEFAULT 'NEW',
  source_confidence numeric(3,2), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (estimated_value IS NULL OR estimated_value >= 0), CHECK (value_lower_bound IS NULL OR value_lower_bound >= 0)
);
CREATE TABLE qualification_result (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), opportunity_id uuid NOT NULL REFERENCES opportunity(id), rules_version integer NOT NULL,
  eligible boolean NOT NULL, result jsonb NOT NULL, evaluated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE scorecard (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), opportunity_id uuid NOT NULL REFERENCES opportunity(id), rules_version integer NOT NULL,
  total_score numeric(5,2), grade text NOT NULL, recommendation text NOT NULL, calculated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE score_dimension_result (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), scorecard_id uuid NOT NULL REFERENCES scorecard(id) ON DELETE CASCADE,
  dimension text NOT NULL, weight numeric(5,2) NOT NULL, rating numeric(3,1) NOT NULL, contribution numeric(5,2) NOT NULL, explanation text NOT NULL
);
CREATE TABLE pursuit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), opportunity_id uuid NOT NULL UNIQUE REFERENCES opportunity(id), owner_id uuid REFERENCES app_user(id),
  current_stage pursuit_stage NOT NULL DEFAULT 'QUALIFIED', estimated_value numeric(14,2) NOT NULL, next_action text NOT NULL, next_action_due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE stage_transition (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pursuit_id uuid NOT NULL REFERENCES pursuit(id), from_stage pursuit_stage, to_stage pursuit_stage NOT NULL,
  reason text, actor_id uuid REFERENCES app_user(id), transitioned_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE task (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pursuit_id uuid REFERENCES pursuit(id), owner_id uuid REFERENCES app_user(id), title text NOT NULL,
  due_at timestamptz, completed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid REFERENCES client(id), opportunity_id uuid REFERENCES opportunity(id), pursuit_id uuid REFERENCES pursuit(id),
  activity_type text NOT NULL, details jsonb NOT NULL DEFAULT '{}', occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE audit_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid REFERENCES app_user(id), event_type text NOT NULL, entity_type text NOT NULL,
  entity_id uuid, before_state jsonb, after_state jsonb, occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX opportunity_status_idx ON opportunity (status, created_at DESC);
CREATE INDEX pursuit_stage_idx ON pursuit (current_stage, next_action_due_at);
CREATE INDEX activity_pursuit_idx ON activity (pursuit_id, occurred_at DESC);
