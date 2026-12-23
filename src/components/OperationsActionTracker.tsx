import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  ChevronRight,
  Clock,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { JobCard } from '../types';
import { calculateCardInvoiceMetrics } from '../lib/invoiceMetrics';

interface OperationsActionTrackerProps {
  jobCards: JobCard[];
  onSelectJobCard: (cardId: string) => void;
  onNavigateTab: (tab: string) => void;
}

type TrackerTab = 'UNPAID' | 'ESTIMATES' | 'INSURANCE';

function isDueWithin30Days(dateStr?: string): boolean {
  if (!dateStr) return false;
  const due = new Date(dateStr).getTime();
  if (Number.isNaN(due)) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = (due - today.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays <= 30;
}

export function OperationsActionTracker({
  jobCards,
  onSelectJobCard,
  onNavigateTab,
}: OperationsActionTrackerProps) {
  const [activeTab, setActiveTab] = useState<TrackerTab>('UNPAID');

  const summary = useMemo(() => {
    const unpaidRetail: Array<{ card: JobCard; balanceDue: number; grandTotal: number }> = [];
    const pendingEstimates: Array<{ card: JobCard; extraWorkCount: number; isCars24: boolean }> = [];
    const openInsurance: JobCard[] = [];
    let totalRetailDue = 0;
    let serviceRemindersDue = 0;

    jobCards.forEach((card) => {
      if (isDueWithin30Days(card.nextServiceDueDate)) {
        serviceRemindersDue += 1;
      }

      const isClosed = card.status === 'CLOSED' || (card.status as string) === 'CANCELLED';
      if (isClosed) return;

      const metrics = calculateCardInvoiceMetrics(card);
      if (!card.isCars24 && metrics.balanceDue > 0.5 && metrics.grandTotal > 0) {
        unpaidRetail.push({ card, balanceDue: metrics.balanceDue, grandTotal: metrics.grandTotal });
        totalRetailDue += metrics.balanceDue;
      }

      const pendingExtraCount = (card.tasks || []).filter(
        (t) =>
          (t.isAdditionalWork || t.requiresCustomerApproval) &&
          t.approvalStatus !== 'APPROVED' &&
          t.approvalStatus !== 'REJECTED' &&
          t.isCustomerApproved !== true &&
          t.isCustomerApproved !== false
      ).length;

      if (card.status === 'ESTIMATE_PENDING' || pendingExtraCount > 0) {
        pendingEstimates.push({
          card,
          extraWorkCount: pendingExtraCount,
          isCars24: Boolean(card.isCars24),
        });
      }

      if (
        (card.claimNumber || card.insuranceCompany) &&
        card.surveyorStatus !== 'APPROVED' &&
        card.surveyorStatus !== 'REJECTED'
      ) {
        openInsurance.push(card);
      }
    });

    unpaidRetail.sort((a, b) => b.balanceDue - a.balanceDue);
    return {
      unpaidRetail,
      totalRetailDue,
      pendingEstimates,
      openInsurance,
      serviceRemindersDue,
    };
  }, [jobCards]);

  const hasAnyItem =
    summary.unpaidRetail.length > 0 ||
    summary.pendingEstimates.length > 0 ||
    summary.openInsurance.length > 0 ||
    summary.serviceRemindersDue > 0;

  if (!hasAnyItem) return null;

  return (
    <div className="fc-card p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
            Payments, Approvals &amp; Claims Tracker
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Items waiting for payment collection, estimate approval, or insurance surveyor sign-off.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('customers')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-[11px] font-bold cursor-pointer self-start sm:self-auto"
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>Service Due (30d): {summary.serviceRemindersDue}</span>
        </button>
      </div>

      {/* Clickable KPI Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => setActiveTab('UNPAID')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
            activeTab === 'UNPAID'
              ? 'border-rose-500 bg-rose-500/10'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <div className="space-y-0.5 min-w-0">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
              <Wallet className="w-3.5 h-3.5 text-rose-500" />
              Unpaid Retail
            </span>
            <p className="text-lg font-black font-mono text-slate-900 dark:text-white truncate">
              ₹{Math.round(summary.totalRetailDue).toLocaleString('en-IN')}
            </p>
          </div>
          <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 shrink-0">
            {summary.unpaidRetail.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('ESTIMATES')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
            activeTab === 'ESTIMATES'
              ? 'border-amber-500 bg-amber-500/10'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <div className="space-y-0.5 min-w-0">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
              Pending Approvals
            </span>
            <p className="text-lg font-black font-mono text-slate-900 dark:text-white truncate">
              {summary.pendingEstimates.length} card{summary.pendingEstimates.length === 1 ? '' : 's'}
            </p>
          </div>
          <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
            {summary.pendingEstimates.filter((e) => e.isCars24).length} C24
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('INSURANCE')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
            activeTab === 'INSURANCE'
              ? 'border-blue-500 bg-blue-500/10'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <div className="space-y-0.5 min-w-0">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-500" />
              Open Insurance Claims
            </span>
            <p className="text-lg font-black font-mono text-slate-900 dark:text-white truncate">
              {summary.openInsurance.length} claim{summary.openInsurance.length === 1 ? '' : 's'}
            </p>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>
      </div>

      {/* Actionable Preview Rows */}
      <div className="space-y-1.5">
        {activeTab === 'UNPAID' &&
          (summary.unpaidRetail.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">All retail invoices are settled.</p>
          ) : (
            summary.unpaidRetail.slice(0, 5).map(({ card, balanceDue, grandTotal }) => (
              <button
                key={card.id}
                type="button"
                onClick={() => onSelectJobCard(card.id)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-2 text-left text-xs cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono font-bold px-2 py-0.5 rounded bg-slate-900 dark:bg-slate-800 text-white text-[10px] shrink-0">
                    {card.vehicle.registrationNumber}
                  </span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {card.customer.name} · {card.vehicle.make} {card.vehicle.model}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] text-slate-500 hidden sm:inline">
                    of ₹{Math.round(grandTotal).toLocaleString('en-IN')}
                  </span>
                  <span className="font-mono font-black text-rose-600 dark:text-rose-400">
                    Due ₹{Math.round(balanceDue).toLocaleString('en-IN')}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
              </button>
            ))
          ))}

        {activeTab === 'ESTIMATES' &&
          (summary.pendingEstimates.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">No estimates or extra work waiting for approval.</p>
          ) : (
            summary.pendingEstimates.slice(0, 5).map(({ card, extraWorkCount, isCars24 }) => (
              <button
                key={card.id}
                type="button"
                onClick={() => onSelectJobCard(card.id)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-2 text-left text-xs cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono font-bold px-2 py-0.5 rounded bg-slate-900 dark:bg-slate-800 text-white text-[10px] shrink-0">
                    {card.vehicle.registrationNumber}
                  </span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {card.vehicle.make} {card.vehicle.model}
                  </span>
                  {isCars24 && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-700 dark:text-orange-300 shrink-0">
                      Cars24
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    {extraWorkCount > 0 ? `${extraWorkCount} extra work` : 'Estimate pending'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
              </button>
            ))
          ))}

        {activeTab === 'INSURANCE' &&
          (summary.openInsurance.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">No open insurance claims. Add claim details inside any Job Card.</p>
          ) : (
            summary.openInsurance.slice(0, 5).map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => onSelectJobCard(card.id)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-2 text-left text-xs cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono font-bold px-2 py-0.5 rounded bg-slate-900 dark:bg-slate-800 text-white text-[10px] shrink-0">
                    {card.vehicle.registrationNumber}
                  </span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {card.insuranceCompany || 'Insurance'}
                    {card.claimNumber ? ` · #${card.claimNumber}` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300">
                    {(card.surveyorStatus || 'SURVEY_PENDING').replace('_', ' ')}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
              </button>
            ))
          ))}

        {activeTab === 'UNPAID' && summary.unpaidRetail.length > 5 && (
          <button
            type="button"
            onClick={() => onNavigateTab('invoices')}
            className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline px-1 cursor-pointer"
          >
            View all {summary.unpaidRetail.length} unpaid invoices in Billing →
          </button>
        )}
      </div>
    </div>
  );
}
