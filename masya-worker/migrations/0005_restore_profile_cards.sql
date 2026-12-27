DROP TRIGGER moderation_status_changed;

CREATE TRIGGER moderation_status_changed AFTER UPDATE OF status ON players
WHEN NEW.status <> OLD.status AND OLD.deleted_at IS NULL AND NEW.deleted_at IS NULL
BEGIN
  INSERT INTO moderation_log (player_id, action, actor, old_nickname, new_nickname, old_status, new_status)
  VALUES (NEW.id, CASE WHEN NEW.status = 'blocked' THEN 'block' WHEN OLD.status = 'blocked' THEN 'unblock'
    WHEN NEW.status = 'hidden' THEN 'hide' ELSE 'restore' END,
    'admin', OLD.nickname, NEW.nickname, OLD.status, NEW.status);
END;

CREATE TRIGGER moderation_profile_restored AFTER UPDATE OF deleted_at ON players
WHEN OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL
BEGIN
  INSERT INTO moderation_log (player_id, action, actor, old_nickname, new_nickname, old_status, new_status)
  VALUES (NEW.id, 'restore_card', 'admin', OLD.nickname, NEW.nickname, OLD.status, NEW.status);
END;
