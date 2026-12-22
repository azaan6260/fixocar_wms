import { JobCardStatus } from '../types';

export type WorkflowStageId = 'CHECK_IN' | 'ESTIMATE' | 'IN_PROGRESS' | 'QC' | 'READY' | 'DELIVERED';

export interface WorkflowStageMeta {
  id: WorkflowStageId;
  step: number;
  label: string;
  shortLabel: string;
  description: string;
  primaryStatus: JobCardStatus;
  matches: JobCardStatus[];
  nextActionLabel?: string;
  nextStageStatus?: JobCardStatus;
}

/**
 * Single source of truth for the simplified 6-stage workshop lifecycle.
 * Maps all legacy database JobCardStatus values cleanly with zero breaking changes.
 */
export const WORKFLOW_STAGES: WorkflowStageMeta[] = [
  {
    id: 'CHECK_IN',
    step: 1,
    label: 'Check-In',
    shortLabel: 'Check-In',
    description: 'Gate entry & inspection',
    primaryStatus: 'INSPECTION',
    matches: ['CREATED', 'INSPECTION'],
    nextActionLabel: 'Prepare Estimate',
    nextStageStatus: 'ESTIMATE_PENDING',
  },
  {
    id: 'ESTIMATE',
    step: 2,
    label: 'Estimate',
    shortLabel: 'Estimate',
    description: 'Approval (incl. GST)',
    primaryStatus: 'ESTIMATE_PENDING',
    matches: ['ESTIMATE_PENDING'],
    nextActionLabel: 'Start Work',
    nextStageStatus: 'IN_PROGRESS',
  },
  {
    id: 'IN_PROGRESS',
    step: 3,
    label: 'In Progress',
    shortLabel: 'WIP',
    description: 'Work & proof upload',
    primaryStatus: 'IN_PROGRESS',
    matches: ['JOB_ALLOCATED', 'IN_PROGRESS'],
    nextActionLabel: 'Send to QC',
    nextStageStatus: 'QC_PENDING',
  },
  {
    id: 'QC',
    step: 4,
    label: 'QC Check',
    shortLabel: 'QC',
    description: 'Quality verification',
    primaryStatus: 'QC_PENDING',
    matches: ['QC_PENDING', 'PDI_QC'],
    nextActionLabel: 'Mark Ready & Bill',
    nextStageStatus: 'RFC',
  },
  {
    id: 'READY',
    step: 5,
    label: 'Ready / Bill',
    shortLabel: 'Ready',
    description: 'GST invoice & payment',
    primaryStatus: 'RFC',
    matches: ['READY_FOR_DELIVERY', 'RFC', 'OUT_FOR_DELIVERY'],
    nextActionLabel: 'Handover Vehicle',
    nextStageStatus: 'DELIVERED',
  },
  {
    id: 'DELIVERED',
    step: 6,
    label: 'Delivered',
    shortLabel: 'Done',
    description: 'Closed & handed over',
    primaryStatus: 'DELIVERED',
    matches: ['DELIVERED', 'CLOSED'],
  },
];

export function getWorkflowStage(status?: JobCardStatus | string | null): WorkflowStageMeta {
  if (!status) return WORKFLOW_STAGES[0];
  const found = WORKFLOW_STAGES.find((stage) => stage.matches.includes(status as JobCardStatus));
  return found || WORKFLOW_STAGES[2];
}

export function getWorkflowStageIndex(status?: JobCardStatus | string | null): number {
  const stage = getWorkflowStage(status);
  return stage.step - 1;
}

export function isStageActiveInWorkshop(status?: JobCardStatus | string | null): boolean {
  const stage = getWorkflowStage(status);
  return stage.id !== 'DELIVERED';
}
