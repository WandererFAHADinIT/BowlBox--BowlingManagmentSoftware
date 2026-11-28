-- Extend the append-only audit protection to TRUNCATE. The existing function
-- raises for any row-level UPDATE/DELETE; a statement-level trigger makes the
-- same function cover table truncation.
CREATE TRIGGER "audit_events_prevent_truncate"
BEFORE TRUNCATE ON "audit_events"
FOR EACH STATEMENT
EXECUTE FUNCTION "prevent_audit_event_mutation"();
