-- Additive upgrade; preserves all event codes, credentials, employees and winners.
ALTER TABLE events ADD COLUMN organizer_hash TEXT;
ALTER TABLE winners ADD COLUMN claimed_at TEXT;
ALTER TABLE winners ADD COLUMN claimed_by TEXT;
ALTER TABLE winners ADD COLUMN claim_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE winners ADD COLUMN claim_op TEXT;
