-- Tokens the assistant's model calls used, per business per day (India time). One row per business per day,
-- increased in one atomic statement, so every server instance shares the same count.
create table model_usage (
  business_id uuid not null references businesses (id) on delete cascade,
  day date not null,
  tokens bigint not null default 0 check (tokens >= 0),
  calls integer not null default 0 check (calls >= 0),
  updated_at timestamptz not null default now(),
  primary key (business_id, day)
);
create index model_usage_day on model_usage (day);
