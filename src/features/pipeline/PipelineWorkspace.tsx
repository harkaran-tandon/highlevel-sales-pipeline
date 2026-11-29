import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import { useStore } from 'zustand';
import {
  AlertCircle,
  ArrowDownWideNarrow,
  BriefcaseBusiness,
  Check,
  ChevronDown,
  CircleAlert,
  CircleHelp,
  CircleUserRound,
  Clock3,
  Copy,
  DollarSign,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { CURRENT_USER_ID, DEAL_STAGES } from './constants';
import AccessibleSelect from '@/components/ui/AccessibleSelect';
import { pipelineSimulator } from './api/pipelineSimulation';
import { OWNERS } from './data/owners';
import {
  filterDeals,
  type DealView,
  type FollowUpFilter,
  type LastUpdatedFilter,
  type StageFilter,
} from './utils/dealFilters';
import {
  getFollowUpLabel,
  getLocalCalendarDayDifference,
  getLocalDayStart,
  getNextLocalDayStart,
  isUpdatedToday,
} from './utils/dealDates';
import {
  formatCompactUsd,
  formatShortDate,
  formatUsd,
} from './utils/formatters';
import { sortDeals, type DealSortOrder } from './utils/dealSorting';
import { calculatePipelineMetrics } from './utils/pipelineMetrics';
import { toggleDealSelection } from './utils/dealSelection';
import {
  getNextDealIndex,
  updateRangeSelection,
  type DealNavigationKey,
} from './utils/dealKeyboardNavigation';
import type { Deal, DealStage, Owner } from './types';
import type { StageUpdateResult } from './api/apiTypes';
import {
  getCommittedDeal,
  getCommittedDeals,
  pipelineStore,
} from './state/pipelineStore';
import {
  DealSaveStatus,
  DealStageControl,
  type ClosedStageChangeRequest,
} from './components/DealStageControl';
import ClosedDealConfirmationDialog from './components/ClosedDealConfirmationDialog';
import {
  summarizeBulkTransitions,
  type BulkTransitionSummary,
} from './utils/stageTransitions';
import MutationReviewDialog from './components/MutationReviewDialog';
import RecentStageActions from './components/RecentStageActions';
import BulkConfirmationDialog from './components/BulkConfirmationDialog';
import BulkOperationPanel from './components/BulkOperationPanel';
import { LARGE_BULK_CONFIRMATION_THRESHOLD } from './state/pipelineStore';

const ROW_HEIGHT = 56;
const ROW_OVERSCAN = 8;
const DEFAULT_SORT_BY_VIEW: Record<DealView, DealSortOrder> = {
  needs_attention: 'attention_priority',
  all_deals: 'updated_desc',
  my_deals: 'updated_desc',
  updated_today: 'updated_desc',
};

const VIEWS: { id: DealView; label: string }[] = [
  { id: 'needs_attention', label: 'Needs Attention' },
  { id: 'all_deals', label: 'All Deals' },
  { id: 'my_deals', label: 'My Deals' },
  { id: 'updated_today', label: 'Updated Today' },
];

const OWNER_BY_ID = new Map(OWNERS.map((owner) => [owner.id, owner]));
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

function getOwner(ownerId: string): Owner | undefined {
  return OWNER_BY_ID.get(ownerId);
}

function FollowUpCell({
  deal,
  referenceTimestamp,
}: {
  deal: Deal;
  referenceTimestamp: number;
}) {
  const followUp = getFollowUpLabel(deal, referenceTimestamp);
  const title = followUp.exactDate
    ? `Follow-up date: ${followUp.exactDate}`
    : followUp.kind === 'closed'
      ? 'Follow-up is not applicable to a closed deal'
      : 'No follow-up date is scheduled';

  return (
    <span
      className={`date-cell date-${followUp.kind}`}
      title={title}
      aria-label={
        followUp.exactDate
          ? `${followUp.text}. ${title}`
          : `${followUp.text}. ${title}`
      }
    >
      {followUp.kind === 'overdue' && (
        <CircleAlert size={13} aria-hidden="true" />
      )}
      {followUp.kind === 'due-today' && <Clock3 size={13} aria-hidden="true" />}
      {followUp.text}
    </span>
  );
}

function EmptyState() {
  return (
    <div className="empty-state" role="status">
      <span className="empty-state-icon">
        <Search size={20} aria-hidden="true" />
      </span>
      <h3>No deals match these filters</h3>
      <p>
        No deals match this view and its current filters. Adjust your search or
        filters, or choose another view.
      </p>
    </div>
  );
}

function MetricCard({
  icon,
  label,
  value,
  detail,
  accent,
  valueTitle,
  active = false,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail: string;
  accent: 'blue' | 'amber' | 'red' | 'green' | 'slate';
  valueTitle?: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      aria-pressed={active}
      className={`metric-card${active ? ' is-active' : ''}`}
      type="button"
      onClick={onClick}
    >
      <span className={`metric-icon metric-icon-${accent}`}>{icon}</span>
      <span className="metric-content">
        <span className="metric-label">{label}</span>
        <span className="metric-value" title={valueTitle}>
          {value}
        </span>
        <span className="metric-detail">{detail}</span>
      </span>
      <ChevronDown className="metric-arrow" size={15} aria-hidden="true" />
    </button>
  );
}

function PipelineOverview({
  metrics,
  stageFilter,
  onOpenDeals,
  onStageClick,
}: {
  metrics: ReturnType<typeof calculatePipelineMetrics>;
  stageFilter: StageFilter;
  onOpenDeals: () => void;
  onStageClick: (stage: DealStage) => void;
}) {
  return (
    <div className="pipeline-overview">
      <div className="section-heading-row">
        <div>
          <h2>Pipeline distribution</h2>
          <p>Deals across your sales stages</p>
        </div>
        <button className="overview-link" type="button" onClick={onOpenDeals}>
          View all deals
        </button>
      </div>
      <div
        className="stage-distribution"
        role="group"
        aria-label="Filter by pipeline stage"
      >
        {DEAL_STAGES.map((stage) => (
          <button
            aria-label={`${stage.label}: ${metrics.stageCounts[stage.id].toLocaleString()} deals. Filter by this stage`}
            aria-pressed={
              stageFilter === stage.id ||
              (stageFilter === 'open' && stage.isOpen)
            }
            className={`stage-segment${stageFilter === stage.id || (stageFilter === 'open' && stage.isOpen) ? ' is-active' : ''}`}
            key={stage.id}
            style={{
              flexGrow: Math.max(metrics.stageCounts[stage.id], 0.35),
              flexBasis: 0,
              backgroundColor: stage.barColor,
            }}
            title={`${stage.label}: ${metrics.stageCounts[stage.id].toLocaleString()} deals`}
            type="button"
            onClick={() => onStageClick(stage.id)}
          />
        ))}
      </div>
      <div className="stage-legend">
        {DEAL_STAGES.map((stage) => (
          <button
            aria-pressed={
              stageFilter === stage.id ||
              (stageFilter === 'open' && stage.isOpen)
            }
            className={`stage-legend-item${stageFilter === stage.id || (stageFilter === 'open' && stage.isOpen) ? ' is-active' : ''}`}
            key={stage.id}
            type="button"
            onClick={() => onStageClick(stage.id)}
          >
            <span
              className="legend-swatch"
              style={{ backgroundColor: stage.barColor }}
            />
            <span className="legend-name">{stage.label}</span>
            <span className="legend-count">
              {metrics.stageCounts[stage.id].toLocaleString()}
            </span>
          </button>
        ))}
        <span className="legend-total">
          {metrics.totalDeals.toLocaleString()} deals
        </span>
      </div>
    </div>
  );
}

function BulkActionBar({
  count,
  targetStage,
  operationActive,
  onTargetChange,
  onMove,
  onClear,
}: {
  count: number;
  targetStage: DealStage | '';
  operationActive: boolean;
  onTargetChange: (stage: DealStage | '') => void;
  onMove: () => void;
  onClear: () => void;
}) {
  if (count === 0) return null;

  return (
    <div
      className={`bulk-action-bar${operationActive ? ' is-suppressed' : ''}`}
      role="region"
      aria-label="Selected deal actions"
    >
      <div className="bulk-selection-summary">
        <span className="bulk-selection-check">
          <Check size={14} aria-hidden="true" />
        </span>
        <strong>{count.toLocaleString()} selected</strong>
        <button className="text-button" type="button" onClick={onClear}>
          Clear selection
        </button>
      </div>
      <div className="bulk-controls">
        <label className="sr-only" htmlFor="bulk-stage">
          Destination stage
        </label>
        <AccessibleSelect
          ariaLabel="Destination stage"
          className="bulk-destination-select"
          options={[
            { value: '', label: 'Move to stage', disabled: true },
            ...DEAL_STAGES.map((stage) => ({
              value: stage.id,
              label: stage.label,
              color: stage.barColor,
            })),
          ]}
          placeholder="Move to stage"
          value={targetStage}
          onChange={(value) => onTargetChange(value as DealStage | '')}
        />
        <button
          className="button button-primary bulk-move-button"
          type="button"
          disabled={!targetStage || operationActive}
          title={
            operationActive
              ? 'Finish or dismiss the current bulk operation before starting another.'
              : !targetStage
                ? 'Choose a destination stage.'
                : undefined
          }
          onClick={onMove}
        >
          Move {count.toLocaleString()} {count === 1 ? 'deal' : 'deals'}
        </button>
        {operationActive && (
          <span className="preview-label">Operation in progress</span>
        )}
      </div>
    </div>
  );
}

export interface PipelineWorkspaceHandle {
  scrollToIndex: (index: number) => void;
  scrollToDealId: (dealId: string) => void;
  focusSearch: () => void;
}

const PipelineWorkspace = forwardRef<PipelineWorkspaceHandle>(
  function PipelineWorkspace(_props, ref) {
    const [referenceTimestamp, setReferenceTimestamp] = useState(() =>
      Date.now(),
    );
    const referenceDayStart = getLocalDayStart(referenceTimestamp);
    const [view, setView] = useState<DealView>('needs_attention');
    const [search, setSearch] = useState('');
    const [stageFilter, setStageFilter] = useState<StageFilter>('all');
    const [ownerFilter, setOwnerFilter] = useState('all');
    const [followUpFilter, setFollowUpFilter] = useState<FollowUpFilter>('all');
    const [updatedFilter, setUpdatedFilter] =
      useState<LastUpdatedFilter>('all');
    const [sortOrder, setSortOrder] =
      useState<DealSortOrder>('attention_priority');
    const [sortByView, setSortByView] = useState<
      Partial<Record<DealView, DealSortOrder>>
    >({});
    const [selectedIds, setSelectedIds] = useState<Set<string>>(
      () => new Set(),
    );
    const [focusedDealId, setFocusedDealId] = useState<string | null>(null);
    const [displaySnapshot, setDisplaySnapshot] = useState<{
      queryKey: string;
      orderRevision: number;
      dealIds: readonly string[];
    }>();
    const [reviewedDealId, setReviewedDealId] = useState<string>();
    const [bulkTargetStage, setBulkTargetStage] = useState<DealStage | ''>('');
    const [bulkConfirmation, setBulkConfirmation] = useState<{
      dealIds: readonly string[];
      targetStage: DealStage;
      summary: BulkTransitionSummary;
      inViewCount: number;
      outsideViewCount: number;
    }>();
    const [closedStageRequest, setClosedStageRequest] =
      useState<ClosedStageChangeRequest>();
    const [copiedDealId, setCopiedDealId] = useState<string | null>(null);
    const [copyAnnouncement, setCopyAnnouncement] = useState('');
    const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
      undefined,
    );
    const tableScrollRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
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
    const [recoverableDealIds, setRecoverableDealIds] = useState<string[]>([]);
    const recentStageActionsRef = useRef<HTMLElement>(null);
    const scrollFocusFrameRef = useRef<number | null>(null);
    useEffect(() => {
      const currentTime = Date.now();
      const nextMidnight = getNextLocalDayStart(currentTime);
      const midnightTimer = setTimeout(
        () => setReferenceTimestamp(Date.now()),
        Math.max(0, nextMidnight - currentTime),
      );
      const refreshAfterVisibilityChange = () => {
        if (document.visibilityState !== 'visible') return;
        const now = Date.now();
        if (getLocalDayStart(now) !== referenceDayStart) {
          setReferenceTimestamp(now);
        }
      };
      document.addEventListener(
        'visibilitychange',
        refreshAfterVisibilityChange,
      );
      return () => {
        clearTimeout(midnightTimer);
        document.removeEventListener(
          'visibilitychange',
          refreshAfterVisibilityChange,
        );
      };
    }, [referenceDayStart]);
    const committedBuckets = useStore(
      pipelineStore,
      (state) => state.committedBuckets,
    );
    const committedDealIds = useStore(pipelineStore, (state) => state.dealIds);
    const displayOrderRevision = useStore(
      pipelineStore,
      (state) => state.displayOrderRevision,
    );
    const teammateChanges = useStore(
      pipelineStore,
      (state) => state.teammateChanges,
    );
    const bulkOperation = useStore(
      pipelineStore,
      (state) => state.bulkOperation,
    );
    const connectionStatus = useStore(
      pipelineStore,
      (state) => state.connectionStatus,
    );
    const simulatorSnapshot = useSyncExternalStore(
      pipelineSimulator.subscribe,
      pipelineSimulator.getSnapshot,
      pipelineSimulator.getSnapshot,
    );
    const committedDeals = useMemo(
      () => getCommittedDeals({ committedBuckets, dealIds: committedDealIds }),
      [committedBuckets, committedDealIds],
    );

    const metrics = useMemo(
      () => calculatePipelineMetrics(committedDeals, referenceTimestamp),
      [committedDeals, referenceTimestamp],
    );

    const filterOptions = useMemo(
      () => ({
        view,
        currentUserId: CURRENT_USER_ID,
        referenceTimestamp,
        search,
        stage: stageFilter,
        ownerId: ownerFilter,
        followUp: followUpFilter,
        lastUpdated: updatedFilter,
      }),
      [
        view,
        search,
        stageFilter,
        ownerFilter,
        followUpFilter,
        updatedFilter,
        referenceTimestamp,
      ],
    );
    const filterOptionsRef = useRef(filterOptions);
    filterOptionsRef.current = filterOptions;
    const queryKey = JSON.stringify([
      view,
      search,
      stageFilter,
      ownerFilter,
      followUpFilter,
      updatedFilter,
      sortOrder,
      referenceDayStart,
    ]);
    const queryKeyRef = useRef(queryKey);
    const orderRevisionRef = useRef(displayOrderRevision);
    const matchingDeals = useMemo(
      () => filterDeals(committedDeals, filterOptions),
      [committedDeals, filterOptions],
    );
    const latestMatchingCount = matchingDeals.length;
    const displayedDealIds = useMemo(() => {
      if (
        displaySnapshot?.queryKey === queryKey &&
        displaySnapshot.orderRevision === displayOrderRevision
      ) {
        return displaySnapshot.dealIds;
      }
      return sortDeals(matchingDeals, {
        order: sortOrder,
        referenceTimestamp,
      }).map((deal) => deal.id);
    }, [
      displaySnapshot,
      queryKey,
      displayOrderRevision,
      matchingDeals,
      sortOrder,
      referenceTimestamp,
    ]);
    useEffect(() => {
      if (
        displaySnapshot?.queryKey === queryKey &&
        displaySnapshot.orderRevision === displayOrderRevision
      ) {
        return;
      }
      setDisplaySnapshot({
        queryKey,
        orderRevision: displayOrderRevision,
        dealIds: displayedDealIds,
      });
    }, [displaySnapshot, queryKey, displayOrderRevision, displayedDealIds]);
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
    useEffect(() => {
      if (orderRevisionRef.current !== displayOrderRevision) {
        orderRevisionRef.current = displayOrderRevision;
        pipelineStore.getState().clearTeammateChanges();
      }
    }, [displayOrderRevision]);
    const displayedDeals = useMemo(
      () =>
        displayedDealIds.flatMap((dealId) => {
          const deal = getCommittedDeal({ committedBuckets }, dealId);
          return deal ? [deal] : [];
        }),
      [displayedDealIds, committedBuckets],
    );
    const displayIndexById = useMemo(
      () =>
        new Map<string, number>(
          displayedDealIds.map((dealId, index) => [dealId, index]),
        ),
      [displayedDealIds],
    );
    const displayedIdSet = useMemo(
      () => new Set(displayedDealIds),
      [displayedDealIds],
    );
    const activeTabStopDealId =
      focusedDealId && displayedIdSet.has(focusedDealId)
        ? focusedDealId
        : displayedDealIds[0];
    const registerRecoverableDeal = useCallback((dealId: string) => {
      setRecoverableDealIds((current) =>
        current.includes(dealId) ? current : [...current, dealId],
      );
    }, []);
    const forgetRecoverableDeals = useCallback((dealIds: readonly string[]) => {
      const forgotten = new Set(dealIds);
      setRecoverableDealIds((current) =>
        current.filter((dealId) => !forgotten.has(dealId)),
      );
    }, []);
    const pendingViewChangeCount = useMemo(() => {
      let count = 0;
      for (const change of teammateChanges.values()) {
        const previouslyMatched =
          filterDeals([change.previous], filterOptions).length > 0;
        const currentlyMatched =
          filterDeals([change.latest], filterOptions).length > 0;
        if (previouslyMatched !== currentlyMatched) {
          count += 1;
          continue;
        }
        if (!currentlyMatched) continue;
        const sortKeyChanged =
          sortOrder === 'attention_priority'
            ? change.previous.nextFollowUpAt !== change.latest.nextFollowUpAt ||
              change.previous.value !== change.latest.value
            : sortOrder === 'updated_desc' || sortOrder === 'updated_asc'
              ? change.previous.updatedAt !== change.latest.updatedAt
              : sortOrder === 'value_desc' || sortOrder === 'value_asc'
                ? change.previous.value !== change.latest.value
                : change.previous.company !== change.latest.company;
        if (sortKeyChanged) count += 1;
      }
      return count;
    }, [teammateChanges, filterOptions, sortOrder]);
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
    }, [displayedDealIds, displayIndexById, virtualRows, focusDealAtIndex]);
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
    const visibleEnd =
      lastVisibleIndex === undefined ? 0 : lastVisibleIndex + 1;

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

    useImperativeHandle(
      ref,
      () => ({
        scrollToIndex: (index) => {
          if (index >= 0 && index < displayedDeals.length) {
            virtualizer.scrollToIndex(index, { align: 'auto' });
          }
        },
        scrollToDealId: (dealId) => {
          const index = displayedDeals.findIndex((deal) => deal.id === dealId);
          if (index >= 0) virtualizer.scrollToIndex(index, { align: 'auto' });
        },
        focusSearch: () => searchInputRef.current?.focus(),
      }),
      [displayedDeals, virtualizer],
    );

    const hasFilters =
      search !== '' ||
      stageFilter !== 'all' ||
      ownerFilter !== 'all' ||
      followUpFilter !== 'all' ||
      updatedFilter !== 'all';
    function selectView(nextView: DealView) {
      if (nextView !== view) {
        clearSelection();
      }
      setView(nextView);
      if (nextView === 'needs_attention') setOwnerFilter('all');
      setSortOrder(sortByView[nextView] ?? DEFAULT_SORT_BY_VIEW[nextView]);
    }

    function changeSort(nextSort: DealSortOrder) {
      setSortOrder(nextSort);
      setSortByView((current) => ({ ...current, [view]: nextSort }));
    }

    function clearSelection() {
      replaceSelectedIds(new Set());
      clearKeyboardRange();
    }

    function clearFilters() {
      clearSelection();
      setSearch('');
      setStageFilter('all');
      setOwnerFilter('all');
      setFollowUpFilter('all');
      setUpdatedFilter('all');
    }

    function showOpenDeals() {
      clearSelection();
      selectView('all_deals');
      setStageFilter('open');
      setOwnerFilter('all');
      setFollowUpFilter('all');
      setUpdatedFilter('all');
      setSearch('');
    }

    function showAttentionDeals(overdueOnly = false) {
      clearSelection();
      selectView('needs_attention');
      setSearch('');
      setStageFilter('all');
      setOwnerFilter('all');
      setFollowUpFilter(overdueOnly ? 'overdue' : 'all');
      setUpdatedFilter('all');
    }

    function chooseStage(stage: DealStage) {
      clearSelection();
      selectView('all_deals');
      setSearch('');
      setOwnerFilter('all');
      setFollowUpFilter('all');
      setUpdatedFilter('all');
      setStageFilter((current) => (current === stage ? 'all' : stage));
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

    function handleOwnerChange(ownerId: string) {
      clearSelection();
      if (view === 'needs_attention' && ownerId !== 'all') {
        selectView('all_deals');
      }
      setOwnerFilter(ownerId);
    }

    function handleRowKeyDown(
      event: KeyboardEvent<HTMLTableRowElement>,
      deal: Deal,
    ) {
      if (event.target !== event.currentTarget) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const activeDealId =
        focusedDealIdRef.current &&
        displayIndexById.has(focusedDealIdRef.current)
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

    function handleStageSaveResult(
      dealId: string,
      result: StageUpdateResult | null,
    ) {
      if (result?.type !== 'success') {
        registerRecoverableDeal(dealId);
        return;
      }
      forgetRecoverableDeals([dealId]);
      const latestDeal = getCommittedDeal(pipelineStore.getState(), dealId);
      if (
        focusedDealIdRef.current !== dealId ||
        !tableHasFocusRef.current ||
        !latestDeal ||
        filterDeals([latestDeal], filterOptionsRef.current).length > 0
      ) {
        return;
      }
      pendingSaveFocusFallbackRef.current = dealId;
      setSaveFocusFallbackDealId(dealId);
    }

    function closeMutationReview() {
      const dealId = reviewedDealId;
      setReviewedDealId(undefined);
      requestAnimationFrame(() => {
        const row = dealId ? rowRefs.current.get(dealId) : undefined;
        if (row?.isConnected) {
          row.focus({ preventScroll: true });
          return;
        }
        if (recentStageActionsRef.current?.isConnected) {
          recentStageActionsRef.current.focus({ preventScroll: true });
          return;
        }
        searchInputRef.current?.focus({ preventScroll: true });
      });
    }

    function handleRecentUndoSettled(dealId: string, succeeded: boolean) {
      requestAnimationFrame(() => {
        const recoveryButton = succeeded
          ? undefined
          : [
              ...(recentStageActionsRef.current?.querySelectorAll<HTMLButtonElement>(
                '[data-recovery-deal-id]',
              ) ?? []),
            ].find((button) => button.dataset.recoveryDealId === dealId);
        if (recoveryButton?.isConnected) {
          recoveryButton.focus({ preventScroll: true });
          return;
        }
        const row = rowRefs.current.get(dealId);
        if (row?.isConnected) {
          row.focus({ preventScroll: true });
          return;
        }
        if (recentStageActionsRef.current?.isConnected) {
          recentStageActionsRef.current.focus({ preventScroll: true });
          return;
        }
        searchInputRef.current?.focus({ preventScroll: true });
      });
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
    }, [displayedDealIds, displayIndexById, saveFocusFallbackDealId]);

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

    function summarizeSelection(
      dealIds: readonly string[],
      targetStage: DealStage,
    ) {
      const state = pipelineStore.getState();
      return summarizeBulkTransitions(
        dealIds.map((dealId) => {
          const deal = getCommittedDeal(state, dealId);
          return deal
            ? { stage: deal.stage, blocked: state.mutationStates.has(dealId) }
            : undefined;
        }),
        targetStage,
      );
    }

    function requestBulkMove() {
      if (!bulkTargetStage || selectedIds.size === 0 || bulkOperation) return;
      const request = {
        dealIds: Object.freeze([...selectedIds]),
        targetStage: bulkTargetStage,
        summary: summarizeSelection([...selectedIds], bulkTargetStage),
        inViewCount: selectedInViewCount,
        outsideViewCount: outOfViewSelectedCount,
      };
      if (
        request.summary.closedChangeCount > 0 ||
        (bulkTargetStage === 'lost' && request.summary.changeCount > 0) ||
        request.dealIds.length >= LARGE_BULK_CONFIRMATION_THRESHOLD
      ) {
        setBulkConfirmation(request);
        return;
      }
      void pipelineStore
        .getState()
        .startBulk(request.dealIds, request.targetStage);
      clearSelection();
    }

    function confirmBulkMove() {
      if (!bulkConfirmation) return;
      const latest = summarizeSelection(
        bulkConfirmation.dealIds,
        bulkConfirmation.targetStage,
      );
      // Teammates may have closed more deals while the dialog was open.
      if (
        latest.closedChangeCount > bulkConfirmation.summary.closedChangeCount
      ) {
        setBulkConfirmation({ ...bulkConfirmation, summary: latest });
        return;
      }
      void pipelineStore
        .getState()
        .startBulk(bulkConfirmation.dealIds, bulkConfirmation.targetStage);
      setBulkConfirmation(undefined);
      clearSelection();
    }

    function cancelClosedStageChange() {
      const dealId = closedStageRequest?.dealId;
      setClosedStageRequest(undefined);
      requestAnimationFrame(() => {
        if (dealId) {
          const control = stageControlRefs.current.get(dealId);
          const row = rowRefs.current.get(dealId);
          (control?.isConnected ? control : row)?.focus({
            preventScroll: true,
          });
        }
      });
    }

    function confirmClosedStageChange() {
      const request = closedStageRequest;
      if (!request) return;
      setClosedStageRequest(undefined);
      void pipelineStore
        .getState()
        .saveStage(request.dealId, request.toStage, request.expectedVersion)
        .then((result) => handleStageSaveResult(request.dealId, result));
      requestAnimationFrame(() =>
        rowRefs.current.get(request.dealId)?.focus({ preventScroll: true }),
      );
    }

    function copyDealId(dealId: string) {
      const announce = (copied: boolean) => {
        setCopiedDealId(copied ? dealId : null);
        setCopyAnnouncement(
          copied
            ? `Copied deal ID ${dealId}`
            : `Could not copy deal ID ${dealId}`,
        );
        clearTimeout(copyResetTimerRef.current);
        copyResetTimerRef.current = setTimeout(() => {
          setCopiedDealId(null);
          setCopyAnnouncement('');
        }, 2000);
      };
      if (!navigator.clipboard) {
        announce(false);
        return;
      }
      navigator.clipboard.writeText(dealId).then(
        () => announce(true),
        () => announce(false),
      );
    }

    useEffect(() => () => clearTimeout(copyResetTimerRef.current), []);

    return (
      <>
        <section className="metrics-grid" aria-label="Pipeline metrics">
          <MetricCard
            active={view === 'all_deals' && stageFilter === 'open'}
            accent="blue"
            detail="Excludes Won and Lost"
            icon={<BriefcaseBusiness size={17} aria-hidden="true" />}
            label="Open deals"
            onClick={showOpenDeals}
            value={metrics.totalOpenDeals.toLocaleString()}
          />
          <MetricCard
            active={view === 'all_deals' && stageFilter === 'open'}
            accent="slate"
            detail="Potential revenue · USD"
            icon={<DollarSign size={17} aria-hidden="true" />}
            label="Open pipeline value"
            onClick={showOpenDeals}
            value={formatCompactUsd(metrics.totalOpenPipelineValue)}
            valueTitle={formatUsd(metrics.totalOpenPipelineValue)}
          />
          <MetricCard
            active={view === 'needs_attention' && followUpFilter !== 'overdue'}
            accent="amber"
            detail="Due or overdue · you"
            icon={<AlertCircle size={17} aria-hidden="true" />}
            label="My deals needing attention"
            onClick={() => showAttentionDeals()}
            value={metrics.currentUserNeedsAttentionCount.toLocaleString()}
          />
          <MetricCard
            active={view === 'needs_attention' && followUpFilter === 'overdue'}
            accent="red"
            detail="Follow-up past due · you"
            icon={<CircleAlert size={17} aria-hidden="true" />}
            label="My overdue deals"
            onClick={() => showAttentionDeals(true)}
            value={metrics.currentUserOverdueCount.toLocaleString()}
          />
        </section>

        <PipelineOverview
          metrics={metrics}
          stageFilter={stageFilter}
          onOpenDeals={showOpenDeals}
          onStageClick={chooseStage}
        />

        <section className="workspace-panel" aria-label="Deal workspace">
          <div className="workspace-topline">
            <div className="view-tabs" role="group" aria-label="Deal views">
              {VIEWS.map((item) => (
                <button
                  key={item.id}
                  className={`view-tab${view === item.id ? ' is-active' : ''}`}
                  type="button"
                  aria-pressed={view === item.id}
                  onClick={() => selectView(item.id)}
                >
                  {item.id === 'needs_attention' && (
                    <AlertCircle size={15} aria-hidden="true" />
                  )}
                  {item.id === 'all_deals' && (
                    <SlidersHorizontal size={15} aria-hidden="true" />
                  )}
                  {item.id === 'my_deals' && (
                    <CircleUserRound size={15} aria-hidden="true" />
                  )}
                  {item.id === 'updated_today' && (
                    <Clock3 size={15} aria-hidden="true" />
                  )}
                  {item.label}
                  {item.id === 'needs_attention' && (
                    <span className="tab-count">
                      {metrics.currentUserNeedsAttentionCount.toLocaleString()}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div className="workspace-status-note">
              <span className="sample-indicator" />
              Illustrative data ·{' '}
              {connectionStatus === 'offline'
                ? 'offline · showing last known data'
                : connectionStatus === 'resynchronizing'
                  ? 'resynchronizing simulated data'
                  : connectionStatus === 'error'
                    ? 'synchronization needs attention'
                    : `in-app updates${simulatorSnapshot.automaticTeammateActivityEnabled ? '' : ' · teammate activity paused'}`}
            </div>
          </div>

          <RecentStageActions
            containerRef={recentStageActionsRef}
            onForgetRecoveries={forgetRecoverableDeals}
            onRecoveryAvailable={registerRecoverableDeal}
            onReview={setReviewedDealId}
            onUndoSettled={handleRecentUndoSettled}
            recoveryDealIds={recoverableDealIds}
          />
          <BulkOperationPanel />
          {pendingViewChangeCount > 0 && (
            <div className="pending-view-banner" role="region">
              <p>
                {pendingViewChangeCount.toLocaleString()}{' '}
                {pendingViewChangeCount === 1
                  ? 'teammate update received. Refresh to see the latest matching deals.'
                  : 'teammate updates received. Refresh to see the latest matching deals.'}
              </p>
              <button
                className="button button-secondary"
                type="button"
                onClick={refreshView}
              >
                <RotateCcw size={14} aria-hidden="true" />
                Refresh View
              </button>
            </div>
          )}

          <div className="filter-toolbar">
            <label className={`search-field${search ? ' is-filtered' : ''}`}>
              <Search size={16} aria-hidden="true" />
              <span className="sr-only">Search deals</span>
              <input
                type="search"
                ref={searchInputRef}
                placeholder="Search name, company or deal ID..."
                value={search}
                onChange={(event) => {
                  clearSelection();
                  setSearch(event.target.value);
                }}
              />
            </label>
            <AccessibleSelect
              ariaLabel="Filter by stage"
              className={`filter-select${stageFilter !== 'all' ? ' is-filtered' : ''}`}
              options={[
                { value: 'all', label: 'All stages' },
                { value: 'open', label: 'Open deals' },
                ...DEAL_STAGES.map((stage) => ({
                  value: stage.id,
                  label: stage.label,
                  color: stage.barColor,
                })),
              ]}
              value={stageFilter}
              onChange={(value) => {
                clearSelection();
                setStageFilter(value as StageFilter);
              }}
            />
            <AccessibleSelect
              ariaLabel="Filter by owner"
              className={`filter-select${ownerFilter !== 'all' ? ' is-filtered' : ''}`}
              disabled={view === 'needs_attention'}
              options={[
                {
                  value: 'all',
                  label:
                    view === 'needs_attention' ? 'My deals only' : 'All owners',
                },
                ...OWNERS.map((owner) => ({
                  value: owner.id,
                  label: owner.name,
                })),
              ]}
              value={ownerFilter}
              onChange={(value) => handleOwnerChange(value)}
            />
            <AccessibleSelect
              ariaLabel="Filter by follow-up"
              className={`filter-select${followUpFilter !== 'all' ? ' is-filtered' : ''}`}
              options={[
                { value: 'all', label: 'Any follow-up' },
                { value: 'overdue', label: 'Overdue' },
                { value: 'due_today', label: 'Due today' },
                { value: 'upcoming', label: 'Upcoming' },
                { value: 'none', label: 'No follow-up' },
              ]}
              value={followUpFilter}
              onChange={(value) => {
                clearSelection();
                setFollowUpFilter(value as FollowUpFilter);
              }}
            />
            <AccessibleSelect
              ariaLabel="Filter by last updated"
              className={`filter-select${updatedFilter !== 'all' ? ' is-filtered' : ''}`}
              options={[
                { value: 'all', label: 'Last updated' },
                { value: 'today', label: 'Updated today' },
                { value: 'week', label: 'Last 7 days' },
                { value: 'stagnant', label: 'Stagnant · 30+ days' },
              ]}
              value={updatedFilter}
              onChange={(value) => {
                clearSelection();
                setUpdatedFilter(value as LastUpdatedFilter);
              }}
            />
            <AccessibleSelect
              ariaLabel="Sort deals"
              className="filter-select sort-select"
              iconBefore={<ArrowDownWideNarrow size={15} aria-hidden="true" />}
              options={[
                { value: 'attention_priority', label: 'Attention priority' },
                { value: 'updated_desc', label: 'Recently updated' },
                { value: 'updated_asc', label: 'Least recently updated' },
                { value: 'value_desc', label: 'Value: high to low' },
                { value: 'value_asc', label: 'Value: low to high' },
                { value: 'name_asc', label: 'Company: A to Z' },
              ]}
              value={sortOrder}
              onChange={(value) => changeSort(value as DealSortOrder)}
            />
            {hasFilters && (
              <button
                className="clear-filters-button"
                type="button"
                onClick={clearFilters}
              >
                <X size={14} aria-hidden="true" />
                Clear filters
              </button>
            )}
          </div>

          <div className="table-meta-row">
            <p>
              <strong>{displayedDeals.length.toLocaleString()}</strong>{' '}
              {displayedDeals.length === 1 ? 'deal' : 'deals'} in current view
              <span className="meta-divider">·</span>
              {view === 'needs_attention'
                ? `My open deals due or overdue · ${OWNERS[0].name}`
                : VIEWS.find((item) => item.id === view)?.label}
              {pendingViewChangeCount > 0 &&
                ` · Latest matches ${latestMatchingCount.toLocaleString()}`}
            </p>
            <span
              className="table-help"
              title="These records are locally generated"
            >
              <CircleHelp size={15} aria-hidden="true" />
              Generated dataset
            </span>
          </div>

          <BulkActionBar
            count={selectedIds.size}
            targetStage={bulkTargetStage}
            operationActive={bulkOperation !== null}
            onTargetChange={setBulkTargetStage}
            onMove={requestBulkMove}
            onClear={clearSelection}
          />

          <div
            className="table-scroll-region"
            ref={tableScrollRef}
            onFocusCapture={handleTableFocusCapture}
            onBlurCapture={handleTableBlurCapture}
            onScroll={handleTableScroll}
          >
            {displayedDeals.length === 0 ? (
              <EmptyState />
            ) : (
              <table
                aria-colcount={8}
                aria-rowcount={displayedDeals.length + 1}
                aria-label="Deals in the current view"
                className="deal-table"
                role="table"
              >
                <thead role="rowgroup">
                  <tr aria-rowindex={1} role="row">
                    <th
                      className="checkbox-column"
                      role="columnheader"
                      scope="col"
                    >
                      <input
                        ref={(element) => {
                          if (element) {
                            element.indeterminate =
                              selectionSummary.partiallySelected;
                          }
                        }}
                        type="checkbox"
                        aria-checked={
                          selectionSummary.partiallySelected
                            ? 'mixed'
                            : selectionSummary.allMatchingSelected
                        }
                        aria-label={
                          pendingViewChangeCount > 0
                            ? `Select all ${displayedDeals.length.toLocaleString()} deals in the displayed result snapshot`
                            : `Select all ${displayedDeals.length.toLocaleString()} matching deals`
                        }
                        checked={selectionSummary.allMatchingSelected}
                        onChange={toggleMatchingDeals}
                      />
                    </th>
                    <th className="deal-column" role="columnheader" scope="col">
                      Deal / Company
                    </th>
                    <th role="columnheader" scope="col">
                      Stage
                    </th>
                    <th
                      className="numeric-column"
                      role="columnheader"
                      scope="col"
                    >
                      Deal value
                    </th>
                    <th role="columnheader" scope="col">
                      Owner
                    </th>
                    <th role="columnheader" scope="col">
                      Next follow-up
                    </th>
                    <th role="columnheader" scope="col">
                      Last updated
                    </th>
                    <th role="columnheader" scope="col">
                      Save status
                    </th>
                  </tr>
                </thead>
                <tbody
                  role="rowgroup"
                  style={{ height: `${virtualizer.getTotalSize()}px` }}
                >
                  {virtualRows.map((virtualRow) => {
                    const deal = displayedDeals[virtualRow.index];
                    const owner = getOwner(deal.ownerId);
                    return (
                      <tr
                        aria-rowindex={virtualRow.index + 2}
                        aria-selected={selectedIds.has(deal.id)}
                        className={
                          selectedIds.has(deal.id) ? 'is-selected' : ''
                        }
                        key={deal.id}
                        ref={getRowRef(deal.id)}
                        role="row"
                        tabIndex={activeTabStopDealId === deal.id ? 0 : -1}
                        data-index={virtualRow.index}
                        data-deal-id={deal.id}
                        onKeyDown={(event) => handleRowKeyDown(event, deal)}
                        style={{
                          height: `${virtualRow.size}px`,
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                      >
                        <td className="checkbox-column" role="cell">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(deal.id)}
                            tabIndex={-1}
                            onChange={() => toggleDeal(deal.id)}
                            aria-label={`Select ${deal.name} at ${deal.company}`}
                          />
                        </td>
                        <td className="deal-cell" role="cell">
                          <div className="deal-title">{deal.name}</div>
                          <div className="deal-company">
                            <span className="deal-company-name">
                              {deal.company}
                            </span>
                            <span className="deal-id-group">
                              <code className="deal-id">{deal.id}</code>
                              <button
                                aria-label={`Copy deal ID ${deal.id}`}
                                className="deal-id-copy"
                                tabIndex={-1}
                                title="Copy deal ID"
                                type="button"
                                onClick={() => copyDealId(deal.id)}
                              >
                                {copiedDealId === deal.id ? (
                                  <Check size={11} aria-hidden="true" />
                                ) : (
                                  <Copy size={11} aria-hidden="true" />
                                )}
                              </button>
                            </span>
                          </div>
                        </td>
                        <td role="cell">
                          <DealStageControl
                            deal={deal}
                            onRequestClosedStageChange={setClosedStageRequest}
                            stageSelectRef={getStageControlRef(deal.id)}
                            onFocusReturn={() =>
                              rowRefs.current
                                .get(deal.id)
                                ?.focus({ preventScroll: true })
                            }
                            onSaveResult={handleStageSaveResult}
                          />
                        </td>
                        <td className="numeric-column value-cell" role="cell">
                          {formatUsd(deal.value)}
                        </td>
                        <td role="cell">
                          <span className="owner-cell">
                            <span
                              className="owner-avatar"
                              style={{ backgroundColor: owner?.color }}
                              aria-hidden="true"
                            >
                              {owner?.initials ?? deal.ownerId}
                            </span>
                            {owner?.name ?? deal.ownerId}
                          </span>
                        </td>
                        <td role="cell">
                          <FollowUpCell
                            deal={deal}
                            referenceTimestamp={referenceTimestamp}
                          />
                        </td>
                        <td role="cell">
                          <span
                            className="date-cell"
                            title={new Intl.DateTimeFormat('en-US', {
                              year: 'numeric',
                              month: 'long',
                              day: 'numeric',
                            }).format(deal.updatedAt)}
                          >
                            {isUpdatedToday(deal, referenceTimestamp)
                              ? 'Today'
                              : getLocalCalendarDayDifference(
                                    deal.updatedAt,
                                    referenceTimestamp,
                                  ) === -1
                                ? 'Yesterday'
                                : formatShortDate(deal.updatedAt)}
                          </span>
                        </td>
                        <td role="cell">
                          <DealSaveStatus
                            deal={deal}
                            onReview={setReviewedDealId}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <div className="workspace-footer">
            {displayedDeals.length === 0
              ? '0 deals in the current result snapshot'
              : `Showing ${visibleStart.toLocaleString()}–${visibleEnd.toLocaleString()} of ${displayedDeals.length.toLocaleString()} deals in the current view.`}
          </div>
        </section>
        {reviewedDealId && (
          <MutationReviewDialog
            dealId={reviewedDealId}
            onClose={closeMutationReview}
          />
        )}
        {closedStageRequest && (
          <ClosedDealConfirmationDialog
            dealName={closedStageRequest.dealName}
            fromStage={closedStageRequest.fromStage}
            toStage={closedStageRequest.toStage}
            onCancel={cancelClosedStageChange}
            onConfirm={confirmClosedStageChange}
          />
        )}
        <span className="sr-only" role="status">
          {copyAnnouncement}
        </span>
        {bulkConfirmation && (
          <BulkConfirmationDialog
            summary={bulkConfirmation.summary}
            inViewCount={bulkConfirmation.inViewCount}
            outsideViewCount={bulkConfirmation.outsideViewCount}
            targetStage={bulkConfirmation.targetStage}
            onCancel={() => setBulkConfirmation(undefined)}
            onConfirm={confirmBulkMove}
          />
        )}
      </>
    );
  },
);

export default PipelineWorkspace;
