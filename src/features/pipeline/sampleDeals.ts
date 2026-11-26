export const PIPELINE_STAGES = [
  'New Lead',
  'Contacted',
  'Demo Done',
  'Proposal Sent',
  'Negotiation',
  'Won',
  'Lost',
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];
export type SaveStatus = 'saved' | 'saving' | 'failed';

export interface Deal {
  id: string;
  name: string;
  company: string;
  owner: string;
  value: number;
  stage: PipelineStage;
  nextFollowUpAt: Date | null;
  updatedAt: Date;
  saveStatus: SaveStatus;
}

export const CURRENT_USER = 'Maya Chen';

export const OWNERS = [
  CURRENT_USER,
  'Ravi Patel',
  'Elena Vasquez',
  'Marcus Reed',
  'Priya Shah',
  'Zoe Williams',
  'Hannah Brooks',
  'Theo Martin',
  'Isabella Nguyen',
  'Caleb Thompson',
  'Amara Johnson',
  'Ethan Wilson',
  'Sofia Martinez',
  'Noah Kim',
  'Leila Hassan',
  'Oliver Grant',
  'Ava Robinson',
  'Mateo Rivera',
  'Grace Chen',
  'Daniel Foster',
] as const;

function daysFromNow(days: number): Date {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return date;
}

export const SAMPLE_DEALS: Deal[] = [
  {
    id: 'OP-10482',
    name: 'Regional platform rollout',
    company: 'NovoGrid Energy',
    owner: CURRENT_USER,
    value: 48200,
    stage: 'New Lead',
    nextFollowUpAt: daysFromNow(-1),
    updatedAt: daysFromNow(-31),
    saveStatus: 'failed',
  },
  {
    id: 'OP-10479',
    name: 'Customer data migration',
    company: 'Alpine Works',
    owner: CURRENT_USER,
    value: 27600,
    stage: 'Contacted',
    nextFollowUpAt: daysFromNow(0),
    updatedAt: daysFromNow(-1),
    saveStatus: 'saving',
  },
  {
    id: 'OP-10471',
    name: 'Security operations suite',
    company: 'Cedar & Stone',
    owner: CURRENT_USER,
    value: 91500,
    stage: 'Demo Done',
    nextFollowUpAt: daysFromNow(-4),
    updatedAt: daysFromNow(-6),
    saveStatus: 'saved',
  },
  {
    id: 'OP-10463',
    name: 'Patient engagement tools',
    company: 'Vela Health',
    owner: CURRENT_USER,
    value: 63800,
    stage: 'Proposal Sent',
    nextFollowUpAt: daysFromNow(-2),
    updatedAt: daysFromNow(-33),
    saveStatus: 'saved',
  },
  {
    id: 'OP-10458',
    name: 'Finance workflow automation',
    company: 'Meridian Cloud',
    owner: CURRENT_USER,
    value: 124000,
    stage: 'Negotiation',
    nextFollowUpAt: daysFromNow(0),
    updatedAt: daysFromNow(-3),
    saveStatus: 'saved',
  },
  {
    id: 'OP-10454',
    name: 'Warehouse analytics',
    company: 'Harborstone Group',
    owner: 'Ravi Patel',
    value: 38700,
    stage: 'New Lead',
    nextFollowUpAt: daysFromNow(2),
    updatedAt: daysFromNow(-2),
    saveStatus: 'saved',
  },
  {
    id: 'OP-10448',
    name: 'Fleet management refresh',
    company: 'Meridian Freight',
    owner: 'Elena Vasquez',
    value: 54300,
    stage: 'Contacted',
    nextFollowUpAt: daysFromNow(5),
    updatedAt: daysFromNow(0),
    saveStatus: 'saved',
  },
  {
    id: 'OP-10442',
    name: 'Supplier portal',
    company: 'Brightpath Foods',
    owner: 'Marcus Reed',
    value: 31600,
    stage: 'Demo Done',
    nextFollowUpAt: null,
    updatedAt: daysFromNow(-8),
    saveStatus: 'saved',
  },
  {
    id: 'OP-10437',
    name: 'Identity management expansion',
    company: 'Lattice Security',
    owner: 'Priya Shah',
    value: 77200,
    stage: 'Proposal Sent',
    nextFollowUpAt: daysFromNow(0),
    updatedAt: daysFromNow(-12),
    saveStatus: 'saved',
  },
  {
    id: 'OP-10431',
    name: 'Regional services contract',
    company: 'Northstar Logistics',
    owner: 'Zoe Williams',
    value: 108500,
    stage: 'Negotiation',
    nextFollowUpAt: daysFromNow(-1),
    updatedAt: daysFromNow(-5),
    saveStatus: 'saved',
  },
  {
    id: 'OP-10426',
    name: 'Annual enterprise renewal',
    company: 'Juniper Financial',
    owner: 'Ravi Patel',
    value: 156000,
    stage: 'Won',
    nextFollowUpAt: null,
    updatedAt: daysFromNow(-1),
    saveStatus: 'saved',
  },
  {
    id: 'OP-10419',
    name: 'Customer support platform',
    company: 'Oakwell Retail',
    owner: CURRENT_USER,
    value: 44900,
    stage: 'Won',
    nextFollowUpAt: null,
    updatedAt: daysFromNow(-9),
    saveStatus: 'saved',
  },
  {
    id: 'OP-10413',
    name: 'Legacy system consolidation',
    company: 'TerraForm Materials',
    owner: 'Elena Vasquez',
    value: 28700,
    stage: 'Lost',
    nextFollowUpAt: null,
    updatedAt: daysFromNow(-40),
    saveStatus: 'saved',
  },
  {
    id: 'OP-10408',
    name: 'Digital commerce rebuild',
    company: 'Willow & Pine',
    owner: 'Marcus Reed',
    value: 59200,
    stage: 'Lost',
    nextFollowUpAt: null,
    updatedAt: daysFromNow(-45),
    saveStatus: 'saved',
  },
];
