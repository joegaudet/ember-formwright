-- The table of the SQL idempotency store, for Postgres. Run it with your migration tool, or
-- call Store.Migrate. expires_at is epoch milliseconds: the lock expiry while the record is in
-- flight, and the record expiry when it is completed.
CREATE TABLE IF NOT EXISTS idempotency_records (
  store_key   char(64)    PRIMARY KEY,
  fingerprint char(64)    NOT NULL,
  state       varchar(16) NOT NULL,
  token       varchar(64) NOT NULL,
  status      integer     NULL,
  headers     text        NOT NULL DEFAULT '[]',
  body        bytea       NULL,
  expires_at  bigint      NOT NULL
);

CREATE INDEX IF NOT EXISTS idempotency_records_expires_at ON idempotency_records (expires_at);
