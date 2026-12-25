import type Database from "better-sqlite3";

export type GuildDbStatements = {
  selectAllCounts: Database.Statement;
  selectCountByUser: Database.Statement;
  upsertCount: Database.Statement;
  resetAllCounts: Database.Statement;
  countTrackedUsers: Database.Statement;
  selectRankedCountsPage: Database.Statement;
  selectAllImmuneIds: Database.Statement;
  selectImmuneId: Database.Statement;
  insertImmuneId: Database.Statement;
  deleteImmuneId: Database.Statement;
  countImmuneIds: Database.Statement;
  selectAllIgnoredIds: Database.Statement;
  selectIgnoredId: Database.Statement;
  insertIgnoredId: Database.Statement;
  deleteIgnoredId: Database.Statement;
  selectSetting: Database.Statement;
  upsertSetting: Database.Statement;
  deleteSetting: Database.Statement;
  selectRecentLogs: Database.Statement;
  countLogs: Database.Statement;
  insertLog: Database.Statement;
  countSettings: Database.Statement;
};

function hasTextAffinity(type?: string | null): boolean {
  const t = (type ?? "").toUpperCase();
  return t.includes("TEXT") || t.includes("CHAR") || t.includes("CLOB");
}

export function ensureSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS counts (
      userId TEXT PRIMARY KEY,
      count  TEXT NOT NULL DEFAULT '0'
    );

    CREATE TABLE IF NOT EXISTS immune (
      userId TEXT PRIMARY KEY
    );

    CREATE TABLE IF NOT EXISTS ignored_users (
      userId TEXT PRIMARY KEY
    );

    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS logs (
      id     INTEGER PRIMARY KEY AUTOINCREMENT,
      at     INTEGER NOT NULL,
      actor  TEXT,
      target TEXT NOT NULL,
      reason TEXT,
      delta  TEXT NOT NULL
    );

  `);

  let cols = db.prepare("PRAGMA table_info(counts)").all() as Array<{
    name: string;
    type: string;
  }>;
  const hasUserId = cols.some((col) => col.name === "userId");
  const hasUser = cols.some((col) => col.name === "user");
  const hasUsername = cols.some((col) => col.name === "username");

  if (!hasUserId && (hasUser || hasUsername)) {
    const sourceCol = hasUser ? "user" : "username";
    db.transaction(() => {
      db.exec("ALTER TABLE counts RENAME TO counts_legacy;");
      db.exec(`
        CREATE TABLE counts (
          userId TEXT PRIMARY KEY,
          count  TEXT NOT NULL DEFAULT '0'
        );
      `);
      db.exec(`
        INSERT INTO counts(userId, count)
        SELECT ${sourceCol}, CAST(count AS TEXT) FROM counts_legacy;
      `);
      db.exec("DROP TABLE counts_legacy;");
    })();
  }

  cols = db.prepare("PRAGMA table_info(counts)").all() as Array<{
    name: string;
    type: string;
  }>;
  const countCol = cols.find((col) => col.name === "count");
  if (countCol && !hasTextAffinity(countCol.type)) {
    db.transaction(() => {
      db.exec("ALTER TABLE counts RENAME TO counts_text_legacy;");
      db.exec(`
        CREATE TABLE counts (
          userId TEXT PRIMARY KEY,
          count  TEXT NOT NULL DEFAULT '0'
        );
      `);
      db.exec(`
        INSERT INTO counts(userId, count)
        SELECT userId, CAST(count AS TEXT) FROM counts_text_legacy;
      `);
      db.exec("DROP TABLE counts_text_legacy;");
    })();
  }

  const logCols = db.prepare("PRAGMA table_info(logs)").all() as Array<{
    name: string;
    type: string;
  }>;
  const deltaCol = logCols.find((col) => col.name === "delta");
  if (deltaCol && !hasTextAffinity(deltaCol.type)) {
    db.transaction(() => {
      db.exec("ALTER TABLE logs RENAME TO logs_text_legacy;");
      db.exec(`
        CREATE TABLE logs (
          id     INTEGER PRIMARY KEY AUTOINCREMENT,
          at     INTEGER NOT NULL,
          actor  TEXT,
          target TEXT NOT NULL,
          reason TEXT,
          delta  TEXT NOT NULL
        );
      `);
      db.exec(`
        INSERT INTO logs(id, at, actor, target, reason, delta)
        SELECT id, at, actor, target, reason, CAST(delta AS TEXT) FROM logs_text_legacy;
      `);
      db.exec("DROP TABLE logs_text_legacy;");
    })();
  }
}

export function buildStatements(db: Database.Database): GuildDbStatements {
  return {
    selectAllCounts: db.prepare("SELECT userId, count FROM counts"),
    selectCountByUser: db.prepare("SELECT count FROM counts WHERE userId=?"),
    upsertCount: db.prepare(`
      INSERT INTO counts(userId, count) VALUES(?, ?)
      ON CONFLICT(userId) DO UPDATE SET count = excluded.count
    `),
    resetAllCounts: db.prepare("UPDATE counts SET count='0'"),
    countTrackedUsers: db.prepare("SELECT COUNT(*) AS count FROM counts"),
    selectRankedCountsPage: db.prepare(`
      SELECT userId, count
      FROM counts
      ORDER BY LENGTH(count) DESC, count DESC, userId ASC
      LIMIT ? OFFSET ?
    `),
    selectAllImmuneIds: db.prepare("SELECT userId FROM immune"),
    selectImmuneId: db.prepare("SELECT userId FROM immune WHERE userId=?"),
    insertImmuneId: db.prepare("INSERT OR IGNORE INTO immune(userId) VALUES(?)"),
    deleteImmuneId: db.prepare("DELETE FROM immune WHERE userId=?"),
    countImmuneIds: db.prepare("SELECT COUNT(*) AS count FROM immune"),
    selectAllIgnoredIds: db.prepare("SELECT userId FROM ignored_users"),
    selectIgnoredId: db.prepare("SELECT userId FROM ignored_users WHERE userId=?"),
    insertIgnoredId: db.prepare(
      "INSERT OR IGNORE INTO ignored_users(userId) VALUES(?)",
    ),
    deleteIgnoredId: db.prepare("DELETE FROM ignored_users WHERE userId=?"),
    selectSetting: db.prepare("SELECT value FROM settings WHERE key=?"),
    upsertSetting: db.prepare(`
      INSERT INTO settings(key, value) VALUES(?, ?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value
    `),
    deleteSetting: db.prepare("DELETE FROM settings WHERE key=?"),
    selectRecentLogs: db.prepare(`
      SELECT id, at, actor, target, reason, delta
      FROM logs
      ORDER BY id DESC
      LIMIT ?
    `),
    countLogs: db.prepare("SELECT COUNT(*) AS count FROM logs"),
    insertLog: db.prepare(`
      INSERT INTO logs(at, actor, target, reason, delta)
      VALUES(?,?,?,?,?)
    `),
    countSettings: db.prepare("SELECT COUNT(*) AS count FROM settings"),
  };
}
