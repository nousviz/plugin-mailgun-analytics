-- 001_mg_tables.sql — everything Mailgun Analytics stores (v0.1.0).
--
-- Counts are Mailgun's own, per day in UTC. Rates are never stored: they are
-- always worked out as a sum divided by a sum over the rows being shown.
-- Every CREATE here has its DROP in 001_mg_tables_down.sql.

CREATE TABLE IF NOT EXISTS mg_domains (
    domain          TEXT PRIMARY KEY,
    state           TEXT,                       -- active | unverified | disabled
    domain_type     TEXT,                       -- custom | sandbox
    is_disabled     BOOLEAN NOT NULL DEFAULT false,
    mailgun_created TIMESTAMPTZ,
    enabled         BOOLEAN NOT NULL DEFAULT true,   -- the operator's switch
    seen_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    gone            BOOLEAN NOT NULL DEFAULT false,  -- no longer in the account
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mg_daily (
    domain              TEXT NOT NULL,
    date                DATE NOT NULL,
    accepted            BIGINT NOT NULL DEFAULT 0,   -- accepted_outgoing_count
    delivered           BIGINT NOT NULL DEFAULT 0,
    opened              BIGINT NOT NULL DEFAULT 0,
    unique_opened       BIGINT NOT NULL DEFAULT 0,
    clicked             BIGINT NOT NULL DEFAULT 0,
    unique_clicked      BIGINT NOT NULL DEFAULT 0,
    unsubscribed        BIGINT NOT NULL DEFAULT 0,
    complained          BIGINT NOT NULL DEFAULT 0,
    permanent_failed    BIGINT NOT NULL DEFAULT 0,
    temporary_failed    BIGINT NOT NULL DEFAULT 0,
    bounced             BIGINT,                      -- second query; NULL = not fetched
    hard_bounces        BIGINT,
    soft_bounces        BIGINT,
    failed              BIGINT,
    extra               JSONB NOT NULL DEFAULT '{}'::jsonb,
    synced_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (domain, date)
);
CREATE INDEX IF NOT EXISTS idx_mg_daily_date ON mg_daily (date);

CREATE TABLE IF NOT EXISTS mg_breakdown_daily (
    domain              TEXT NOT NULL,
    date                DATE NOT NULL,
    dimension           TEXT NOT NULL,               -- tag | recipient_provider | country
    value               TEXT NOT NULL,
    accepted            BIGINT NOT NULL DEFAULT 0,
    delivered           BIGINT NOT NULL DEFAULT 0,
    opened              BIGINT NOT NULL DEFAULT 0,
    unique_opened       BIGINT NOT NULL DEFAULT 0,
    clicked             BIGINT NOT NULL DEFAULT 0,
    unique_clicked      BIGINT NOT NULL DEFAULT 0,
    unsubscribed        BIGINT NOT NULL DEFAULT 0,
    complained          BIGINT NOT NULL DEFAULT 0,
    permanent_failed    BIGINT NOT NULL DEFAULT 0,
    temporary_failed    BIGINT NOT NULL DEFAULT 0,
    synced_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (domain, date, dimension, value)
);
CREATE INDEX IF NOT EXISTS idx_mg_breakdown_dim_date ON mg_breakdown_daily (dimension, date);

CREATE TABLE IF NOT EXISTS mg_suppressions (
    domain          TEXT NOT NULL,
    kind            TEXT NOT NULL,                   -- bounce | complaint | unsubscribe
    address         TEXT NOT NULL,
    code            TEXT,                            -- bounces: SMTP code
    error           TEXT,                            -- bounces: the receiving server's words
    tags            TEXT,                            -- unsubscribes: which tags ("*" = all)
    suppressed_at   TIMESTAMPTZ,
    first_seen      TIMESTAMPTZ NOT NULL DEFAULT now(),
    seen_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (domain, kind, address)
);
CREATE INDEX IF NOT EXISTS idx_mg_suppressions_when ON mg_suppressions (suppressed_at);

CREATE TABLE IF NOT EXISTS mg_sync_state (
    key         TEXT PRIMARY KEY,
    value       JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
