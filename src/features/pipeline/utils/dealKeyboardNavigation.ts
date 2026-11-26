export type DealNavigationKey =
  'ArrowDown' | 'ArrowUp' | 'Home' | 'End' | 'PageDown' | 'PageUp';

export function getNextDealIndex(
  currentIndex: number,
  dealCount: number,
  key: DealNavigationKey,
  pageSize: number,
): number | undefined {
  if (dealCount <= 0) return undefined;
  const current = Math.min(Math.max(currentIndex, 0), dealCount - 1);
  const pageStep = Math.max(1, Math.floor(pageSize));

  switch (key) {
    case 'ArrowDown':
      return Math.min(current + 1, dealCount - 1);
    case 'ArrowUp':
      return Math.max(current - 1, 0);
    case 'Home':
      return 0;
    case 'End':
      return dealCount - 1;
    case 'PageDown':
      return Math.min(current + pageStep, dealCount - 1);
    case 'PageUp':
      return Math.max(current - pageStep, 0);
  }
}

export function updateRangeSelection(
  selectedIds: ReadonlySet<string>,
  baseSelectedIds: ReadonlySet<string>,
  orderedIds: readonly string[],
  anchorIndex: number,
  previousEndIndex: number,
  nextEndIndex: number,
): Set<string> {
  const next = new Set(selectedIds);
  const previousStart = Math.min(anchorIndex, previousEndIndex);
  const previousEnd = Math.max(anchorIndex, previousEndIndex);
  const nextStart = Math.min(anchorIndex, nextEndIndex);
  const nextEnd = Math.max(anchorIndex, nextEndIndex);

  for (let index = previousStart; index < nextStart; index += 1) {
    const dealId = orderedIds[index];
    if (dealId !== undefined && !baseSelectedIds.has(dealId)) {
      next.delete(dealId);
    }
  }
  for (let index = nextEnd + 1; index <= previousEnd; index += 1) {
    const dealId = orderedIds[index];
    if (dealId !== undefined && !baseSelectedIds.has(dealId)) {
      next.delete(dealId);
    }
  }
  for (let index = nextStart; index < previousStart; index += 1) {
    const dealId = orderedIds[index];
    if (dealId !== undefined) next.add(dealId);
  }
  for (let index = previousEnd + 1; index <= nextEnd; index += 1) {
    const dealId = orderedIds[index];
    if (dealId !== undefined) next.add(dealId);
  }

  const anchorId = orderedIds[anchorIndex];
  if (anchorId !== undefined) next.add(anchorId);
  const endId = orderedIds[nextEndIndex];
  if (endId !== undefined) next.add(endId);
  return next;
}
