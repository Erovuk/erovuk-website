ALTER TABLE players ADD COLUMN nickname_revision INTEGER NOT NULL DEFAULT 0 CHECK (nickname_revision >= 0);
ALTER TABLE players ADD COLUMN nickname_changed_at INTEGER NOT NULL DEFAULT 0 CHECK (nickname_changed_at >= 0);
ALTER TABLE players ADD COLUMN nickname_review TEXT;

CREATE INDEX players_visible_leaderboard ON players (balance DESC, created_at, id)
  WHERE status = 'active' AND nickname_review IS NULL;

CREATE TABLE nickname_reports (
  reporter_id TEXT NOT NULL REFERENCES players(id),
  player_id TEXT NOT NULL REFERENCES players(id),
  nickname_revision INTEGER NOT NULL,
  nickname TEXT NOT NULL,
  reported_at INTEGER NOT NULL,
  PRIMARY KEY (reporter_id, player_id, nickname_revision),
  CHECK (reporter_id <> player_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX nickname_reports_quota ON nickname_reports (reporter_id, reported_at);
CREATE INDEX nickname_reports_target ON nickname_reports (player_id, nickname_revision, reported_at);

CREATE TABLE moderation_log (
  id INTEGER PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  old_nickname TEXT NOT NULL,
  new_nickname TEXT NOT NULL,
  old_status TEXT NOT NULL,
  new_status TEXT NOT NULL,
  reason TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
) STRICT;

CREATE INDEX moderation_log_player ON moderation_log (player_id, id DESC);

CREATE TRIGGER moderation_nickname_changed AFTER UPDATE OF nickname ON players
WHEN NEW.nickname <> OLD.nickname
BEGIN
  INSERT INTO moderation_log (player_id, action, actor, old_nickname, new_nickname, old_status, new_status, reason)
  VALUES (NEW.id, 'rename', CASE WHEN OLD.nickname_changed_at <> NEW.nickname_changed_at THEN 'player' ELSE 'admin' END,
    OLD.nickname, NEW.nickname, OLD.status, NEW.status, OLD.nickname_review);
END;

CREATE TRIGGER moderation_status_changed AFTER UPDATE OF status ON players
WHEN NEW.status <> OLD.status
BEGIN
  INSERT INTO moderation_log (player_id, action, actor, old_nickname, new_nickname, old_status, new_status)
  VALUES (NEW.id, CASE WHEN NEW.status = 'blocked' THEN 'block' WHEN OLD.status = 'blocked' THEN 'unblock'
    WHEN NEW.status = 'hidden' THEN 'hide' ELSE 'restore' END,
    'admin', OLD.nickname, NEW.nickname, OLD.status, NEW.status);
END;

CREATE TRIGGER moderation_nickname_quarantined AFTER UPDATE OF nickname_review ON players
WHEN NEW.nickname_review IS NOT NULL AND OLD.nickname_review IS NOT NEW.nickname_review
BEGIN
  INSERT INTO moderation_log (player_id, action, actor, old_nickname, new_nickname, old_status, new_status, reason)
  VALUES (NEW.id, 'quarantine', 'audit', OLD.nickname, NEW.nickname, OLD.status, NEW.status, NEW.nickname_review);
END;
