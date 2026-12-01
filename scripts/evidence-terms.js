// Map slug → PubMed term for the substance itself (title/abstract), used to count how much
// supplementation research exists. Deliberately broader than the RAG search terms in
// ingest-pubmed.js, which are tuned for retrieving relevant abstracts, not for counting.
export const SUBSTANCE_TERMS = {
  'creatine-monohydrate':  'creatine[tiab]',
  'caffeine':              'caffeine[tiab]',
  'beta-alanine':          '"beta-alanine"[tiab]',
  'citrulline-malate':     'citrulline[tiab]',
  'betaine-anhydrous':     'betaine[tiab]',
  'hmb':                   '"beta-hydroxy-beta-methylbutyrate"[tiab] OR hydroxymethylbutyrate[tiab] OR HMB[tiab]',
  'sodium-bicarbonate':    '"sodium bicarbonate"[tiab]',
  'magnesium-glycinate':   'magnesium[tiab]',
  'magnesium-malate':      'magnesium[tiab]',
  'magnesium-l-threonate': '"magnesium threonate"[tiab] OR "magnesium L-threonate"[tiab]',
  'melatonin':             'melatonin[tiab]',
  'l-theanine':            'theanine[tiab]',
  'ashwagandha':           'ashwagandha[tiab] OR "withania somnifera"[tiab]',
  'glycine':               'glycine[tiab]',
  'lions-mane':            '"hericium erinaceus"[tiab] OR "lions mane"[tiab]',
  'bacopa-monnieri':       'bacopa[tiab]',
  'alpha-gpc':             '"alpha-GPC"[tiab] OR glycerophosphocholine[tiab] OR "choline alfoscerate"[tiab]',
  'rhodiola-rosea':        'rhodiola[tiab]',
  'panax-ginseng':         'ginseng[tiab]',
  'phosphatidylserine':    'phosphatidylserine[tiab]',
  'tart-cherry':           '"tart cherry"[tiab] OR Montmorency[tiab]',
  'omega-3':               '"omega-3"[tiab] OR "n-3 fatty acids"[tiab] OR "fish oil"[tiab]',
  'fish-oil':              '"fish oil"[tiab] OR "omega-3"[tiab] OR "eicosapentaenoic acid"[tiab] OR "docosahexaenoic acid"[tiab]',
  'collagen-peptides':     'collagen[tiab] AND (peptide*[tiab] OR hydrolys*[tiab])',
  'curcumin':              'curcumin[tiab] OR turmeric[tiab]',
  'glutamine':             'glutamine[tiab]',
  'vitamin-d3-k2':         '("vitamin D"[tiab] OR cholecalciferol[tiab]) AND ("vitamin K"[tiab] OR menaquinone*[tiab])',
  'vitamin-d3':            '"vitamin D"[tiab] OR cholecalciferol[tiab]',
  'vitamin-k2':            '"vitamin K2"[tiab] OR menaquinone*[tiab]',
  'zinc-bisglycinate':     'zinc[tiab]',
  'probiotics':            'probiotic*[tiab]',
  'vitamin-c':             '"vitamin C"[tiab] OR "ascorbic acid"[tiab]',
  'berberine':             'berberine[tiab]',
  'coq10':                 '"coenzyme Q10"[tiab] OR CoQ10[tiab] OR ubiquinone[tiab]',
  'ubiquinol':             'ubiquinol[tiab]',
  'taurine':               'taurine[tiab]',
  '5-htp':                 '"5-hydroxytryptophan"[tiab] OR "5-HTP"[tiab]',
  'valerian-root':         'valerian*[tiab]',
  'alcar':                 '"acetyl-L-carnitine"[tiab] OR acetylcarnitine[tiab]',
  'l-carnitine':           'carnitine[tiab]',
  'citicoline':            'citicoline[tiab] OR "CDP-choline"[tiab]',
  'ginkgo-biloba':         'ginkgo[tiab]',
  'nac':                   '"N-acetylcysteine"[tiab] OR acetylcysteine[tiab]',
  'msm':                   'methylsulfonylmethane[tiab]',
  'spirulina':             'spirulina[tiab] OR arthrospira[tiab]',
  'nmn':                   '"nicotinamide mononucleotide"[tiab]',
  'quercetin':             'quercetin[tiab]',
  'vitamin-b12':           '"vitamin B12"[tiab] OR cobalamin[tiab] OR cyanocobalamin[tiab] OR methylcobalamin[tiab]',
  'resveratrol':           'resveratrol[tiab]',
  'selenium':              'selenium[tiab]',
  'whey-protein':          'whey[tiab]',
  'l-arginine':            'arginine[tiab]',
  'yohimbine':             'yohimbine[tiab]',
  'kava':                  'kava[tiab] OR kavalactone*[tiab]',
  'passionflower':         'passiflora[tiab] OR passionflower[tiab]',
  'holy-basil':            '"ocimum sanctum"[tiab] OR "ocimum tenuiflorum"[tiab] OR tulsi[tiab] OR "holy basil"[tiab]',
  'l-tyrosine':            'tyrosine[tiab]',
  'pqq':                   '"pyrroloquinoline quinone"[tiab]',
  'nadh':                  'NADH[tiab]',
  'cla':                   '"conjugated linoleic acid"[tiab]',
  'colostrum':             'colostrum[tiab]',
  'forskolin':             'forskolin[tiab] OR "coleus forskohlii"[tiab]',
  'shilajit':              'shilajit[tiab]',
  'multivitamin':          'multivitamin*[tiab] OR "multiple micronutrient"[tiab]',
  'calcium':               'calcium[tiab]',
  'potassium':             'potassium[tiab]',
  'vitamin-b6':            '"vitamin B6"[tiab] OR pyridoxine[tiab]',
  'niacin':                'niacin[tiab] OR "nicotinic acid"[tiab]',
  'thiamine':              'thiamine[tiab] OR "vitamin B1"[tiab]',
  'riboflavin':            'riboflavin[tiab] OR "vitamin B2"[tiab]',
  'pantothenic-acid':      '"pantothenic acid"[tiab] OR pantothenate[tiab]',
  'copper':                'copper[tiab]',
  'manganese':             'manganese[tiab]',
  'boron':                 'boron[tiab]',
  'beta-glucan':           '"beta-glucan"[tiab] OR "beta-glucans"[tiab]',
  'dhea':                  'DHEA[tiab] OR dehydroepiandrosterone[tiab]',
  'bcaas':                 '"branched-chain amino acid"[tiab] OR "branched-chain amino acids"[tiab] OR BCAA*[tiab]',
  'eaas':                  '"essential amino acids"[tiab]',
  'electrolytes':          'electrolyte*[tiab] AND (hydration[tiab] OR sodium[tiab])',
  'beetroot-extract':      'beetroot[tiab] OR "beet root"[tiab] OR "dietary nitrate"[tiab]',
  'gaba':                  'GABA[tiab] OR "gamma-aminobutyric acid"[tiab]',
  'myo-inositol':          'inositol[tiab]',
  'mucuna-pruriens':       'mucuna[tiab]',
  'glucosamine':           'glucosamine[tiab]',
  'chondroitin':           'chondroitin[tiab]',
  'hyaluronic-acid':       '"hyaluronic acid"[tiab] AND oral[tiab]',
  'iron':                  'iron[tiab]',
  'folate':                'folate[tiab] OR "folic acid"[tiab]',
  'biotin':                'biotin[tiab]',
  'milk-thistle':          'silymarin[tiab] OR "milk thistle"[tiab] OR silibinin[tiab]',
  'elderberry':            'sambucus[tiab] OR elderberry[tiab]',
  'tongkat-ali':           '"eurycoma longifolia"[tiab] OR "tongkat ali"[tiab]',
  'maca-root':             'maca[tiab] OR "lepidium meyenii"[tiab]',
  'vitamin-a':             '"vitamin A"[tiab] OR retinol[tiab]',
  'vitamin-e':             '"vitamin E"[tiab] OR tocopherol*[tiab]',
  'astaxanthin':           'astaxanthin[tiab]',
  'iodine':                'iodine[tiab]',
  'chromium':              'chromium[tiab]',
  'saw-palmetto':          '"saw palmetto"[tiab] OR "serenoa repens"[tiab]',
  'lutein-zeaxanthin':     'lutein[tiab] OR zeaxanthin[tiab]',
};

// Restrict counts to human supplementation research (otherwise "iron" or "calcium" would
// count every chemistry paper ever written).
export const SUPPLEMENTATION_FILTER =
  '(supplement*[tiab] OR "dietary supplements"[mh] OR "administration, oral"[mh]) AND humans[mh]';

export const PUBTYPE_FILTERS = {
  meta_analyses: '(meta-analysis[pt] OR systematic review[pt])',
  rcts:          'randomized controlled trial[pt]',
};

// ── Retrieval corpus: topic searches (docs/spec-study-selection.md, 4.1) ──────────────────────
// Besides the supplement's main search term (topic "primary"), the ingest runs one search per
// topic so the stored pool covers what users ask about, not just PubMed's top 20 for one query.
// Each is combined with the supplement's SUBSTANCE_TERMS entry; results go through isOnTarget below.
export const DEFAULT_TOPICS = {
  performance: 'exercise[tiab] OR "athletic performance"[mh] OR "muscle strength"[mh] OR "body composition"[mh] OR athletes[tiab] OR training[tiab]',
  safety:      '"adverse effects"[sh] OR safety[tiab] OR tolerability[tiab] OR "side effects"[tiab] OR toxicity[tiab]',
  dosing:      'dose-response[tiab] OR "dose-response relationship, drug"[mh] OR dosage[tiab] OR pharmacokinetics[tiab] OR bioavailability[tiab]',
};

// Per-supplement extra topics: questions users ask that the main term and defaults miss.
export const SUPPLEMENT_TOPIC_EXTRAS = {
  'vitamin-d3':           { infections: '"respiratory tract infections"[mh] OR infection*[tiab] OR immune[tiab]', bone_muscle: 'fracture*[tiab] OR falls[tiab] OR "bone density"[mh] OR muscle[tiab]' },
  'omega-3':              { cardiovascular: 'cardiovascular[tiab] OR triglyceride*[tiab]', brain_mood: 'depress*[tiab] OR cognit*[tiab]', joints_inflammation: 'inflammat*[tiab] OR joint*[tiab]' },
  'fish-oil':             { cardiovascular: 'cardiovascular[tiab] OR triglyceride*[tiab]', brain_mood: 'depress*[tiab] OR cognit*[tiab]', joints_inflammation: 'inflammat*[tiab] OR joint*[tiab]' },
  'iron':                 { deficiency_fatigue: 'anemia[tiab] OR anaemia[tiab] OR ferritin[tiab] OR fatigue[tiab]' },
  'folate':               { homocysteine_mood: 'homocysteine[tiab] OR depress*[tiab] OR cognit*[tiab]' },
  'myo-inositol':         { metabolic_hormonal: '"polycystic ovary syndrome"[mh] OR insulin[tiab] OR metabolic[tiab]', mood: 'anxiety[tiab] OR depress*[tiab] OR panic[tiab]' },
  'creatine-monohydrate': { cognition: 'cognit*[tiab] OR memory[tiab] OR brain[tiab]', aging: 'older adults[tiab] OR sarcopenia[tiab] OR aging[tiab]' },
  'caffeine':             { cognition_sleep: 'cognit*[tiab] OR alertness[tiab] OR sleep[tiab]' },
  'ashwagandha':          { stress_sleep: 'stress[tiab] OR cortisol[tiab] OR anxiety[tiab] OR sleep[tiab]', testosterone: 'testosterone[tiab]' },
  'melatonin':            { sleep_onset: '"sleep latency"[tiab] OR "sleep onset"[tiab] OR insomnia[tiab] OR "jet lag"[tiab]' },
};

// Corpus filter for topic searches. Human studies only, except records from the last two years,
// which are often not MeSH-indexed yet (the parser still tags animal-only records as 'animal').
// Withdrawn/retracted papers are excluded here (so they don't use up retmax) and by the parser.
// There is deliberately no "supplementation" filter: it excluded trials worded as drug
// administration (e.g. the main melatonin sleep-onset meta-analysis); isOnTarget handles the
// passing mentions it was meant to keep out.
export const CORPUS_FILTER =
  `((humans[mh] OR ${new Date().getFullYear() - 1}:3000[dp]) AND english[la] AND 2000:3000[dp] NOT (retracted publication[pt] OR withdrawn[ti]))`;
export const STRONG_DESIGNS =
  '(meta-analysis[pt] OR systematic review[pt] OR randomized controlled trial[pt])';

// ── On-target check ───────────────────────────────────────────────────────────────────────────
// Topic searches match any abstract that mentions the substance, including trials of something
// else that name it once as a comparator ("magnesium for insomnia… compared with melatonin").
// About a quarter of the first pilot pools were such passing mentions, and the retrieval variety
// step favoured them because they are unlike the real studies. A study counts for a supplement
// when the substance (or a synonym below) is in its title or appears at least twice in its abstract.

// Names the check accepts besides the SUBSTANCE_TERMS words. Only used here: SUBSTANCE_TERMS also
// drives the research-base counts, which should not change with this list.
export const ON_TARGET_SYNONYMS = {
  'omega-3':      ['n-3 pufa', 'n-3 polyunsaturated', 'omega-3 pufa', 'omega-3 polyunsaturated', 'dha', 'epa', 'docosahexaenoic', 'eicosapentaenoic', 'krill oil', 'marine oil'],
  'fish-oil':     ['n-3 pufa', 'n-3 polyunsaturated', 'omega-3 pufa', 'omega-3 polyunsaturated', 'dha', 'epa', 'krill oil', 'marine oil'],
  'vitamin-d3':   ['25-hydroxyvitamin d', '25(oh)d', 'calcifediol', 'vitamin d3', 'vitamin d supplementation'],
  'folate':       ['methylfolate', '5-mthf', 'methyltetrahydrofolate', 'vitamin b9'],
  'iron':         ['ferrous', 'ferric', 'iron-deficiency'],
  'myo-inositol': ['d-chiro-inositol'],
  'alpha-gpc':    ['glycerylphosphorylcholine', 'glycerophosphorylcholine', 'choline alphoscerate'],
  'nadh':         ['nicotinamide adenine dinucleotide'],
  'eaas':         ['eaa', 'eaas'],
  'vitamin-d3-k2': ['vitamins d3 and k2', 'vitamins k2 and d3', 'menaquinone', 'mk-7'],
  'tart-cherry':  ['cherry juice', 'cherry concentrate', 'cherry powder', 'cherry supplementation'],
};

// Text as the matcher sees it: HTML entities decoded (older rows store "&#x3b2;-alanine"),
// Greek letters spelled out, lower case.
export function normalizeForMatch(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/β/g, 'beta').replace(/α/g, 'alpha').replace(/ω/g, 'omega')
    .toLowerCase();
}

function wordPattern(word, prefix) {
  // Singular and plural both count ("essential amino acid(s)", "probiotic(s)")
  if (!prefix && word.length > 4 && word.endsWith('s') && !word.endsWith('ss')) word = word.slice(0, -1);
  const body = word.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[-\s]+/g, '[-\\s]?');
  // Plurals and numbered forms count ("acids", "vitamin D3", "K2"); a trailing * in PubMed syntax is a prefix
  return new RegExp(`\\b${body}${prefix ? '' : '(?:\\d+)?s?\\b'}`, 'g');
}

const patternCache = new Map();
function substancePatterns(slug) {
  if (patternCache.has(slug)) return patternCache.get(slug);
  const term = SUBSTANCE_TERMS[slug];
  const patterns = term
    ? [
        ...[...term.matchAll(/"([^"]+)"\[tiab\]|([\w'-]+\*?)\[tiab\]/g)].map(m => {
          const word = normalizeForMatch(m[1] || m[2]);
          return wordPattern(word.replace(/\*$/, ''), word.endsWith('*'));
        }),
        ...(ON_TARGET_SYNONYMS[slug] || []).map(w => wordPattern(normalizeForMatch(w), false)),
      ]
    : null;
  patternCache.set(slug, patterns);
  return patterns;
}

export function isOnTarget(slug, { title = '', abstract = '' }) {
  const patterns = substancePatterns(slug);
  if (!patterns) return true; // no substance term: nothing to check against
  const t = normalizeForMatch(title);
  const a = normalizeForMatch(abstract);
  if (patterns.some(p => (t.match(p) || []).length)) return true;
  return patterns.reduce((n, p) => n + (a.match(p) || []).length, 0) >= 2;
}
