CREATE TABLE players (
  id TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  nickname TEXT NOT NULL,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance BETWEEN 0 AND 1000000000000),
  total_earned INTEGER NOT NULL DEFAULT 0 CHECK (total_earned BETWEEN 0 AND 1000000000000),
  state_json TEXT NOT NULL,
  save_version INTEGER NOT NULL DEFAULT 0 CHECK (save_version BETWEEN 0 AND 9007199254740991),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hidden', 'blocked'))
) STRICT;

CREATE INDEX players_leaderboard ON players (status, balance DESC, created_at, id);

CREATE TABLE suspicious_progress (
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  minute INTEGER NOT NULL,
  reason TEXT NOT NULL,
  PRIMARY KEY (player_id, minute)
) STRICT, WITHOUT ROWID;
