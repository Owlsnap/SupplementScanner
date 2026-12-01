// Pre-warms every encyclopedia deep dive (the free PubMed-grounded pages) on Railway, so the first
// visitor doesn't wait for generation. Run after a deploy that bumps FREE_DIVE_RETRIEVAL, or after
// an ingest (expire the cached rows first; cached pages are kept for 30 days).
// Run: node scripts/prewarm-encyclopedia.js   (API_URL overrides the Railway URL)

import { SLUG_TO_NAME } from '../lib/rag.js';

const BASE_URL =
  process.env.API_URL ||
  'https://supplementscanner-production.up.railway.app';

// Every supplement the encyclopedia knows (was a hardcoded list of 70)
const SLUGS = Object.keys(SLUG_TO_NAME);

const DELAY_MS = 1500; // be kind to Railway — 1.5s between requests

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function prewarm() {
  console.log(`Pre-warming ${SLUGS.length} supplements against ${BASE_URL}\n`);

  const results = { cached: 0, generated: 0, failed: 0 };
  const failed = [];

  for (let i = 0; i < SLUGS.length; i++) {
    const slug = SLUGS[i];
    const url = `${BASE_URL}/api/encyclopedia/deep-dive/${slug}`;
    const label = `[${i + 1}/${SLUGS.length}] ${slug}`;

    try {
      const start = Date.now();
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });

      if (!res.ok) {
        let errMsg = `HTTP ${res.status}`;
        try {
          const body = await res.json();
          if (body.error) errMsg += ` — ${body.error}`;
        } catch {}
        console.error(`  FAIL  ${label} — ${errMsg}`);
        results.failed++;
        failed.push(slug);
        await sleep(DELAY_MS);
        continue;
      }

      const data = await res.json();
      const elapsed = Date.now() - start;
      const fromCache = data.cached === true;

      if (fromCache) {
        console.log(`  CACHE ${label} (${elapsed}ms)`);
        results.cached++;
      } else {
        console.log(`  GEN   ${label} (${elapsed}ms)`);
        results.generated++;
      }
    } catch (err) {
      console.error(`  FAIL  ${label} — ${err.message}`);
      results.failed++;
      failed.push(slug);
    }

    if (i < SLUGS.length - 1) await sleep(DELAY_MS);
  }

  console.log('\n--- Done ---');
  console.log(`  Already cached : ${results.cached}`);
  console.log(`  Generated now  : ${results.generated}`);
  console.log(`  Failed         : ${results.failed}`);

  if (failed.length) {
    console.log(`\nFailed slugs (retry manually):\n  ${failed.join('\n  ')}`);
  }
}

prewarm().catch((err) => {
  console.error('Unexpected error:', err);
  process.exit(1);
});
