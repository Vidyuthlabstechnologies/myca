-- What kind of business this is (shop, clothing, food, ...), chosen by the owner in onboarding.
-- Used to personalise Bahi's story and, later, the AI's business brief. Empty until chosen.
alter table businesses add column if not exists business_type text not null default '';
