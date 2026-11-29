import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useStore } from 'zustand';
import {
  AlertCircle,
  BriefcaseBusiness,
  CircleAlert,
  CircleHelp,
  CircleUserRound,
  Clock3,
  DollarSign,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { CURRENT_USER_ID } from './constants';
import { pipelineSimulator } from './api/pipelineSimulation';
import { OWNERS } from './data/owners';
import {
  filterDeals,
  type DealView,
  type FollowUpFilter,
  type LastUpdatedFilter,
  type StageFilter,
} from './utils/dealFilters';
import { getLocalDayStart, getNextLocalDayStart } from './utils/dealDates';
import { formatCompactUsd, formatUsd } from './utils/formatters';
import { sortDeals, type DealSortOrder } from './utils/dealSorting';
import { calculatePipelineMetrics } from './utils/pipelineMetrics';
import type { DealStage } from './types';
import type { StageUpdateResult } from './api/apiTypes';
import {
  getCommittedDeal,
  getCommittedDeals,
  pipelineStore,
} from './state/pipelineStore';
import { type ClosedStageChangeRequest } from './components/DealStageControl';
import ClosedDealConfirmationDialog from './components/ClosedDealConfirmationDialog';
import {
  summarizeBulkTransitions,
  type BulkTransitionSummary,
} from './utils/stageTransitions';
import MutationReviewDialog from './components/MutationReviewDialog';
import RecentStageActions from './components/RecentStageActions';
import BulkConfirmationDialog from './components/BulkConfirmationDialog';
import BulkOperationPanel from './components/BulkOperationPanel';
import BulkActionBar from './components/BulkActionBar';
import DealTable from './components/DealTable';
import FilterToolbar from './components/FilterToolbar';
import { MetricCard, PipelineOverview } from './components/PipelineOverview';
import {
  useDealTableNavigation,
  type DisplaySnapshot,
} from './hooks/useDealTableNavigation';
import { LARGE_BULK_CONFIRMATION_THRESHOLD } from './state/pipelineStore';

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
    const [displaySnapshot, setDisplaySnapshot] = useState<DisplaySnapshot>();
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
    const searchInputRef = useRef<HTMLInputElement>(null);
    const [recoverableDealIds, setRecoverableDealIds] = useState<string[]>([]);
    const recentStageActionsRef = useRef<HTMLElement>(null);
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
    const {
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
    } = useDealTableNavigation({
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
    });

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

    function handleOwnerChange(ownerId: string) {
      clearSelection();
      if (view === 'needs_attention' && ownerId !== 'all') {
        selectView('all_deals');
      }
      setOwnerFilter(ownerId);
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

          <FilterToolbar
            search={search}
            view={view}
            stageFilter={stageFilter}
            ownerFilter={ownerFilter}
            followUpFilter={followUpFilter}
            updatedFilter={updatedFilter}
            sortOrder={sortOrder}
            hasFilters={hasFilters}
            searchInputRef={searchInputRef}
            clearSelection={clearSelection}
            setSearch={setSearch}
            setStageFilter={setStageFilter}
            handleOwnerChange={handleOwnerChange}
            setFollowUpFilter={setFollowUpFilter}
            setUpdatedFilter={setUpdatedFilter}
            changeSort={changeSort}
            clearFilters={clearFilters}
          />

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

          <DealTable
            displayedDeals={displayedDeals}
            selectedIds={selectedIds}
            selectionSummary={selectionSummary}
            pendingViewChangeCount={pendingViewChangeCount}
            tableScrollRef={tableScrollRef}
            virtualizer={virtualizer}
            virtualRows={virtualRows}
            activeTabStopDealId={activeTabStopDealId}
            copiedDealId={copiedDealId}
            referenceTimestamp={referenceTimestamp}
            rowRefs={rowRefs}
            handleTableFocusCapture={handleTableFocusCapture}
            handleTableBlurCapture={handleTableBlurCapture}
            handleTableScroll={handleTableScroll}
            toggleMatchingDeals={toggleMatchingDeals}
            getRowRef={getRowRef}
            handleRowKeyDown={handleRowKeyDown}
            toggleDeal={toggleDeal}
            copyDealId={copyDealId}
            setClosedStageRequest={setClosedStageRequest}
            getStageControlRef={getStageControlRef}
            handleStageSaveResult={handleStageSaveResult}
            setReviewedDealId={setReviewedDealId}
          />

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
