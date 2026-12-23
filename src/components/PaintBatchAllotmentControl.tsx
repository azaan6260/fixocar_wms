import React, { useState, useEffect } from 'react';
import { Employee, JobTask } from '../types';
import { AllocatedTaskItem } from './JobAllotmentPipeline';
import { Paintbrush, Hammer, UserCheck, ShieldCheck, CheckCircle2, RefreshCw, Users } from 'lucide-react';

interface PaintBatchAllotmentControlProps {
  paintTasks: (JobTask | AllocatedTaskItem)[];
  employees: Employee[];
  onApplyBatchAllotment: (
    painterId: string | undefined,
    painterName: string | undefined,
    denterId: string | undefined,
    denterName: string | undefined
  ) => void;
  vehicleReg?: string;
  isCars24?: boolean;
}

export function PaintBatchAllotmentControl({
  paintTasks,
  employees,
  onApplyBatchAllotment,
  vehicleReg,
  isCars24
}: PaintBatchAllotmentControlProps) {
  // Filter strictly by Paint/Painter and Denting/Denter roles (no longer mixing MECHANIC in both)
  const painters = employees.filter(
    e => e.role === 'PAINTER' || e.specializedTeam === 'Paint'
  );
  const denters = employees.filter(
    e => e.role === 'DENTER' || e.specializedTeam === 'Denting'
  );

  // Fallback only if workshop has zero dedicated painters/denters
  const availablePainters = painters.length > 0 ? painters : employees.filter(e => e.role !== 'CUSTOMER' && e.role !== 'VENDOR');
  const availableDenters = denters.length > 0 ? denters : employees.filter(e => e.role !== 'CUSTOMER' && e.role !== 'VENDOR');

  // Determine initial common painter & denter if all tasks match
  const firstPainterId = paintTasks[0]?.assignedToId;
  const allSamePainter = paintTasks.length > 0 && paintTasks.every(t => t.assignedToId === firstPainterId && firstPainterId);
  
  const firstDenterId = paintTasks[0]?.pairedDenterId;
  const allSameDenter = paintTasks.length > 0 && paintTasks.every(t => t.pairedDenterId === firstDenterId && firstDenterId);

  const [selectedPainterId, setSelectedPainterId] = useState<string>(allSamePainter ? (firstPainterId || '') : '');
  const [selectedDenterId, setSelectedDenterId] = useState<string>(allSameDenter ? (firstDenterId || '') : '');
  const [justApplied, setJustApplied] = useState(false);

  useEffect(() => {
    if (allSamePainter && firstPainterId) {
      setSelectedPainterId(firstPainterId);
    }
    if (allSameDenter && firstDenterId) {
      setSelectedDenterId(firstDenterId);
    }
  }, [paintTasks, allSamePainter, firstPainterId, allSameDenter, firstDenterId]);

  if (paintTasks.length === 0) return null;

  const applyAllotmentNow = (nextPainterId: string, nextDenterId: string) => {
    const painterObj = availablePainters.find(e => e.id === nextPainterId) || employees.find(e => e.id === nextPainterId);
    const denterObj = availableDenters.find(e => e.id === nextDenterId) || employees.find(e => e.id === nextDenterId);

    onApplyBatchAllotment(
      nextPainterId || undefined,
      painterObj?.name || undefined,
      nextDenterId || undefined,
      denterObj?.name || undefined
    );

    setJustApplied(true);
    setTimeout(() => setJustApplied(false), 2500);
  };

  const handleApply = () => {
    applyAllotmentNow(selectedPainterId, selectedDenterId);
  };

  return (
    <div className="fc-card p-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Batch Allot Paint & Dent Panels
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono font-bold text-[10px]">
                {paintTasks.length} panel{paintTasks.length === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Assign 1 Painter & 1 Denter to apply across all {paintTasks.length} selected paint panels at once.
            </p>
          </div>
        </div>

        {vehicleReg && (
          <div className="text-right shrink-0">
            <span className="font-mono text-xs font-bold text-slate-900 dark:text-amber-300 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
              {vehicleReg}
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
        {/* Painter Dropdown */}
        <div className="space-y-1">
          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <Paintbrush className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>Painter (All Paint Panels)</span>
          </label>
          <select
            value={selectedPainterId}
            onChange={(e) => {
              const nextPainterId = e.target.value;
              setSelectedPainterId(nextPainterId);
              applyAllotmentNow(nextPainterId, selectedDenterId);
            }}
            className="fc-input text-xs font-semibold py-2"
          >
            <option value="">-- Select Painter --</option>
            {availablePainters.map(p => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.role || 'Painter'})
              </option>
            ))}
          </select>
        </div>

        {/* Denter Dropdown */}
        <div className="space-y-1">
          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <Hammer className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>Denter (All Dent Prep)</span>
          </label>
          <select
            value={selectedDenterId}
            onChange={(e) => {
              const nextDenterId = e.target.value;
              setSelectedDenterId(nextDenterId);
              applyAllotmentNow(selectedPainterId, nextDenterId);
            }}
            className="fc-input text-xs font-semibold py-2"
          >
            <option value="">-- Select Denter --</option>
            {availableDenters.map(d => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.role || 'Denter'})
              </option>
            ))}
          </select>
        </div>

        {/* Apply All Action Button */}
        <div>
          <button
            type="button"
            onClick={handleApply}
            className={`w-full py-2 px-4 rounded-xl font-black text-xs transition-all flex items-center justify-center gap-2 shadow-lg ${
              justApplied || (selectedPainterId && allSamePainter) || (selectedDenterId && allSameDenter)
                ? 'bg-emerald-500 text-slate-950 border border-emerald-400'
                : 'bg-amber-400 hover:bg-amber-300 text-slate-950 border border-amber-300'
            }`}
          >
            {justApplied ? (
              <>
                <CheckCircle2 className="w-4 h-4 stroke-[3]" />
                <span>All {paintTasks.length} Panels Allotted!</span>
              </>
            ) : (selectedPainterId || selectedDenterId) ? (
              <>
                <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
                <span>Synced to All {paintTasks.length} Panels</span>
              </>
            ) : (
              <>
                <RefreshCw className="w-4 h-4" />
                <span>Assign All {paintTasks.length} Panels Together</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
