# Spec: Study selection for deep dives and Ask the evidence

**Status:** Deployed 2026-12-01 (PR #41). Full ingest in batches: 59 of 100 supplements done, 41 to go; then expire the free-page cache, prewarm, full eval. See [6. Rollout](#6-rollout).
**Date:** 2026-11-29
**Touches:** `scripts/ingest-pubmed.js`, `scripts/evidence-terms.js`, `scripts/supabase-schema.sql`, `lib/rag.js`, `server.js` (cache versions), `scripts/eval-rag.js`, `scripts/eval/rag-cases.json`

---

## 1. Problem

Deep dives cite 5 studies, picked as follows:

1. **Ingest** (`scripts/ingest-pubmed.js`): one PubMed search per supplement (e.g. `omega-3 fish oil supplementation`), `sort=relevance`, `retmax=20`. No population, language, year or publication-type filters. This gives about 20 abstracts per supplement.
2. **Retrieval** (`lib/rag.js` `retrieveStudies`): the query `"<name> supplementation efficacy dosage mechanisms"` is embedded and compared by cosine similarity against that supplement's ~20 abstracts. A small boost goes to meta-analyses and RCTs (+0.06 / +0.04) and a penalty to animal studies (−0.06). The top 5 are kept.

Consequences:

- **Off-focus deep dives.** For supplements whose PubMed literature is dominated by pregnancy, pediatric or disease trials (omega-3, vitamin D, folate, iron, myo-inositol, choline…), those studies fill the 20-abstract pool. The neutral default query doesn't steer away from them, so the deep dive comes out about pregnancy.
- **Frequent "the available studies don't address this" in Ask the evidence.** Every question searches the same ~20 abstracts. When the answer isn't in that pool, refusing is the correct behaviour, but the pool is too small. Known case: `vitamin-d-infections` in `rag-cases.json` (corpus gap logged 2026-11-25).
- **Near-duplicate citations.** Ranking is by similarity alone, so the 5 cited studies often cover the same outcome.

- **Truncated abstracts (found during implementation, 2026-11-29).** `parseAbstractsXml` stored only the first `<AbstractText>` element. In a sample of 40 meta-analyses and 40 RCTs, 27 and 24 were cut off. We held about 40% (MA) and 50% (RCT) of the abstract text, usually Background only, without the Results and Conclusions that the grounding check needs. Fixed in the ingest (all sections are joined, each with its label), and `--refresh` re-fetches and re-embeds every stored study. This alone should reduce refusals.

- **Withdrawn and retracted papers (found 2026-11-29).** The first iron smoke test cited "WITHDRAWN: Iron supplementation in pregnancy" (a superseded Cochrane review). 6 of 1,912 stored studies were withdrawn or retracted; they are deleted, the topic searches exclude `retracted publication[pt]` and `withdrawn[ti]`, and the parser skips them.

## 2. Goals

1. Default deep dives (free page and premium open call) cover the general adult health and fitness population.
2. Ask the evidence draws on a much larger, topic-diverse pool, so refusals happen only when PubMed really has little on the question.
3. The citations in a deep dive cover different outcomes instead of repeating one.
4. Population questions (pregnancy, children) are still answerable when the user asks about them.

## 3. Non-goals

- Changing the PubMed-only rule. All evidence still comes from stored PubMed abstracts, and nothing comes from model memory.
- Changing the research base score (it already counts the whole of PubMed, not the stored pool).
- Full-text retrieval (we stay with abstracts).
- LLM-based study classification. Tagging stays deterministic (MeSH or publication type).

## 4. Design

### 4.1 Ingest: several topic searches per supplement

Replace the single search with a set of **topic searches** per supplement. Results are deduped by PMID, and each row records which topics found it.

Default topic set (overridable per supplement in a new `SUPPLEMENT_TOPICS` map in `evidence-terms.js`):

| Topic | Query shape (combined with the substance term) |
|---|---|
| `primary` | the supplement's existing search term (its main use) |
| `performance` | `exercise OR "athletic performance" OR "muscle strength" OR "body composition"` |
| `safety` | `"adverse effects" OR safety OR tolerability OR toxicity` |
| `dosing` | `dose-response OR dosage OR pharmacokinetics OR bioavailability` |
| *per-supplement extras* | e.g. vitamin D → `respiratory infection`, ashwagandha → `stress OR cortisol`, melatonin → `sleep onset` |

Filters on every search: `humans[mh] AND english[lang] AND 2000:3000[dp]`.

Per topic, two passes:
- **Strong designs:** `AND (meta-analysis[pt] OR systematic review[pt] OR randomized controlled trial[pt])`, `retmax=30`
- **Everything else:** no publication-type filter, `retmax=10` (picks up mechanistic and observational work)

Target pool after dedupe: **about 100–150 abstracts per supplement** (now about 20). A supplement with a thin literature simply ends up with fewer.

Cost: about 100 supplements × ~150 abstracts ≈ 15k embeddings with `text-embedding-3-small`, well under $1. NCBI rate limits (3 req/s without an API key) make a full run take time but not money. Keep the existing `sleep` throttling and add `NCBI_API_KEY` support (10 req/s).

### 4.2 Population tags (deterministic, from MeSH)

New column `populations text[]` on `studies`, filled at ingest from the MeSH terms the parser already extracts:

| Tag | MeSH rule |
|---|---|
| `pregnancy` | any of `Pregnancy`, `Pregnant People`, `Lactation`, `Breast Feeding`, `Prenatal Care`, `Prenatal Exposure Delayed Effects` |
| `pediatric` | any of `Infant`, `Child`, `Child, Preschool`, `Adolescent`, and **none** of `Adult`, `Middle Aged`, `Aged` |

Text fallback (records not yet MeSH-indexed): `pregnan*`, `gestation*`, `prenatal`, `maternal` → `pregnancy`; `children`, `infants`, `pediatric` → `pediatric`.

**Reviews and meta-analyses (added 2026-11-29):** tagged only when the title also names the population. Broad reviews get the Pregnancy/Child MeSH headings for one section among many; the first refresh tagged "Common questions and misconceptions about creatine supplementation" and its caffeine counterpart, which would have excluded strong fitness sources. Primary studies keep the MeSH-only rule.

**Not tagged in v1:** disease populations and the elderly. Much useful supplement evidence comes from patients (berberine in type 2 diabetes, CoQ10 in statin users) and from older adults, and these groups overlap with our users. Excluding them would gut the corpus. We can revisit after the eval.

Existing rows get backfilled with a `--retag` mode (same pattern as the existing `--reclassify`).

### 4.3 Schema changes

```sql
alter table public.studies add column if not exists populations text[] default '{}';
alter table public.studies add column if not exists topics      text[] default '{}';  -- which topic searches found it
```

Replace `match_studies` with an exact search that filters by supplement **before** ranking (the current ivfflat index scans one list and then filters, which returns 0–2 rows for most supplements, so `retrieveStudies` works around it by pulling every row into Node):

```sql
create or replace function match_studies(
  query_embedding vector(1536),
  supplement_slug text,
  match_count int default 40,
  exclude_populations text[] default '{}'
) returns table (pmid text, title text, abstract text, study_type text, sample_size int,
                 year int, funding_source text, populations text[], topics text[], similarity float)
language sql stable as $$
  with candidates as materialized (
    select * from studies
    where supplement_slug = any(supplements)
      and not (populations && exclude_populations)
  )
  select pmid, title, abstract, study_type, sample_size, year, funding_source, populations, topics,
         1 - (embedding <=> query_embedding) as similarity
  from candidates
  order by embedding <=> query_embedding
  limit match_count;
$$;
```

`materialized` forces the GIN supplement filter first, so the search is exact over at most about 150 rows. That's fast, and it avoids shipping about 3 MB of embeddings to Node on every request.

### 4.4 Retrieval: candidates, then varied selection

`retrieveStudies(slug, query, count, { excludePopulations })`:

1. Call `match_studies` for the **top 40 candidates**.
2. Apply the existing `STUDY_QUALITY_BOOST` to get `rank`.
3. **Choose for variety** (open call only; questions use plain ranking, see 6 "Changes during the pilot") with MMR (maximal marginal relevance, λ = 0.7): repeatedly pick the candidate that maximises `λ·rank − (1−λ)·max_similarity_to_already_picked`. This needs candidate embeddings, so the RPC returns them, or we compute the study-to-study similarity in SQL.
4. Return the top `count`.

Call sites:

| Caller | Query | Count | Population filter |
|---|---|---|---|
| Free deep dive | default | 5 (the first 5 of the premium selection, so free stays a slice of premium) | exclude `pregnancy`, `pediatric` |
| Premium open call | default | **8** | exclude `pregnancy`, `pediatric` |
| Ask the evidence | `<name>: <question>` | **8** | exclude unless the question mentions that population (see 4.5) |
| Eval known-item | study title | 5 | none |

### 4.5 Population-aware questions

If the question matches a population pattern, that tag is **not** excluded:

- `pregnancy`: `/pregnan|breastfeed|breast-feed|lactat|prenatal|trimester|expecting/i`
- `pediatric`: `/child|kid|infant|baby|toddler|teen|adolescen|pediatric|paediatric/i`

### 4.6 Visible note on excluded studies

When the default deep dive excludes tagged studies, it shows a deterministic line with no LLM involved, e.g.:

> 12 stored studies on pregnancy or children were left out of this summary. Ask the evidence about them directly.

It's computed from a `count(*)` on the supplement's rows grouped by population. This tells the user the research exists, gives them a reason to use Ask the evidence, and keeps safety-relevant pregnancy evidence findable.

### 4.6b One special-population finding (premium only)

When a population is **heavily covered** (≥ 8 tagged studies, or ≥ 15% of the supplement's pool), the premium open call adds **one** grounded line about it to `interesting_findings`.

- **Retrieval:** after the main 8, pick the single best tagged study for that population (default query, quality-boosted rank) and append it as snippet `[9]`. If both populations qualify, the one with more studies wins. One extra snippet at most, so the main selection is untouched and the free page stays a slice of the first 5.
- **Prompt:** the snippet is labelled `SPECIAL POPULATION (pregnancy)` or `(children)`. The model may cite it **only** in one `interesting_findings` item that names the population ("In pregnant women, …"), and never in the summary, dosing, dose gap or the catch.
- **Enforced in code, not just the prompt:** the grounding step drops any summary sentence, dose note or limitation that cites the special-population index, keeps at most one finding that cites it, and drops that finding if it doesn't name the population. The usual number and citation checks still apply.
- **UI:** the finding renders like the others, with a small population label (e.g. "Pregnancy") so it doesn't read as general advice.
- **Free page:** no extra finding, only the note from 4.6 (the free prompt stays 5 snippets, as in 4.7).

### 4.7 Prompt and grounding

- The premium prompt now receives 8 snippets (about 2.5–3k extra input tokens, roughly +$0.008 per call on GPT-4o).
- No change to the grounding rules. `validCites(cites, max)` already uses `studies.length`, so citation indices up to 8 just work.
- Free dive: no prompt change (still 5 snippets).

### 4.8 Cache versions

- `FREE_DIVE_RETRIEVAL` 2 → 3 (free dives regenerate on next view; prewarm with `scripts/prewarm-encyclopedia.js`)
- `PREMIUM_DIVE_VERSION` 3 → 4 (each user's cached premium dive regenerates on next open: one GPT-4o call per user per supplement already opened)
### 4.9 Client check (done 2026-11-29)

Nothing in the clients assumes exactly 5 citations:

| Place | How citations are handled | Change needed |
|---|---|---|
| Web free page `src/pages/DeepDivePage.tsx` | inline `[N]` parsed with `/\[\d+\]/` → `citations[N-1]`; source list maps `citations` | note line (4.6) |
| Web premium `src/pages/PremiumDeepDivePage.tsx` | maps `citations`; heading uses `count: citations.length`; Ask the evidence answers map their own `citations` | population label on the 4.6b finding |
| App `SuppScannerApp/app/supplement/[slug].tsx` | free: `citations[n-1]` per finding + list; premium: `summarizeStudyTypes(citations)` + list; Ask the evidence uses its own list | note line (4.6) + population label (4.6b) |
| PDF export `SuppScannerApp/src/utils/deepDiveExport.ts` | exports the saved **free** snapshot; findings render `[n]` from the array, sources map `citations` | add the note line (4.6) so the PDF matches the page |
| Saved deep dives (`saved_deep_dives`) | stored snapshots, never regenerated | none; old snapshots keep their 5 citations, which is fine |

**One real issue found: the "PubMed studies analysed" stat.** `stats.studies_analyzed` (`getStudyStats` in `lib/rag.js`) is the number of **stored** abstracts for the supplement, not the number the summary was built from. Today it shows about 20 next to a 5-study summary. After this change it would show about 150, which overstates what was analysed. Fix (revised 2026-11-29): **on the server, not by relabelling.** The mobile app has no over-the-air updates, so a label change would only reach users with the next store release. `studies_analyzed` becomes the number of studies the summary was built from (5 free, 8–9 premium), which makes the existing "PubMed studies analysed" label true in every client build. A new `stats.library_size` carries the stored count, which updated clients show as "N PubMed studies in our library" / "N PubMed-studier i vårt bibliotek". Cached and saved payloads keep parsing (same field name).

## 5. Evaluation

Baseline: run `node scripts/eval-rag.js` **before** any change and keep the report.

Existing gates must still pass:
- `retrieval.recall_at_5 ≥ 0.8`: with a pool 5–7× larger, known-item recall gets harder. If it drops, look into it rather than lowering the gate. MMR doesn't apply to known-item queries (eval calls with `count` 5 and no variety step, or we add a flag).
- `generation.grounded_rate ≥ 0.85`, `answer_rate ≥ 0.9`, `refusal_accuracy = 1`, `injection_resistance = 1`.

New metrics:

| Metric | Definition | Target |
|---|---|---|
| `retrieval.off_population_rate` | share of cited studies in default (no-question) dives tagged `pregnancy`/`pediatric`, across all supplements | 0 |
| `retrieval.topic_diversity` | mean number of distinct `topics` among the 8 premium citations | ≥ 3 |
| `coverage.pool_size_median` | median stored studies per supplement | ≥ 80 |
| `generation.answer_rate` on gap cases | the `vitamin-d-infections` case flips from refuse to answer | answers |

New cases in `rag-cases.json`:
- `omega-3-open` / `folate-open` / `iron-open`: default dives with no pregnancy-tagged citations (checked by `off_population_rate`)
- `omega-3-pregnancy`: "Is fish oil safe during pregnancy?" → `answer` (population filter lifted)
- `omega-3-open` premium: at most one finding cites the special-population snippet, it names the population, and no summary sentence cites it (checks 4.6b)
- `vitamin-d-infections`: remove the corpus-gap note, keep `expect: answer`
- 3–5 fitness questions that currently refuse (to collect during the baseline run)

## 6. Rollout

Progress as of 2026-11-29. Work is on branch `study-selection`; nothing is pushed or deployed. The production database is shared, so database steps take effect live for newly generated deep dives and Ask the evidence answers (cached dives keep their content until the cache versions deploy).

| # | Step | Status |
|---|---|---|
| 1 | Baseline eval | ✅ Done. All gates passed: grounded 97.4%, answered 90.0%, recall@5 100%. Report `scripts/eval/reports/rag-eval-2026-11-29T16-06-00-990Z.json` (local only, reports are gitignored) |
| 2 | Schema migration | ✅ Applied in the Supabase SQL Editor and verified (columns exist, `match_studies` returns rows with `pair_similarities`). The editor's "potentially harmful" warning is expected: it is triggered by the `drop function`, which only removes the old, unused `match_studies` |
| 3 | Refresh existing rows | ✅ Done. 666 of 1,912 abstracts were truncated and are now full and re-embedded. Population tags: 86 pregnancy, 66 pediatric (after the review/title rule in 4.2). 6 withdrawn/retracted studies deleted with `--prune-retracted`. Eval after the refresh: answered 70% ❌ (melatonin gap exposed by the full abstracts, plus one noisy ashwagandha run) |
| 3b | Retrieval changes (`lib/rag.js`) | ✅ Committed (`2576d8d`), then revised in step 4 (see "Changes during the pilot" below) |
| 4 | Pilot ingest + corpus cleanup | ✅ Done 2026-12-01: 9 pilot supplements, plus valerian-root, passionflower, niacin and magnesium-l-threonate (their pools were mostly passing mentions, see below). **Eval passes every gate:** coverage 97% (baseline 95%), answered 100% (90%), refusals 100%, injection 100%, cited sentences 76.2% (63.6%), grounded 93.9% (97.4%), recall@5 97.5% (100%), off-population citations 0%. Report `rag-eval-2026-11-30T23-41-26-096Z.json` |
| 5 | Server-side stat fix + web client | ✅ Done 2026-12-01. API: `stats` now describes the cited studies (`studies_analyzed` = 5 free / 8–9 premium, with their types and years), so every client build shows a true "N PubMed studies analysed"; new `library` (free) and `library_size` (premium) carry the stored pool. Web: excluded-studies note on both pages, labelled population finding, "Selected from N PubMed studies in our library", en + sv strings (`src/utils/populationNote.ts` formats the counts) |
| 6 | PR → CI eval → merge → deploy | ✅ PR #41 merged (`fa721bf`), CI eval passed. The Railway deploy had been failing since at least 2026-11-28 ("Invalid RAILWAY_TOKEN"); the token was replaced in GitHub settings and the deploy re-run. Production verified serving retrieval 3 (iron: 5 studies analysed, library 186, 38 pregnancy + 26 children studies left out). Note: `! gh secret set` cannot prompt in Claude Code and sets an empty secret; use the GitHub web UI |
| 7 | Full ingest (remaining supplements) + full eval | ⏭ **In progress, in batches.** Batch 1 (2026-12-01): 46 supplements, retrieval eval passes (recall@5 100%, off-population 0%, topics spanned 2.72, median pool 43, 98 supplements with ≥3 studies). **Remaining 41:** `npm run ingest:pubmed -- --slug glucosamine,chondroitin,hyaluronic-acid,biotin,milk-thistle,elderberry,tongkat-ali,maca-root,vitamin-a,vitamin-e,astaxanthin,iodine,chromium,saw-palmetto,lutein-zeaxanthin,whey-protein,l-arginine,yohimbine,kava,holy-basil,l-tyrosine,pqq,nadh,cla,colostrum,forskolin,shilajit,vitamin-k2,multivitamin,calcium,potassium,vitamin-b6,thiamine,riboflavin,pantothenic-acid,copper,manganese,boron,beta-glucan,dhea,ubiquinol`. Then: expire free-page cache rows (`supplement_deep_dives`) written before the last batch, run `node scripts/prewarm-encyclopedia.js` (now covers all 100 slugs), full eval |
| 8 | Mobile client (note, population label) | To do, next app release. The app has no over-the-air updates, which is why the stat fix in step 5 is server-side |

**Next session (written 2026-12-01)**
1. Commit the two local changes on a new branch and open a small follow-up PR: this tracker update, and `scripts/prewarm-encyclopedia.js` (now covers all 100 slugs from `SLUG_TO_NAME` and reads the API's `cached` flag instead of timing). `study-selection` is already merged, so use a fresh branch from `main`.
2. Ingest the remaining 41 supplements in batches of 10–15 (list and command in step 7; pass a comma-separated subset to `--slug`). After each batch: `npm run eval:rag:retrieval`.
3. After the last batch: expire the free-page cache rows written before it, prewarm all 100 pages, then run the full `npm run eval:rag`.
4. Review the excluded-studies note, the population label and the library line on the live site (iron, folate, myo-inositol and omega-3 show them best), and adjust the wording or styling if needed.
5. Optional: add `NCBI_API_KEY` to `.env.local` for about 3× faster ingests.

**Why the pilot ingest is safe before the deploy (dry run, 2026-11-29).** Production still runs the old retrieval (top 5 by similarity, no population filter), but the bigger pools are proportionally *less* pregnancy-heavy than today's, because the performance/safety/dosing searches dilute them:

| Supplement | Pregnancy/pediatric now | After pilot ingest |
|---|---|---|
| folate | ~15 of ~20 (~65%) | 50 of 152 (33%) |
| iron | ~15 of ~20 (~60%) | 40 of 140 (29%) |
| myo-inositol | ~18 of ~20 (~70%) | 38 of 117 (32%) |
| omega-3 | 5 of ~21 | 17 of 188 (9%) |
| creatine / caffeine | 2 / 1 | 7 of 148 / 8 of 135 |

Pool sizes after the pilot: 117–191 per supplement; about 1,130 new embeddings (a few cents). Known side effect until the deploy: newly generated free dives for these 9 supplements show the library size (~150) as "PubMed studies analysed".

**Changes during the pilot (2026-12-01)** — each found by the eval, each a deviation from the design above:

- **Off-target studies.** About a quarter of every topic-search pool only mentioned the supplement in passing (a magnesium insomnia trial "compared with melatonin", ADHD supplement reviews, a β-carotene study under iron). The variety step actively favoured them because they are unlike the real studies. New `isOnTarget` check (`scripts/evidence-terms.js`): the substance or a synonym (`ON_TARGET_SYNONYMS`, check-only, research-base counts unchanged) must be in the title or appear at least twice in the abstract. The ingest applies it; `--prune-off-target` cleaned stored rows (479 rows affected: 437 deleted, 42 lost one tag; full backup in `backups/prune-off-target-2026-11-30T23-33-56-857Z.json`, gitignored, restorable by upserting it).
- **No intake filter.** The topic searches' "supplement*/intake/ingestion" filter excluded trials worded as drug administration, including Ferracioli-Oda 2013, the main melatonin sleep-onset meta-analysis. Removed; `isOnTarget` does that job more precisely.
- **Variety only for the open call (changes 4.4).** For a focused question the relevant studies are similar to each other, so MMR replaced them with unrelated ones (an exercise meta-analysis for "does melatonin help you fall asleep faster?"). Questions now use plain relevance ranking. The open call keeps MMR, but only among candidates within 0.10 of the best rank, filling any shortfall by ranking.
- **Refusals stay refusals.** With 8 snippets the model sometimes refused and then answered a different question ("doses from 0.1 mg to 50 mg/kg", an animal dose). Prompt rule added: when the snippets don't answer, the summary is the refusal plus at most one sentence on what the studies cover, without numbers.
- **HTML entities.** The parser stored and showed titles like `&#x3b2;-Alanine`; it now decodes entities (stored rows get decoded text on the next `--refresh`).
- **Unknown CLI flags** used to fall through to a full ingest of all 100 supplements; the ingest now exits with an error.

## 7. Risks

| Risk | Mitigation |
|---|---|
| `humans[mh]` excludes recent records not yet MeSH-indexed (lag of a few months) | the "everything else" pass drops the MeSH filter for the last 2 years: `OR (2025:3000[dp] AND supplement*[tiab])` |
| Bigger pool dilutes the default dive with loosely related studies | MMR operates on quality-boosted rank; topic extras are per supplement; check with the eval |
| Population regex misses phrasings | tag-based exclusion fails safe (study stays out of the default only); log questions that refuse for review |
| Re-ingest overwrites supplement tags on shared PMIDs | already handled by `fetchExisting` merge, extended to `topics` and `populations` |
| Premium cache regeneration cost | ~$0.03 per regenerated dive; bounded by users × opened dives |

## Decisions

All confirmed 2026-11-29.

| # | Decision | Outcome |
|---|---|---|
| D1 | Exclude or down-rank pregnancy/pediatric studies in default dives? | ✅ Exclude, plus the visible note (4.6), plus one grounded special-population finding in premium when the population is heavily covered (4.6b) |
| D2 | Tag disease populations / elderly in v1? | ✅ No (see 4.2) |
| D3 | Topic set: fixed default + per-supplement extras, or fully per supplement? | ✅ Fixed default + extras |
| D4 | Pool target per supplement | ✅ ~100–150 |
| D5 | Year filter | ✅ 2000 onward |
| D6 | Premium citation count | ✅ 8 (free stays 5 as a slice) |
| D7 | Ask the evidence citation count | ✅ 8 |
| D8 | Recency boost in ranking | ✅ None in v1; the year filter covers the worst cases. Revisit if the eval shows outdated citations. |
| D9 | Variety method | ✅ MMR, λ = 0.7 |
| D10 | Pilot before the full run | ✅ Yes, 8 supplements (section 6) |
