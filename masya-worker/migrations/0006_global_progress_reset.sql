UPDATE players
SET state_json = json_set('{"at":0,"balance":0,"earned":0,"levels":[0,0,0,0,0,0,0,0],"localLevels":[null,null,null,null,null,null,null,null],"boostUntil":0,"lastSolve":null,"tapCredit":25000,"limited":0}', '$.at', unixepoch() * 1000),
    balance = 0, total_earned = 0, save_version = 0,
    progress_epoch = progress_epoch + 1, updated_at = unixepoch() * 1000;
