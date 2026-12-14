START TRANSACTION;
-- Replace fixture rows so a reused database does not fail on duplicate keys.
DELETE FROM token_stats WHERE token_id IN (9101, 9102, 9103);
DELETE FROM token WHERE id IN (9101, 9102, 9103);
DELETE FROM jhi_user_authority WHERE user_id IN (9101, 9102, 9103);
DELETE FROM jhi_user WHERE id IN (9101, 9102, 9103);

INSERT INTO jhi_user (id, login, password_hash, email, activated, lang_key, created_by, created_date)
SELECT 9101, 'mcp-e2e-api', password_hash, 'mcp-e2e-api@example.invalid', TRUE, 'en', 'mcp-e2e', UTC_TIMESTAMP()
FROM jhi_user WHERE id = 4
UNION ALL
SELECT 9102, 'mcp-e2e-service', password_hash, 'mcp-e2e-service@example.invalid', TRUE, 'en', 'mcp-e2e', UTC_TIMESTAMP()
FROM jhi_user WHERE id = 4
UNION ALL
SELECT 9103, 'mcp-e2e-barrier', password_hash, 'mcp-e2e-barrier@example.invalid', TRUE, 'en', 'mcp-e2e', UTC_TIMESTAMP()
FROM jhi_user WHERE id = 4;

INSERT INTO jhi_user_authority (user_id, authority_name)
VALUES (9101, 'ROLE_API'), (9102, 'ROLE_SERVICE_ACCOUNT'), (9103, 'ROLE_API');

INSERT INTO token (id, token, creation, expiration, current_usage, renewable, user_id)
VALUES
  (9101, 'deadbeef-0000-4000-8000-000000009101', UTC_TIMESTAMP(), '2099-01-01', 0, FALSE, 9101),
  (9102, 'deadbeef-0000-4000-8000-000000009102', UTC_TIMESTAMP(), '2099-01-01', 0, FALSE, 9102),
  (9103, 'deadbeef-0000-4000-8000-000000009103', UTC_TIMESTAMP(), '2099-01-01', 0, FALSE, 9103);

UPDATE token SET expiration = '2099-01-01' WHERE id IN (4, 5);

COMMIT;
