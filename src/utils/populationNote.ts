// Studies on pregnancy and children are left out of default deep dives (docs/spec-study-selection.md, 4.6).
// The API reports how many, e.g. { pregnancy: 12, pediatric: 3 }; this turns that into
// "12 studies on pregnancy and 3 studies on children" for the note shown with the summary.

type Translate = (key: string, options?: Record<string, unknown>) => string;

const POPULATION_ORDER = ['pregnancy', 'pediatric'] as const;
export type Population = (typeof POPULATION_ORDER)[number];

export function excludedStudiesList(
  t: Translate,
  excluded: Record<string, number> | null | undefined
): string | null {
  if (!excluded) return null;
  const parts = POPULATION_ORDER.filter(p => (excluded[p] ?? 0) > 0).map(p =>
    t(`deepDive.populationStudies.${p}`, { count: excluded[p] })
  );
  return parts.length ? parts.join(t('deepDive.listJoin')) : null;
}
