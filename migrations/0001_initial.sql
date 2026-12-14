CREATE TABLE IF NOT EXISTS events (
  code TEXT PRIMARY KEY, secret_hash TEXT NOT NULL, name TEXT NOT NULL,
  employees TEXT NOT NULL DEFAULT '[]', settings TEXT NOT NULL,
  updated INTEGER NOT NULL, host_seen INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS winners (
  event_code TEXT NOT NULL REFERENCES events(code) ON DELETE CASCADE,
  winner_id TEXT NOT NULL, employee_id TEXT NOT NULL, name TEXT NOT NULL,
  office TEXT NOT NULL, round INTEGER NOT NULL, category TEXT NOT NULL,
  won_at TEXT NOT NULL, op_order INTEGER NOT NULL, item_order INTEGER NOT NULL,
  PRIMARY KEY (event_code, winner_id)
);
CREATE INDEX IF NOT EXISTS winners_event_order ON winners(event_code,op_order,item_order);
CREATE TABLE IF NOT EXISTS operations (
  event_code TEXT NOT NULL REFERENCES events(code) ON DELETE CASCADE,
  op_id TEXT NOT NULL, PRIMARY KEY (event_code,op_id)
);
