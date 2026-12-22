import React, { useState } from 'react';
import { Employee, TaskCategory, SpecializedTeam } from '../types';
import { Plus, Zap } from 'lucide-react';

export interface QuickCustomTaskPayload {
  title: string;
  category: TaskCategory;
  team: SpecializedTeam;
  partPrice: number;
  labourPrice: number;
  customerPrice: number;
  assignedToId?: string;
  assignedToName?: string;
  isContractBasis: boolean;
}

interface QuickCustomTaskBarProps {
  employees: Employee[];
  isCars24?: boolean;
  onAddTask: (task: QuickCustomTaskPayload) => void;
  placeholder?: string;
  compact?: boolean;
}

const CATEGORIES: { value: TaskCategory; label: string; team: SpecializedTeam; defaultContract?: boolean }[] = [
  { value: 'MECHANICAL', label: 'Mechanical', team: 'Mechanical' },
  { value: 'SERVICE', label: 'Service', team: 'Mechanical' },
  { value: 'DENTING', label: 'Denting', team: 'Denting', defaultContract: true },
  { value: 'PAINT', label: 'Paint', team: 'Paint', defaultContract: true },
  { value: 'PARTS', label: 'Parts', team: 'Mechanical' },
  { value: 'ACCESSORIES', label: 'Electrical / Acc.', team: 'Mechanical' },
  { value: 'ALIGNMENT_BALANCING', label: 'Alignment', team: 'Mechanical' },
  { value: 'TYRE_WORK', label: 'Tyre Work', team: 'Mechanical' },
  { value: 'WASHING', label: 'Wash / Detail', team: 'Detailing & Washing' },
  { value: 'LATHE_WORK', label: 'Lathe Work', team: 'Sublet / Lathe', defaultContract: true },
];

export function QuickCustomTaskBar({
  employees,
  isCars24 = false,
  onAddTask,
  placeholder = 'Quick add custom task (e.g. Rear brake pad replacement, Front bumper clip)...',
  compact = false
}: QuickCustomTaskBarProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TaskCategory>('MECHANICAL');
  const [partPrice, setPartPrice] = useState<string>('');
  const [labourPrice, setLabourPrice] = useState<string>('');
  const [assignedToId, setAssignedToId] = useState<string>('');
  const [addedFlash, setAddedFlash] = useState(false);

  const partVal = Math.max(0, Number(partPrice) || 0);
  const labourVal = Math.max(0, Number(labourPrice) || 0);
  const totalVal = partVal + labourVal;

  const submitTask = () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    const catMeta = CATEGORIES.find(c => c.value === category) || CATEGORIES[0];
    const emp = employees.find(e => e.id === assignedToId);

    onAddTask({
      title: cleanTitle,
      category,
      team: catMeta.team,
      partPrice: partVal,
      labourPrice: labourVal,
      customerPrice: totalVal,
      assignedToId: emp?.id,
      assignedToName: emp?.name,
      isContractBasis: Boolean(catMeta.defaultContract)
    });

    setTitle('');
    setPartPrice('');
    setLabourPrice('');
    setAddedFlash(true);
    setTimeout(() => setAddedFlash(false), 900);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitTask();
    }
  };

  return (
    <div
      className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 ${
        compact ? 'p-2.5' : 'p-3.5'
      } space-y-2.5`}
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
          <Zap className="w-3.5 h-3.5 text-amber-500" />
          <span>Quick Add Custom Task</span>
          <span className="text-[10px] font-normal text-slate-400 hidden sm:inline">
            (press Enter to add instantly)
          </span>
        </span>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
            isCars24
              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {isCars24 ? 'Cars24' : 'Retail'} · Total ₹{totalVal.toLocaleString('en-IN')} (incl. GST)
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="sm:col-span-4 w-full px-3 py-2 text-xs font-medium rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder:text-slate-400"
        />

        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as TaskCategory)}
          aria-label="Task category"
          className="sm:col-span-2 w-full px-2 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
        >
          {CATEGORIES.map(c => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>

        <div className="grid grid-cols-2 sm:col-span-2 gap-1.5">
          <input
            type="number"
            min="0"
            value={partPrice}
            onChange={(e) => setPartPrice(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Part ₹*"
            title="Part price inclusive of GST"
            aria-label="Part price inclusive of GST"
            className="w-full px-2 py-2 text-xs font-mono font-bold rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
          />
          <input
            type="number"
            min="0"
            value={labourPrice}
            onChange={(e) => setLabourPrice(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Labour ₹*"
            title="Labour price inclusive of GST"
            aria-label="Labour price inclusive of GST"
            className="w-full px-2 py-2 text-xs font-mono font-bold rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
          />
        </div>

        <select
          value={assignedToId}
          onChange={(e) => setAssignedToId(e.target.value)}
          aria-label="Assign mechanic"
          className="sm:col-span-2 w-full px-2 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
        >
          <option value="">Unassigned</option>
          {employees
            .filter(e => e.role !== 'CUSTOMER' && e.role !== 'VENDOR')
            .map(e => (
              <option key={e.id} value={e.id}>
                {e.name} ({e.role})
              </option>
            ))}
        </select>

        <button
          type="button"
          onClick={submitTask}
          disabled={!title.trim()}
          className={`sm:col-span-2 w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            addedFlash
              ? 'bg-emerald-600 text-white'
              : 'bg-blue-600 hover:bg-blue-500 text-white'
          }`}
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>{addedFlash ? 'Added!' : 'Add Task'}</span>
        </button>
      </div>
    </div>
  );
}
