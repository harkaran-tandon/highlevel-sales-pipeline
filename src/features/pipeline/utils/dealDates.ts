import { DEAL_STAGE_BY_ID, STAGNANT_AFTER_DAYS } from '../constants';
import type { Deal } from '../types';

export type FollowUpLabelKind =
  'overdue' | 'due-today' | 'upcoming' | 'missing' | 'closed';

export interface FollowUpLabel {
  text: string;
  kind: FollowUpLabelKind;
  exactDate: string | null;
}

export function getLocalDayStart(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function getNextLocalDayStart(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(24, 0, 0, 0);
  return date.getTime();
}

function getLocalDayStartOffset(timestamp: number, days: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

function getLocalCalendarDayOrdinal(timestamp: number): number {
  const date = new Date(timestamp);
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

export function getLocalCalendarDayDifference(
  timestamp: number,
  referenceTimestamp: number,
): number {
  return (
    getLocalCalendarDayOrdinal(timestamp) -
    getLocalCalendarDayOrdinal(referenceTimestamp)
  );
}

export function isOpenDeal(deal: Deal): boolean {
  return DEAL_STAGE_BY_ID.get(deal.stage)?.isOpen ?? false;
}

export function isUpdatedToday(
  deal: Deal,
  referenceTimestamp: number,
): boolean {
  return (
    getLocalDayStart(deal.updatedAt) === getLocalDayStart(referenceTimestamp)
  );
}

export function isOverdue(deal: Deal, referenceTimestamp: number): boolean {
  return (
    isOpenDeal(deal) &&
    deal.nextFollowUpAt !== null &&
    getLocalCalendarDayDifference(deal.nextFollowUpAt, referenceTimestamp) < 0
  );
}

export function isDueToday(deal: Deal, referenceTimestamp: number): boolean {
  return (
    isOpenDeal(deal) &&
    deal.nextFollowUpAt !== null &&
    getLocalCalendarDayDifference(deal.nextFollowUpAt, referenceTimestamp) === 0
  );
}

export function isNeedsAttention(
  deal: Deal,
  referenceTimestamp: number,
): boolean {
  return (
    isOpenDeal(deal) &&
    deal.nextFollowUpAt !== null &&
    getLocalCalendarDayDifference(deal.nextFollowUpAt, referenceTimestamp) <= 0
  );
}

export function isMyNeedsAttention(
  deal: Deal,
  currentUserId: string,
  referenceTimestamp: number,
): boolean {
  return (
    deal.ownerId === currentUserId && isNeedsAttention(deal, referenceTimestamp)
  );
}

export function isStagnant(deal: Deal, referenceTimestamp: number): boolean {
  return (
    isOpenDeal(deal) &&
    deal.updatedAt <=
      referenceTimestamp - STAGNANT_AFTER_DAYS * 24 * 60 * 60 * 1000
  );
}

export function getFollowUpLabel(
  deal: Deal,
  referenceTimestamp: number,
  locale = 'en-US',
): FollowUpLabel {
  if (!isOpenDeal(deal)) {
    return { text: 'Closed', kind: 'closed', exactDate: null };
  }
  if (deal.nextFollowUpAt === null) {
    return { text: 'No follow-up', kind: 'missing', exactDate: null };
  }

  const exactDate = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(deal.nextFollowUpAt);
  const dayDifference = getLocalCalendarDayDifference(
    deal.nextFollowUpAt,
    referenceTimestamp,
  );

  if (dayDifference < 0) {
    const overdueDays = Math.abs(dayDifference);
    return {
      text: `${overdueDays} ${overdueDays === 1 ? 'day' : 'days'} overdue`,
      kind: 'overdue',
      exactDate,
    };
  }
  if (dayDifference === 0) {
    return { text: 'Due today', kind: 'due-today', exactDate };
  }
  if (dayDifference === 1) {
    return { text: 'Tomorrow', kind: 'upcoming', exactDate };
  }

  const label = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
  }).format(deal.nextFollowUpAt);
  return { text: label, kind: 'upcoming', exactDate };
}

export function getLocalUpdatedTodayStart(referenceTimestamp: number): number {
  return getLocalDayStart(referenceTimestamp);
}

export function getLocalWeekStart(referenceTimestamp: number): number {
  return getLocalDayStartOffset(referenceTimestamp, -7);
}
