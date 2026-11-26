import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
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
  DollarSign,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { CURRENT_USER_ID, DEAL_STAGES } from './constants';
import { INITIAL_REFERENCE_TIMESTAMP } from './data/initialDeals';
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
  isUpdatedToday,
} from './utils/dealDates';
import {
  formatCompactUsd,
  formatShortDate,
  formatUsd,
} from './utils/formatters';
import { sortDeals, type DealSortOrder } from './utils/dealSorting';
import { calculatePipelineMetrics } from './utils/pipelineMetrics';
import {
  getDealSelectionSummary,
  toggleDealSelection,
  toggleMatchingDealSelection,
} from './utils/dealSelection';
import type { Deal, DealStage, Owner } from './types';
import { getCommittedDeals, pipelineStore } from './state/pipelineStore';
import {
  DealSaveStatus,
  DealStageControl,
} from './components/DealStageControl';
import MutationReviewDialog from './components/MutationReviewDialog';
import RecentStageActions from './components/RecentStageActions';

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
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail: string;
  accent: 'blue' | 'amber' | 'red' | 'green' | 'slate';
  valueTitle?: string;
  onClick: () => void;
}) {
  return (
    <button className="metric-card" type="button" onClick={onClick}>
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
  onOpenDeals,
  onStageClick,
}: {
  metrics: ReturnType<typeof calculatePipelineMetrics>;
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
            className="stage-segment"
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
            className="stage-legend-item"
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
  matchingCount,
  onClear,
}: {
  count: number;
  matchingCount: number;
  onClear: () => void;
}) {
  if (count === 0) return null;

  return (
    <div
      className="bulk-action-bar"
      role="region"
      aria-label="Selected deal actions"
    >
      <div className="bulk-selection-summary">
        <span className="bulk-selection-check">
          <Check size={14} aria-hidden="true" />
        </span>
        <strong>
          {count === matchingCount
            ? `${count.toLocaleString()} matching deals selected`
            : `${count.toLocaleString()} selected`}
        </strong>
        {count !== matchingCount && (
          <span className="bulk-scope">
            of {matchingCount.toLocaleString()} matching deals
          </span>
        )}
        <button className="text-button" type="button" onClick={onClear}>
          Clear selection
        </button>
      </div>
      <div className="bulk-controls">
        <label className="sr-only" htmlFor="bulk-stage">
          Destination stage
        </label>
        <select id="bulk-stage" disabled defaultValue="">
          <option value="" disabled>
            Move to stage
          </option>
          {DEAL_STAGES.map((stage) => (
            <option key={stage.id} value={stage.id}>
              {stage.label}
            </option>
          ))}
        </select>
        <button
          className="button button-primary bulk-move-button"
          type="button"
          disabled
          title="Bulk execution is not implemented yet"
        >
          Move deals
        </button>
        <span className="preview-label">Unavailable</span>
      </div>
    </div>
  );
}

export interface PipelineWorkspaceHandle {
  scrollToIndex: (index: number) => void;
  scrollToDealId: (dealId: string) => void;
}

const PipelineWorkspace = forwardRef<PipelineWorkspaceHandle>(
  function PipelineWorkspace(_props, ref) {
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
    const [reviewedDealId, setReviewedDealId] = useState<string>();
    const tableScrollRef = useRef<HTMLDivElement>(null);
    const committedBuckets = useStore(
      pipelineStore,
      (state) => state.committedBuckets,
    );
    const committedDealIds = useStore(pipelineStore, (state) => state.dealIds);
    const committedDeals = useMemo(
      () => getCommittedDeals({ committedBuckets, dealIds: committedDealIds }),
      [committedBuckets, committedDealIds],
    );

    const metrics = useMemo(
      () =>
        calculatePipelineMetrics(committedDeals, INITIAL_REFERENCE_TIMESTAMP),
      [committedDeals],
    );

    const matchingDeals = useMemo(() => {
      const filtered = filterDeals(committedDeals, {
        view,
        currentUserId: CURRENT_USER_ID,
        referenceTimestamp: INITIAL_REFERENCE_TIMESTAMP,
        search,
        stage: stageFilter,
        ownerId: ownerFilter,
        followUp: followUpFilter,
        lastUpdated: updatedFilter,
      });
      return sortDeals(filtered, {
        order: sortOrder,
        referenceTimestamp: INITIAL_REFERENCE_TIMESTAMP,
      });
    }, [
      view,
      search,
      stageFilter,
      ownerFilter,
      followUpFilter,
      updatedFilter,
      sortOrder,
      committedDeals,
    ]);
    const virtualizer = useVirtualizer({
      count: matchingDeals.length,
      getScrollElement: () => tableScrollRef.current,
      estimateSize: () => ROW_HEIGHT,
      getItemKey: (index) => matchingDeals[index].id,
      overscan: ROW_OVERSCAN,
    });
    const virtualRows = virtualizer.getVirtualItems();
    const selectionSummary = getDealSelectionSummary(
      selectedIds,
      matchingDeals.length,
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
      virtualizer.scrollToOffset(0);
    }, [
      view,
      search,
      stageFilter,
      ownerFilter,
      followUpFilter,
      updatedFilter,
      sortOrder,
      virtualizer,
    ]);

    useImperativeHandle(
      ref,
      () => ({
        scrollToIndex: (index) => {
          if (index >= 0 && index < matchingDeals.length) {
            virtualizer.scrollToIndex(index, { align: 'auto' });
          }
        },
        scrollToDealId: (dealId) => {
          const index = matchingDeals.findIndex((deal) => deal.id === dealId);
          if (index >= 0) virtualizer.scrollToIndex(index, { align: 'auto' });
        },
      }),
      [matchingDeals, virtualizer],
    );

    const hasFilters =
      search !== '' ||
      stageFilter !== 'all' ||
      ownerFilter !== 'all' ||
      followUpFilter !== 'all' ||
      updatedFilter !== 'all';
    function selectView(nextView: DealView) {
      if (nextView !== view) setSelectedIds(new Set());
      setView(nextView);
      if (nextView === 'needs_attention') setOwnerFilter('all');
      setSortOrder(sortByView[nextView] ?? DEFAULT_SORT_BY_VIEW[nextView]);
    }

    function changeSort(nextSort: DealSortOrder) {
      setSortOrder(nextSort);
      setSortByView((current) => ({ ...current, [view]: nextSort }));
    }

    function clearFilters() {
      setSelectedIds(new Set());
      setSearch('');
      setStageFilter('all');
      setOwnerFilter('all');
      setFollowUpFilter('all');
      setUpdatedFilter('all');
    }

    function showOpenDeals() {
      setSelectedIds(new Set());
      selectView('all_deals');
      setStageFilter('open');
      setOwnerFilter('all');
      setFollowUpFilter('all');
      setUpdatedFilter('all');
      setSearch('');
    }

    function showAttentionDeals(overdueOnly = false) {
      setSelectedIds(new Set());
      selectView('needs_attention');
      setSearch('');
      setStageFilter('all');
      setOwnerFilter('all');
      setFollowUpFilter(overdueOnly ? 'overdue' : 'all');
      setUpdatedFilter('all');
    }

    function chooseStage(stage: DealStage) {
      setSelectedIds(new Set());
      selectView('all_deals');
      setSearch('');
      setOwnerFilter('all');
      setFollowUpFilter('all');
      setUpdatedFilter('all');
      setStageFilter((current) => (current === stage ? 'all' : stage));
    }

    function toggleDeal(id: string) {
      setSelectedIds((current) => toggleDealSelection(current, id));
    }

    function toggleMatchingDeals() {
      setSelectedIds((current) =>
        toggleMatchingDealSelection(current, matchingDeals),
      );
    }

    function handleOwnerChange(ownerId: string) {
      setSelectedIds(new Set());
      if (view === 'needs_attention' && ownerId !== 'all') {
        selectView('all_deals');
      }
      setOwnerFilter(ownerId);
    }

    return (
      <>
        <section className="metrics-grid" aria-label="Pipeline metrics">
          <MetricCard
            accent="blue"
            detail="Excludes Won and Lost"
            icon={<BriefcaseBusiness size={17} aria-hidden="true" />}
            label="Open deals"
            onClick={showOpenDeals}
            value={metrics.totalOpenDeals.toLocaleString()}
          />
          <MetricCard
            accent="slate"
            detail="Potential revenue · USD"
            icon={<DollarSign size={17} aria-hidden="true" />}
            label="Open pipeline value"
            onClick={showOpenDeals}
            value={formatCompactUsd(metrics.totalOpenPipelineValue)}
            valueTitle={formatUsd(metrics.totalOpenPipelineValue)}
          />
          <MetricCard
            accent="amber"
            detail="Due or overdue · you"
            icon={<AlertCircle size={17} aria-hidden="true" />}
            label="My deals needing attention"
            onClick={() => showAttentionDeals()}
            value={metrics.currentUserNeedsAttentionCount.toLocaleString()}
          />
          <MetricCard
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
              Sample data · API saves enabled · teammate sync pending
            </div>
          </div>

          <RecentStageActions onReview={setReviewedDealId} />

          <div className="filter-toolbar">
            <label className={`search-field${search ? ' is-filtered' : ''}`}>
              <Search size={16} aria-hidden="true" />
              <span className="sr-only">Search deals</span>
              <input
                type="search"
                placeholder="Search deals..."
                value={search}
                onChange={(event) => {
                  setSelectedIds(new Set());
                  setSearch(event.target.value);
                }}
              />
            </label>
            <label
              className={`filter-select${stageFilter !== 'all' ? ' is-filtered' : ''}`}
            >
              <span className="sr-only">Filter by stage</span>
              <select
                value={stageFilter}
                onChange={(event) => {
                  setSelectedIds(new Set());
                  setStageFilter(event.target.value as StageFilter);
                }}
              >
                <option value="all">All stages</option>
                <option value="open">Open deals</option>
                {DEAL_STAGES.map((stage) => (
                  <option key={stage.id} value={stage.id}>
                    {stage.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </label>
            <label
              className={`filter-select${ownerFilter !== 'all' ? ' is-filtered' : ''}`}
              title={
                view === 'needs_attention'
                  ? 'Needs Attention is scoped to the current user. Switch to All Deals to filter by owner.'
                  : undefined
              }
            >
              <span className="sr-only">Filter by owner</span>
              <select
                value={ownerFilter}
                disabled={view === 'needs_attention'}
                onChange={(event) => handleOwnerChange(event.target.value)}
              >
                <option value="all">
                  {view === 'needs_attention' ? 'My deals only' : 'All owners'}
                </option>
                {OWNERS.map((owner) => (
                  <option key={owner.id} value={owner.id}>
                    {owner.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </label>
            <label
              className={`filter-select${followUpFilter !== 'all' ? ' is-filtered' : ''}`}
            >
              <span className="sr-only">Filter by follow-up</span>
              <select
                value={followUpFilter}
                onChange={(event) => {
                  setSelectedIds(new Set());
                  setFollowUpFilter(event.target.value as FollowUpFilter);
                }}
              >
                <option value="all">Any follow-up</option>
                <option value="overdue">Overdue</option>
                <option value="due_today">Due today</option>
                <option value="upcoming">Upcoming</option>
                <option value="none">No follow-up</option>
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </label>
            <label
              className={`filter-select${updatedFilter !== 'all' ? ' is-filtered' : ''}`}
            >
              <span className="sr-only">Filter by last updated</span>
              <select
                value={updatedFilter}
                onChange={(event) => {
                  setSelectedIds(new Set());
                  setUpdatedFilter(event.target.value as LastUpdatedFilter);
                }}
              >
                <option value="all">Last updated</option>
                <option value="today">Updated today</option>
                <option value="week">Last 7 days</option>
                <option value="stagnant">Stagnant · 30+ days</option>
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </label>
            <label className="filter-select sort-select">
              <ArrowDownWideNarrow size={15} aria-hidden="true" />
              <span className="sr-only">Sort deals</span>
              <select
                value={sortOrder}
                onChange={(event) =>
                  changeSort(event.target.value as DealSortOrder)
                }
              >
                <option value="attention_priority">Attention priority</option>
                <option value="updated_desc">Recently updated</option>
                <option value="updated_asc">Least recently updated</option>
                <option value="value_desc">Value: high to low</option>
                <option value="value_asc">Value: low to high</option>
                <option value="name_asc">Company: A to Z</option>
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </label>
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

          <div className="table-meta-row" aria-live="polite">
            <p>
              <strong>{matchingDeals.length.toLocaleString()}</strong>{' '}
              {matchingDeals.length === 1 ? 'deal' : 'deals'}
              <span className="meta-divider">·</span>
              {view === 'needs_attention'
                ? `My open deals due or overdue · ${OWNERS[0].name}`
                : VIEWS.find((item) => item.id === view)?.label}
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
            matchingCount={matchingDeals.length}
            onClear={() => setSelectedIds(new Set())}
          />

          <div className="table-scroll-region" ref={tableScrollRef}>
            {matchingDeals.length === 0 ? (
              <EmptyState />
            ) : (
              <table
                aria-colcount={8}
                aria-rowcount={matchingDeals.length + 1}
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
                        aria-label={`Select all ${matchingDeals.length.toLocaleString()} matching deals`}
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
                    const deal = matchingDeals[virtualRow.index];
                    const owner = getOwner(deal.ownerId);
                    return (
                      <tr
                        aria-rowindex={virtualRow.index + 2}
                        className={
                          selectedIds.has(deal.id) ? 'is-selected' : ''
                        }
                        key={deal.id}
                        ref={virtualizer.measureElement}
                        role="row"
                        data-index={virtualRow.index}
                        style={{
                          height: `${virtualRow.size}px`,
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                      >
                        <td className="checkbox-column" role="cell">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(deal.id)}
                            onChange={() => toggleDeal(deal.id)}
                            aria-label={`Select ${deal.name} at ${deal.company}`}
                          />
                        </td>
                        <td className="deal-cell" role="cell">
                          <div className="deal-title">{deal.name}</div>
                          <div className="deal-company">{deal.company}</div>
                        </td>
                        <td role="cell">
                          <DealStageControl deal={deal} />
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
                            referenceTimestamp={INITIAL_REFERENCE_TIMESTAMP}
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
                            {isUpdatedToday(deal, INITIAL_REFERENCE_TIMESTAMP)
                              ? 'Today'
                              : getLocalCalendarDayDifference(
                                    deal.updatedAt,
                                    INITIAL_REFERENCE_TIMESTAMP,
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
            {matchingDeals.length === 0
              ? '0 matching deals'
              : `Showing ${visibleStart.toLocaleString()}–${visibleEnd.toLocaleString()} of ${matchingDeals.length.toLocaleString()} ${hasFilters || view !== 'all_deals' ? 'matching deals' : 'deals'}.`}
            <span className="footer-separator">·</span>
            In-memory API saves · teammate changes sync on conflict only.
          </div>
        </section>
        {reviewedDealId && (
          <MutationReviewDialog
            dealId={reviewedDealId}
            onClose={() => setReviewedDealId(undefined)}
          />
        )}
      </>
    );
  },
);

export default PipelineWorkspace;
