import React from 'react';
import { PaintScope } from '../types';
import { PanelDefinition, PanelInspectionItem } from './InteractiveVehicleInspectionChart';
import { Check, Camera, User } from 'lucide-react';

interface CarBlueprint2DProps {
  panels: PanelDefinition[];
  selectedPanelIds: string[];
  inspections: Record<string, PanelInspectionItem>;
  activePanelId?: string | null;
  onSelectPanel: (panel: PanelDefinition) => void;
  compact?: boolean;
  isCars24?: boolean;
}

function getInitials(name?: string): string {
  if (!name) return '';
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export function CarBlueprint2D({
  panels,
  selectedPanelIds,
  inspections,
  activePanelId,
  onSelectPanel,
  compact = false,
  isCars24 = false,
}: CarBlueprint2DProps) {
  // Use only exterior top-view panels for crisp, non-overlapping touch targets
  const topPanels = panels.filter(
    (p) => p.view === 'TOP' && !p.id.startsWith('pillar_') && p.id !== 'boot_floor'
  );

  const getPanelState = (panelId: string) => {
    const insp = inspections[panelId];
    const isSelected = insp?.selected !== undefined ? Boolean(insp.selected) : selectedPanelIds.includes(panelId);
    const hasProof = Boolean(insp?.photoUrl);
    const hasAssignee = Boolean(insp?.painterName || insp?.denterName);
    const scope = insp?.paintScope;
    return { isSelected, hasProof, hasAssignee, scope, insp };
  };

  return (
    <div className="space-y-3">
      {/* Legend */}
      <div className="flex items-center justify-between flex-wrap gap-2 text-[10px] font-semibold text-slate-600 dark:text-slate-300 px-1">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-slate-200 dark:bg-slate-700 border border-slate-300 dark:border-slate-600" />
            Unselected
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-amber-400 border border-amber-500" />
            Selected (Unallotted)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-blue-500 border border-blue-600" />
            Allotted
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 border border-emerald-600" />
            Proof Attached
          </span>
        </div>
        {isCars24 && (
          <span className="px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-700 dark:text-orange-300 font-bold">
            Cars24 Rates
          </span>
        )}
      </div>

      {/* Responsive SVG Blueprint */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex flex-col items-center">
        <div className="w-full max-w-[360px] flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 px-2">
          <span>LHS (Left)</span>
          <span>▲ FRONT</span>
          <span>RHS (Right)</span>
        </div>

        <svg
          viewBox="90 8 260 426"
          className={`w-full ${compact ? 'max-w-[290px]' : 'max-w-[340px]'} h-auto select-none`}
          role="img"
          aria-label="Interactive 2D vehicle body panel diagram"
        >
          {/* Subtle chassis outline */}
          <rect
            x="110"
            y="16"
            width="220"
            height="408"
            rx="42"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.14"
            strokeWidth="2"
            strokeDasharray="6 4"
            className="text-slate-500"
          />

          {topPanels.map((panel) => {
            const { isSelected, hasProof, hasAssignee, scope, insp } = getPanelState(panel.id);
            const isActive = activePanelId === panel.id;

            const fillColor = !isSelected
              ? 'rgba(148, 163, 184, 0.22)'
              : hasProof
              ? 'rgba(16, 185, 129, 0.65)'
              : hasAssignee
              ? 'rgba(59, 130, 246, 0.65)'
              : 'rgba(245, 158, 11, 0.72)';

            const strokeColor = isActive
              ? '#0f172a'
              : !isSelected
              ? 'rgba(100, 116, 139, 0.55)'
              : hasProof
              ? '#059669'
              : hasAssignee
              ? '#2563eb'
              : '#d97706';

            const labelText = isSelected
              ? [
                  panel.code,
                  scope === 'PARTIAL_TOUCHUP' ? '½' : scope === 'INSIDE_JAMB' ? 'IN' : '',
                ]
                  .filter(Boolean)
                  .join(' ')
              : panel.code;

            const ownerTag = getInitials(insp?.painterName || insp?.denterName);

            return (
              <g
                key={panel.id}
                onClick={() => onSelectPanel(panel)}
                className="cursor-pointer transition-opacity hover:opacity-90"
              >
                {panel.svgShape.type === 'rect' ? (
                  <rect
                    x={panel.svgShape.x}
                    y={panel.svgShape.y}
                    width={panel.svgShape.width}
                    height={panel.svgShape.height}
                    rx={panel.svgShape.rx || 4}
                    fill={fillColor}
                    stroke={strokeColor}
                    strokeWidth={isActive ? 3 : 1.5}
                  />
                ) : (
                  <path
                    d={panel.svgShape.d}
                    fill={fillColor}
                    stroke={strokeColor}
                    strokeWidth={isActive ? 3 : 1.5}
                  />
                )}

                <text
                  x={panel.labelPos.x}
                  y={panel.labelPos.y + (ownerTag && isSelected ? -2 : 3)}
                  textAnchor="middle"
                  fontSize="8.5"
                  fontWeight="800"
                  fill={isSelected ? '#0f172a' : '#475569'}
                  className="pointer-events-none"
                >
                  {labelText}
                </text>

                {isSelected && ownerTag && (
                  <text
                    x={panel.labelPos.x}
                    y={panel.labelPos.y + 8}
                    textAnchor="middle"
                    fontSize="7"
                    fontWeight="700"
                    fill="#0f172a"
                    className="pointer-events-none"
                  >
                    {ownerTag}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        <div className="w-full max-w-[360px] text-center text-[10px] font-bold uppercase tracking-wider text-slate-400 mt-1">
          ▼ REAR
        </div>
      </div>

      {/* Selected Panel Summary Strip */}
      {selectedPanelIds.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-1">
          {selectedPanelIds.map((pid) => {
            const p = panels.find((item) => item.id === pid);
            if (!p) return null;
            const { insp, hasProof, hasAssignee } = getPanelState(pid);
            const scope: PaintScope = insp?.paintScope || 'FULL_OUTER';
            return (
              <button
                key={pid}
                type="button"
                onClick={() => onSelectPanel(p)}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1 cursor-pointer ${
                  hasProof
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : hasAssignee
                    ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30'
                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                }`}
              >
                <Check className="w-3 h-3" />
                <span>{p.code}</span>
                {scope === 'PARTIAL_TOUCHUP' && <span className="opacity-75">(Touch-Up)</span>}
                {hasAssignee && (
                  <span className="inline-flex items-center gap-0.5 opacity-80">
                    <User className="w-2.5 h-2.5" />
                    {insp?.painterName?.split(' ')[0] || insp?.denterName?.split(' ')[0]}
                  </span>
                )}
                {hasProof && <Camera className="w-2.5 h-2.5" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
