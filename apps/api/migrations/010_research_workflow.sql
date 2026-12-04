-- Evidence-backed research is intentionally append-only.  A requalification
-- never overwrites the prior review or score, so historical decisions remain
-- interpretable after the qualification policy changes.

ALTER TABLE evidence
  ADD COLUMN IF NOT EXISTS opportunity_id uuid REFERENCES opportunity(id);

CREATE INDEX IF NOT EXISTS evidence_opportunity_idx ON evidence (opportunity_id, captured_at DESC);

CREATE TABLE IF NOT EXISTS opportunity_research_revision (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES opportunity(id),
  evidence_id uuid NOT NULL REFERENCES evidence(id),
  qualification_result_id uuid NOT NULL REFERENCES qualification_result(id),
  scorecard_id uuid NOT NULL REFERENCES scorecard(id),
  facts jsonb NOT NULL,
  created_by uuid REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS opportunity_research_revision_opportunity_idx
  ON opportunity_research_revision (opportunity_id, created_at DESC);

ALTER TABLE task
  ADD COLUMN IF NOT EXISTS opportunity_id uuid REFERENCES opportunity(id);

ALTER TABLE task
  DROP CONSTRAINT IF EXISTS task_scope_check;

ALTER TABLE task
  ADD CONSTRAINT task_scope_check
  CHECK ((pursuit_id IS NOT NULL) <> (opportunity_id IS NOT NULL));

CREATE INDEX IF NOT EXISTS task_opportunity_idx
  ON task (opportunity_id, completed_at, due_at);
