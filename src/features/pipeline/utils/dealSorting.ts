import { getLocalCalendarDayDifference, isOverdue } from './dealDates';
import type { Deal } from '../types';

export type DealSortOrder =
  | 'attention_priority'
  | 'updated_desc'
  | 'updated_asc'
  | 'value_desc'
  | 'value_asc'
  | 'name_asc';

export interface DealSortOptions {
  order: DealSortOrder;
  referenceTimestamp: number;
}

function compareAttentionPriority(
  left: Deal,
  right: Deal,
  referenceTimestamp: number,
): number {
  const leftPriority =
    left.nextFollowUpAt === null
      ? 3
      : isOverdue(left, referenceTimestamp)
        ? 0
        : getLocalCalendarDayDifference(
              left.nextFollowUpAt,
              referenceTimestamp,
            ) === 0
          ? 1
          : 2;
  const rightPriority =
    right.nextFollowUpAt === null
      ? 3
      : isOverdue(right, referenceTimestamp)
        ? 0
        : getLocalCalendarDayDifference(
              right.nextFollowUpAt,
              referenceTimestamp,
            ) === 0
          ? 1
          : 2;
  if (leftPriority !== rightPriority) return leftPriority - rightPriority;

  if (left.nextFollowUpAt !== null && right.nextFollowUpAt !== null) {
    const calendarDayDifference = getLocalCalendarDayDifference(
      left.nextFollowUpAt,
      right.nextFollowUpAt,
    );
    if (calendarDayDifference !== 0) {
      return calendarDayDifference;
    }
  } else if (left.nextFollowUpAt === null && right.nextFollowUpAt !== null) {
    return 1;
  } else if (left.nextFollowUpAt !== null && right.nextFollowUpAt === null) {
    return -1;
  }

  return right.value - left.value || left.id.localeCompare(right.id);
}

export function sortDeals(
  deals: readonly Deal[],
  { order, referenceTimestamp }: DealSortOptions,
): Deal[] {
  return [...deals].sort((left, right) => {
    switch (order) {
      case 'attention_priority':
        return compareAttentionPriority(left, right, referenceTimestamp);
      case 'updated_asc':
        return (
          left.updatedAt - right.updatedAt || left.id.localeCompare(right.id)
        );
      case 'value_desc':
        return right.value - left.value || left.id.localeCompare(right.id);
      case 'value_asc':
        return left.value - right.value || left.id.localeCompare(right.id);
      case 'name_asc':
        return (
          left.company.localeCompare(right.company) ||
          left.id.localeCompare(right.id)
        );
      case 'updated_desc':
        return (
          right.updatedAt - left.updatedAt || left.id.localeCompare(right.id)
        );
    }
  });
}
