-- Account Aggregator consents asked for on behalf of a business (bank balances and transactions).
-- The provider's consent id is kept so a later status check or fetch can only use a consent this business started.
create table aa_consents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  provider text not null,
  provider_consent_id text not null,
  status text not null default 'PENDING',
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_consent_id)
);
create index aa_consents_business on aa_consents (business_id, created_at desc);
