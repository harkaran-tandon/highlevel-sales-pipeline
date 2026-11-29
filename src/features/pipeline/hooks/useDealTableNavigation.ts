import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
  type SetStateAction,
} from 'react';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import { pipelineStore } from '../state/pipelineStore';
import {
  getNextDealIndex,
  updateRangeSelection,
  type DealNavigationKey,
} from '../utils/dealKeyboardNavigation';
import { toggleDealSelection } from '../utils/dealSelection';
import { sortDeals, type DealSortOrder } from '../utils/dealSorting';
import type {
  DealView,
  StageFilter,
  FollowUpFilter,
  LastUpdatedFilter,
} from '../utils/dealFilters';
import type { Deal } from '../types';

const ROW_HEIGHT = 56;
const ROW_OVERSCAN = 8;
const DEAL_NAVIGATION_KEYS: readonly DealNavigationKey[] = [
  'ArrowDown',
  'ArrowUp',
  'Home',
  'End',
  'PageDown',
  'PageUp',
];

function isDealNavigationKey(key: string): key is DealNavigationKey {
  return DEAL_NAVIGATION_KEYS.includes(key as DealNavigationKey);
}

export interface DisplaySnapshot {
  queryKey: string;
  orderRevision: number;
  dealIds: readonly string[];
}
interface DealNavigationOptions {
  displayedDeals: Deal[];
  displayedDealIds: readonly string[];
  displayIndexById: Map<string, number>;
  displayedIdSet: Set<string>;
  queryKey: string;
  displayOrderRevision: number;
  matchingDeals: Deal[];
  sortOrder: DealSortOrder;
  referenceTimestamp: number;
  referenceDayStart: number;
  view: DealView;
  search: string;
  stageFilter: StageFilter;
  ownerFilter: string;
  followUpFilter: FollowUpFilter;
  updatedFilter: LastUpdatedFilter;
  setDisplaySnapshot: Dispatch<SetStateAction<DisplaySnapshot | undefined>>;
  searchInputRef: RefObject<HTMLInputElement | null>;
  recentStageActionsRef: RefObject<HTMLElement | null>;
  copyDealId: (dealId: string) => void;
}

export function useDealTableNavigation({
  displayedDeals,
  displayedDealIds,
  displayIndexById,
  displayedIdSet,
  queryKey,
  displayOrderRevision,
  matchingDeals,
  sortOrder,
  referenceTimestamp,
  referenceDayStart,
  view,
  search,
  stageFilter,
  ownerFilter,
  followUpFilter,
  updatedFilter,
  setDisplaySnapshot,
  searchInputRef,
  recentStageActionsRef,
  copyDealId,
}: DealNavigationOptions) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [focusedDealId, setFocusedDealId] = useState<string | null>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const rowRefCallbacks = useRef(
    new Map<string, (element: HTMLTableRowElement | null) => void>(),
  );
  const stageControlRefCallbacks = useRef(
    new Map<string, (element: HTMLButtonElement | null) => void>(),
  );
  const stageControlRefs = useRef(new Map<string, HTMLButtonElement>());
  const selectedIdsRef = useRef(selectedIds);
  const focusedDealIdRef = useRef(focusedDealId);
  const tableHasFocusRef = useRef(false);
  const selectionAnchorIdRef = useRef<string | null>(null);
  const rangeBaseSelectionRef = useRef<Set<string> | null>(null);
  const rangeEndIndexRef = useRef<number | null>(null);
  const pendingFocusRequestRef = useRef<{
    dealId: string;
    sequence: number;
  } | null>(null);
  const pendingStageFocusIdRef = useRef<string | null>(null);
  const focusRequestSequenceRef = useRef(0);
  const pendingRefreshFocusRef = useRef<{
    dealId: string;
    previousIndex: number;
  } | null>(null);
  const pendingSaveFocusFallbackRef = useRef<string | null>(null);
  const suppressScrollFocusFallbackRef = useRef(false);
  const [saveFocusFallbackDealId, setSaveFocusFallbackDealId] = useState<
    string | null
  >(null);
  const scrollFocusFrameRef = useRef<number | null>(null);
  const queryKeyRef = useRef(queryKey);
  useEffect(() => {
    if (queryKeyRef.current !== queryKey) {
      queryKeyRef.current = queryKey;
      pipelineStore.getState().clearTeammateChanges();
      focusedDealIdRef.current = null;
      tableHasFocusRef.current = false;
      pendingFocusRequestRef.current = null;
      pendingStageFocusIdRef.current = null;
      setFocusedDealId(null);
      clearKeyboardRange();
    }
  }, [queryKey]);
  const activeTabStopDealId =
    focusedDealId && displayedIdSet.has(focusedDealId)
      ? focusedDealId
      : displayedDealIds[0];
  const pendingScrollRestore = useRef<
    | {
        dealId: string | undefined;
        fallbackIndex: number;
        offsetWithinRow: number;
      }
    | undefined
  >(undefined);
  const virtualizer = useVirtualizer({
    count: displayedDeals.length,
    getScrollElement: () => tableScrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    getItemKey: (index) => displayedDeals[index].id,
    overscan: ROW_OVERSCAN,
    rangeExtractor: (range) => {
      const indexes = defaultRangeExtractor(range);
      const focusId = tableHasFocusRef.current
        ? focusedDealIdRef.current
        : pendingFocusRequestRef.current?.dealId;
      const focusIndex = focusId ? displayIndexById.get(focusId) : undefined;
      if (focusIndex === undefined || indexes.includes(focusIndex)) {
        return indexes;
      }
      return [...indexes, focusIndex].sort((left, right) => left - right);
    },
  });
  const virtualRows = virtualizer.getVirtualItems();
  function getRowRef(dealId: string) {
    const existing = rowRefCallbacks.current.get(dealId);
    if (existing) return existing;
    const callback = (element: HTMLTableRowElement | null) => {
      if (element) {
        rowRefs.current.set(dealId, element);
        virtualizer.measureElement(element);
      } else {
        rowRefs.current.delete(dealId);
        rowRefCallbacks.current.delete(dealId);
      }
    };
    rowRefCallbacks.current.set(dealId, callback);
    return callback;
  }
  function clearKeyboardRange() {
    selectionAnchorIdRef.current = null;
    rangeBaseSelectionRef.current = null;
    rangeEndIndexRef.current = null;
  }
  function replaceSelectedIds(next: Set<string>) {
    selectedIdsRef.current = next;
    setSelectedIds(next);
  }
  const focusDealAtIndex = useCallback(
    (index: number, shouldScroll = true) => {
      const dealId = displayedDealIds[index];
      if (dealId === undefined) return;
      focusedDealIdRef.current = dealId;
      tableHasFocusRef.current = true;
      setFocusedDealId(dealId);
      pendingStageFocusIdRef.current = null;
      const sequence = ++focusRequestSequenceRef.current;
      pendingFocusRequestRef.current = { dealId, sequence };
      if (shouldScroll) virtualizer.scrollToIndex(index, { align: 'auto' });
      const row = rowRefs.current.get(dealId);
      if (row?.dataset.dealId === dealId) {
        row.focus({ preventScroll: true });
        pendingFocusRequestRef.current = null;
      }
    },
    [displayedDealIds, virtualizer],
  );
  function extendSelectionToIndex(
    currentIndex: number,
    destinationIndex: number,
  ) {
    let anchorId = selectionAnchorIdRef.current;
    let anchorIndex = anchorId ? displayIndexById.get(anchorId) : undefined;
    if (anchorIndex === undefined) {
      anchorIndex = currentIndex;
      anchorId = displayedDealIds[anchorIndex] ?? null;
      selectionAnchorIdRef.current = anchorId;
      rangeBaseSelectionRef.current = new Set(selectedIdsRef.current);
      rangeEndIndexRef.current = currentIndex;
    }
    const baseSelection =
      rangeBaseSelectionRef.current ?? new Set(selectedIdsRef.current);
    const previousEndIndex = rangeEndIndexRef.current ?? anchorIndex;
    const next = updateRangeSelection(
      selectedIdsRef.current,
      baseSelection,
      displayedDealIds,
      anchorIndex,
      previousEndIndex,
      destinationIndex,
    );
    rangeBaseSelectionRef.current = baseSelection;
    rangeEndIndexRef.current = destinationIndex;
    replaceSelectedIds(next);
  }
  function focusDealStage(dealId: string) {
    const index = displayIndexById.get(dealId);
    if (index === undefined) return;
    focusedDealIdRef.current = dealId;
    tableHasFocusRef.current = true;
    setFocusedDealId(dealId);
    ++focusRequestSequenceRef.current;
    pendingFocusRequestRef.current = null;
    pendingStageFocusIdRef.current = dealId;
    virtualizer.scrollToIndex(index, { align: 'auto' });
    const control = stageControlRefs.current.get(dealId);
    if (control && !control.disabled) {
      pendingStageFocusIdRef.current = null;
      control.focus({ preventScroll: true });
    }
  }
  function getStageControlRef(dealId: string) {
    const existing = stageControlRefCallbacks.current.get(dealId);
    if (existing) return existing;
    const callback = (element: HTMLButtonElement | null) => {
      if (element) stageControlRefs.current.set(dealId, element);
      else {
        stageControlRefs.current.delete(dealId);
        stageControlRefCallbacks.current.delete(dealId);
      }
    };
    stageControlRefCallbacks.current.set(dealId, callback);
    return callback;
  }
  useLayoutEffect(() => {
    const request = pendingFocusRequestRef.current;
    if (!request) return;
    if (
      request.sequence !== focusRequestSequenceRef.current ||
      request.dealId !== focusedDealIdRef.current
    ) {
      pendingFocusRequestRef.current = null;
      return;
    }
    if (!displayIndexById.has(request.dealId)) {
      pendingFocusRequestRef.current = null;
      return;
    }
    const row = rowRefs.current.get(request.dealId);
    if (!row || row.dataset.dealId !== request.dealId) return;
    row.focus({ preventScroll: true });
    pendingFocusRequestRef.current = null;
  }, [focusedDealId, virtualRows, displayIndexById]);
  useLayoutEffect(() => {
    const dealId = pendingStageFocusIdRef.current;
    if (!dealId) return;
    const control = stageControlRefs.current.get(dealId);
    if (!control || control.disabled) return;
    pendingStageFocusIdRef.current = null;
    control.focus({ preventScroll: true });
  }, [focusedDealId, virtualRows]);
  useLayoutEffect(() => {
    const request = pendingRefreshFocusRef.current;
    if (!request) return;
    let targetId = request.dealId;
    if (!displayIndexById.has(targetId)) {
      const fallbackIndex = Math.min(
        request.previousIndex,
        displayedDealIds.length - 1,
      );
      targetId = displayedDealIds[fallbackIndex] ?? '';
    }
    pendingRefreshFocusRef.current = null;
    if (targetId === '') {
      searchInputRef.current?.focus({ preventScroll: true });
      return;
    }
    const targetIndex = displayIndexById.get(targetId);
    if (targetIndex !== undefined) focusDealAtIndex(targetIndex, false);
  }, [
    displayedDealIds,
    displayIndexById,
    virtualRows,
    focusDealAtIndex,
    searchInputRef,
  ]);
  useEffect(
    () => () => {
      if (scrollFocusFrameRef.current !== null) {
        cancelAnimationFrame(scrollFocusFrameRef.current);
      }
    },
    [],
  );
  function handleTableScroll() {
    if (!tableHasFocusRef.current || scrollFocusFrameRef.current !== null) {
      return;
    }
    scrollFocusFrameRef.current = requestAnimationFrame(() => {
      scrollFocusFrameRef.current = null;
      if (suppressScrollFocusFallbackRef.current) {
        suppressScrollFocusFallbackRef.current = false;
        return;
      }
      if (pendingFocusRequestRef.current) return;
      const region = tableScrollRef.current;
      const focusedId = focusedDealIdRef.current;
      if (!region || !focusedId || !tableHasFocusRef.current) return;
      const focusedRow = rowRefs.current.get(focusedId);
      const regionBounds = region.getBoundingClientRect();
      const stickyHeader = region.querySelector('thead');
      const contentTop =
        stickyHeader?.getBoundingClientRect().bottom ?? regionBounds.top;
      const focusedBounds = focusedRow?.getBoundingClientRect();
      if (
        focusedBounds &&
        focusedBounds.bottom > contentTop &&
        focusedBounds.top < regionBounds.bottom
      ) {
        return;
      }
      const minimumVisibleOffset =
        region.scrollTop + Math.max(0, contentTop - regionBounds.top);
      const visibleRow = virtualizer
        .getVirtualItems()
        .find(
          (row) =>
            row.end > minimumVisibleOffset &&
            row.start < region.scrollTop + region.clientHeight,
        );
      if (visibleRow) focusDealAtIndex(visibleRow.index, false);
    });
  }
  const selectedInViewCount = useMemo(
    () =>
      displayedDeals.reduce(
        (count, deal) => count + (selectedIds.has(deal.id) ? 1 : 0),
        0,
      ),
    [displayedDeals, selectedIds],
  );
  const selectionSummary = {
    selectedCount: selectedIds.size,
    allMatchingSelected:
      displayedDeals.length > 0 &&
      selectedInViewCount === displayedDeals.length,
    partiallySelected:
      selectedInViewCount > 0 && selectedInViewCount < displayedDeals.length,
  };
  const outOfViewSelectedCount = useMemo(
    () =>
      [...selectedIds].filter((dealId) => !displayedIdSet.has(dealId)).length,
    [selectedIds, displayedIdSet],
  );
  const scrollElement = tableScrollRef.current;
  const scrollTop = scrollElement?.scrollTop ?? 0;
  const viewportBottom = scrollTop + (scrollElement?.clientHeight ?? 0);
  const visibleVirtualRows = virtualRows.filter(
    (row) => row.end > scrollTop && row.start < viewportBottom,
  );
  const firstVisibleIndex = visibleVirtualRows[0]?.index;
  const lastVisibleIndex = visibleVirtualRows.at(-1)?.index;
  const visibleStart =
    firstVisibleIndex === undefined ? 0 : firstVisibleIndex + 1;
  const visibleEnd = lastVisibleIndex === undefined ? 0 : lastVisibleIndex + 1;

  useEffect(() => {
    tableScrollRef.current?.scrollTo({ top: 0 });
  }, [
    view,
    search,
    stageFilter,
    ownerFilter,
    followUpFilter,
    updatedFilter,
    sortOrder,
    referenceDayStart,
  ]);
  useEffect(() => {
    const restore = pendingScrollRestore.current;
    if (!restore) return;
    if (displayedDeals.length === 0) {
      pendingScrollRestore.current = undefined;
      return;
    }
    const index = restore.dealId
      ? displayedDeals.findIndex((deal) => deal.id === restore.dealId)
      : -1;
    const targetIndex =
      index >= 0
        ? index
        : Math.min(restore.fallbackIndex, displayedDeals.length - 1);
    const frame = requestAnimationFrame(() => {
      suppressScrollFocusFallbackRef.current = true;
      virtualizer.scrollToOffset(
        targetIndex * ROW_HEIGHT + restore.offsetWithinRow,
      );
      pendingScrollRestore.current = undefined;
    });
    return () => cancelAnimationFrame(frame);
  }, [displayedDeals, virtualizer]);

  function clearSelection() {
    replaceSelectedIds(new Set());
    clearKeyboardRange();
  }

  function toggleDeal(id: string) {
    clearKeyboardRange();
    selectionAnchorIdRef.current = id;
    replaceSelectedIds(toggleDealSelection(selectedIdsRef.current, id));
  }

  function toggleMatchingDeals() {
    const allDisplayedSelected =
      displayedDeals.length > 0 &&
      displayedDeals.every((deal) => selectedIdsRef.current.has(deal.id));
    const next = new Set(selectedIdsRef.current);
    for (const deal of displayedDeals) {
      if (allDisplayedSelected) next.delete(deal.id);
      else next.add(deal.id);
    }
    clearKeyboardRange();
    replaceSelectedIds(next);
  }

  function refreshView() {
    const scrollTop = tableScrollRef.current?.scrollTop ?? 0;
    const anchorRow = virtualizer
      .getVirtualItems()
      .find((row) => row.start <= scrollTop && row.end > scrollTop);
    const fallbackIndex = Math.min(
      Math.floor(scrollTop / ROW_HEIGHT),
      Math.max(0, displayedDeals.length - 1),
    );
    pendingScrollRestore.current = {
      dealId: displayedDeals[anchorRow?.index ?? fallbackIndex]?.id,
      fallbackIndex,
      offsetWithinRow: anchorRow ? scrollTop - anchorRow.start : 0,
    };
    const nextDisplayIds = sortDeals(matchingDeals, {
      order: sortOrder,
      referenceTimestamp,
    }).map((deal) => deal.id);
    const focusedIndex = focusedDealId
      ? displayIndexById.get(focusedDealId)
      : undefined;
    pendingStageFocusIdRef.current = null;
    clearKeyboardRange();
    if (focusedDealId && focusedIndex !== undefined) {
      pendingRefreshFocusRef.current = {
        dealId: focusedDealId,
        previousIndex: focusedIndex,
      };
      const request = ++focusRequestSequenceRef.current;
      pendingFocusRequestRef.current = {
        dealId: focusedDealId,
        sequence: request,
      };
    }
    setDisplaySnapshot({
      queryKey,
      orderRevision: displayOrderRevision,
      dealIds: nextDisplayIds,
    });
    pipelineStore.getState().clearTeammateChanges();
  }

  function handleRowKeyDown(
    event: KeyboardEvent<HTMLTableRowElement>,
    deal: Deal,
  ) {
    if (event.target !== event.currentTarget) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const activeDealId =
      focusedDealIdRef.current && displayIndexById.has(focusedDealIdRef.current)
        ? focusedDealIdRef.current
        : deal.id;
    const currentIndex = displayIndexById.get(activeDealId);
    if (currentIndex === undefined) return;
    if (isDealNavigationKey(event.key)) {
      event.preventDefault();
      const pageSize = Math.max(
        1,
        Math.floor(
          (tableScrollRef.current?.clientHeight ?? ROW_HEIGHT) / ROW_HEIGHT,
        ),
      );
      const nextIndex = getNextDealIndex(
        currentIndex,
        displayedDealIds.length,
        event.key,
        pageSize,
      );
      if (nextIndex === undefined) return;
      if (
        event.shiftKey &&
        (event.key === 'ArrowDown' || event.key === 'ArrowUp')
      ) {
        extendSelectionToIndex(currentIndex, nextIndex);
      }
      focusDealAtIndex(nextIndex);
      return;
    }
    if (event.key === ' ') {
      event.preventDefault();
      toggleDeal(activeDealId);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      focusDealStage(activeDealId);
      return;
    }
    if (event.key.toLowerCase() === 'c' && !event.shiftKey) {
      event.preventDefault();
      copyDealId(activeDealId);
    }
  }

  useLayoutEffect(() => {
    const dealId = saveFocusFallbackDealId;
    if (!dealId) return;
    if (displayIndexById.has(dealId)) {
      pendingSaveFocusFallbackRef.current = null;
      setSaveFocusFallbackDealId(null);
      return;
    }
    if (pendingSaveFocusFallbackRef.current !== dealId) return;
    pendingSaveFocusFallbackRef.current = null;
    focusedDealIdRef.current = null;
    setFocusedDealId(null);
    recentStageActionsRef.current?.focus({ preventScroll: true });
    setSaveFocusFallbackDealId(null);
  }, [
    displayedDealIds,
    displayIndexById,
    saveFocusFallbackDealId,
    recentStageActionsRef,
  ]);

  function handleTableFocusCapture(event: FocusEvent<HTMLDivElement>) {
    tableHasFocusRef.current = true;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const row = target.closest<HTMLTableRowElement>('tr[data-deal-id]');
    const dealId = row?.dataset.dealId;
    if (dealId) {
      focusedDealIdRef.current = dealId;
      setFocusedDealId(dealId);
    }
  }

  function handleTableBlurCapture(event: FocusEvent<HTMLDivElement>) {
    const nextTarget = event.relatedTarget;
    if (
      !(nextTarget instanceof Node) ||
      !event.currentTarget.contains(nextTarget)
    ) {
      tableHasFocusRef.current = false;
    }
  }

  return {
    selectedIds,
    focusedDealIdRef,
    tableHasFocusRef,
    pendingSaveFocusFallbackRef,
    setSaveFocusFallbackDealId,
    tableScrollRef,
    rowRefs,
    stageControlRefs,
    virtualizer,
    virtualRows,
    activeTabStopDealId,
    selectedInViewCount,
    selectionSummary,
    outOfViewSelectedCount,
    visibleStart,
    visibleEnd,
    clearSelection,
    toggleDeal,
    toggleMatchingDeals,
    refreshView,
    handleRowKeyDown,
    getRowRef,
    getStageControlRef,
    handleTableScroll,
    handleTableFocusCapture,
    handleTableBlurCapture,
  };
}
