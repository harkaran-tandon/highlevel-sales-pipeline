import { describe, expect, it } from 'vitest';
import {
  CURRENT_USER_ID,
  DEAL_STAGE_BY_ID,
  DEAL_STAGES,
  DEFAULT_DATASET_SIZE,
  DEFAULT_REFERENCE_TIMESTAMP,
  STAGE_DISTRIBUTION,
} from '../constants';
import { generateDeals } from '../data/generateDeals';
import { OWNERS } from '../data/owners';
import {
  getFollowUpLabel,
  getLocalCalendarDayDifference,
  getLocalDayStart,
  getNextLocalDayStart,
  isDueToday,
  isOpenDeal,
  isMyNeedsAttention,
  isNeedsAttention,
  isOverdue,
  isStagnant,
  isUpdatedToday,
} from '../utils/dealDates';
import { filterDeals, type DealFilters } from '../utils/dealFilters';
import { sortDeals } from '../utils/dealSorting';
import { calculatePipelineMetrics } from '../utils/pipelineMetrics';
import type { Deal } from '../types';

const REFERENCE = new Date(2026, 10, 26, 12, 0, 0).getTime();

function localDateOffset(days: number, hour = 12): number {
  const date = new Date(REFERENCE);
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
}

function makeDeal(overrides: Partial<Deal> = {}): Deal {
  return {
    id: 'OP-000001',
    name: 'Regional platform rollout',
    company: 'Northstar Systems',
    ownerId: CURRENT_USER_ID,
    value: 25_000,
    stage: 'new_lead',
    createdAt: localDateOffset(-90),
    updatedAt: localDateOffset(-5),
    nextFollowUpAt: localDateOffset(0, 9),
    updatedBy: CURRENT_USER_ID,
    version: 1,
    ...overrides,
  };
}

describe('deterministic deal generation', () => {
  const defaultDeals = generateDeals({
    referenceTimestamp: DEFAULT_REFERENCE_TIMESTAMP,
  });

  it('creates exactly 50,000 deals with the requested stage distribution', () => {
    expect(defaultDeals).toHaveLength(DEFAULT_DATASET_SIZE);
    for (const stage of DEAL_STAGES) {
      expect(
        defaultDeals.filter((deal) => deal.stage === stage.id),
      ).toHaveLength(STAGE_DISTRIBUTION[stage.id]);
    }
  });

  it('defines exactly 20 owners and every generated reference is valid', () => {
    expect(OWNERS).toHaveLength(20);
    const ownerIds = new Set(OWNERS.map((owner) => owner.id));
    expect(defaultDeals.every((deal) => ownerIds.has(deal.ownerId))).toBe(true);
    expect(defaultDeals.every((deal) => ownerIds.has(deal.updatedBy))).toBe(
      true,
    );
  });

  it('generates unique IDs, whole-dollar values, and version 1 records', () => {
    const ids = new Set(defaultDeals.map((deal) => deal.id));
    expect(ids.size).toBe(DEFAULT_DATASET_SIZE);
    expect(
      defaultDeals.every(
        (deal) => Number.isSafeInteger(deal.value) && deal.value >= 0,
      ),
    ).toBe(true);
    expect(defaultDeals.every((deal) => deal.version === 1)).toBe(true);
  });

  it('keeps timestamps valid and creation no later than update or reference', () => {
    expect(
      defaultDeals.every(
        (deal) =>
          Number.isFinite(deal.createdAt) &&
          Number.isFinite(deal.updatedAt) &&
          deal.createdAt <= deal.updatedAt &&
          deal.updatedAt <= DEFAULT_REFERENCE_TIMESTAMP &&
          (deal.nextFollowUpAt === null ||
            Number.isFinite(deal.nextFollowUpAt)),
      ),
    ).toBe(true);
  });

  it('creates varied owner workloads and realistic attention cohorts', () => {
    const metrics = calculatePipelineMetrics(
      defaultDeals,
      DEFAULT_REFERENCE_TIMESTAMP,
    );
    const currentUserDeals = defaultDeals.filter(
      (deal) => deal.ownerId === CURRENT_USER_ID,
    );
    const dueTodayCount = currentUserDeals.filter((deal) =>
      isDueToday(deal, DEFAULT_REFERENCE_TIMESTAMP),
    ).length;
    const ownerVolumes = OWNERS.map(
      (owner) =>
        defaultDeals.filter((deal) => deal.ownerId === owner.id).length,
    );
    const openDeals = defaultDeals.filter(isOpenDeal);
    const missingFollowUpRate =
      openDeals.filter((deal) => deal.nextFollowUpAt === null).length /
      openDeals.length;
    const overdueAges = openDeals.flatMap((deal) => {
      if (
        !isOverdue(deal, DEFAULT_REFERENCE_TIMESTAMP) ||
        deal.nextFollowUpAt === null
      ) {
        return [];
      }
      return [
        Math.abs(
          getLocalCalendarDayDifference(
            deal.nextFollowUpAt,
            DEFAULT_REFERENCE_TIMESTAMP,
          ),
        ),
      ];
    });
    const overdueBuckets = [
      overdueAges.filter((days) => days <= 7).length,
      overdueAges.filter((days) => days >= 8 && days <= 21).length,
      overdueAges.filter((days) => days >= 22 && days <= 60).length,
      overdueAges.filter((days) => days >= 61).length,
    ];
    const upcomingDays = new Set(
      openDeals.flatMap((deal) => {
        const followUpAt = deal.nextFollowUpAt;
        return followUpAt !== null && followUpAt > DEFAULT_REFERENCE_TIMESTAMP
          ? [
              getLocalCalendarDayDifference(
                followUpAt,
                DEFAULT_REFERENCE_TIMESTAMP,
              ),
            ]
          : [];
      }),
    );

    expect(metrics.currentUserOverdueCount).toBeGreaterThanOrEqual(35);
    expect(metrics.currentUserOverdueCount).toBeLessThanOrEqual(65);
    expect(dueTodayCount).toBeGreaterThanOrEqual(15);
    expect(dueTodayCount).toBeLessThanOrEqual(35);
    expect(metrics.currentUserNeedsAttentionCount).toBeGreaterThanOrEqual(50);
    expect(metrics.currentUserNeedsAttentionCount).toBeLessThanOrEqual(100);
    expect(metrics.stagnantOpenDealCount).toBeGreaterThanOrEqual(8_000);
    expect(metrics.stagnantOpenDealCount).toBeLessThanOrEqual(12_000);
    expect(Math.min(...ownerVolumes)).toBeLessThan(2_300);
    expect(Math.max(...ownerVolumes)).toBeGreaterThan(2_700);
    expect(
      Math.max(...ownerVolumes) - Math.min(...ownerVolumes),
    ).toBeGreaterThan(500);
    expect(missingFollowUpRate).toBeGreaterThanOrEqual(0.19);
    expect(missingFollowUpRate).toBeLessThanOrEqual(0.21);
    expect(overdueBuckets.every((count) => count > 0)).toBe(true);
    expect(overdueBuckets[0]).toBeGreaterThan(overdueBuckets[1]);
    expect(upcomingDays.size).toBeGreaterThanOrEqual(300);
    expect(metrics.totalOpenPipelineValue).toBe(
      openDeals.reduce((total, deal) => total + deal.value, 0),
    );
  });

  it('uses stage-dependent update, creation, and value cohorts', () => {
    const openStages = DEAL_STAGES.filter(
      ({ id }) => DEAL_STAGE_BY_ID.get(id)?.isOpen,
    );
    const stagnantRates: number[] = [];
    const updatedTodayRates: number[] = [];
    const creationAges: number[] = [];

    for (const { id } of openStages) {
      const stageDeals = defaultDeals.filter((deal) => deal.stage === id);
      stagnantRates.push(
        stageDeals.filter((deal) =>
          isStagnant(deal, DEFAULT_REFERENCE_TIMESTAMP),
        ).length / stageDeals.length,
      );
      updatedTodayRates.push(
        stageDeals.filter((deal) =>
          isUpdatedToday(deal, DEFAULT_REFERENCE_TIMESTAMP),
        ).length / stageDeals.length,
      );
      creationAges.push(
        stageDeals.reduce(
          (total, deal) =>
            total +
            (DEFAULT_REFERENCE_TIMESTAMP - deal.createdAt) /
              (24 * 60 * 60 * 1000),
          0,
        ) / stageDeals.length,
      );
    }

    for (let index = 1; index < openStages.length; index += 1) {
      expect(stagnantRates[index - 1]).toBeGreaterThan(stagnantRates[index]);
      expect(creationAges[index - 1]).toBeLessThan(creationAges[index]);
    }
    expect(updatedTodayRates[0]).toBeLessThan(updatedTodayRates.at(-1) ?? 0);

    const valueBands = [
      defaultDeals.filter((deal) => deal.value < 50_000).length,
      defaultDeals.filter(
        (deal) => deal.value >= 50_000 && deal.value < 200_000,
      ).length,
      defaultDeals.filter(
        (deal) => deal.value >= 200_000 && deal.value < 750_000,
      ).length,
      defaultDeals.filter((deal) => deal.value >= 750_000).length,
    ].map((count) => count / defaultDeals.length);

    expect(valueBands[0]).toBeGreaterThanOrEqual(0.55);
    expect(valueBands[0]).toBeLessThanOrEqual(0.65);
    expect(valueBands[1]).toBeGreaterThanOrEqual(0.25);
    expect(valueBands[1]).toBeLessThanOrEqual(0.35);
    expect(valueBands[2]).toBeGreaterThanOrEqual(0.07);
    expect(valueBands[2]).toBeLessThanOrEqual(0.105);
    expect(valueBands[3]).toBeGreaterThanOrEqual(0.015);
    expect(valueBands[3]).toBeLessThanOrEqual(0.025);
  });

  it('is deterministic for identical seed, size, and reference timestamp inputs', () => {
    const options = { size: 120, seed: 73, referenceTimestamp: REFERENCE };
    expect(generateDeals(options)).toEqual(generateDeals(options));
  });

  it('distributes custom sizes proportionally without losing records', () => {
    const customDeals = generateDeals({
      size: 137,
      seed: 9,
      referenceTimestamp: REFERENCE,
    });
    expect(customDeals).toHaveLength(137);
    expect(
      DEAL_STAGES.reduce(
        (total, stage) =>
          total + customDeals.filter((deal) => deal.stage === stage.id).length,
        0,
      ),
    ).toBe(137);
  });

  it('rejects invalid dataset sizes and non-finite inputs', () => {
    expect(() => generateDeals({ size: -1 })).toThrow(RangeError);
    expect(() => generateDeals({ size: 1.5 })).toThrow(RangeError);
    expect(() => generateDeals({ seed: Number.NaN })).toThrow(RangeError);
    expect(() =>
      generateDeals({ referenceTimestamp: Number.POSITIVE_INFINITY }),
    ).toThrow(RangeError);
  });
});

describe('deal date classifications', () => {
  it('classifies open deals by local follow-up calendar date', () => {
    const overdue = makeDeal({ nextFollowUpAt: localDateOffset(-1, 23) });
    const today = makeDeal({ nextFollowUpAt: localDateOffset(0, 0) });
    const upcoming = makeDeal({ nextFollowUpAt: localDateOffset(1, 0) });

    expect(isOverdue(overdue, REFERENCE)).toBe(true);
    expect(isDueToday(overdue, REFERENCE)).toBe(false);
    expect(isDueToday(today, REFERENCE)).toBe(true);
    expect(isOverdue(today, REFERENCE)).toBe(false);
    expect(isNeedsAttention(today, REFERENCE)).toBe(true);
    expect(isNeedsAttention(upcoming, REFERENCE)).toBe(false);
  });

  it('excludes closed deals from attention, overdue, due-today, and stagnant views', () => {
    const won = makeDeal({
      stage: 'won',
      updatedAt: REFERENCE - 60 * 24 * 60 * 60 * 1000,
      nextFollowUpAt: localDateOffset(-4),
    });
    const lost = makeDeal({
      stage: 'lost',
      updatedAt: REFERENCE - 60 * 24 * 60 * 60 * 1000,
      nextFollowUpAt: localDateOffset(0),
    });

    expect(isOpenDeal(won)).toBe(false);
    expect(isNeedsAttention(won, REFERENCE)).toBe(false);
    expect(isOverdue(won, REFERENCE)).toBe(false);
    expect(isDueToday(lost, REFERENCE)).toBe(false);
    expect(isStagnant(lost, REFERENCE)).toBe(false);
    expect(getFollowUpLabel(won, REFERENCE).text).toBe('Closed');
  });

  it('uses local calendar boundaries for Updated Today', () => {
    const todayAtStart = makeDeal({
      updatedAt: getLocalDayStart(REFERENCE) + 1,
    });
    const yesterdayAtEnd = makeDeal({
      updatedAt: getLocalDayStart(REFERENCE) - 1,
    });
    expect(isUpdatedToday(todayAtStart, REFERENCE)).toBe(true);
    expect(isUpdatedToday(yesterdayAtEnd, REFERENCE)).toBe(false);
  });

  it('computes the next local midnight across month, year, and DST boundaries', () => {
    const monthEnd = new Date(2026, 0, 31, 14).getTime();
    const yearEnd = new Date(2026, 11, 31, 14).getTime();
    const beforeSpringDst = new Date(2026, 2, 8, 1, 30).getTime();
    const nextSpringDay = new Date(2026, 2, 9, 1, 30).getTime();

    expect(new Date(getNextLocalDayStart(monthEnd)).toDateString()).toBe(
      new Date(2026, 1, 1).toDateString(),
    );
    expect(new Date(getNextLocalDayStart(yearEnd)).toDateString()).toBe(
      new Date(2027, 0, 1).toDateString(),
    );
    expect(getLocalCalendarDayDifference(nextSpringDay, beforeSpringDst)).toBe(
      1,
    );
    expect(getNextLocalDayStart(beforeSpringDst)).toBe(
      getLocalDayStart(nextSpringDay),
    );
  });

  it('measures calendar differences without assuming 24-hour local days', () => {
    const startOfToday = getLocalDayStart(REFERENCE);
    const yesterdayEnd = startOfToday - 1;
    const tomorrowStart = localDateOffset(1, 0);

    expect(getLocalCalendarDayDifference(yesterdayEnd, REFERENCE)).toBe(-1);
    expect(getLocalCalendarDayDifference(tomorrowStart, REFERENCE)).toBe(1);
  });

  it('classifies the exact 30-day stagnant threshold', () => {
    const threshold = REFERENCE - 30 * 24 * 60 * 60 * 1000;
    expect(isStagnant(makeDeal({ updatedAt: threshold }), REFERENCE)).toBe(
      true,
    );
    expect(isStagnant(makeDeal({ updatedAt: threshold + 1 }), REFERENCE)).toBe(
      false,
    );
  });

  it('returns human-friendly labels and exact dates', () => {
    const overdue = getFollowUpLabel(
      makeDeal({ nextFollowUpAt: localDateOffset(-4) }),
      REFERENCE,
    );
    const dueToday = getFollowUpLabel(
      makeDeal({ nextFollowUpAt: localDateOffset(0) }),
      REFERENCE,
    );
    const tomorrow = getFollowUpLabel(
      makeDeal({ nextFollowUpAt: localDateOffset(1) }),
      REFERENCE,
    );
    const future = getFollowUpLabel(
      makeDeal({ nextFollowUpAt: localDateOffset(9) }),
      REFERENCE,
    );
    const none = getFollowUpLabel(
      makeDeal({ nextFollowUpAt: null }),
      REFERENCE,
    );

    expect(overdue.text).toBe('4 days overdue');
    expect(overdue.exactDate).toBe('November 22, 2026');
    expect(dueToday.text).toBe('Due today');
    expect(tomorrow.text).toBe('Tomorrow');
    expect(future.text).toBe('Dec 5');
    expect(none.text).toBe('No follow-up');
  });

  it('scopes My Needs Attention to the selected current user', () => {
    const currentUserDeal = makeDeal({
      nextFollowUpAt: localDateOffset(-1),
    });
    const teammateDeal = makeDeal({
      ownerId: OWNERS[1].id,
      nextFollowUpAt: localDateOffset(-1),
    });

    expect(
      isMyNeedsAttention(currentUserDeal, CURRENT_USER_ID, REFERENCE),
    ).toBe(true);
    expect(isMyNeedsAttention(teammateDeal, CURRENT_USER_ID, REFERENCE)).toBe(
      false,
    );
  });
});

describe('deal filtering, sorting, and metrics', () => {
  const overdueEarlier = makeDeal({
    id: 'OP-000003',
    value: 40_000,
    nextFollowUpAt: localDateOffset(-3, 10),
  });
  const overdueLater = makeDeal({
    id: 'OP-000002',
    value: 90_000,
    nextFollowUpAt: localDateOffset(-1, 10),
  });
  const dueTodayLower = makeDeal({
    id: 'OP-000005',
    value: 10_000,
    nextFollowUpAt: localDateOffset(0, 8),
  });
  const dueTodayHigher = makeDeal({
    id: 'OP-000004',
    value: 20_000,
    nextFollowUpAt: localDateOffset(0, 8),
  });
  const dueTodaySameValueLowerId = makeDeal({
    id: 'OP-000001',
    value: 20_000,
    nextFollowUpAt: localDateOffset(0, 8),
  });
  const upcoming = makeDeal({
    id: 'OP-000006',
    nextFollowUpAt: localDateOffset(1, 8),
  });
  const noFollowUp = makeDeal({
    id: 'OP-000007',
    nextFollowUpAt: null,
  });
  const teamDeal = makeDeal({
    id: 'OP-000008',
    company: 'Cedar Systems',
    ownerId: OWNERS[1].id,
    nextFollowUpAt: localDateOffset(-1),
  });
  const closedDeal = makeDeal({
    id: 'OP-000009',
    stage: 'won',
    nextFollowUpAt: null,
  });
  const testDeals = [
    dueTodayLower,
    overdueLater,
    noFollowUp,
    dueTodayHigher,
    teamDeal,
    upcoming,
    closedDeal,
    overdueEarlier,
    dueTodaySameValueLowerId,
  ];

  it('sorts attention priority by overdue, date, value, ID, then upcoming and no date', () => {
    const sorted = sortDeals(testDeals, {
      order: 'attention_priority',
      referenceTimestamp: REFERENCE,
    });
    expect(sorted.map((deal) => deal.id)).toEqual([
      overdueEarlier.id,
      overdueLater.id,
      teamDeal.id,
      dueTodaySameValueLowerId.id,
      dueTodayHigher.id,
      dueTodayLower.id,
      upcoming.id,
      noFollowUp.id,
      closedDeal.id,
    ]);
  });

  it('uses deal value instead of time-of-day when follow-ups share a calendar date', () => {
    const lowerValue = makeDeal({
      id: 'OP-000010',
      nextFollowUpAt: localDateOffset(-2, 8),
      value: 10_000,
    });
    const higherValue = makeDeal({
      id: 'OP-000011',
      nextFollowUpAt: localDateOffset(-2, 17),
      value: 20_000,
    });
    const earlierDate = makeDeal({
      id: 'OP-000012',
      nextFollowUpAt: localDateOffset(-3, 23),
      value: 1_000,
    });

    expect(
      sortDeals([lowerValue, higherValue, earlierDate], {
        order: 'attention_priority',
        referenceTimestamp: REFERENCE,
      }).map((deal) => deal.id),
    ).toEqual([earlierDate.id, higherValue.id, lowerValue.id]);
  });

  it('returns a sorted copy without mutating its input', () => {
    const input = [...testDeals];
    const originalOrder = input.map((deal) => deal.id);

    const sorted = sortDeals(input, {
      order: 'value_desc',
      referenceTimestamp: REFERENCE,
    });

    expect(input.map((deal) => deal.id)).toEqual(originalOrder);
    expect(sorted).not.toBe(input);
  });

  it('combines current-user view, search, stage, and follow-up filters', () => {
    const filters: DealFilters = {
      view: 'needs_attention',
      currentUserId: CURRENT_USER_ID,
      referenceTimestamp: REFERENCE,
      search: 'Northstar',
      stage: 'new_lead',
      followUp: 'due_today',
      lastUpdated: 'all',
    };
    expect(filterDeals(testDeals, filters)).toEqual([
      dueTodayLower,
      dueTodayHigher,
      dueTodaySameValueLowerId,
    ]);
  });

  it('includes teammate matches in All Deals but only the current owner in My Deals', () => {
    const allDeals = filterDeals(testDeals, {
      view: 'all_deals',
      currentUserId: CURRENT_USER_ID,
      referenceTimestamp: REFERENCE,
      search: 'cedar',
    });
    const myDeals = filterDeals(testDeals, {
      view: 'my_deals',
      currentUserId: CURRENT_USER_ID,
      referenceTimestamp: REFERENCE,
      search: 'cedar',
    });

    expect(allDeals).toEqual([teamDeal]);
    expect(myDeals).toEqual([]);
  });

  it('includes closed deals updated today but excludes them from stagnant results', () => {
    const closedToday = makeDeal({
      id: 'OP-000010',
      stage: 'won',
      updatedAt: localDateOffset(0, 8),
      nextFollowUpAt: null,
    });
    const oldOpen = makeDeal({
      id: 'OP-000011',
      updatedAt: REFERENCE - 45 * 24 * 60 * 60 * 1000,
      nextFollowUpAt: null,
    });
    const oldClosed = makeDeal({
      id: 'OP-000012',
      stage: 'lost',
      updatedAt: REFERENCE - 90 * 24 * 60 * 60 * 1000,
      nextFollowUpAt: null,
    });

    expect(
      filterDeals([closedToday, oldOpen, oldClosed], {
        view: 'updated_today',
        referenceTimestamp: REFERENCE,
      }),
    ).toContain(closedToday);
    expect(
      filterDeals([closedToday, oldOpen, oldClosed], {
        view: 'all_deals',
        referenceTimestamp: REFERENCE,
        lastUpdated: 'stagnant',
      }),
    ).toEqual([oldOpen]);
  });

  it('calculates full-dataset pipeline metrics and excludes closed value', () => {
    const deals = [
      overdueEarlier,
      dueTodayLower,
      upcoming,
      noFollowUp,
      makeDeal({
        id: 'OP-000020',
        ownerId: OWNERS[1].id,
        nextFollowUpAt: localDateOffset(-1),
      }),
      closedDeal,
    ];
    const metrics = calculatePipelineMetrics(deals, REFERENCE);

    expect(metrics.totalDeals).toBe(6);
    expect(metrics.totalOpenDeals).toBe(5);
    expect(metrics.totalOpenPipelineValue).toBe(
      overdueEarlier.value +
        dueTodayLower.value +
        upcoming.value +
        noFollowUp.value +
        25_000,
    );
    expect(metrics.stageCounts.new_lead).toBe(5);
    expect(metrics.stageCounts.won).toBe(1);
    expect(metrics.currentUserNeedsAttentionCount).toBe(2);
    expect(metrics.currentUserOverdueCount).toBe(1);
  });
});
