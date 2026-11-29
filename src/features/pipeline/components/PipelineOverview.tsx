import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { DEAL_STAGES } from '../constants';
import type { DealStage } from '../types';
import type { StageFilter } from '../utils/dealFilters';
import { calculatePipelineMetrics } from '../utils/pipelineMetrics';

export function MetricCard({
  icon,
  label,
  value,
  detail,
  accent,
  valueTitle,
  active = false,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail: string;
  accent: 'blue' | 'amber' | 'red' | 'green' | 'slate';
  valueTitle?: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      aria-pressed={active}
      className={`metric-card${active ? ' is-active' : ''}`}
      type="button"
      onClick={onClick}
    >
      <span className={`metric-icon metric-icon-${accent}`}>{icon}</span>
      <span className="metric-content">
        <span className="metric-label">{label}</span>
        <span className="metric-value" title={valueTitle}>
          {value}
        </span>
        <span className="metric-detail">{detail}</span>
      </span>
      <ChevronDown className="metric-arrow" size={15} aria-hidden="true" />
    </button>
  );
}

export function PipelineOverview({
  metrics,
  stageFilter,
  onOpenDeals,
  onStageClick,
}: {
  metrics: ReturnType<typeof calculatePipelineMetrics>;
  stageFilter: StageFilter;
  onOpenDeals: () => void;
  onStageClick: (stage: DealStage) => void;
}) {
  return (
    <div className="pipeline-overview">
      <div className="section-heading-row">
        <div>
          <h2>Pipeline distribution</h2>
          <p>Deals across your sales stages</p>
        </div>
        <button className="overview-link" type="button" onClick={onOpenDeals}>
          View all deals
        </button>
      </div>
      <div
        className="stage-distribution"
        role="group"
        aria-label="Filter by pipeline stage"
      >
        {DEAL_STAGES.map((stage) => (
          <button
            aria-label={`${stage.label}: ${metrics.stageCounts[stage.id].toLocaleString()} deals. Filter by this stage`}
            aria-pressed={
              stageFilter === stage.id ||
              (stageFilter === 'open' && stage.isOpen)
            }
            className={`stage-segment${stageFilter === stage.id || (stageFilter === 'open' && stage.isOpen) ? ' is-active' : ''}`}
            key={stage.id}
            style={{
              flexGrow: Math.max(metrics.stageCounts[stage.id], 0.35),
              flexBasis: 0,
              backgroundColor: stage.barColor,
            }}
            title={`${stage.label}: ${metrics.stageCounts[stage.id].toLocaleString()} deals`}
            type="button"
            onClick={() => onStageClick(stage.id)}
          />
        ))}
      </div>
      <div className="stage-legend">
        {DEAL_STAGES.map((stage) => (
          <button
            aria-pressed={
              stageFilter === stage.id ||
              (stageFilter === 'open' && stage.isOpen)
            }
            className={`stage-legend-item${stageFilter === stage.id || (stageFilter === 'open' && stage.isOpen) ? ' is-active' : ''}`}
            key={stage.id}
            type="button"
            onClick={() => onStageClick(stage.id)}
          >
            <span
              className="legend-swatch"
              style={{ backgroundColor: stage.barColor }}
            />
            <span className="legend-name">{stage.label}</span>
            <span className="legend-count">
              {metrics.stageCounts[stage.id].toLocaleString()}
            </span>
          </button>
        ))}
        <span className="legend-total">
          {metrics.totalDeals.toLocaleString()} deals
        </span>
      </div>
    </div>
  );
}
