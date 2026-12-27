create table company_links (
  company_id uuid primary key,
  business_id uuid not null unique references businesses (id) on delete cascade,
  linked_by uuid references users (id) on delete set null,
  linked_at timestamptz not null default now(),
  setup jsonb not null default '{}'::jsonb,
  setup_confirmed_at timestamptz
);

create table link_passes (
  jti text primary key,
  expires_at timestamptz not null
);
create index link_passes_expires on link_passes (expires_at);

create table link_revocations (
  user_id uuid not null references users (id) on delete cascade,
  business_id uuid not null references businesses (id) on delete cascade,
  revoked_at timestamptz not null,
  primary key (user_id, business_id)
);

alter table memberships add column link_managed boolean not null default false;

create table company_link_history (
  company_id uuid not null,
  business_id uuid not null references businesses (id) on delete cascade,
  unlinked_at timestamptz not null,
  setup jsonb not null default '{}'::jsonb,
  setup_confirmed_at timestamptz,
  primary key (company_id, business_id)
);
