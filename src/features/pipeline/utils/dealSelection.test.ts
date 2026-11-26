import { describe, expect, it } from 'vitest';
import type { Deal } from '../types';
import {
  getDealSelectionSummary,
  toggleDealSelection,
  toggleMatchingDealSelection,
} from './dealSelection';

function makeDeal(id: string): Deal {
  return {
    id,
    name: `Deal ${id}`,
    company: `Company ${id}`,
    ownerId: 'owner-maya-chen',
    value: 1000,
    stage: 'new_lead',
    createdAt: 1,
    updatedAt: 1,
    nextFollowUpAt: null,
    updatedBy: 'owner-maya-chen',
    version: 1,
  };
}

describe('deal selection by stable ID', () => {
  it('selects and deselects individual IDs independently of list order', () => {
    const first = makeDeal('OP-1');
    const second = makeDeal('OP-2');
    const selected = toggleDealSelection(new Set(), first.id);

    expect(toggleDealSelection(selected, second.id)).toEqual(
      new Set([first.id, second.id]),
    );
    expect(
      toggleDealSelection(new Set([first.id, second.id]), first.id),
    ).toEqual(new Set([second.id]));
    expect([second, first].filter((deal) => selected.has(deal.id))).toEqual([
      first,
    ]);
  });

  it('selects every matching deal and clears all when every match is selected', () => {
    const matches = [makeDeal('OP-1'), makeDeal('OP-2'), makeDeal('OP-3')];
    const selected = toggleMatchingDealSelection(new Set(), matches);

    expect(selected).toEqual(new Set(matches.map((deal) => deal.id)));
    expect(toggleMatchingDealSelection(selected, matches)).toEqual(new Set());
  });

  it('supports deselecting individual deals after select all matching', () => {
    const matches = [makeDeal('OP-1'), makeDeal('OP-2'), makeDeal('OP-3')];
    const selected = toggleMatchingDealSelection(new Set(), matches);

    expect(toggleDealSelection(selected, 'OP-2')).toEqual(
      new Set(['OP-1', 'OP-3']),
    );
  });

  it('reports checked, unchecked, and indeterminate header states', () => {
    expect(getDealSelectionSummary(new Set(), 3)).toEqual({
      selectedCount: 0,
      allMatchingSelected: false,
      partiallySelected: false,
    });
    expect(getDealSelectionSummary(new Set(['OP-1']), 3)).toEqual({
      selectedCount: 1,
      allMatchingSelected: false,
      partiallySelected: true,
    });
    expect(getDealSelectionSummary(new Set(['1', '2', '3']), 3)).toEqual({
      selectedCount: 3,
      allMatchingSelected: true,
      partiallySelected: false,
    });
    expect(getDealSelectionSummary(new Set(), 0).allMatchingSelected).toBe(
      false,
    );
  });
});
