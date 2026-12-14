-- Additive Iran-market ingestion tables. Safe to apply repeatedly.
CREATE TABLE IF NOT EXISTS iran_eod_snapshots (
  trade_date TEXT NOT NULL,
  captured_at_ms INTEGER NOT NULL,
  source TEXT NOT NULL,
  ins_code TEXT NOT NULL,
  symbol TEXT,
  instrument_name TEXT,
  close_price REAL,
  last_price REAL,
  open_price REAL,
  high_price REAL,
  low_price REAL,
  previous_close REAL,
  change_pct REAL,
  traded_volume REAL,
  traded_value REAL,
  trade_count INTEGER,
  is_closed INTEGER,
  raw_json TEXT,
  PRIMARY KEY(trade_date, source, ins_code)
);
CREATE INDEX IF NOT EXISTS idx_iran_eod_snapshots_symbol_date ON iran_eod_snapshots(symbol, trade_date DESC);
CREATE INDEX IF NOT EXISTS idx_iran_eod_snapshots_date_change ON iran_eod_snapshots(trade_date, change_pct);
CREATE TABLE IF NOT EXISTS iran_daily_bars (
  symbol TEXT NOT NULL,
  trade_date TEXT NOT NULL,
  open_price REAL,
  high_price REAL,
  low_price REAL,
  close_price REAL,
  traded_volume REAL,
  traded_value REAL,
  trade_count INTEGER,
  source TEXT NOT NULL,
  captured_at_ms INTEGER NOT NULL,
  PRIMARY KEY(symbol, trade_date, source)
);
CREATE INDEX IF NOT EXISTS idx_iran_daily_bars_date ON iran_daily_bars(trade_date DESC);
CREATE TABLE IF NOT EXISTS iran_market_daily_context (
  trade_date TEXT NOT NULL,
  captured_at_ms INTEGER NOT NULL,
  source TEXT NOT NULL,
  total_symbols INTEGER,
  valid_symbols INTEGER,
  advancers INTEGER,
  decliners INTEGER,
  unchanged INTEGER,
  total_traded_value REAL,
  index_value REAL,
  index_change REAL,
  equal_weighted_index_value REAL,
  equal_weighted_index_change REAL,
  raw_json TEXT,
  PRIMARY KEY(trade_date, source)
);
CREATE TABLE IF NOT EXISTS iran_codal_filings (
  filing_id TEXT PRIMARY KEY,
  symbol TEXT,
  company_name TEXT,
  title TEXT NOT NULL,
  publish_time_ms INTEGER,
  url TEXT,
  category TEXT,
  captured_at_ms INTEGER NOT NULL,
  source TEXT NOT NULL,
  raw_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_iran_codal_symbol_time ON iran_codal_filings(symbol, publish_time_ms DESC);
CREATE TABLE IF NOT EXISTS iran_source_runs (
  run_id TEXT PRIMARY KEY,
  started_at_ms INTEGER NOT NULL,
  trade_date TEXT,
  source TEXT NOT NULL,
  status TEXT NOT NULL,
  http_status INTEGER,
  row_count INTEGER NOT NULL DEFAULT 0,
  freshness_seconds INTEGER,
  note TEXT
);
