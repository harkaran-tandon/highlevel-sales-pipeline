import type { Deal } from '../types';

export interface DealSelectionSummary {
  selectedCount: number;
  allMatchingSelected: boolean;
  partiallySelected: boolean;
}

export function toggleDealSelection(
  selectedIds: ReadonlySet<string>,
  dealId: string,
): Set<string> {
  const next = new Set(selectedIds);
  if (next.has(dealId)) next.delete(dealId);
  else next.add(dealId);
  return next;
}

export function toggleMatchingDealSelection(
  selectedIds: ReadonlySet<string>,
  matchingDeals: readonly Deal[],
): Set<string> {
  const allMatchingSelected =
    matchingDeals.length > 0 &&
    matchingDeals.every((deal) => selectedIds.has(deal.id));
  if (allMatchingSelected) return new Set();
  return new Set(matchingDeals.map((deal) => deal.id));
}

export function getDealSelectionSummary(
  selectedIds: ReadonlySet<string>,
  matchingCount: number,
): DealSelectionSummary {
  const selectedCount = selectedIds.size;
  return {
    selectedCount,
    allMatchingSelected: matchingCount > 0 && selectedCount === matchingCount,
    partiallySelected: selectedCount > 0 && selectedCount < matchingCount,
  };
}
