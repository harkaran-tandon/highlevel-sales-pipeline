export type DealStage =
  | 'new_lead'
  | 'contacted'
  | 'demo_done'
  | 'proposal_sent'
  | 'negotiation'
  | 'won'
  | 'lost';

export interface Deal {
  id: string;
  name: string;
  company: string;
  ownerId: string;
  value: number;
  stage: DealStage;
  createdAt: number;
  updatedAt: number;
  nextFollowUpAt: number | null;
  updatedBy: string;
  version: number;
}

export interface Owner {
  id: string;
  name: string;
  initials: string;
  color: string;
}

export interface DealStageMetadata {
  id: DealStage;
  label: string;
  order: number;
  textColor: string;
  backgroundColor: string;
  barColor: string;
  isOpen: boolean;
}
