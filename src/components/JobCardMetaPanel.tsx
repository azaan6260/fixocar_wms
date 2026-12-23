import React, { useEffect, useState } from 'react';
import { Calendar, ChevronDown, ChevronUp, MapPin, MessageCircle, Save, ShieldCheck } from 'lucide-react';
import { JobCard } from '../types';
import { dispatchToastNotification, updateJobCard } from '../lib/storage';
import { getSupabaseClient } from '../lib/supabaseClient';
import { getWorkshopWhatsAppUrl } from '../lib/whatsappTemplates';

interface JobCardMetaPanelProps {
  card: JobCard;
  isManagerOrHigher: boolean;
}

const SURVEYOR_STATUS_OPTIONS: Array<{ value: NonNullable<JobCard['surveyorStatus']>; label: string }> = [
  { value: 'NOT_ASSIGNED', label: 'Not Assigned' },
  { value: 'SURVEY_PENDING', label: 'Survey Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
];

export function JobCardMetaPanel({ card, isManagerOrHigher }: JobCardMetaPanelProps) {
  const hasAnyMeta = Boolean(
    card.bayName ||
      card.nextServiceDueDate ||
      card.insuranceCompany ||
      card.policyNumber ||
      card.claimNumber ||
      card.surveyorName
  );
  const [expanded, setExpanded] = useState(false);
  const [bayName, setBayName] = useState(card.bayName || '');
  const [nextServiceDueDate, setNextServiceDueDate] = useState(card.nextServiceDueDate || '');
  const [insuranceCompany, setInsuranceCompany] = useState(card.insuranceCompany || '');
  const [policyNumber, setPolicyNumber] = useState(card.policyNumber || '');
  const [claimNumber, setClaimNumber] = useState(card.claimNumber || '');
  const [surveyorName, setSurveyorName] = useState(card.surveyorName || '');
  const [surveyorStatus, setSurveyorStatus] = useState<NonNullable<JobCard['surveyorStatus']>>(
    card.surveyorStatus || 'NOT_ASSIGNED'
  );
  const [deductibleAmount, setDeductibleAmount] = useState(
    card.deductibleAmount != null ? String(card.deductibleAmount) : ''
  );
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setBayName(card.bayName || '');
    setNextServiceDueDate(card.nextServiceDueDate || '');
    setInsuranceCompany(card.insuranceCompany || '');
    setPolicyNumber(card.policyNumber || '');
    setClaimNumber(card.claimNumber || '');
    setSurveyorName(card.surveyorName || '');
    setSurveyorStatus(card.surveyorStatus || 'NOT_ASSIGNED');
    setDeductibleAmount(card.deductibleAmount != null ? String(card.deductibleAmount) : '');
  }, [
    card.id,
    card.bayName,
    card.nextServiceDueDate,
    card.insuranceCompany,
    card.policyNumber,
    card.claimNumber,
    card.surveyorName,
    card.surveyorStatus,
    card.deductibleAmount,
  ]);

  if (!isManagerOrHigher && !hasAnyMeta) return null;

  const handleSave = async () => {
    setIsSaving(true);
    const parsedDeductible = deductibleAmount.trim() !== '' ? Number(deductibleAmount) : undefined;
    const cleanDeductible = parsedDeductible != null && Number.isFinite(parsedDeductible) ? parsedDeductible : undefined;

    const patch: Partial<JobCard> = {
      bayName: bayName.trim() || undefined,
      nextServiceDueDate: nextServiceDueDate.trim() || undefined,
      insuranceCompany: insuranceCompany.trim() || undefined,
      policyNumber: policyNumber.trim() || undefined,
      claimNumber: claimNumber.trim() || undefined,
      surveyorName: surveyorName.trim() || undefined,
      surveyorStatus: claimNumber.trim() || insuranceCompany.trim() ? surveyorStatus : undefined,
      deductibleAmount: cleanDeductible,
    };

    updateJobCard(card.id, (prev) => ({ ...prev, ...patch }));

    let remoteError: string | null = null;
    const client = getSupabaseClient();
    if (client) {
      const { error } = await client
        .from('job_cards')
        .update({
          bay_name: patch.bayName || null,
          next_service_due_date: patch.nextServiceDueDate || null,
          insurance_company: patch.insuranceCompany || null,
          policy_number: patch.policyNumber || null,
          claim_number: patch.claimNumber || null,
          surveyor_name: patch.surveyorName || null,
          surveyor_status: patch.surveyorStatus || null,
          deductible_amount: patch.deductibleAmount ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', card.id);
      if (error) remoteError = error.message;
    }

    setIsSaving(false);
    setExpanded(false);
    dispatchToastNotification({
      type: remoteError ? 'WARNING' : 'SUCCESS',
      title: remoteError ? 'Saved Locally Only' : 'Workshop Details Saved',
      message: remoteError
        ? `Cloud sync failed: ${remoteError}`
        : `Updated bay, insurance, and service reminder for ${card.vehicle.registrationNumber}.`,
      vehicleReg: card.vehicle.registrationNumber,
      jobCardId: card.id,
    });
  };

  return (
    <div className="bg-slate-900 rounded-2xl border border-slate-800 overflow-hidden text-xs">
      <button
        type="button"
        onClick={() => isManagerOrHigher && setExpanded((prev) => !prev)}
        className={`w-full px-4 py-2.5 flex items-center justify-between gap-2 flex-wrap text-left ${
          isManagerOrHigher ? 'cursor-pointer hover:bg-slate-800/60 transition-colors' : 'cursor-default'
        }`}
      >
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-bold text-slate-300 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
            Bay, Insurance &amp; Service Due
          </span>

          {card.bayName && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">
              <MapPin className="w-3 h-3 text-blue-400" />
              {card.bayName}
            </span>
          )}
          {card.claimNumber && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300 font-mono text-[10px]">
              Claim: {card.claimNumber}
              {card.surveyorStatus ? ` (${card.surveyorStatus.replace('_', ' ')})` : ''}
            </span>
          )}
          {card.nextServiceDueDate && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono text-[10px]">
              <Calendar className="w-3 h-3" />
              Due: {card.nextServiceDueDate}
            </span>
          )}
          {!hasAnyMeta && (
            <span className="text-[10px] text-slate-500">Click to add bay, insurance claim, or next service date</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!card.isCars24 && card.nextServiceDueDate && (
            <a
              href={getWorkshopWhatsAppUrl(card, 'SERVICE_REMINDER', { nextServiceDate: card.nextServiceDueDate })}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600/20 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-600/30 text-[10px] font-bold"
              title="Send next service reminder on WhatsApp"
            >
              <MessageCircle className="w-3 h-3" />
              WA Reminder
            </a>
          )}
          {isManagerOrHigher && (
            expanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />
          )}
        </div>
      </button>

      {expanded && isManagerOrHigher && (
        <div className="p-4 border-t border-slate-800 space-y-3 bg-slate-950/40">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Workshop Bay / Lift</label>
              <input
                type="text"
                value={bayName}
                onChange={(e) => setBayName(e.target.value)}
                placeholder="e.g. Bay 2 / Paint Booth"
                className="w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs"
              />
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Next Service Due</label>
              <input
                type="date"
                value={nextServiceDueDate}
                onChange={(e) => setNextServiceDueDate(e.target.value)}
                className="w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs"
              />
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Insurance Company</label>
              <input
                type="text"
                value={insuranceCompany}
                onChange={(e) => setInsuranceCompany(e.target.value)}
                placeholder="e.g. ICICI Lombard"
                className="w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs"
              />
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Policy Number</label>
              <input
                type="text"
                value={policyNumber}
                onChange={(e) => setPolicyNumber(e.target.value)}
                placeholder="Policy #"
                className="w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white font-mono text-xs"
              />
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Claim Number</label>
              <input
                type="text"
                value={claimNumber}
                onChange={(e) => setClaimNumber(e.target.value)}
                placeholder="Claim #"
                className="w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white font-mono text-xs"
              />
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Surveyor Name</label>
              <input
                type="text"
                value={surveyorName}
                onChange={(e) => setSurveyorName(e.target.value)}
                placeholder="Assigned surveyor"
                className="w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs"
              />
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Surveyor Status</label>
              <select
                value={surveyorStatus}
                onChange={(e) => setSurveyorStatus(e.target.value as NonNullable<JobCard['surveyorStatus']>)}
                className="w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs"
              >
                {SURVEYOR_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Deductible / Excess (₹)</label>
              <input
                type="number"
                min="0"
                step="100"
                value={deductibleAmount}
                onChange={(e) => setDeductibleAmount(e.target.value)}
                placeholder="e.g. 1000"
                className="w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 font-bold text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSave}
              className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving...' : 'Save Details'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
