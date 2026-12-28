DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE windows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticker TEXT NOT NULL UNIQUE,
  open_time INTEGER NOT NULL,
  close_time INTEGER NOT NULL,
  floor_strike REAL NOT NULL,
  status TEXT NOT NULL,
  direction TEXT,
  prob_up REAL,
  prob_dir REAL,
  flip_risk REAL,
  ask_dir REAL,
  edge REAL,
  trade INTEGER NOT NULL DEFAULT 0,
  stake REAL NOT NULL DEFAULT 0,
  contracts REAL,
  fee REAL,
  spot REAL,
  buyers_pct REAL,
  sellers_pct REAL,
  recorded_at INTEGER,
  record_minute REAL,
  late INTEGER NOT NULL DEFAULT 0,
  factors_json TEXT,
  result TEXT,
  expiration_value REAL,
  correct INTEGER,
  pnl REAL,
  graded_at INTEGER,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  taken_at INTEGER NOT NULL,
  spot REAL NOT NULL,
  imbalance REAL NOT NULL,
  bid_depth REAL NOT NULL,
  ask_depth REAL NOT NULL
);
