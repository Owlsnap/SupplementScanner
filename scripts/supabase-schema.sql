-- ============================================================
-- SupplementScanner Supabase Schema
-- Run this in the Supabase SQL Editor to set up all tables,
-- RLS policies, and triggers.
-- ============================================================

-- 1. Products table
create table if not exists public.products (
  id          uuid primary key default gen_random_uuid(),
  barcode     text unique not null,
  product_name text not null default 'Unknown Product',
  brand       text not null default 'Unknown Brand',
  category    text not null default 'supplement',
  sub_category text default 'other',
  form        text default 'other',
  servings_per_container integer,
  serving_size jsonb default '{"amount": null, "unit": null}',
  ingredients  jsonb default '[]',
  ingredient_list_text text,
  quality     jsonb default '{"underDosed": null, "overDosed": null, "fillerRisk": null, "bioavailability": null}',
  meta        jsonb default '{"source": "user", "verified": false}',
  pre_workout_data jsonb,
  herb_data   jsonb,
  protein_data jsonb,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

-- 2. Profiles table (extends auth.users)
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url   text,
  created_at   timestamptz default now(),
  updated_at   timestamptz default now()
);

-- 3. Saved scans table
create table if not exists public.saved_scans (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  barcode    text not null,
  notes      text,
  scanned_at timestamptz default now(),
  unique(user_id, barcode)
);

-- 4. Favorites table
create table if not exists public.favorites (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz default now(),
  unique(user_id, product_id)
);

-- ============================================================
-- Indexes
-- ============================================================
create index if not exists idx_products_barcode on public.products(barcode);
create index if not exists idx_products_category on public.products(category);
create index if not exists idx_products_brand on public.products(brand);
create index if not exists idx_saved_scans_user on public.saved_scans(user_id);
create index if not exists idx_favorites_user on public.favorites(user_id);

-- ============================================================
-- RLS Policies
-- ============================================================

-- Products: publicly readable, only service_role can write
alter table public.products enable row level security;

create policy "Products are publicly readable"
  on public.products for select
  using (true);

create policy "Service role can insert products"
  on public.products for insert
  with check (true);

create policy "Service role can update products"
  on public.products for update
  using (true);

-- Profiles: users can only access their own row
alter table public.profiles enable row level security;

create policy "Users can read own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id);

-- Saved scans: users can only access their own rows
alter table public.saved_scans enable row level security;

create policy "Users can read own scans"
  on public.saved_scans for select
  using (auth.uid() = user_id);

create policy "Users can insert own scans"
  on public.saved_scans for insert
  with check (auth.uid() = user_id);

create policy "Users can delete own scans"
  on public.saved_scans for delete
  using (auth.uid() = user_id);

-- Favorites: users can only access their own rows
alter table public.favorites enable row level security;

create policy "Users can read own favorites"
  on public.favorites for select
  using (auth.uid() = user_id);

create policy "Users can insert own favorites"
  on public.favorites for insert
  with check (auth.uid() = user_id);

create policy "Users can delete own favorites"
  on public.favorites for delete
  using (auth.uid() = user_id);

-- ============================================================
-- Triggers
-- ============================================================

-- Auto-update updated_at on products
create or replace function public.handle_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger products_updated_at
  before update on public.products
  for each row execute function public.handle_updated_at();

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

-- Auto-create profile on user signup
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', new.email));
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- 5. Supplement Deep Dives (Encyclopedia AI-generated content)
--    30-day TTL cached per supplement slug
-- ============================================================

create table if not exists public.supplement_deep_dives (
  id           uuid primary key default gen_random_uuid(),
  slug         text unique not null,
  content      jsonb not null,
  generated_at timestamptz not null default now(),
  expires_at   timestamptz not null
);

-- ============================================================
-- 6. Saved Deep Dives (per-user bookmarks, snapshot of content
--    at save time so it still renders/downloads if the cache expires)
-- ============================================================

create table if not exists public.saved_deep_dives (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  slug       text not null,
  content    jsonb not null,
  saved_at   timestamptz not null default now(),
  unique(user_id, slug)
);

create index if not exists idx_saved_deep_dives_user on public.saved_deep_dives(user_id);

alter table public.saved_deep_dives enable row level security;

create policy "Users can read own saved deep dives"
  on public.saved_deep_dives for select
  using (auth.uid() = user_id);

create policy "Users can insert own saved deep dives"
  on public.saved_deep_dives for insert
  with check (auth.uid() = user_id);

create policy "Users can delete own saved deep dives"
  on public.saved_deep_dives for delete
  using (auth.uid() = user_id);

create index if not exists idx_deep_dives_slug on public.supplement_deep_dives(slug);

alter table public.supplement_deep_dives enable row level security;

create policy "Deep dives are publicly readable"
  on public.supplement_deep_dives for select
  using (true);

create policy "Service role can manage deep dives"
  on public.supplement_deep_dives for all
  using (true)
  with check (true);

-- ============================================================
-- 6. Premium RAG: Studies (PubMed abstracts with embeddings)
-- ============================================================

create table if not exists public.studies (
  id             uuid primary key default gen_random_uuid(),
  pmid           text unique not null,
  title          text not null,
  abstract       text not null,
  embedding      vector(1536),
  study_type     text check (study_type in ('meta-analysis', 'rct', 'observational', 'review', 'animal', 'other')),
  sample_size    integer,
  year           integer,
  funding_source text,
  supplements    text[] default '{}',
  populations    text[] not null default '{}',  -- MeSH-derived: 'pregnancy', 'pediatric'
  topics         text[] not null default '{}',  -- which ingest topic searches found it
  created_at     timestamptz default now()
);

create index if not exists idx_studies_pmid on public.studies(pmid);
create index if not exists idx_studies_supplements on public.studies using gin(supplements);
create index if not exists idx_studies_embedding on public.studies
  using ivfflat (embedding vector_cosine_ops) with (lists = 100);

alter table public.studies enable row level security;

create policy "Studies are publicly readable"
  on public.studies for select
  using (true);

create policy "Service role can manage studies"
  on public.studies for all
  using (true)
  with check (true);

-- Migration (existing DBs): allow 'review' as a study type
alter table public.studies drop constraint if exists studies_study_type_check;
alter table public.studies add constraint studies_study_type_check
  check (study_type in ('meta-analysis', 'rct', 'observational', 'review', 'animal', 'other'));

-- Research base: how much human supplementation research exists on PubMed per supplement.
-- Written by scripts/ingest-pubmed.js (PubMed esearch counts); the score shown to users is
-- derived from these counts in server.js so the formula can change without re-ingesting.
create table if not exists public.supplement_evidence (
  slug          text primary key,
  meta_analyses integer not null,
  rcts          integer not null,
  pubmed_query  text not null,
  updated_at    timestamptz default now()
);

alter table public.supplement_evidence enable row level security;

create policy "Supplement evidence is publicly readable"
  on public.supplement_evidence for select
  using (true);

-- ============================================================
-- 7. Premium RAG: Interactions (supplement/drug interaction DB)
-- ============================================================

create table if not exists public.interactions (
  id           uuid primary key default gen_random_uuid(),
  substance_a  text not null,
  substance_b  text not null,
  severity     text not null check (severity in ('danger', 'caution', 'synergy')),
  mechanism    text,
  source       text,
  -- 'pubmed' = PubMed-indexed citation; 'guidance' = NIH/FDA/label-type reference;
  -- null = no citation yet. Set explicitly by scripts/seed-interactions.js.
  source_type  text check (source_type in ('pubmed', 'guidance')),
  created_at   timestamptz default now(),
  unique(substance_a, substance_b)
);

-- Migration for existing databases (added 2026-11-28); re-run the seed afterwards.
alter table public.interactions add column if not exists source_type text
  check (source_type in ('pubmed', 'guidance'));

create index if not exists idx_interactions_a on public.interactions(substance_a);
create index if not exists idx_interactions_b on public.interactions(substance_b);

alter table public.interactions enable row level security;

create policy "Interactions are publicly readable"
  on public.interactions for select
  using (true);

create policy "Service role can manage interactions"
  on public.interactions for all
  using (true)
  with check (true);

-- ============================================================
-- 8. Premium RAG: User Health Profile (requires auth — issue #9)
-- ============================================================

create table if not exists public.user_health_profiles (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  goal         text,
  diet         text[],
  conditions   text[],
  current_stack text[],
  updated_at   timestamptz default now(),
  unique(user_id)
);

alter table public.user_health_profiles enable row level security;

create policy "Users can read own health profile"
  on public.user_health_profiles for select
  using (auth.uid() = user_id);

create policy "Users can upsert own health profile"
  on public.user_health_profiles for insert
  with check (auth.uid() = user_id);

create policy "Users can update own health profile"
  on public.user_health_profiles for update
  using (auth.uid() = user_id);

create policy "Users can delete own health profile"
  on public.user_health_profiles for delete
  using (auth.uid() = user_id);

-- Mobile app profile fields (age range, activity level) not covered above
alter table public.user_health_profiles
  add column if not exists age_range text,
  add column if not exists training_level text;

-- ============================================================
-- 9. Premium RAG: Vector similarity search function
-- ============================================================

-- Exact cosine search over one supplement's studies. The supplement filter runs first (GIN
-- index on `supplements`, materialized so the planner can't reach for the ivfflat index,
-- which scans one list and then filters, dropping nearly every row).
-- pair_similarities[i] is the candidate's similarity to the i-th returned candidate, so the
-- caller can pick a varied set (MMR) without downloading embeddings.
create or replace function match_studies(
  query_embedding vector(1536),
  supplement_slug text,
  match_count int default 40,
  exclude_populations text[] default '{}'
)
returns table (
  pmid text,
  title text,
  abstract text,
  study_type text,
  sample_size int,
  year int,
  funding_source text,
  populations text[],
  topics text[],
  similarity float,
  pair_similarities float[]
)
language sql stable
as $$
  with candidates as materialized (
    select s.pmid, s.title, s.abstract, s.study_type, s.sample_size, s.year, s.funding_source,
           s.populations, s.topics, s.embedding
    from public.studies s
    where supplement_slug = any(s.supplements)
      and s.embedding is not null
      and not (s.populations && exclude_populations)
  ),
  ranked as materialized (
    select c.*,
           1 - (c.embedding <=> query_embedding) as similarity,
           row_number() over (order by c.embedding <=> query_embedding) as ord
    from candidates c
    order by c.embedding <=> query_embedding
    limit match_count
  )
  select r.pmid, r.title, r.abstract, r.study_type, r.sample_size, r.year, r.funding_source,
         r.populations, r.topics, r.similarity,
         array(select 1 - (r.embedding <=> o.embedding) from ranked o order by o.ord) as pair_similarities
  from ranked r
  order by r.ord;
$$;

-- ============================================================
-- 10. Payments: Subscriptions
-- Written to by the Stripe webhook on checkout.session.completed,
-- customer.subscription.updated, customer.subscription.deleted,
-- and invoice.payment_failed events.
-- ============================================================

create table if not exists public.subscriptions (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references auth.users(id) on delete cascade,
  stripe_customer_id       text,
  stripe_subscription_id   text unique,
  status                   text not null default 'inactive',
  plan                     text,
  current_period_end       timestamptz,
  cancel_at_period_end     boolean not null default false,
  created_at               timestamptz default now(),
  updated_at               timestamptz default now()
);

-- Add column to existing table if upgrading from an earlier schema version
alter table public.subscriptions add column if not exists cancel_at_period_end boolean not null default false;

create index if not exists idx_subscriptions_user_id on public.subscriptions(user_id);
create index if not exists idx_subscriptions_stripe_sub_id on public.subscriptions(stripe_subscription_id);

alter table public.subscriptions enable row level security;

-- Users can read their own row (used by checkPremiumStatus in the browser).
-- No write policies — service role bypasses RLS, so the webhook can always write.
-- Without a write policy, authenticated browser clients cannot insert/update/delete.
drop policy if exists "Users can read own subscription" on public.subscriptions;
create policy "Users can read own subscription"
  on public.subscriptions for select
  using (auth.uid() = user_id);

drop policy if exists "Service role can manage subscriptions" on public.subscriptions;
-- (intentionally removed — service role bypasses RLS; this policy was allowing any
--  authenticated user to write directly to the table and grant themselves premium)

-- ============================================================
-- 11. Payments: Beta Testers
-- Rows here grant premium access without a Stripe subscription.
-- Insert email addresses directly in the Supabase SQL editor.
-- ============================================================

create table if not exists public.beta_testers (
  email      text primary key,
  created_at timestamptz default now()
);

alter table public.beta_testers enable row level security;

-- Each authenticated user can check only their own email row (used by checkPremiumStatus).
-- No write policies — service role bypasses RLS for all inserts/deletes.
drop policy if exists "Service role can manage beta testers" on public.beta_testers;
-- (intentionally removed — same exploit vector as subscriptions)
drop policy if exists "Authenticated users can check own beta tester status" on public.beta_testers;
create policy "Authenticated users can check own beta tester status"
  on public.beta_testers for select
  using (email = (auth.jwt() ->> 'email'));

-- ============================================================
-- 12. Premium RAG: Deep Dive cache (per-purchaser snapshot)
-- Persists the generated result of the no-question "open" call so
-- revisiting a premium deep dive (including via the emailed access link
-- for single-dive Stripe purchases) loads instantly instead of re-running
-- embeddings + GPT-4o generation. Keyed by user_id, which may be a real
-- auth.users UUID (subscriber) or a `stripe:<sessionId>` pseudo-id
-- (single-dive purchaser) — hence text, not a uuid FK.
-- Only ever read/written by the server via the service-role client;
-- requirePremiumAccess enforces access control before any query, so RLS
-- blocks all direct client access (no policies defined).
-- ============================================================

create table if not exists public.premium_deep_dives (
  id           uuid primary key default gen_random_uuid(),
  user_id      text not null,
  slug         text not null,
  data         jsonb not null,
  generated_at timestamptz not null default now(),
  unique(user_id, slug)
);

create index if not exists idx_premium_deep_dives_user on public.premium_deep_dives(user_id);

alter table public.premium_deep_dives enable row level security;
