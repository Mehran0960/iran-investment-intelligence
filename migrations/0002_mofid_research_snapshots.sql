-- Additive, read-only Mofid research snapshots for the shared intelligence database.
-- These tables store public-market research outputs only; no broker account or order data.
CREATE TABLE IF NOT EXISTS mofid_flow_scan_runs (
  scan_id TEXT PRIMARY KEY,
  trade_date TEXT NOT NULL,
  generated_at_ms INTEGER NOT NULL,
  source TEXT NOT NULL,
  freshness_status TEXT,
  latest_event_time TEXT,
  market_watch_age_seconds INTEGER,
  eligible_instruments INTEGER NOT NULL DEFAULT 0,
  selected_instruments INTEGER NOT NULL DEFAULT 0,
  successful_history_requests INTEGER NOT NULL DEFAULT 0,
  failed_history_requests INTEGER NOT NULL DEFAULT 0,
  history_request_coverage_pct REAL NOT NULL DEFAULT 0,
  live_orders_enabled INTEGER NOT NULL DEFAULT 0 CHECK(live_orders_enabled = 0),
  broker_orders_submitted INTEGER NOT NULL DEFAULT 0 CHECK(broker_orders_submitted = 0),
  raw_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mofid_flow_runs_date
  ON mofid_flow_scan_runs(trade_date DESC, generated_at_ms DESC);

CREATE TABLE IF NOT EXISTS mofid_flow_asset_class_summary (
  scan_id TEXT NOT NULL,
  asset_class TEXT NOT NULL,
  instrument_count INTEGER NOT NULL DEFAULT 0,
  legal_net_flow_rial REAL NOT NULL DEFAULT 0,
  real_net_flow_rial REAL NOT NULL DEFAULT 0,
  turnover_rial_estimate REAL NOT NULL DEFAULT 0,
  legal_net_turnover_pct REAL NOT NULL DEFAULT 0,
  real_net_turnover_pct REAL NOT NULL DEFAULT 0,
  selected_turnover_coverage_pct REAL NOT NULL DEFAULT 0,
  market_flow_state TEXT NOT NULL,
  accumulation_count INTEGER NOT NULL DEFAULT 0,
  distribution_count INTEGER NOT NULL DEFAULT 0,
  raw_json TEXT NOT NULL,
  PRIMARY KEY(scan_id, asset_class),
  FOREIGN KEY(scan_id) REFERENCES mofid_flow_scan_runs(scan_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mofid_flow_asset_state
  ON mofid_flow_asset_class_summary(asset_class, market_flow_state, scan_id);

CREATE TABLE IF NOT EXISTS mofid_flow_instrument_observations (
  scan_id TEXT NOT NULL,
  ins_code TEXT NOT NULL,
  symbol TEXT NOT NULL,
  asset_class TEXT NOT NULL,
  sessions INTEGER NOT NULL DEFAULT 0,
  confirmed_sessions INTEGER NOT NULL DEFAULT 0,
  from_date TEXT,
  to_date TEXT,
  legal_net_flow_rial REAL,
  real_net_flow_rial REAL,
  turnover_rial_estimate REAL,
  legal_net_turnover_pct REAL,
  real_net_turnover_pct REAL,
  signal TEXT,
  market_turnover_rial REAL,
  order_candidate INTEGER NOT NULL DEFAULT 0 CHECK(order_candidate = 0),
  raw_json TEXT NOT NULL,
  PRIMARY KEY(scan_id, ins_code),
  FOREIGN KEY(scan_id) REFERENCES mofid_flow_scan_runs(scan_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mofid_flow_symbol_date
  ON mofid_flow_instrument_observations(symbol, scan_id);
CREATE INDEX IF NOT EXISTS idx_mofid_flow_signal
  ON mofid_flow_instrument_observations(asset_class, signal, scan_id);

CREATE TABLE IF NOT EXISTS mofid_daily_scan_runs (
  scan_id TEXT PRIMARY KEY,
  trade_date TEXT NOT NULL,
  generated_at_ms INTEGER NOT NULL,
  market_regime TEXT,
  market_regime_reason TEXT,
  live_context_regime TEXT,
  daily_history_regime TEXT,
  daily_advance_ratio REAL,
  selected_instruments INTEGER NOT NULL DEFAULT 0,
  instruments_with_any_history INTEGER NOT NULL DEFAULT 0,
  instruments_with_120_bars INTEGER NOT NULL DEFAULT 0,
  research_candidate_count INTEGER NOT NULL DEFAULT 0,
  paper_eligible_candidate_count INTEGER NOT NULL DEFAULT 0,
  paper_strategy TEXT,
  shared_context_status TEXT,
  shared_global_regime TEXT,
  live_orders_enabled INTEGER NOT NULL DEFAULT 0 CHECK(live_orders_enabled = 0),
  private_account_data_used INTEGER NOT NULL DEFAULT 0 CHECK(private_account_data_used = 0),
  raw_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mofid_daily_scan_date
  ON mofid_daily_scan_runs(trade_date DESC, generated_at_ms DESC);

CREATE TABLE IF NOT EXISTS mofid_daily_scan_candidates (
  scan_id TEXT NOT NULL,
  rank INTEGER NOT NULL,
  symbol TEXT NOT NULL,
  strategy TEXT NOT NULL,
  signal_score REAL,
  last_close REAL,
  entry_min REAL,
  entry_max REAL,
  stop_reference REAL,
  target_reference REAL,
  target_net_pct REAL,
  paper_eligible INTEGER NOT NULL DEFAULT 0 CHECK(paper_eligible = 0),
  raw_json TEXT NOT NULL,
  PRIMARY KEY(scan_id, rank),
  FOREIGN KEY(scan_id) REFERENCES mofid_daily_scan_runs(scan_id) ON DELETE CASCADE
);
