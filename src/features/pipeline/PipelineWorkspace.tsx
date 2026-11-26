import { useMemo, useState, type ReactNode } from 'react';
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
import {
  CURRENT_USER,
  OWNERS,
  PIPELINE_STAGES,
  type Deal,
  type PipelineStage,
  type SaveStatus,
  SAMPLE_DEALS,
} from './sampleDeals';

type ViewName = 'Needs Attention' | 'All Deals' | 'My Deals' | 'Updated Today';
type FollowUpFilter = 'all' | 'overdue' | 'today' | 'upcoming' | 'none';
type UpdatedFilter = 'all' | 'today' | 'week' | 'stagnant';
type StageFilter = 'all' | 'open' | PipelineStage;
type SortOrder =
  | 'attention-priority'
  | 'updated-desc'
  | 'updated-asc'
  | 'value-desc'
  | 'value-asc'
  | 'name-asc';

const VIEWS: ViewName[] = [
  'Needs Attention',
  'All Deals',
  'My Deals',
  'Updated Today',
];

function isClosed(stage: PipelineStage): boolean {
  return stage === 'Won' || stage === 'Lost';
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function isSameLocalDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

function isDueTodayOrOverdue(deal: Deal): boolean {
  return (
    deal.nextFollowUpAt !== null &&
    startOfLocalDay(deal.nextFollowUpAt) <= startOfLocalDay(new Date())
  );
}

function isOverdue(deal: Deal): boolean {
  return (
    deal.nextFollowUpAt !== null &&
    startOfLocalDay(deal.nextFollowUpAt) < startOfLocalDay(new Date())
  );
}

function localCalendarDayNumber(date: Date): number {
  let year = date.getFullYear();
  const month = date.getMonth() + 1;
  year -= month <= 2 ? 1 : 0;
  const era = Math.floor(year / 400);
  const yearOfEra = year - era * 400;
  const shiftedMonth = month + (month > 2 ? -3 : 9);
  const dayOfYear =
    Math.floor((153 * shiftedMonth + 2) / 5) + date.getDate() - 1;
  const dayOfEra =
    yearOfEra * 365 +
    Math.floor(yearOfEra / 4) -
    Math.floor(yearOfEra / 100) +
    dayOfYear;
  return era * 146097 + dayOfEra;
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);
}

function formatDate(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date);
}

function formatExactDate(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

function formatRelativeDate(date: Date): string {
  if (isSameLocalDay(date, new Date())) return 'Today';
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameLocalDay(date, yesterday)) return 'Yesterday';
  return formatDate(date);
}

function stageClass(stage: PipelineStage): string {
  return `stage-${stage.toLowerCase().replaceAll(' ', '-')}`;
}

function getVisibleDeals(
  deals: Deal[],
  view: ViewName,
  search: string,
  stageFilter: StageFilter,
  ownerFilter: string,
  followUpFilter: FollowUpFilter,
  updatedFilter: UpdatedFilter,
  sortOrder: SortOrder,
): Deal[] {
  const query = search.trim().toLowerCase();
  const today = startOfLocalDay(new Date());
  const weekAgo = new Date(today);
  weekAgo.setDate(weekAgo.getDate() - 7);
  const stagnantBefore = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const matchingDeals = deals.filter((deal) => {
    if (
      view === 'Needs Attention' &&
      (deal.owner !== CURRENT_USER ||
        isClosed(deal.stage) ||
        !isDueTodayOrOverdue(deal))
    ) {
      return false;
    }
    if (view === 'My Deals' && deal.owner !== CURRENT_USER) return false;
    if (view === 'Updated Today' && !isSameLocalDay(deal.updatedAt, new Date()))
      return false;
    if (
      query &&
      !`${deal.name} ${deal.company} ${deal.owner} ${deal.id}`
        .toLowerCase()
        .includes(query)
    ) {
      return false;
    }
    if (stageFilter === 'open' && isClosed(deal.stage)) return false;
    if (
      stageFilter !== 'all' &&
      stageFilter !== 'open' &&
      deal.stage !== stageFilter
    )
      return false;
    if (ownerFilter !== 'all' && deal.owner !== ownerFilter) return false;
    if (followUpFilter === 'overdue' && !isOverdue(deal)) return false;
    if (
      followUpFilter === 'today' &&
      (deal.nextFollowUpAt === null ||
        !isSameLocalDay(deal.nextFollowUpAt, new Date()))
    ) {
      return false;
    }
    if (
      followUpFilter === 'upcoming' &&
      (deal.nextFollowUpAt === null ||
        startOfLocalDay(deal.nextFollowUpAt) <= today)
    ) {
      return false;
    }
    if (followUpFilter === 'none' && deal.nextFollowUpAt !== null) return false;
    if (
      updatedFilter === 'today' &&
      !isSameLocalDay(deal.updatedAt, new Date())
    )
      return false;
    if (updatedFilter === 'week' && deal.updatedAt < weekAgo) return false;
    if (
      updatedFilter === 'stagnant' &&
      (isClosed(deal.stage) || deal.updatedAt > stagnantBefore)
    )
      return false;
    return true;
  });

  return matchingDeals.sort((left, right) => {
    switch (sortOrder) {
      case 'attention-priority': {
        const overdueOrder = Number(isOverdue(right)) - Number(isOverdue(left));
        if (overdueOrder !== 0) return overdueOrder;
        const leftFollowUp = left.nextFollowUpAt
          ? localCalendarDayNumber(left.nextFollowUpAt)
          : Number.MAX_SAFE_INTEGER;
        const rightFollowUp = right.nextFollowUpAt
          ? localCalendarDayNumber(right.nextFollowUpAt)
          : Number.MAX_SAFE_INTEGER;
        if (leftFollowUp !== rightFollowUp) return leftFollowUp - rightFollowUp;
        if (left.value !== right.value) return right.value - left.value;
        return left.id.localeCompare(right.id);
      }
      case 'updated-asc':
        return left.updatedAt.getTime() - right.updatedAt.getTime();
      case 'value-desc':
        return right.value - left.value;
      case 'value-asc':
        return left.value - right.value;
      case 'name-asc':
        return left.company.localeCompare(right.company);
      case 'updated-desc':
        return right.updatedAt.getTime() - left.updatedAt.getTime();
    }
  });
}

function FollowUpCell({ deal }: { deal: Deal }) {
  if (isClosed(deal.stage)) {
    return (
      <span
        className="date-cell date-muted"
        title="Follow-up is not applicable to a closed deal"
      >
        Closed
      </span>
    );
  }

  if (!deal.nextFollowUpAt) {
    return (
      <span
        className="date-cell date-muted"
        title="No follow-up date is scheduled"
      >
        No follow-up
      </span>
    );
  }

  const dayDifference =
    localCalendarDayNumber(deal.nextFollowUpAt) -
    localCalendarDayNumber(new Date());
  const exactDate = formatExactDate(deal.nextFollowUpAt);

  if (dayDifference < 0) {
    const overdueDays = Math.abs(dayDifference);
    return (
      <span
        className="date-cell date-overdue"
        title={`Follow-up date: ${exactDate}`}
        aria-label={`${overdueDays} ${overdueDays === 1 ? 'day' : 'days'} overdue. Follow-up date: ${exactDate}`}
      >
        <CircleAlert size={13} aria-hidden="true" />
        {overdueDays} {overdueDays === 1 ? 'day' : 'days'} overdue
      </span>
    );
  }

  if (dayDifference === 0) {
    return (
      <span
        className="date-cell date-due-today"
        title={`Follow-up date: ${exactDate}`}
        aria-label={`Due today. Follow-up date: ${exactDate}`}
      >
        <Clock3 size={13} aria-hidden="true" />
        Due today
      </span>
    );
  }

  const label =
    dayDifference === 1 ? 'Tomorrow' : formatDate(deal.nextFollowUpAt);
  return (
    <span
      className="date-cell"
      title={`Follow-up date: ${exactDate}`}
      aria-label={`${label}. Follow-up date: ${exactDate}`}
    >
      {label}
    </span>
  );
}

function StatusIndicator({ status }: { status: SaveStatus }) {
  if (status === 'saving') {
    return (
      <span className="save-status status-saving">
        <span className="status-dot" />
        Saving · demo
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="save-status status-failed">
        <AlertCircle size={14} aria-hidden="true" />
        Failed · demo
      </span>
    );
  }
  return (
    <span className="save-status status-saved">
      <Check size={14} aria-hidden="true" />
      Saved · sample
    </span>
  );
}

function EmptyState() {
  return (
    <div className="empty-state">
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
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail: string;
  accent: 'blue' | 'amber' | 'red' | 'green' | 'slate';
  onClick: () => void;
}) {
  return (
    <button className="metric-card" type="button" onClick={onClick}>
      <span className={`metric-icon metric-icon-${accent}`}>{icon}</span>
      <span className="metric-content">
        <span className="metric-label">{label}</span>
        <span className="metric-value">{value}</span>
        <span className="metric-detail">{detail}</span>
      </span>
      <ChevronDown className="metric-arrow" size={15} aria-hidden="true" />
    </button>
  );
}

function PipelineOverview({
  deals,
  onOpenDeals,
  onStageClick,
}: {
  deals: Deal[];
  onOpenDeals: () => void;
  onStageClick: (stage: PipelineStage) => void;
}) {
  const stageCounts = PIPELINE_STAGES.map((stage) => ({
    stage,
    count: deals.filter((deal) => deal.stage === stage).length,
  }));
  const total = deals.length;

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
        {stageCounts.map(({ stage, count }) => (
          <button
            aria-label={`${stage}: ${count} sample deals. Filter by this stage`}
            className={`stage-segment ${stageClass(stage)}`}
            key={stage}
            style={{ flexGrow: Math.max(count, 0.35), flexBasis: 0 }}
            title={`${stage}: ${count} deals`}
            type="button"
            onClick={() => onStageClick(stage)}
          />
        ))}
      </div>
      <div className="stage-legend">
        {stageCounts.map(({ stage, count }) => (
          <button
            className="stage-legend-item"
            key={stage}
            type="button"
            onClick={() => onStageClick(stage)}
          >
            <span className={`legend-swatch ${stageClass(stage)}`} />
            <span className="legend-name">{stage}</span>
            <span className="legend-count">{count}</span>
          </button>
        ))}
        <span className="legend-total">{total} sample deals</span>
      </div>
    </div>
  );
}

function BulkActionBar({
  count,
  onClear,
}: {
  count: number;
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
        <strong>{count} selected</strong>
        <span className="bulk-scope">sample deals</span>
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
          {PIPELINE_STAGES.map((stage) => (
            <option key={stage}>{stage}</option>
          ))}
        </select>
        <button
          className="button button-primary bulk-move-button"
          type="button"
          disabled
          title="Bulk updates are not available in this phase"
        >
          Move deals
        </button>
        <span className="preview-label">Preview only</span>
      </div>
    </div>
  );
}

export default function PipelineWorkspace() {
  const [view, setView] = useState<ViewName>('Needs Attention');
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [followUpFilter, setFollowUpFilter] = useState<FollowUpFilter>('all');
  const [updatedFilter, setUpdatedFilter] = useState<UpdatedFilter>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('attention-priority');
  const [sortByView, setSortByView] = useState<
    Partial<Record<ViewName, SortOrder>>
  >({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const visibleDeals = useMemo(
    () =>
      getVisibleDeals(
        SAMPLE_DEALS,
        view,
        search,
        stageFilter,
        ownerFilter,
        followUpFilter,
        updatedFilter,
        sortOrder,
      ),
    [
      view,
      search,
      stageFilter,
      ownerFilter,
      followUpFilter,
      updatedFilter,
      sortOrder,
    ],
  );

  const hasFilters =
    search !== '' ||
    stageFilter !== 'all' ||
    ownerFilter !== 'all' ||
    followUpFilter !== 'all' ||
    updatedFilter !== 'all';

  const allVisibleSelected =
    visibleDeals.length > 0 &&
    visibleDeals.every((deal) => selectedIds.has(deal.id));
  const openDeals = SAMPLE_DEALS.filter((deal) => !isClosed(deal.stage));
  const attentionDeals = SAMPLE_DEALS.filter(
    (deal) =>
      deal.owner === CURRENT_USER &&
      !isClosed(deal.stage) &&
      isDueTodayOrOverdue(deal),
  );
  const overdueDeals = attentionDeals.filter(isOverdue);
  const openValue = openDeals.reduce((total, deal) => total + deal.value, 0);

  function toggleDeal(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleVisibleDeals() {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allVisibleSelected)
        visibleDeals.forEach((deal) => next.delete(deal.id));
      else visibleDeals.forEach((deal) => next.add(deal.id));
      return next;
    });
  }

  function resetFilters(
    nextView: ViewName,
    nextStage: StageFilter = 'all',
    nextFollowUp: FollowUpFilter = 'all',
  ) {
    selectView(nextView);
    setSearch('');
    setStageFilter(nextStage);
    setOwnerFilter('all');
    setFollowUpFilter(nextFollowUp);
    setUpdatedFilter('all');
  }

  function clearFilters() {
    setSearch('');
    setStageFilter('all');
    setOwnerFilter('all');
    setFollowUpFilter('all');
    setUpdatedFilter('all');
  }

  function chooseStage(stage: PipelineStage) {
    resetFilters('All Deals', stageFilter === stage ? 'all' : stage);
  }

  function showOpenDeals() {
    resetFilters('All Deals', 'open');
  }

  function selectView(nextView: ViewName) {
    setView(nextView);
    if (nextView === 'Needs Attention') setOwnerFilter('all');
    setSortOrder(
      sortByView[nextView] ??
        (nextView === 'Needs Attention'
          ? 'attention-priority'
          : 'updated-desc'),
    );
  }

  function changeSort(nextSort: SortOrder) {
    setSortOrder(nextSort);
    setSortByView((current) => ({ ...current, [view]: nextSort }));
  }

  function handleOwnerChange(owner: string) {
    setOwnerFilter(owner);
    if (owner !== 'all') selectView('All Deals');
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
          value={openDeals.length.toLocaleString()}
        />
        <MetricCard
          accent="slate"
          detail="Potential revenue"
          icon={<DollarSign size={17} aria-hidden="true" />}
          label="Open pipeline value"
          onClick={showOpenDeals}
          value={formatCurrency(openValue)}
        />
        <MetricCard
          accent="amber"
          detail="Due or overdue · you"
          icon={<AlertCircle size={17} aria-hidden="true" />}
          label="My deals needing attention"
          onClick={() => resetFilters('Needs Attention')}
          value={attentionDeals.length.toString()}
        />
        <MetricCard
          accent="red"
          detail="Follow-up past due · you"
          icon={<CircleAlert size={17} aria-hidden="true" />}
          label="My overdue deals"
          onClick={() => resetFilters('Needs Attention', 'all', 'overdue')}
          value={overdueDeals.length.toString()}
        />
      </section>

      <PipelineOverview
        deals={SAMPLE_DEALS}
        onOpenDeals={showOpenDeals}
        onStageClick={chooseStage}
      />

      <section className="workspace-panel" aria-label="Deal workspace">
        <div className="workspace-topline">
          <div className="view-tabs" role="group" aria-label="Deal views">
            {VIEWS.map((item) => (
              <button
                key={item}
                className={`view-tab${view === item ? ' is-active' : ''}`}
                type="button"
                aria-pressed={view === item}
                onClick={() => selectView(item)}
              >
                {item === 'Needs Attention' && (
                  <AlertCircle size={15} aria-hidden="true" />
                )}
                {item === 'All Deals' && (
                  <SlidersHorizontal size={15} aria-hidden="true" />
                )}
                {item === 'My Deals' && (
                  <CircleUserRound size={15} aria-hidden="true" />
                )}
                {item === 'Updated Today' && (
                  <Clock3 size={15} aria-hidden="true" />
                )}
                {item}
                {item === 'Needs Attention' && (
                  <span className="tab-count">
                    {
                      SAMPLE_DEALS.filter(
                        (deal) =>
                          deal.owner === CURRENT_USER &&
                          !isClosed(deal.stage) &&
                          isDueTodayOrOverdue(deal),
                      ).length
                    }
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="workspace-status-note">
            <span className="sample-indicator" />
            Sample records · saves are illustrative
          </div>
        </div>

        <div className="filter-toolbar">
          <label className={`search-field${search ? ' is-filtered' : ''}`}>
            <Search size={16} aria-hidden="true" />
            <span className="sr-only">Search deals</span>
            <input
              type="search"
              placeholder="Search deals..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label
            className={`filter-select${stageFilter !== 'all' ? ' is-filtered' : ''}`}
          >
            <span className="sr-only">Filter by stage</span>
            <select
              className={
                stageFilter !== 'all' ? 'has-active-filter' : undefined
              }
              value={stageFilter}
              onChange={(event) =>
                setStageFilter(event.target.value as StageFilter)
              }
            >
              <option value="all">All stages</option>
              <option value="open">Open deals</option>
              {PIPELINE_STAGES.map((stage) => (
                <option key={stage} value={stage}>
                  {stage}
                </option>
              ))}
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </label>
          <label
            className={`filter-select${ownerFilter !== 'all' ? ' is-filtered' : ''}`}
            title={
              view === 'Needs Attention'
                ? `Needs Attention is scoped to ${CURRENT_USER}. Switch to All Deals to filter by owner.`
                : undefined
            }
          >
            <span className="sr-only">Filter by owner</span>
            <select
              className={
                ownerFilter !== 'all' ? 'has-active-filter' : undefined
              }
              value={ownerFilter}
              disabled={view === 'Needs Attention'}
              onChange={(event) => handleOwnerChange(event.target.value)}
            >
              <option value="all">
                {view === 'Needs Attention' ? 'My deals only' : 'All owners'}
              </option>
              {OWNERS.map((owner) => (
                <option key={owner} value={owner}>
                  {owner}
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
              className={
                followUpFilter !== 'all' ? 'has-active-filter' : undefined
              }
              value={followUpFilter}
              onChange={(event) =>
                setFollowUpFilter(event.target.value as FollowUpFilter)
              }
            >
              <option value="all">Any follow-up</option>
              <option value="overdue">Overdue</option>
              <option value="today">Due today</option>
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
              className={
                updatedFilter !== 'all' ? 'has-active-filter' : undefined
              }
              value={updatedFilter}
              onChange={(event) =>
                setUpdatedFilter(event.target.value as UpdatedFilter)
              }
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
              onChange={(event) => changeSort(event.target.value as SortOrder)}
            >
              <option value="attention-priority">Attention priority</option>
              <option value="updated-desc">Recently updated</option>
              <option value="updated-asc">Least recently updated</option>
              <option value="value-desc">Value: high to low</option>
              <option value="value-asc">Value: low to high</option>
              <option value="name-asc">Company: A to Z</option>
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

        <div className="table-meta-row">
          <p>
            <strong>{visibleDeals.length}</strong>{' '}
            {visibleDeals.length === 1 ? 'deal' : 'deals'}
            <span className="meta-divider">·</span>
            {view === 'Needs Attention'
              ? `Open deals due or overdue · ${CURRENT_USER}`
              : view}
          </p>
          <button
            className="table-help"
            type="button"
            title="These records are illustrative and do not persist changes"
            aria-label="About sample deal data"
          >
            <CircleHelp size={15} aria-hidden="true" />
            Sample workspace
          </button>
        </div>

        <BulkActionBar
          count={selectedIds.size}
          onClear={() => setSelectedIds(new Set())}
        />

        <div className="table-scroll-region">
          {visibleDeals.length === 0 ? (
            <EmptyState />
          ) : (
            <table className="deal-table">
              <thead>
                <tr>
                  <th className="checkbox-column">
                    <input
                      type="checkbox"
                      aria-label="Select all matching sample deals"
                      checked={allVisibleSelected}
                      onChange={toggleVisibleDeals}
                    />
                  </th>
                  <th className="deal-column">Deal / Company</th>
                  <th>Stage</th>
                  <th className="numeric-column">Deal value</th>
                  <th>Owner</th>
                  <th>Next follow-up</th>
                  <th>Last updated</th>
                  <th>Save status</th>
                </tr>
              </thead>
              <tbody>
                {visibleDeals.map((deal) => {
                  const ownerIndex = OWNERS.findIndex(
                    (owner) => owner === deal.owner,
                  );
                  return (
                    <tr
                      className={selectedIds.has(deal.id) ? 'is-selected' : ''}
                      key={deal.id}
                    >
                      <td className="checkbox-column">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(deal.id)}
                          onChange={() => toggleDeal(deal.id)}
                          aria-label={`Select ${deal.name} at ${deal.company}`}
                        />
                      </td>
                      <td className="deal-cell">
                        <div className="deal-title">{deal.name}</div>
                        <div className="deal-company">{deal.company}</div>
                      </td>
                      <td>
                        <span
                          className={`stage-badge ${stageClass(deal.stage)}`}
                        >
                          {deal.stage}
                        </span>
                      </td>
                      <td className="numeric-column value-cell">
                        {formatCurrency(deal.value)}
                      </td>
                      <td>
                        <span className="owner-cell">
                          <span
                            className={`owner-avatar owner-avatar-${ownerIndex}`}
                            aria-hidden="true"
                          >
                            {deal.owner
                              .split(' ')
                              .map((part) => part[0])
                              .join('')}
                          </span>
                          {deal.owner}
                        </span>
                      </td>
                      <td>
                        <FollowUpCell deal={deal} />
                      </td>
                      <td>
                        <span className="date-cell">
                          {formatRelativeDate(deal.updatedAt)}
                        </span>
                      </td>
                      <td>
                        <StatusIndicator status={deal.saveStatus} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="workspace-footer">
          <span>
            Illustrative records and save states · no live collaboration
          </span>
        </div>
      </section>
    </>
  );
}
