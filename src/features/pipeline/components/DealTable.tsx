import type { FocusEvent, KeyboardEvent, RefObject } from 'react';
import type { VirtualItem, Virtualizer } from '@tanstack/react-virtual';
import { Check, CircleAlert, Clock3, Copy, Search } from 'lucide-react';
import { OWNERS } from '../data/owners';
import {
  getFollowUpLabel,
  getLocalCalendarDayDifference,
  isUpdatedToday,
} from '../utils/dealDates';
import { formatShortDate, formatUsd } from '../utils/formatters';
import type { Deal, Owner } from '../types';
import type { StageUpdateResult } from '../api/apiTypes';
import {
  DealSaveStatus,
  DealStageControl,
  type ClosedStageChangeRequest,
} from './DealStageControl';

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

interface DealTableProps {
  displayedDeals: Deal[];
  selectedIds: Set<string>;
  selectionSummary: {
    partiallySelected: boolean;
    allMatchingSelected: boolean;
  };
  pendingViewChangeCount: number;
  tableScrollRef: RefObject<HTMLDivElement | null>;
  virtualizer: Virtualizer<HTMLDivElement, Element>;
  virtualRows: VirtualItem[];
  activeTabStopDealId: string | undefined;
  copiedDealId: string | null;
  referenceTimestamp: number;
  rowRefs: RefObject<Map<string, HTMLTableRowElement>>;
  handleTableFocusCapture: (event: FocusEvent<HTMLDivElement>) => void;
  handleTableBlurCapture: (event: FocusEvent<HTMLDivElement>) => void;
  handleTableScroll: () => void;
  toggleMatchingDeals: () => void;
  getRowRef: (id: string) => (element: HTMLTableRowElement | null) => void;
  handleRowKeyDown: (
    event: KeyboardEvent<HTMLTableRowElement>,
    deal: Deal,
  ) => void;
  toggleDeal: (id: string) => void;
  copyDealId: (id: string) => void;
  setClosedStageRequest: (request: ClosedStageChangeRequest) => void;
  getStageControlRef: (
    id: string,
  ) => (element: HTMLButtonElement | null) => void;
  handleStageSaveResult: (id: string, result: StageUpdateResult | null) => void;
  setReviewedDealId: (id: string) => void;
}

export default function DealTable({
  displayedDeals,
  selectedIds,
  selectionSummary,
  pendingViewChangeCount,
  tableScrollRef,
  virtualizer,
  virtualRows,
  activeTabStopDealId,
  copiedDealId,
  referenceTimestamp,
  rowRefs,
  handleTableFocusCapture,
  handleTableBlurCapture,
  handleTableScroll,
  toggleMatchingDeals,
  getRowRef,
  handleRowKeyDown,
  toggleDeal,
  copyDealId,
  setClosedStageRequest,
  getStageControlRef,
  handleStageSaveResult,
  setReviewedDealId,
}: DealTableProps) {
  return (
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
              <th className="checkbox-column" role="columnheader" scope="col">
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
              <th className="numeric-column" role="columnheader" scope="col">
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
                  className={selectedIds.has(deal.id) ? 'is-selected' : ''}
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
                      <span className="deal-company-name">{deal.company}</span>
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
                    <DealSaveStatus deal={deal} onReview={setReviewedDealId} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
