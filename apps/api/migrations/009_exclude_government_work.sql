-- Government work is out of scope for this product. The legacy enum values are retained
-- solely for migration compatibility; these constraints reject all future government records.
ALTER TABLE opportunity
  ADD CONSTRAINT opportunity_no_government_work CHECK (contract_type <> 'GOVERNMENT') NOT VALID;

ALTER TABLE source_record
  ADD CONSTRAINT source_record_no_government_work CHECK (source_type <> 'GOVERNMENT') NOT VALID;
