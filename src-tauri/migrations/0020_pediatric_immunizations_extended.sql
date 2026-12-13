-- Extended pediatric immunization fields (cvxCode, manufacturer, expirationDate,
-- fundingSource, adverseEventNote, contraindicationNote) are stored in the JSON
-- state columns introduced in 0012 without restrictive SQL CHECK constraints.
-- Version 20 records local compatibility for Fase 2 (2B) immunization tracking.
INSERT INTO schema_migrations (version, name) VALUES (20, '0020_pediatric_immunizations_extended');
PRAGMA user_version = 20;
