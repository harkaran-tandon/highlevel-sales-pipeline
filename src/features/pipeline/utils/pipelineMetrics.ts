import { CURRENT_USER_ID, DEAL_STAGES } from '../constants';
import {
  isMyNeedsAttention,
  isOpenDeal,
  isOverdue,
  isStagnant,
  isUpdatedToday,
} from './dealDates';
import type { Deal, DealStage } from '../types';

export interface PipelineMetrics {
  totalDeals: number;
  totalOpenDeals: number;
  totalOpenPipelineValue: number;
  stageCounts: Record<DealStage, number>;
  currentUserNeedsAttentionCount: number;
  currentUserOverdueCount: number;
  stagnantOpenDealCount: number;
  updatedTodayCount: number;
}

export function calculatePipelineMetrics(
  deals: readonly Deal[],
  referenceTimestamp: number,
  currentUserId = CURRENT_USER_ID,
): PipelineMetrics {
  const stageCounts = Object.fromEntries(
    DEAL_STAGES.map(({ id }) => [id, 0]),
  ) as Record<DealStage, number>;
  let totalOpenDeals = 0;
  let totalOpenPipelineValue = 0;
  let currentUserNeedsAttentionCount = 0;
  let currentUserOverdueCount = 0;
  let stagnantOpenDealCount = 0;
  let updatedTodayCount = 0;

  for (const deal of deals) {
    stageCounts[deal.stage] += 1;
    if (isOpenDeal(deal)) {
      totalOpenDeals += 1;
      totalOpenPipelineValue += deal.value;
      if (isStagnant(deal, referenceTimestamp)) stagnantOpenDealCount += 1;
      if (
        isOverdue(deal, referenceTimestamp) &&
        deal.ownerId === currentUserId
      ) {
        currentUserOverdueCount += 1;
      }
      if (isMyNeedsAttention(deal, currentUserId, referenceTimestamp)) {
        currentUserNeedsAttentionCount += 1;
      }
    }
    if (isUpdatedToday(deal, referenceTimestamp)) updatedTodayCount += 1;
  }

  return {
    totalDeals: deals.length,
    totalOpenDeals,
    totalOpenPipelineValue,
    stageCounts,
    currentUserNeedsAttentionCount,
    currentUserOverdueCount,
    stagnantOpenDealCount,
    updatedTodayCount,
  };
}
