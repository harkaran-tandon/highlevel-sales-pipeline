import {
  DEFAULT_DATASET_SIZE,
  DEFAULT_RANDOM_SEED,
  DEFAULT_REFERENCE_TIMESTAMP,
  DEAL_STAGE_BY_ID,
  DEAL_STAGES,
  STAGE_DISTRIBUTION,
} from '../constants';
import { OWNERS } from './owners';
import type { Deal, DealStage, Owner } from '../types';

const COMPANY_PREFIXES = [
  'Northstar',
  'Brightpath',
  'Cedar',
  'Meridian',
  'Juniper',
  'Harborstone',
  'Willow',
  'Alpine',
  'Lattice',
  'Oakwell',
  'NovoGrid',
  'Vela',
  'TerraForm',
  'BluePeak',
  'Evergreen',
  'Silverline',
  'Summit',
  'Clearwater',
  'Redwood',
  'Westbridge',
  'Pioneer',
  'Stonegate',
  'Cloudline',
  'Crescent',
  'Ironwood',
  'Fairview',
  'Highland',
  'Beacon',
  'Atlas',
  'Greenfield',
] as const;

const COMPANY_SUFFIXES = [
  'Systems',
  'Group',
  'Health',
  'Logistics',
  'Financial',
  'Energy',
  'Industries',
  'Partners',
  'Technologies',
  'Foods',
  'Retail',
  'Networks',
  'Manufacturing',
  'Services',
  'Commerce',
  'Security',
  'Materials',
  'Solutions',
] as const;

interface OpportunityType {
  name: string;
  valueScale: number;
}

const OPPORTUNITY_TYPES: readonly OpportunityType[] = [
  { name: 'Enterprise platform rollout', valueScale: 1.2 },
  { name: 'Annual software renewal', valueScale: 0.85 },
  { name: 'Cloud infrastructure migration', valueScale: 1.2 },
  { name: 'Analytics implementation', valueScale: 1 },
  { name: 'Security platform upgrade', valueScale: 1.15 },
  { name: 'CRM integration', valueScale: 1 },
  { name: 'Workflow automation', valueScale: 0.95 },
  { name: 'Multi-region deployment', valueScale: 1.2 },
  { name: 'Data warehouse modernization', valueScale: 1.15 },
  { name: 'Customer support platform', valueScale: 1 },
  { name: 'Finance systems integration', valueScale: 1.05 },
  { name: 'Supply chain visibility', valueScale: 1.1 },
  { name: 'Identity management rollout', valueScale: 1.05 },
  { name: 'Digital commerce platform', valueScale: 1.1 },
  { name: 'Contact center modernization', valueScale: 1.1 },
  { name: 'Workforce planning software', valueScale: 0.95 },
  { name: 'Operations platform expansion', valueScale: 1.05 },
  { name: 'Data governance program', valueScale: 1.05 },
  { name: 'Field service optimization', valueScale: 1 },
  { name: 'Supplier portal implementation', valueScale: 0.95 },
  { name: 'Business continuity planning', valueScale: 1 },
  { name: 'Product lifecycle management', valueScale: 1.1 },
  { name: 'Revenue operations tooling', valueScale: 0.95 },
  { name: 'Warehouse analytics rollout', valueScale: 1.05 },
  { name: 'Managed services agreement', valueScale: 1.1 },
  { name: 'Cloud security assessment', valueScale: 1.05 },
  { name: 'Customer data platform', valueScale: 1.05 },
  { name: 'Service desk consolidation', valueScale: 1 },
  { name: 'Payment processing upgrade', valueScale: 1.1 },
  { name: 'Regional network refresh', valueScale: 1.05 },
  { name: 'Document management rollout', valueScale: 0.95 },
  { name: 'Marketing automation suite', valueScale: 1 },
  { name: 'Procurement workflow redesign', valueScale: 1 },
  { name: 'Financial reporting platform', valueScale: 1.05 },
  { name: 'Application modernization', valueScale: 1.15 },
  { name: 'Data protection renewal', valueScale: 0.9 },
  { name: 'Partner portal expansion', valueScale: 1 },
  { name: 'Infrastructure support renewal', valueScale: 0.9 },
] as const;

type FollowUpKind = 'overdue' | 'today' | 'upcoming' | 'none';

interface WeightedRange {
  weight: number;
  minimum: number;
  maximum: number;
}

export interface GenerateDealsOptions {
  size?: number;
  seed?: number;
  referenceTimestamp?: number;
}

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function randomInteger(
  minimum: number,
  maximum: number,
  random: () => number,
): number {
  return minimum + Math.floor(random() * (maximum - minimum + 1));
}

function chooseWeightedRange(
  ranges: readonly WeightedRange[],
  random: () => number,
): number {
  const totalWeight = ranges.reduce((total, range) => total + range.weight, 0);
  let choice = random() * totalWeight;
  for (const range of ranges) {
    choice -= range.weight;
    if (choice < 0) {
      return randomInteger(range.minimum, range.maximum, random);
    }
  }
  const lastRange = ranges[ranges.length - 1];
  return lastRange
    ? randomInteger(lastRange.minimum, lastRange.maximum, random)
    : 0;
}

function shuffle<T>(values: T[], random: () => number): void {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [values[index], values[swapIndex]] = [values[swapIndex], values[index]];
  }
}

function allocateProportionally(
  total: number,
  weights: readonly number[],
): number[] {
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  const allocations = weights.map((weight, index) => {
    const exactCount = (total * weight) / weightTotal;
    const count = Math.floor(exactCount);
    return { index, count, remainder: exactCount - count };
  });
  let remaining =
    total - allocations.reduce((sum, allocation) => sum + allocation.count, 0);

  const byLargestRemainder = [...allocations].sort(
    (left, right) =>
      right.remainder - left.remainder || left.index - right.index,
  );
  for (const allocation of byLargestRemainder) {
    if (remaining === 0) break;
    allocation.count += 1;
    remaining -= 1;
  }

  return allocations.map(({ count }) => count);
}

function allocateStageCounts(size: number): Record<DealStage, number> {
  const counts = allocateProportionally(
    size,
    DEAL_STAGES.map(({ id }) => STAGE_DISTRIBUTION[id]),
  );
  return Object.fromEntries(
    DEAL_STAGES.map(({ id }, index) => [id, counts[index]]),
  ) as Record<DealStage, number>;
}

function createOwnerWeights(random: () => number): number[] {
  return OWNERS.map(() => 0.85 + random() * 0.3);
}

function createStageOwnerAssignments(
  stageCounts: Record<DealStage, number>,
  ownerWeights: readonly number[],
  random: () => number,
): {
  assignments: Map<DealStage, number[]>;
  openDealCounts: number[];
} {
  const assignments = new Map<DealStage, number[]>();
  const openDealCounts = Array.from({ length: OWNERS.length }, () => 0);

  for (const { id: stage } of DEAL_STAGES) {
    const ownerCounts = allocateProportionally(
      stageCounts[stage],
      ownerWeights,
    );
    const stageOwners: number[] = [];
    for (const [ownerIndex, count] of ownerCounts.entries()) {
      for (let index = 0; index < count; index += 1) {
        stageOwners.push(ownerIndex);
      }
      if (DEAL_STAGE_BY_ID.get(stage)?.isOpen) {
        openDealCounts[ownerIndex] += count;
      }
    }
    shuffle(stageOwners, random);
    assignments.set(stage, stageOwners);
  }

  return { assignments, openDealCounts };
}

function createOwnerFollowUpPlans(
  openDealCounts: readonly number[],
  random: () => number,
): FollowUpKind[][] {
  return openDealCounts.map((count) => {
    const overdueRate = 0.024 * (0.85 + random() * 0.3);
    const dueTodayRate = 0.012 * (0.85 + random() * 0.3);
    const overdueCount = Math.round(count * overdueRate);
    const dueTodayCount = Math.round(count * dueTodayRate);
    const noFollowUpCount = Math.round(count * 0.2);
    const upcomingCount =
      count - overdueCount - dueTodayCount - noFollowUpCount;
    const plan: FollowUpKind[] = [
      ...Array.from({ length: overdueCount }, () => 'overdue' as const),
      ...Array.from({ length: dueTodayCount }, () => 'today' as const),
      ...Array.from({ length: upcomingCount }, () => 'upcoming' as const),
      ...Array.from({ length: noFollowUpCount }, () => 'none' as const),
    ];
    shuffle(plan, random);
    return plan;
  });
}

function localDayStart(
  referenceTimestamp: number,
  daysFromReference: number,
): number {
  const date = new Date(referenceTimestamp);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + daysFromReference);
  return date.getTime();
}

function randomTimestampOnLocalDay(
  referenceTimestamp: number,
  daysFromReference: number,
  random: () => number,
): number {
  const start = localDayStart(referenceTimestamp, daysFromReference);
  const nextDay = localDayStart(referenceTimestamp, daysFromReference + 1);
  const latest = Math.min(nextDay - 1, referenceTimestamp);
  const range = Math.max(0, latest - start);
  return start + Math.floor(random() * (range + 1));
}

function chooseFollowUpDate(
  kind: FollowUpKind,
  referenceTimestamp: number,
  random: () => number,
): number | null {
  if (kind === 'none') return null;

  if (kind === 'overdue') {
    const daysOverdue = chooseWeightedRange(
      [
        { weight: 0.5, minimum: 1, maximum: 7 },
        { weight: 0.3, minimum: 8, maximum: 21 },
        { weight: 0.15, minimum: 22, maximum: 60 },
        { weight: 0.05, minimum: 61, maximum: 180 },
      ],
      random,
    );
    return randomTimestampOnLocalDay(referenceTimestamp, -daysOverdue, random);
  }

  if (kind === 'today') {
    return randomTimestampOnLocalDay(referenceTimestamp, 0, random);
  }

  const daysUntilFollowUp = chooseWeightedRange(
    [
      { weight: 0.2, minimum: 1, maximum: 1 },
      { weight: 0.3, minimum: 2, maximum: 7 },
      { weight: 0.25, minimum: 8, maximum: 30 },
      { weight: 0.18, minimum: 31, maximum: 120 },
      { weight: 0.07, minimum: 121, maximum: 365 },
    ],
    random,
  );
  return randomTimestampOnLocalDay(
    referenceTimestamp,
    daysUntilFollowUp,
    random,
  );
}

function stagnantRateForStage(stage: DealStage): number {
  switch (stage) {
    case 'new_lead':
      return 0.31;
    case 'contacted':
      return 0.27;
    case 'demo_done':
      return 0.23;
    case 'proposal_sent':
      return 0.21;
    case 'negotiation':
      return 0.19;
    case 'won':
      return 0.46;
    case 'lost':
      return 0.62;
  }
}

function todayActivityRateForStage(stage: DealStage): number {
  switch (stage) {
    case 'new_lead':
      return 0.08;
    case 'contacted':
      return 0.09;
    case 'demo_done':
      return 0.1;
    case 'proposal_sent':
      return 0.11;
    case 'negotiation':
      return 0.12;
    case 'won':
      return 0.08;
    case 'lost':
      return 0.04;
  }
}

function chooseUpdateAgeDays(stage: DealStage, random: () => number): number {
  if (random() < stagnantRateForStage(stage)) {
    return chooseWeightedRange(
      [
        { weight: 0.55, minimum: 31, maximum: 90 },
        { weight: 0.3, minimum: 91, maximum: 180 },
        { weight: 0.15, minimum: 181, maximum: 540 },
      ],
      random,
    );
  }

  if (random() < todayActivityRateForStage(stage)) return 0;
  if (random() < 0.42) return randomInteger(1, 7, random);
  return randomInteger(8, 29, random);
}

function creationLagDaysForStage(
  stage: DealStage,
  random: () => number,
): number {
  switch (stage) {
    case 'new_lead':
      return chooseWeightedRange(
        [
          { weight: 0.7, minimum: 0, maximum: 45 },
          { weight: 0.25, minimum: 46, maximum: 180 },
          { weight: 0.05, minimum: 181, maximum: 365 },
        ],
        random,
      );
    case 'contacted':
      return chooseWeightedRange(
        [
          { weight: 0.4, minimum: 1, maximum: 60 },
          { weight: 0.4, minimum: 61, maximum: 240 },
          { weight: 0.2, minimum: 241, maximum: 600 },
        ],
        random,
      );
    case 'demo_done':
      return chooseWeightedRange(
        [
          { weight: 0.25, minimum: 1, maximum: 60 },
          { weight: 0.45, minimum: 61, maximum: 240 },
          { weight: 0.3, minimum: 241, maximum: 700 },
        ],
        random,
      );
    case 'proposal_sent':
      return chooseWeightedRange(
        [
          { weight: 0.2, minimum: 1, maximum: 90 },
          { weight: 0.45, minimum: 91, maximum: 300 },
          { weight: 0.35, minimum: 301, maximum: 900 },
        ],
        random,
      );
    case 'negotiation':
      return chooseWeightedRange(
        [
          { weight: 0.15, minimum: 1, maximum: 90 },
          { weight: 0.45, minimum: 91, maximum: 365 },
          { weight: 0.4, minimum: 366, maximum: 1200 },
        ],
        random,
      );
    case 'won':
      return chooseWeightedRange(
        [
          { weight: 0.4, minimum: 1, maximum: 120 },
          { weight: 0.4, minimum: 121, maximum: 540 },
          { weight: 0.2, minimum: 541, maximum: 1200 },
        ],
        random,
      );
    case 'lost':
      return chooseWeightedRange(
        [
          { weight: 0.25, minimum: 1, maximum: 120 },
          { weight: 0.45, minimum: 121, maximum: 540 },
          { weight: 0.3, minimum: 541, maximum: 1500 },
        ],
        random,
      );
  }
}

function generateDealValue(
  type: OpportunityType,
  random: () => number,
): number {
  const band = random();
  let baseValue: number;
  if (band < 0.58) {
    baseValue = randomInteger(4_000, 45_000, random);
  } else if (band < 0.89) {
    baseValue = randomInteger(35_000, 180_000, random);
  } else if (band < 0.985) {
    baseValue = randomInteger(150_000, 750_000, random);
  } else {
    baseValue = randomInteger(750_000, 2_000_000, random);
  }
  return Math.round(baseValue * type.valueScale);
}

function createDeal(
  index: number,
  stage: DealStage,
  owner: Owner,
  followUpKind: FollowUpKind,
  referenceTimestamp: number,
  random: () => number,
): Deal {
  const updateAgeDays = chooseUpdateAgeDays(stage, random);
  const updatedAt = randomTimestampOnLocalDay(
    referenceTimestamp,
    -updateAgeDays,
    random,
  );
  const creationLagDays = creationLagDaysForStage(stage, random);
  const createdAt = Math.min(
    randomTimestampOnLocalDay(updatedAt, -creationLagDays, random),
    updatedAt,
  );
  const type =
    OPPORTUNITY_TYPES[Math.floor(random() * OPPORTUNITY_TYPES.length)];
  const companyPrefix =
    COMPANY_PREFIXES[Math.floor(random() * COMPANY_PREFIXES.length)];
  const companySuffix =
    COMPANY_SUFFIXES[Math.floor(random() * COMPANY_SUFFIXES.length)];
  const updatedBy = OWNERS[Math.floor(random() * OWNERS.length)];

  return {
    id: `OP-${String(index + 1).padStart(6, '0')}`,
    name: type.name,
    company: `${companyPrefix} ${companySuffix}`,
    ownerId: owner.id,
    value: generateDealValue(type, random),
    stage,
    createdAt,
    updatedAt,
    nextFollowUpAt: DEAL_STAGE_BY_ID.get(stage)?.isOpen
      ? chooseFollowUpDate(followUpKind, referenceTimestamp, random)
      : null,
    updatedBy: updatedBy.id,
    version: 1,
  };
}

export function generateDeals({
  size = DEFAULT_DATASET_SIZE,
  seed = DEFAULT_RANDOM_SEED,
  referenceTimestamp = DEFAULT_REFERENCE_TIMESTAMP,
}: GenerateDealsOptions = {}): Deal[] {
  if (!Number.isSafeInteger(size) || size < 0) {
    throw new RangeError('Dataset size must be a non-negative safe integer.');
  }
  if (!Number.isSafeInteger(seed)) {
    throw new RangeError('Random seed must be a safe integer.');
  }
  if (
    !Number.isSafeInteger(referenceTimestamp) ||
    !Number.isFinite(new Date(referenceTimestamp).getTime())
  ) {
    throw new RangeError(
      'Reference timestamp must be a valid epoch millisecond value.',
    );
  }

  const random = createRandom(seed);
  const stageCounts = allocateStageCounts(size);
  const ownerWeights = createOwnerWeights(random);
  const { assignments, openDealCounts } = createStageOwnerAssignments(
    stageCounts,
    ownerWeights,
    random,
  );
  const ownerFollowUpPlans = createOwnerFollowUpPlans(openDealCounts, random);
  const ownerFollowUpIndices = Array.from({ length: OWNERS.length }, () => 0);
  const deals: Deal[] = [];
  let index = 0;

  for (const { id: stage } of DEAL_STAGES) {
    const ownerAssignments = assignments.get(stage) ?? [];
    for (let stageIndex = 0; stageIndex < stageCounts[stage]; stageIndex += 1) {
      const ownerIndex = ownerAssignments[stageIndex];
      const owner = OWNERS[ownerIndex];
      if (!owner) {
        throw new Error(`Missing owner assignment for ${stage} deal.`);
      }

      let followUpKind: FollowUpKind = 'none';
      if (DEAL_STAGE_BY_ID.get(stage)?.isOpen) {
        const ownerFollowUpIndex = ownerFollowUpIndices[ownerIndex];
        followUpKind =
          ownerFollowUpPlans[ownerIndex]?.[ownerFollowUpIndex] ?? 'none';
        ownerFollowUpIndices[ownerIndex] += 1;
      }

      deals.push(
        createDeal(
          index,
          stage,
          owner,
          followUpKind,
          referenceTimestamp,
          random,
        ),
      );
      index += 1;
    }
  }

  return deals;
}
