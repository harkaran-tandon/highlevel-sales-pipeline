import { CURRENT_USER_ID } from '../constants';
import {
  isDueToday,
  isMyNeedsAttention,
  isOpenDeal,
  isOverdue,
  isStagnant,
  isUpdatedToday,
  getLocalWeekStart,
  getLocalCalendarDayDifference,
} from './dealDates';
import type { Deal, DealStage } from '../types';

export type DealView =
  'needs_attention' | 'all_deals' | 'my_deals' | 'updated_today';
export type StageFilter = 'all' | 'open' | DealStage;
export type FollowUpFilter =
  'all' | 'overdue' | 'due_today' | 'upcoming' | 'none';
export type LastUpdatedFilter = 'all' | 'today' | 'week' | 'stagnant';

export interface DealFilters {
  view: DealView;
  currentUserId?: string;
  referenceTimestamp: number;
  search?: string;
  stage?: StageFilter;
  ownerId?: string | 'all';
  followUp?: FollowUpFilter;
  lastUpdated?: LastUpdatedFilter;
  ownerNames?: ReadonlyMap<string, string>;
}

export function matchesDealFilters(deal: Deal, filters: DealFilters): boolean {
  const currentUserId = filters.currentUserId ?? CURRENT_USER_ID;

  if (
    filters.view === 'needs_attention' &&
    !isMyNeedsAttention(deal, currentUserId, filters.referenceTimestamp)
  ) {
    return false;
  }
  if (filters.view === 'my_deals' && deal.ownerId !== currentUserId) {
    return false;
  }
  if (
    filters.view === 'updated_today' &&
    !isUpdatedToday(deal, filters.referenceTimestamp)
  ) {
    return false;
  }

  const query = filters.search?.trim().toLocaleLowerCase();
  if (
    query &&
    !`${deal.name} ${deal.company} ${deal.id} ${filters.ownerNames?.get(deal.ownerId) ?? ''}`
      .toLocaleLowerCase()
      .includes(query)
  ) {
    return false;
  }

  const stage = filters.stage ?? 'all';
  if (stage === 'open' && !isOpenDeal(deal)) return false;
  if (stage !== 'all' && stage !== 'open' && deal.stage !== stage) {
    return false;
  }

  if (filters.ownerId && filters.ownerId !== 'all') {
    if (deal.ownerId !== filters.ownerId) return false;
  }

  const followUp = filters.followUp ?? 'all';
  if (followUp === 'overdue' && !isOverdue(deal, filters.referenceTimestamp)) {
    return false;
  }
  if (
    followUp === 'due_today' &&
    !isDueToday(deal, filters.referenceTimestamp)
  ) {
    return false;
  }
  if (
    followUp === 'upcoming' &&
    (!isOpenDeal(deal) ||
      deal.nextFollowUpAt === null ||
      getLocalCalendarDayDifference(
        deal.nextFollowUpAt,
        filters.referenceTimestamp,
      ) <= 0)
  ) {
    return false;
  }
  if (followUp === 'none' && deal.nextFollowUpAt !== null) return false;

  const lastUpdated = filters.lastUpdated ?? 'all';
  if (
    lastUpdated === 'today' &&
    !isUpdatedToday(deal, filters.referenceTimestamp)
  ) {
    return false;
  }
  if (
    lastUpdated === 'week' &&
    deal.updatedAt < getLocalWeekStart(filters.referenceTimestamp)
  ) {
    return false;
  }
  if (
    lastUpdated === 'stagnant' &&
    !isStagnant(deal, filters.referenceTimestamp)
  ) {
    return false;
  }

  return true;
}

export function filterDeals(
  deals: readonly Deal[],
  filters: DealFilters,
): Deal[] {
  return deals.filter((deal) => matchesDealFilters(deal, filters));
}
