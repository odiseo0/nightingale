-- Pediatric measurements (length, height, head_circumference, respiratory_rate),
-- perinatal clinical profile fields, and pediatrics specialty templates are
-- stored in JSON state columns introduced in 0012/0013 without restrictive SQL
-- CHECK constraints on kind/specialty. Version 19 records local compatibility.
INSERT INTO schema_migrations (version, name) VALUES (19, '0019_pediatric_measurements_and_perinatal');
PRAGMA user_version = 19;
