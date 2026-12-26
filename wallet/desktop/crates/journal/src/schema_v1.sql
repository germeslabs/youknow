-- Public data only. A signature, a credential, a forecast or a raw request has no column here.
CREATE TABLE operations (
  id              TEXT PRIMARY KEY,
  installation_id TEXT NOT NULL,
  profile_id      TEXT NOT NULL,
  generation      INTEGER NOT NULL,
  -- The process that made the operation. Only it can hold the signature.
  session         TEXT NOT NULL,
  chain_id        INTEGER NOT NULL,
  market          TEXT NOT NULL,
  buyer           TEXT NOT NULL,
  entry_id        INTEGER NOT NULL,
  state           TEXT NOT NULL CHECK (state IN (
    'reserved', 'checked', 'awaiting_consent', 'submitted', 'queued', 'sent', 'pending_verification',
    'verified', 'refused', 'cancelled', 'not_charged', 'conflict')),
  -- A fixed code for the log of the service, never text from the market.
  reason          TEXT,
  order_id        TEXT,
  token           TEXT,
  nonce           TEXT,
  -- USDC base units in decimal.
  price           TEXT,
  valid_after     INTEGER,
  valid_before    INTEGER,
  submit_before   INTEGER,
  opens_at        INTEGER,
  tx_hash         TEXT,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  -- Nothing gets past the check of the order without the data needed to look for the payment later.
  CHECK (state IN ('reserved', 'refused', 'cancelled') OR (
    order_id IS NOT NULL AND token IS NOT NULL AND nonce IS NOT NULL AND price IS NOT NULL AND valid_after IS NOT NULL
    AND valid_before IS NOT NULL AND submit_before IS NOT NULL AND opens_at IS NOT NULL))
) STRICT;

-- One payment for a buyer and an entry, whichever client or profile asks.
CREATE UNIQUE INDEX one_active_purchase ON operations (chain_id, market, buyer, entry_id)
  WHERE state NOT IN ('refused', 'cancelled', 'not_charged');

CREATE UNIQUE INDEX one_active_nonce ON operations (chain_id, token, buyer, nonce)
  WHERE nonce IS NOT NULL AND state NOT IN ('refused', 'cancelled', 'not_charged');
