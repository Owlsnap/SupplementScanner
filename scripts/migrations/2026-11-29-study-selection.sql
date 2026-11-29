-- Study selection (docs/spec-study-selection.md, sections 4.2–4.3)
-- Run once in the Supabase SQL Editor. Safe to re-run. Backwards compatible: current code
-- ignores the new columns and does not call match_studies.

-- Population tags (from MeSH at ingest) and which topic searches found each study
alter table public.studies add column if not exists populations text[] not null default '{}';
alter table public.studies add column if not exists topics      text[] not null default '{}';

-- The return type changes, so the old function has to be dropped first
drop function if exists match_studies(vector, text, int);
drop function if exists match_studies(vector, text, int, text[]);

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
