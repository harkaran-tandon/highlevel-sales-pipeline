import {
  DEFAULT_DATASET_SIZE,
  DEFAULT_RANDOM_SEED,
  DEFAULT_REFERENCE_TIMESTAMP,
  DEAL_STAGE_BY_ID,
  DEAL_STAGES,
  STAGE_DISTRIBUTION,
} from '../constants';
import { OWNERS } from './owners';
import type { Deal, DealStage } from '../types';

const DEFAULT_DISTRIBUTION_TOTAL = Object.values(STAGE_DISTRIBUTION).reduce(
  (total, count) => total + count,
  0,
);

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

const OPPORTUNITY_NAMES = [
  'Regional platform rollout',
  'Customer data modernization',
  'Security operations expansion',
  'Finance workflow automation',
  'Customer engagement platform',
  'Enterprise resource planning',
  'Supply chain visibility',
  'Analytics and reporting suite',
  'Identity management rollout',
  'Digital commerce transformation',
  'Contact center modernization',
  'Cloud infrastructure migration',
  'Workforce planning solution',
  'Operations management platform',
  'Multi-region service expansion',
  'Annual enterprise renewal',
  'Data governance program',
  'Field service optimization',
  'Supplier portal implementation',
  'Customer support platform',
  'Business continuity planning',
  'Product lifecycle management',
  'Revenue operations tooling',
  'Warehouse analytics rollout',
  'Managed services agreement',
] as const;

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

function allocateStageCounts(size: number): Record<DealStage, number> {
  const stageAllocations = DEAL_STAGES.map((stage, index) => {
    const exactCount =
      (size * STAGE_DISTRIBUTION[stage.id]) / DEFAULT_DISTRIBUTION_TOTAL;
    const count = Math.floor(exactCount);
    return { stage: stage.id, index, count, remainder: exactCount - count };
  });
  const remaining =
    size -
    stageAllocations.reduce((total, allocation) => total + allocation.count, 0);

  const byLargestRemainder = [...stageAllocations].sort(
    (left, right) =>
      right.remainder - left.remainder || left.index - right.index,
  );
  for (let index = 0; index < remaining; index += 1) {
    byLargestRemainder[index].count += 1;
  }

  return Object.fromEntries(
    stageAllocations.map(({ stage, count }) => [stage, count]),
  ) as Record<DealStage, number>;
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

function chooseFollowUp(
  stage: DealStage,
  dealIndex: number,
  referenceTimestamp: number,
  random: () => number,
): number | null {
  const isOpen = DEAL_STAGE_BY_ID.get(stage)?.isOpen ?? false;
  if (!isOpen) return null;

  const ownerCycle = Math.floor(dealIndex / OWNERS.length) % 10;
  if (ownerCycle <= 2) {
    const daysOverdue = 1 + Math.floor(random() * 45);
    return randomTimestampOnLocalDay(referenceTimestamp, -daysOverdue, random);
  }
  if (ownerCycle === 3) {
    return randomTimestampOnLocalDay(referenceTimestamp, 0, random);
  }
  if (ownerCycle <= 7) {
    const daysUntilFollowUp = 1 + Math.floor(random() * 120);
    return randomTimestampOnLocalDay(
      referenceTimestamp,
      daysUntilFollowUp,
      random,
    );
  }
  return null;
}

function createDeal(
  index: number,
  stage: DealStage,
  referenceTimestamp: number,
  random: () => number,
): Deal {
  const owner = OWNERS[index % OWNERS.length];
  const updateAgeDays = random() < 0.12 ? 0 : 1 + Math.floor(random() * 540);
  const updatedAt = randomTimestampOnLocalDay(
    referenceTimestamp,
    -updateAgeDays,
    random,
  );
  const createdAgeDays =
    updateAgeDays + Math.floor(random() * (801 - updateAgeDays));
  const createdAt = randomTimestampOnLocalDay(
    referenceTimestamp,
    -createdAgeDays,
    random,
  );
  const isEnterprise = random() < 0.045;
  const value = isEnterprise
    ? 180_000 + Math.floor(random() * 820_001)
    : 2_500 + Math.floor(random() * 147_501);
  const companyPrefix =
    COMPANY_PREFIXES[Math.floor(random() * COMPANY_PREFIXES.length)];
  const companySuffix =
    COMPANY_SUFFIXES[Math.floor(random() * COMPANY_SUFFIXES.length)];
  const opportunityName =
    OPPORTUNITY_NAMES[Math.floor(random() * OPPORTUNITY_NAMES.length)];
  const updatedBy = OWNERS[Math.floor(random() * OWNERS.length)];

  return {
    id: `OP-${String(index + 1).padStart(6, '0')}`,
    name: opportunityName,
    company: `${companyPrefix} ${companySuffix}`,
    ownerId: owner.id,
    value,
    stage,
    createdAt: Math.min(createdAt, updatedAt),
    updatedAt,
    nextFollowUpAt: chooseFollowUp(stage, index, referenceTimestamp, random),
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
  const deals: Deal[] = [];
  let index = 0;

  for (const { id: stage } of DEAL_STAGES) {
    for (let stageIndex = 0; stageIndex < stageCounts[stage]; stageIndex += 1) {
      deals.push(createDeal(index, stage, referenceTimestamp, random));
      index += 1;
    }
  }

  return deals;
}
