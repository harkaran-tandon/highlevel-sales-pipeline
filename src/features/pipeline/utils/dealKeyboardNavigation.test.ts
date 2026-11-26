import { describe, expect, it } from 'vitest';
import {
  getNextDealIndex,
  updateRangeSelection,
} from './dealKeyboardNavigation';

describe('deal keyboard navigation', () => {
  it('moves between logical rows and clamps at both boundaries', () => {
    expect(getNextDealIndex(1, 4, 'ArrowDown', 3)).toBe(2);
    expect(getNextDealIndex(2, 4, 'ArrowDown', 3)).toBe(3);
    expect(getNextDealIndex(0, 4, 'ArrowUp', 3)).toBe(0);
  });

  it('navigates to first and last matching rows', () => {
    expect(getNextDealIndex(2, 4, 'Home', 3)).toBe(0);
    expect(getNextDealIndex(2, 4, 'End', 3)).toBe(3);
  });

  it('pages by at least one row and clamps page navigation', () => {
    expect(getNextDealIndex(3, 10, 'PageDown', 4.8)).toBe(7);
    expect(getNextDealIndex(3, 10, 'PageUp', 0)).toBe(2);
    expect(getNextDealIndex(8, 10, 'PageDown', 4)).toBe(9);
  });

  it('returns no destination for empty results', () => {
    expect(getNextDealIndex(0, 0, 'ArrowDown', 4)).toBeUndefined();
  });

  it('extends an ID-based selection range and contracts it to its anchor', () => {
    const ids = ['deal-a', 'deal-b', 'deal-c', 'deal-d', 'deal-e'];
    const initial = new Set<string>();
    const extended = updateRangeSelection(initial, initial, ids, 1, 1, 3);
    expect(extended).toEqual(new Set(['deal-b', 'deal-c', 'deal-d']));

    const contracted = updateRangeSelection(extended, initial, ids, 1, 3, 2);
    expect(contracted).toEqual(new Set(['deal-b', 'deal-c']));
  });

  it('does not remove selections that predate a keyboard range', () => {
    const ids = ['deal-a', 'deal-b', 'deal-c', 'deal-d'];
    const base = new Set(['deal-d']);
    const extended = updateRangeSelection(base, base, ids, 1, 1, 3);
    const contracted = updateRangeSelection(extended, base, ids, 1, 3, 2);
    expect(contracted).toEqual(new Set(['deal-b', 'deal-c', 'deal-d']));
  });

  it('resolves navigation positions back to stable deal IDs', () => {
    const ids = ['OP-20', 'OP-03', 'OP-99'];
    const destination = getNextDealIndex(1, ids.length, 'ArrowDown', 1);
    expect(destination).toBe(2);
    expect(ids[destination ?? -1]).toBe('OP-99');
  });
});
