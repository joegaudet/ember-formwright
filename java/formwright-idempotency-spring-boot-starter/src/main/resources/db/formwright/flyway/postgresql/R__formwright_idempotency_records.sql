-- The table of the JDBC store of formwright-idempotency (PostgreSQL).
-- expires_at is in epoch milliseconds: the lock expiry while the request runs,
-- and the record expiry after it completes.
CREATE TABLE IF NOT EXISTS idempotency_records (
  store_key CHAR(64) NOT NULL PRIMARY KEY,
  fingerprint CHAR(64) NOT NULL,
  state VARCHAR(16) NOT NULL,
  token VARCHAR(64) NOT NULL,
  status INTEGER,
  headers TEXT NOT NULL,
  body BYTEA,
  expires_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idempotency_records_expires_at ON idempotency_records (expires_at);
