-- Queue removal is a soft delete: source evidence, decision history, and
-- audit events remain available for recovery and compliance, but the record
-- is no longer shown in operational queue, CRM, dashboard, or pipeline views.

ALTER TABLE opportunity
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES app_user(id),
  ADD COLUMN IF NOT EXISTS deletion_reason text;

CREATE INDEX IF NOT EXISTS opportunity_visible_queue_idx
  ON opportunity (created_at DESC)
  WHERE deleted_at IS NULL;
