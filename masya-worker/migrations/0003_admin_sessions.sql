CREATE TABLE admin_session_revocations (
  session_hash TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE INDEX admin_session_revocations_expiry ON admin_session_revocations (expires_at);
