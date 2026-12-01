/**
 * PubMed ingestion script
 * Fetches abstracts from NCBI E-utilities, embeds them with OpenAI, upserts into Supabase studies table.
 *
 * Usage:
 *   node scripts/ingest-pubmed.js
 *   node scripts/ingest-pubmed.js --slug creatine-monohydrate   # single supplement
 *   node scripts/ingest-pubmed.js --dry-run                     # fetch & log, no DB writes
 *   node scripts/ingest-pubmed.js --refresh                     # re-fetch every stored study: full abstract,
 *                                                               # study_type, populations; re-embed changed text
 *   node scripts/ingest-pubmed.js --refresh --prune-retracted   # also delete stored withdrawn/retracted studies
 *   node scripts/ingest-pubmed.js --prune-off-target [--dry-run] # untag studies that only mention a supplement in passing
 *   (--reclassify is an alias of --refresh)
 *
 * Each supplement gets several topic searches (main term + DEFAULT_TOPICS + SUPPLEMENT_TOPIC_EXTRAS
 * in evidence-terms.js), each run twice: strong designs (MA/SR/RCT) and any design.
 * See docs/spec-study-selection.md. Set NCBI_API_KEY for 10 req/s instead of 3.
 */

import { config } from 'dotenv';
config({ path: '.env.local' });
import { createClient } from '@supabase/supabase-js';
import OpenAI from 'openai';
import { mkdirSync, writeFileSync } from 'fs';
import {
  SUBSTANCE_TERMS, SUPPLEMENTATION_FILTER, PUBTYPE_FILTERS,
  DEFAULT_TOPICS, SUPPLEMENT_TOPIC_EXTRAS, CORPUS_FILTER, STRONG_DESIGNS, isOnTarget,
} from './evidence-terms.js';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !OPENAI_API_KEY) {
  console.error('Missing env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
const openai = new OpenAI({ apiKey: OPENAI_API_KEY });

// Map slug → PubMed search term (slug alone is often good enough; override where needed)
const SUPPLEMENT_SEARCH_TERMS = {
  'creatine-monohydrate':  'creatine monohydrate supplementation',
  'caffeine':              'caffeine exercise performance',
  'beta-alanine':          'beta-alanine supplementation',
  'citrulline-malate':     'citrulline malate supplementation',
  'betaine-anhydrous':     'betaine anhydrous supplementation',
  'hmb':                   'HMB beta-hydroxy-beta-methylbutyrate',
  'sodium-bicarbonate':    'sodium bicarbonate exercise buffering',
  'magnesium-glycinate':   'magnesium glycinate supplementation',
  'melatonin':             'melatonin sleep supplementation',
  'l-theanine':            'L-theanine supplementation',
  'ashwagandha':           'ashwagandha withania somnifera',
  'glycine':               'glycine supplementation sleep',
  'lions-mane':            'lion\'s mane hericium erinaceus',
  'bacopa-monnieri':       'bacopa monnieri cognitive',
  'alpha-gpc':             'alpha-GPC choline cognitive',
  'rhodiola-rosea':        'rhodiola rosea adaptogen',
  'panax-ginseng':         'panax ginseng supplementation',
  'phosphatidylserine':    'phosphatidylserine cognitive',
  'tart-cherry':           'tart cherry juice recovery',
  'omega-3':               'omega-3 fish oil supplementation',
  'collagen-peptides':     'collagen peptides supplementation',
  'curcumin':              'curcumin bioavailability supplementation',
  'glutamine':             'glutamine supplementation exercise',
  'vitamin-d3-k2':         'vitamin D3 K2 supplementation',
  'zinc-bisglycinate':     'zinc bisglycinate supplementation',
  'magnesium-malate':      'magnesium malate supplementation',
  'probiotics':            'probiotics gut health supplementation',
  'vitamin-c':             'vitamin C ascorbic acid supplementation',
  'berberine':             'berberine supplementation metabolic',
  'coq10':                 'coenzyme Q10 CoQ10 supplementation',
  'taurine':               'taurine supplementation exercise performance',
  '5-htp':                 '5-hydroxytryptophan 5-HTP supplementation sleep mood',
  'valerian-root':         'valerian root Valeriana officinalis sleep supplementation',
  'alcar':                 'acetyl-L-carnitine ALCAR supplementation cognitive',
  'citicoline':            'citicoline CDP-choline supplementation cognitive',
  'ginkgo-biloba':         'ginkgo biloba EGb761 cognitive supplementation',
  'nac':                   'N-acetylcysteine NAC glutathione supplementation',
  'msm':                   'methylsulfonylmethane MSM joint supplementation',
  'spirulina':             'spirulina supplementation health anti-inflammatory',
  'nmn':                   'nicotinamide mononucleotide NMN NAD supplementation',
  'quercetin':             'quercetin supplementation anti-inflammatory immune',
  'vitamin-b12':           'vitamin B12 cobalamin methylcobalamin supplementation',
  'resveratrol':           'resveratrol supplementation cardiovascular longevity',
  'selenium':              'selenium supplementation thyroid health selenomethionine',
  'whey-protein':          'whey protein supplementation muscle protein synthesis',
  'l-arginine':            'L-arginine supplementation nitric oxide cardiovascular',
  'yohimbine':             'yohimbine',
  'kava':                  'kava kavalactones anxiety supplementation',
  'passionflower':         'passiflora incarnata passionflower anxiety supplementation',
  'holy-basil':            'ocimum sanctum tulsi',
  'l-tyrosine':            'L-tyrosine supplementation cognitive stress performance',
  'pqq':                   'pyrroloquinoline quinone PQQ mitochondrial biogenesis',
  'nadh':                  'NADH supplementation fatigue nicotinamide adenine dinucleotide',
  'cla':                   'conjugated linoleic acid CLA supplementation body fat',
  'colostrum':             'bovine colostrum supplementation gut immune athletes',
  'forskolin':             'forskolin coleus forskohlii supplementation body composition',
  'shilajit':              'shilajit',
  'vitamin-d3':            'vitamin D3 cholecalciferol supplementation deficiency',
  'vitamin-k2':            'vitamin K2 menaquinone MK-7 supplementation',
  'multivitamin':          'multivitamin supplementation micronutrient health outcomes',
  'calcium':               'calcium supplementation bone density',
  'potassium':             'potassium supplementation blood pressure',
  'vitamin-b6':            'vitamin B6 pyridoxine supplementation',
  'niacin':                'niacin vitamin B3 supplementation cholesterol lipid',
  'thiamine':              'thiamine vitamin B1 supplementation deficiency',
  'riboflavin':            'riboflavin vitamin B2 supplementation migraine prevention',
  'pantothenic-acid':      'pantothenic acid vitamin B5 supplementation coenzyme A',
  'copper':                'copper supplementation deficiency zinc interaction',
  'manganese':             'manganese supplementation superoxide dismutase',
  'boron':                 'boron supplementation human',
  'fish-oil':              'fish oil supplementation EPA DHA cardiovascular',
  'beta-glucan':           'beta-glucan supplementation cholesterol immune function',
  'dhea':                  'DHEA dehydroepiandrosterone supplementation aging',
  'ubiquinol':             'ubiquinol reduced coenzyme Q10 supplementation bioavailability',
  // backfill: slugs that predate the PubMed ingest
  'bcaas': 'branched-chain amino acids supplementation',
  'eaas': 'essential amino acids supplementation muscle protein synthesis',
  'electrolytes': 'electrolyte supplementation exercise hydration',
  'beetroot-extract': 'beetroot juice nitrate exercise performance',
  'l-carnitine': 'L-carnitine supplementation',
  'gaba': 'GABA supplementation oral',
  'myo-inositol': 'myo-inositol supplementation',
  'magnesium-l-threonate': 'magnesium L-threonate cognitive',
  'mucuna-pruriens': 'mucuna pruriens L-dopa',
  'glucosamine': 'glucosamine supplementation osteoarthritis',
  'chondroitin': 'chondroitin sulfate supplementation',
  'hyaluronic-acid': 'oral hyaluronic acid supplementation',
  'iron': 'iron supplementation',
  'folate': 'folate folic acid supplementation',
  'biotin': 'biotin supplementation',
  'milk-thistle': 'milk thistle silymarin',
  'elderberry': 'elderberry sambucus supplementation',
  'tongkat-ali': 'tongkat ali eurycoma longifolia',
  'maca-root': 'maca lepidium meyenii supplementation',
  'vitamin-a': 'vitamin A supplementation',
  'vitamin-e': 'vitamin E supplementation',
  'astaxanthin': 'astaxanthin supplementation',
  'iodine': 'iodine supplementation',
  'chromium': 'chromium supplementation',
  'saw-palmetto': 'saw palmetto serenoa repens',
  'lutein-zeaxanthin': 'lutein zeaxanthin supplementation',
};

const STRONG_PER_TOPIC = 30;  // MA/SR/RCT results kept per topic search
const OTHER_PER_TOPIC = 10;   // results of any design kept per topic search (mechanistic, observational)
const EMBED_BATCH_SIZE = 20;  // OpenAI embedding batch size
const FETCH_BATCH_SIZE = 200; // PMIDs per efetch call
const NCBI_BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
const NCBI_KEY = process.env.NCBI_API_KEY ? `&api_key=${process.env.NCBI_API_KEY}` : '';
const DELAY_MS = NCBI_KEY ? 110 : 350; // NCBI allows 10 req/s with a key, 3 without

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── NCBI helpers ──────────────────────────────────────────────────────────────

// NCBI answers rate-limited requests with HTTP 429, or with a 200 whose body is an error, so each
// call checks for the payload it needs (`valid`) and retries with backoff before giving up.
async function ncbi(url, parse, valid, what) {
  let last = 'no response';
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (res.ok) {
        const body = await parse(res);
        if (valid(body)) return body;
        last = 'unexpected response body';
      } else {
        last = `HTTP ${res.status}`;
        if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) break; // not retryable
      }
    } catch (err) {
      last = err.message;
    }
    if (attempt < 5) await sleep(1000 * 2 ** (attempt - 1));
  }
  throw new Error(`PubMed ${what} failed: ${last}`);
}

async function searchPubMed(term, retmax) {
  const url = `${NCBI_BASE}/esearch.fcgi?db=pubmed&term=${encodeURIComponent(term)}&retmax=${retmax}&retmode=json&sort=relevance${NCBI_KEY}`;
  const json = await ncbi(url, r => r.json(), j => Array.isArray(j?.esearchresult?.idlist), 'search');
  return json.esearchresult.idlist; // string[]
}

async function fetchAbstracts(pmids) {
  if (!pmids.length) return [];
  const url = `${NCBI_BASE}/efetch.fcgi?db=pubmed&id=${pmids.join(',')}&rettype=abstract&retmode=xml${NCBI_KEY}`;
  const xml = await ncbi(url, r => r.text(), x => /<PubmedArticleSet/.test(x), 'fetch');
  return parseAbstractsXml(xml);
}

// PMIDs skipped by the parser as withdrawn or retracted, for --refresh to report (and prune)
const RETRACTED = new Set();

function parseAbstractsXml(xml) {
  const articles = [];
  const articleBlocks = xml.match(/<PubmedArticle>[\s\S]*?<\/PubmedArticle>/g) || [];

  for (const block of articleBlocks) {
    const pmid        = extractTag(block, 'PMID');
    const title       = extractTag(block, 'ArticleTitle');
    const abstract    = extractAbstract(block);
    const yearMatch   = block.match(/<PubDate>[\s\S]*?<Year>(\d{4})<\/Year>/);
    const year        = yearMatch ? parseInt(yearMatch[1]) : null;
    const sampleMatch = block.match(/\bn\s*=\s*(\d+)/i) || abstract?.match(/(\d+)\s+(?:participants|subjects|patients)/i);
    const sampleSize  = sampleMatch ? parseInt(sampleMatch[1]) : null;

    const funding     = block.includes('industry') || block.includes('manufacturer') ? 'industry' : null;
    const pubTypes    = [...block.matchAll(/<PublicationType[^>]*>([\s\S]*?)<\/PublicationType>/g)].map(m => m[1].toLowerCase());
    const meshTerms   = [...block.matchAll(/<DescriptorName[^>]*>([\s\S]*?)<\/DescriptorName>/g)].map(m => m[1].toLowerCase());
    const studyType   = classifyStudy(pubTypes, meshTerms, `${title || ''} ${abstract || ''}`);
    const populations = classifyPopulations(meshTerms, stripXmlTags(title || ''), studyType);

    if (!pmid || !abstract) continue;
    // Withdrawn (e.g. superseded Cochrane reviews) and retracted papers are never stored or cited
    if (pubTypes.includes('retracted publication') || /^\s*withdrawn\b/i.test(title || '') || /RetractionIn|"Retraction of"/.test(block)) {
      RETRACTED.add(pmid);
      continue;
    }

    articles.push({
      pmid,
      title:          stripXmlTags(title || ''),
      abstract:       stripXmlTags(abstract),
      year,
      sample_size:    sampleSize,
      funding_source: funding,
      study_type:     studyType,
      populations,
    });
  }
  return articles;
}

function extractTag(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`));
  return m ? m[1] : null;
}

// Structured abstracts (most RCTs and meta-analyses) split into several <AbstractText Label="…">
// sections. Reading only the first kept just the Background and dropped Results/Conclusions,
// which is where the effect sizes and doses are.
function extractAbstract(block) {
  const sections = [...block.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)]
    .map(([, attrs, body]) => {
      const label = attrs.match(/Label="([^"]+)"/)?.[1];
      const text = stripXmlTags(body);
      return label && text ? `${label.toUpperCase()}: ${text}` : text;
    })
    .filter(Boolean);
  return sections.length ? sections.join(' ') : null;
}

// Population tags used to keep default deep dives on the general adult population
// (docs/spec-study-selection.md, 4.2). Titles, not abstracts: abstracts often say "pregnant
// women were excluded".
//   primary studies (RCT, observational, other): MeSH decides
//   reviews and meta-analyses: MeSH AND the title must name the population. Broad reviews get
//     the Pregnancy/Child headings for one section among many ("Common questions and
//     misconceptions about creatine supplementation"), which would wrongly exclude them.
//   no MeSH yet (recent records): the title decides
const PREGNANCY_MESH = ['pregnancy', 'pregnant people', 'lactation', 'breast feeding', 'prenatal care', 'prenatal exposure delayed effects'];
const PEDIATRIC_MESH = ['infant', 'infant, newborn', 'child', 'child, preschool', 'adolescent'];
const ADULT_MESH = ['adult', 'young adult', 'middle aged', 'aged', 'aged, 80 and over'];
const PREGNANCY_TITLE = /\b(pregnan\w*|gestation\w*|prenatal|antenatal|perinatal|maternal|lactat\w*|breast-?feeding)\b/;
const PEDIATRIC_TITLE = /\b(child(ren|hood)?|infan\w*|pediatric|paediatric|preschool\w*|toddlers?|neonat\w*|newborns?|adolescen\w*|school-?age\w*)\b/;

function classifyPopulations(meshTerms, title, studyType) {
  const t = title.toLowerCase();
  const isReview = studyType === 'review' || studyType === 'meta-analysis';
  const tags = [];
  if (meshTerms.length) {
    const pregnancyMesh = meshTerms.some(m => PREGNANCY_MESH.includes(m) || m.startsWith('pregnancy '));
    const pediatricMesh = meshTerms.some(m => PEDIATRIC_MESH.includes(m)) && !meshTerms.some(m => ADULT_MESH.includes(m));
    if (pregnancyMesh && (!isReview || PREGNANCY_TITLE.test(t))) tags.push('pregnancy');
    if (pediatricMesh && (!isReview || PEDIATRIC_TITLE.test(t))) tags.push('pediatric');
    return tags;
  }
  if (PREGNANCY_TITLE.test(t)) tags.push('pregnancy');
  if (PEDIATRIC_TITLE.test(t)) tags.push('pediatric');
  return tags;
}

// Also decodes XML entities: titles used to be stored and shown as "&#x3b2;-Alanine".
function stripXmlTags(str) {
  return str
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

// Every PubMed record carries at least "Journal Article", so PublicationType alone can't be the
// only signal: animal-only research is identified via MeSH (Animals without Humans), and
// records with no specific type (often recent, not yet indexed) fall back to text matching.
const OBSERVATIONAL_MESH = ['cohort studies', 'cross-sectional studies', 'case-control studies', 'prospective studies'];

function classifyStudy(pubTypes, meshTerms, text) {
  const has = (t) => pubTypes.some(p => p.includes(t));
  if (meshTerms.includes('animals') && !meshTerms.includes('humans')) return 'animal';
  if (has('meta-analysis') || has('systematic review')) return 'meta-analysis';
  if (has('randomized controlled trial') || has('clinical trial')) return 'rct';
  if (has('observational') || meshTerms.some(m => OBSERVATIONAL_MESH.includes(m))) return 'observational';
  if (has('review') || has('guideline') || has('consensus')) return 'review';
  return inferStudyTypeFromText(text);
}

function inferStudyTypeFromText(text) {
  const t = text.toLowerCase();
  if (t.includes('meta-analysis') || t.includes('systematic review')) return 'meta-analysis';
  if (t.includes('randomized') || t.includes('randomised') || t.includes('double-blind') || t.includes('placebo-controlled')) return 'rct';
  if (t.includes('observational') || t.includes('cohort') || t.includes('cross-sectional')) return 'observational';
  if (/\b(rats?|mice|murine|in vitro)\b/.test(t)) return 'animal';
  if (t.includes('review')) return 'review';
  return 'other';
}

// ── Embedding ─────────────────────────────────────────────────────────────────

async function embedBatch(articles) {
  const inputs = articles.map((a) => `${a.title}\n\n${a.abstract}`.slice(0, 8000));
  const res = await openai.embeddings.create({
    model: 'text-embedding-3-small',
    input: inputs,
  });
  return res.data.map((d) => d.embedding);
}

// ── Research base (PubMed counts) ─────────────────────────────────────────────

async function countPubMed(term) {
  const url = `${NCBI_BASE}/esearch.fcgi?db=pubmed&rettype=count&retmode=json&term=${encodeURIComponent(term)}${NCBI_KEY}`;
  const json = await ncbi(url, r => r.json(), j => j?.esearchresult?.count != null, 'count');
  return Number(json.esearchresult.count);
}

async function updateEvidenceCounts(slug) {
  const substance = SUBSTANCE_TERMS[slug];
  if (!substance) {
    console.warn(`\n  ⚠ No substance term for "${slug}" in evidence-terms.js, research base not updated`);
    return null;
  }
  const base = `(${substance}) AND ${SUPPLEMENTATION_FILTER}`;
  const meta_analyses = await countPubMed(`${base} AND ${PUBTYPE_FILTERS.meta_analyses}`);
  await sleep(DELAY_MS);
  const rcts = await countPubMed(`${base} AND ${PUBTYPE_FILTERS.rcts}`);
  await sleep(DELAY_MS);

  const row = { slug, meta_analyses, rcts, pubmed_query: base, updated_at: new Date().toISOString() };
  if (!dryRun) {
    const { error } = await supabase.from('supplement_evidence').upsert(row, { onConflict: 'slug' });
    if (error) throw error;
  }
  return row;
}

// ── Upsert ────────────────────────────────────────────────────────────────────

async function upsertStudies(rows) {
  for (let i = 0; i < rows.length; i += 100) {
    const { error } = await supabase
      .from('studies')
      .upsert(rows.slice(i, i + 100), { onConflict: 'pmid' });
    if (error) throw error;
  }
}

// Existing rows keyed by PMID, so a study found by several supplements' searches keeps all of
// its supplement and topic tags (upserting `supplements: [slug]` used to overwrite them), and is
// only re-embedded when its abstract text changed.
async function fetchExisting(pmids) {
  const map = new Map();
  for (let i = 0; i < pmids.length; i += 200) {
    const { data, error } = await supabase
      .from('studies')
      .select('pmid, abstract, supplements, topics')
      .in('pmid', pmids.slice(i, i + 200));
    if (error) throw error;
    for (const r of data || []) map.set(r.pmid, r);
  }
  return map;
}

async function fetchAllAbstracts(pmids) {
  const articles = [];
  for (let i = 0; i < pmids.length; i += FETCH_BATCH_SIZE) {
    articles.push(...await fetchAbstracts(pmids.slice(i, i + FETCH_BATCH_SIZE)));
    await sleep(DELAY_MS);
  }
  return articles;
}

async function embedAll(articles) {
  const embeddings = [];
  for (let i = 0; i < articles.length; i += EMBED_BATCH_SIZE) {
    embeddings.push(...await embedBatch(articles.slice(i, i + EMBED_BATCH_SIZE)));
  }
  return embeddings;
}

// Writes parsed articles. Rows are grouped so every row in one upsert call has the same columns:
// supabase-js nulls out columns missing from some rows, which would wipe existing embeddings.
//   fresh   → new study: all columns + embedding
//   changed → stored study whose abstract text changed: all columns + new embedding
//   same    → stored study, same text: metadata only, embedding untouched
// `tagsFor(article, existingRow)` returns the { supplements, topics } to store.
async function writeArticles(articles, existing, tagsFor) {
  const fresh = [], changed = [], same = [];
  for (const a of articles) {
    const row = existing.get(a.pmid);
    const out = { ...a, ...tagsFor(a, row) };
    if (!row) fresh.push(out);
    else if (row.abstract !== a.abstract) changed.push(out);
    else same.push(out);
  }

  const toEmbed = [...fresh, ...changed];
  if (!dryRun && toEmbed.length) {
    const embeddings = await embedAll(toEmbed);
    toEmbed.forEach((r, i) => { r.embedding = embeddings[i]; });
    await upsertStudies(toEmbed);
  }
  if (!dryRun && same.length) await upsertStudies(same);
  return { fresh: fresh.length, changed: changed.length, same: same.length };
}

const union = (...lists) => [...new Set(lists.flat().filter(Boolean))];

// ── Topic searches ────────────────────────────────────────────────────────────

// Every search for a supplement: its main term plus one per topic, each in two passes (strong
// designs, then any design). Returns [{ topic, term, retmax }].
function searchesFor(slug) {
  const primary = SUPPLEMENT_SEARCH_TERMS[slug];
  const substance = SUBSTANCE_TERMS[slug];
  const topics = [['primary', `(${primary})`]];
  if (substance) {
    for (const [topic, q] of Object.entries({ ...DEFAULT_TOPICS, ...(SUPPLEMENT_TOPIC_EXTRAS[slug] || {}) })) {
      topics.push([topic, `(${substance}) AND (${q})`]);
    }
  }
  return topics.flatMap(([topic, q]) => [
    { topic, term: `${q} AND ${CORPUS_FILTER} AND ${STRONG_DESIGNS}`, retmax: STRONG_PER_TOPIC },
    { topic, term: `${q} AND ${CORPUS_FILTER}`, retmax: OTHER_PER_TOPIC },
  ]);
}

async function ingestSupplement(slug) {
  if (!SUPPLEMENT_SEARCH_TERMS[slug]) {
    console.warn(`  ⚠ No search term for slug "${slug}", skipping`);
    return 0;
  }
  if (!SUBSTANCE_TERMS[slug]) console.warn(`  ⚠ No substance term for "${slug}": only the main search runs`);

  // pmid → topics that found it
  const found = new Map();
  const perTopic = {};
  for (const { topic, term, retmax } of searchesFor(slug)) {
    const pmids = await searchPubMed(term, retmax);
    perTopic[topic] = (perTopic[topic] || 0) + pmids.length;
    for (const id of pmids) found.set(id, union(found.get(id) || [], [topic]));
    await sleep(DELAY_MS);
  }
  const topicSummary = Object.entries(perTopic).map(([t, n]) => `${t} ${n}`).join(', ');
  process.stdout.write(`${slug}: ${found.size} unique PMIDs (${topicSummary}). Fetching...`);

  const fetched = await fetchAllAbstracts([...found.keys()]);
  const articles = fetched.filter(a => isOnTarget(slug, a));
  const tagged = articles.filter(a => a.populations.length).length;
  process.stdout.write(` ${fetched.length} abstracts, ${fetched.length - articles.length} off-target dropped, ${tagged} population-tagged.`);

  const evidence = await updateEvidenceCounts(slug);
  if (evidence) process.stdout.write(` Research base: ${evidence.meta_analyses} MA/SR, ${evidence.rcts} RCTs.`);

  if (!articles.length) {
    console.log(' nothing to insert.');
    return 0;
  }

  const existing = await fetchExisting(articles.map(a => a.pmid));
  const counts = await writeArticles(articles, existing, (a, row) => ({
    supplements: union(row?.supplements || [], [slug]),
    topics: union(row?.topics || [], found.get(a.pmid) || []),
  }));
  console.log(`${dryRun ? ' [DRY RUN] would write' : ' ✓'} ${counts.fresh} new, ${counts.changed} re-embedded, ${counts.same} updated.`);
  return counts.fresh + counts.changed + counts.same;
}

// ── Refresh ───────────────────────────────────────────────────────────────────

// Re-fetches every stored study (or one supplement's) from PubMed: full abstract, study_type and
// population tags. Studies whose abstract text changed are re-embedded. Tags are left as stored.
async function refreshStored(slug) {
  const stored = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from('studies').select('pmid, abstract, supplements, topics, study_type, populations');
    if (slug) q = q.contains('supplements', [slug]);
    const { data, error } = await q.order('pmid').range(from, from + 999);
    if (error) throw error;
    stored.push(...data);
    if (data.length < 1000) break;
  }
  console.log(`Refreshing ${stored.length} stored studies${dryRun ? ' [DRY RUN]' : ''}...`);

  const existing = new Map(stored.map(r => [r.pmid, r]));
  const articles = await fetchAllAbstracts(stored.map(r => r.pmid));
  const retracted = stored.filter(r => RETRACTED.has(r.pmid)).map(r => r.pmid);
  const missing = stored.length - articles.length - retracted.length;

  if (retracted.length) {
    console.log(`  ${retracted.length} withdrawn/retracted: ${retracted.join(', ')}`);
    if (pruneRetracted && !dryRun) {
      const { error } = await supabase.from('studies').delete().in('pmid', retracted);
      if (error) throw error;
      console.log('  → deleted');
    } else {
      console.log('  → kept (pass --prune-retracted to delete them)');
    }
  }

  const typeChanges = articles.filter(a => a.study_type !== existing.get(a.pmid).study_type).length;
  const popCounts = {};
  for (const a of articles) for (const p of a.populations) popCounts[p] = (popCounts[p] || 0) + 1;

  const counts = await writeArticles(articles, existing, (a, row) => ({
    supplements: row.supplements || [],
    topics: row.topics || [],
  }));
  console.log(`  ${counts.changed} abstracts changed (re-embedded), ${counts.same} unchanged, ${missing} not returned by PubMed (left as stored)`);
  console.log(`  ${typeChanges} study_type changes; population tags: ${JSON.stringify(popCounts)}`);
}

// ── Off-target prune ──────────────────────────────────────────────────────────

// Removes a supplement's tag from stored studies that fail isOnTarget for it (substance neither
// in the title nor mentioned twice in the abstract). A study left with no supplement is deleted.
async function pruneOffTarget(slug) {
  const stored = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from('studies').select('pmid, title, abstract, supplements');
    if (slug) q = q.contains('supplements', [slug]);
    const { data, error } = await q.order('pmid').range(from, from + 999);
    if (error) throw error;
    stored.push(...data);
    if (data.length < 1000) break;
  }

  const perSlug = {};
  const updates = [], deletes = [];
  for (const r of stored) {
    const tags = r.supplements || [];
    const keep = tags.filter(s => (slug && s !== slug) || isOnTarget(s, r));
    if (keep.length === tags.length) continue;
    for (const s of tags) if (!keep.includes(s)) perSlug[s] = (perSlug[s] || 0) + 1;
    if (keep.length) updates.push({ pmid: r.pmid, supplements: keep });
    else deletes.push(r.pmid);
  }
  console.log(`Checked ${stored.length} studies${dryRun ? ' [DRY RUN]' : ''}: ${updates.length} lose a tag, ${deletes.length} have no supplement left (deleted)`);
  console.log('  untagged per supplement:', JSON.stringify(Object.fromEntries(Object.entries(perSlug).sort((a, b) => b[1] - a[1]))));
  if (dryRun) return;

  // Full copies of every affected row (embedding included) so the prune can be reversed by
  // upserting the file back into `studies`.
  const affected = [...updates.map(u => u.pmid), ...deletes];
  const backup = [];
  for (let i = 0; i < affected.length; i += 100) {
    const { data, error } = await supabase.from('studies').select('*').in('pmid', affected.slice(i, i + 100));
    if (error) throw error;
    backup.push(...data);
  }
  mkdirSync('backups', { recursive: true });
  const file = `backups/prune-off-target-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  writeFileSync(file, JSON.stringify(backup));
  console.log(`  backup of ${backup.length} rows: ${file}`);

  for (const u of updates) {
    const { error } = await supabase.from('studies').update({ supplements: u.supplements }).eq('pmid', u.pmid);
    if (error) throw error;
  }
  for (let i = 0; i < deletes.length; i += 200) {
    const { error } = await supabase.from('studies').delete().in('pmid', deletes.slice(i, i + 200));
    if (error) throw error;
  }
  console.log('  → applied');
}

// ── Main ──────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const KNOWN_FLAGS = ['--dry-run', '--slug', '--refresh', '--reclassify', '--prune-retracted', '--prune-off-target'];
const unknown = args.filter(a => a.startsWith('--') && !KNOWN_FLAGS.includes(a));
if (unknown.length) {
  // An unknown flag used to fall through to a full ingest of every supplement
  console.error(`Unknown option(s): ${unknown.join(', ')}. Known: ${KNOWN_FLAGS.join(', ')}`);
  process.exit(1);
}
const dryRun = args.includes('--dry-run');
const pruneRetracted = args.includes('--prune-retracted');
const slugArg = args.includes('--slug') ? args[args.indexOf('--slug') + 1] : null;

if (args.includes('--prune-off-target')) {
  await pruneOffTarget(slugArg);
  console.log('\nDone.');
  process.exit(0);
}

if (args.includes('--refresh') || args.includes('--reclassify')) {
  await refreshStored(slugArg);
  console.log('\nDone.');
  process.exit(0);
}

const slugs = slugArg ? slugArg.split(',') : Object.keys(SUPPLEMENT_SEARCH_TERMS);
console.log(`Ingesting ${slugs.length} supplement(s)${dryRun ? ' [DRY RUN]' : ''}...\n`);

let totalWritten = 0;
for (const slug of slugs) totalWritten += await ingestSupplement(slug);
console.log(`\nDone. Total rows ${dryRun ? 'that would be written' : 'written'}: ${totalWritten}`);
