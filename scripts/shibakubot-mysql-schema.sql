-- Dedicated shibakubot database only; root applies after USE shibakubot.
-- Import metadata is inserted only after the migration's complete verification.
CREATE TABLE IF NOT EXISTS sbk_import_meta (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  schema_version INT UNSIGNED NOT NULL,
  guild_count INT UNSIGNED NOT NULL,
  source_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sbk_guilds (
  guild_id VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  revision BIGINT UNSIGNED NOT NULL,
  next_log_id BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sbk_counts (
  guild_id VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id VARCHAR(255) NOT NULL,
  count_text LONGTEXT NOT NULL,
  PRIMARY KEY (guild_id,user_id), FOREIGN KEY (guild_id) REFERENCES sbk_guilds(guild_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS sbk_immune (
  guild_id VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id VARCHAR(255) NOT NULL,
  PRIMARY KEY (guild_id,user_id), FOREIGN KEY (guild_id) REFERENCES sbk_guilds(guild_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS sbk_ignored_users (
  guild_id VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id VARCHAR(255) NOT NULL,
  PRIMARY KEY (guild_id,user_id), FOREIGN KEY (guild_id) REFERENCES sbk_guilds(guild_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS sbk_settings (
  guild_id VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  setting_key VARCHAR(255) NOT NULL,
  setting_value LONGTEXT NULL,
  PRIMARY KEY (guild_id,setting_key), FOREIGN KEY (guild_id) REFERENCES sbk_guilds(guild_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS sbk_logs (
  guild_id VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  log_id BIGINT UNSIGNED NOT NULL,
  at_ms BIGINT NOT NULL,
  actor VARCHAR(255) NULL,
  target VARCHAR(255) NOT NULL,
  reason LONGTEXT NULL,
  delta_text LONGTEXT NOT NULL,
  PRIMARY KEY (guild_id,log_id), FOREIGN KEY (guild_id) REFERENCES sbk_guilds(guild_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
