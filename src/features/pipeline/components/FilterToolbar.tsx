import type { RefObject } from 'react';
import { ArrowDownWideNarrow, Search, X } from 'lucide-react';
import AccessibleSelect from '@/components/ui/AccessibleSelect';
import { DEAL_STAGES } from '../constants';
import { OWNERS } from '../data/owners';
import type {
  DealView,
  StageFilter,
  FollowUpFilter,
  LastUpdatedFilter,
} from '../utils/dealFilters';
import type { DealSortOrder } from '../utils/dealSorting';

interface FilterToolbarProps {
  search: string;
  view: DealView;
  stageFilter: StageFilter;
  ownerFilter: string;
  followUpFilter: FollowUpFilter;
  updatedFilter: LastUpdatedFilter;
  sortOrder: DealSortOrder;
  hasFilters: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  clearSelection: () => void;
  setSearch: (value: string) => void;
  setStageFilter: (value: StageFilter) => void;
  handleOwnerChange: (value: string) => void;
  setFollowUpFilter: (value: FollowUpFilter) => void;
  setUpdatedFilter: (value: LastUpdatedFilter) => void;
  changeSort: (value: DealSortOrder) => void;
  clearFilters: () => void;
}

export default function FilterToolbar({
  search,
  view,
  stageFilter,
  ownerFilter,
  followUpFilter,
  updatedFilter,
  sortOrder,
  hasFilters,
  searchInputRef,
  clearSelection,
  setSearch,
  setStageFilter,
  handleOwnerChange,
  setFollowUpFilter,
  setUpdatedFilter,
  changeSort,
  clearFilters,
}: FilterToolbarProps) {
  return (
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
            label: view === 'needs_attention' ? 'My deals only' : 'All owners',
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
  );
}
