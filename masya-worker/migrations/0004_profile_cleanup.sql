ALTER TABLE players ADD COLUMN progress_epoch INTEGER NOT NULL DEFAULT 0 CHECK (progress_epoch >= 0);
ALTER TABLE players ADD COLUMN deleted_at INTEGER;

DROP TRIGGER moderation_status_changed;

CREATE TRIGGER moderation_status_changed AFTER UPDATE OF status ON players
WHEN NEW.status <> OLD.status AND NEW.deleted_at IS NULL
BEGIN
  INSERT INTO moderation_log (player_id, action, actor, old_nickname, new_nickname, old_status, new_status)
  VALUES (NEW.id, CASE WHEN NEW.status = 'blocked' THEN 'block' WHEN OLD.status = 'blocked' THEN 'unblock'
    WHEN NEW.status = 'hidden' THEN 'hide' ELSE 'restore' END,
    'admin', OLD.nickname, NEW.nickname, OLD.status, NEW.status);
END;

CREATE TRIGGER moderation_progress_reset AFTER UPDATE OF progress_epoch ON players
WHEN NEW.progress_epoch > OLD.progress_epoch
BEGIN
  INSERT INTO moderation_log (player_id, action, actor, old_nickname, new_nickname, old_status, new_status)
  VALUES (NEW.id, 'reset', 'admin', OLD.nickname, NEW.nickname, OLD.status, NEW.status);
END;

CREATE TRIGGER moderation_profile_deleted AFTER UPDATE OF deleted_at ON players
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
  INSERT INTO moderation_log (player_id, action, actor, old_nickname, new_nickname, old_status, new_status)
  VALUES (NEW.id, 'delete', 'admin', OLD.nickname, NEW.nickname, OLD.status, NEW.status);
END;
