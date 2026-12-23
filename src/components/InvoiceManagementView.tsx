import React, { useMemo, useState } from 'react';
import { JobCard, UserRole } from '../types';
import {
  getJobCards,
  updateJobCard,
  updateJobCardGSTInvoice,
  dispatchToastNotification,
} from '../lib/storage';
import { GSTInvoiceView } from './GSTInvoiceView';
import {
  DEFAULT_WORKSHOP_GSTIN,
  DEFAULT_CARS24_GSTIN,
} from '../lib/hsnData';
import {
  calculateCardInvoiceMetrics,
  buildCustomerInvoiceShareText,
  getWhatsAppShareUrl,
  CardInvoiceMetrics,
} from '../lib/invoiceMetrics';
import { recordJobCardPayment } from '../lib/paymentLedger';
import {
  FileText,
  Search,
  Plus,
  CheckCircle2,
  Clock,
  Car,
  User,
  Building2,
  ChevronRight,
  X,
  Receipt,
  Sparkles,
  MessageCircle,
  Wallet,
  AlertTriangle,
} from 'lucide-react';

interface InvoiceManagementViewProps {
  currentRole: UserRole;
  onSelectJobCard?: (id: string) => void;
}

interface EnrichedInvoice extends CardInvoiceMetrics {
  card: JobCard;
}

export function InvoiceManagementView({ currentRole, onSelectJobCard }: InvoiceManagementViewProps) {
  const [jobCards, setJobCards] = useState<JobCard[]>(() => getJobCards());
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'DUE' | 'PAID' | 'READY' | 'CARS24'>('ALL');

  const [selectedInvoiceCard, setSelectedInvoiceCard] = useState<JobCard | null>(null);
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [selectedCardForCreation, setSelectedCardForCreation] = useState<string>('');

  // Quick 1-tap customer payment recording state
  const [paymentTarget, setPaymentTarget] = useState<EnrichedInvoice | null>(null);
  const [paymentAmount, setPaymentAmount] = useState<string>('');
  const [paymentMode, setPaymentMode] = useState<'UPI' | 'CASH' | 'CARD' | 'BANK'>('UPI');

  const refreshCards = () => {
    setJobCards(getJobCards());
  };

  const enrichedInvoices = useMemo<EnrichedInvoice[]>(() => {
    return jobCards.map((card) => ({
      card,
      ...calculateCardInvoiceMetrics(card),
    }));
  }, [jobCards]);

  const counts = useMemo(() => {
    let due = 0;
    let paid = 0;
    let ready = 0;
    let cars24 = 0;
    let totalBilledValue = 0;
    let totalGstCollected = 0;
    let totalPaidValue = 0;
    let totalOutstandingDue = 0;

    enrichedInvoices.forEach((item) => {
      if (item.balanceDue > 0.5) due++;
      else paid++;
      if (
        !item.card.invoiceNumber &&
        (item.card.status === 'READY_FOR_DELIVERY' ||
          item.card.status === 'QC_PENDING' ||
          item.card.status === 'PDI_QC' ||
          item.card.status === 'RFC' ||
          item.card.status === 'DELIVERED')
      ) {
        ready++;
      }
      if (item.card.isCars24) cars24++;

      totalBilledValue += item.grandTotal;
      totalGstCollected += item.totalTax;
      totalPaidValue += item.advancePaid;
      totalOutstandingDue += item.balanceDue;
    });

    return {
      total: enrichedInvoices.length,
      due,
      paid,
      ready,
      cars24,
      totalBilledValue,
      totalGstCollected,
      totalPaidValue,
      totalOutstandingDue,
    };
  }, [enrichedInvoices]);

  const filteredInvoices = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return enrichedInvoices.filter((item) => {
      const { card, invNum, balanceDue, isFullyPaid } = item;
      const matchesSearch =
        !query ||
        invNum.toLowerCase().includes(query) ||
        card.id.toLowerCase().includes(query) ||
        card.customer.name.toLowerCase().includes(query) ||
        card.customer.phone.includes(query) ||
        card.vehicle.registrationNumber.toLowerCase().includes(query) ||
        card.vehicle.make.toLowerCase().includes(query) ||
        card.vehicle.model.toLowerCase().includes(query) ||
        (card.customerGstin && card.customerGstin.toLowerCase().includes(query));

      if (!matchesSearch) return false;

      if (statusFilter === 'PAID') return isFullyPaid;
      if (statusFilter === 'DUE') return balanceDue > 0.5;
      if (statusFilter === 'READY') {
        return (
          !card.invoiceNumber &&
          (card.status === 'READY_FOR_DELIVERY' ||
            card.status === 'QC_PENDING' ||
            card.status === 'PDI_QC' ||
            card.status === 'RFC' ||
            card.status === 'DELIVERED')
        );
      }
      if (statusFilter === 'CARS24') return Boolean(card.isCars24);

      return true;
    });
  }, [enrichedInvoices, searchTerm, statusFilter]);

  const handleGenerateInvoiceForCard = () => {
    if (!selectedCardForCreation) return;
    const targetCard = jobCards.find((c) => c.id === selectedCardForCreation);
    if (!targetCard) return;

    if (!targetCard.invoiceNumber) {
      updateJobCardGSTInvoice(targetCard.id, {
        invoiceNumber: `INV/2026-27/${targetCard.id.replace('JC-', '')}`,
        invoiceDate: new Date().toISOString().split('T')[0],
        workshopGstin: targetCard.workshopGstin || DEFAULT_WORKSHOP_GSTIN,
        customerGstin: targetCard.customerGstin || (targetCard.isCars24 ? DEFAULT_CARS24_GSTIN : ''),
      });
      refreshCards();
    }
    const updated = getJobCards().find((c) => c.id === targetCard.id) || targetCard;
    setSelectedInvoiceCard(updated);
    setShowGenerateModal(false);
    setSelectedCardForCreation('');
  };

  const openQuickPaymentModal = (item: EnrichedInvoice) => {
    setPaymentTarget(item);
    setPaymentAmount(String(Math.round(item.balanceDue)));
    setPaymentMode('UPI');
  };

  const handleSaveQuickPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    const addAmount = Number(paymentAmount);
    if (!Number.isFinite(addAmount) || addAmount <= 0) return;

    const card = paymentTarget.card;
    const nextPaid = (card.advancePaid || 0) + addAmount;
    const remaining = Math.max(0, paymentTarget.grandTotal - nextPaid);

    const ledgerResult = await recordJobCardPayment({
      jobCardId: card.id,
      workshopId: card.workshopId,
      amount: addAmount,
      paymentMode,
      notes: remaining <= 0.5 ? 'Final settlement (Paid in Full)' : 'Partial payment',
    });

    updateJobCard(card.id, (prev) => ({
      ...prev,
      advancePaid: nextPaid,
    }));

    if (!ledgerResult.success) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Payment Updated Locally Only',
        message: `₹${Math.round(addAmount).toLocaleString('en-IN')} (${paymentMode}) updated on job card, but ledger sync failed: ${ledgerResult.error || 'Database error'}.`,
        vehicleReg: card.vehicle.registrationNumber,
        jobCardId: card.id,
      });
    } else {
      dispatchToastNotification({
        type: 'SUCCESS',
        title: remaining <= 0.5 ? 'Invoice Paid in Full' : 'Payment Recorded',
        message: `₹${Math.round(addAmount).toLocaleString('en-IN')} (${paymentMode}) saved to ledger for ${card.vehicle.registrationNumber}.`,
        vehicleReg: card.vehicle.registrationNumber,
        jobCardId: card.id,
      });
    }

    setPaymentTarget(null);
    setPaymentAmount('');
    refreshCards();
  };

  return (
    <div className="space-y-5 fc-animate-in">
      {/* Header */}
      <div className="fc-card p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Receipt className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2 flex-wrap">
              <span>GST Billing & Invoices</span>
              <span className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-mono font-bold px-2 py-0.5 rounded-full">
                {counts.total} records
              </span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tax-accurate billing (handles inclusive & exclusive GST, skips pending extra work) with 1-tap payment & WhatsApp share.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowGenerateModal(true)}
          className="fc-btn-primary text-xs shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>New GST Invoice</span>
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="fc-card p-4 space-y-1">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Total Billed</p>
          <p className="text-xl font-black text-slate-900 dark:text-white font-mono">
            ₹{Math.round(counts.totalBilledValue).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500 font-mono">{counts.cars24} Cars24 B2B</p>
        </div>

        <div className="fc-card p-4 space-y-1">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">GST Output</p>
          <p className="text-xl font-black text-amber-600 dark:text-amber-400 font-mono">
            ₹{Math.round(counts.totalGstCollected).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500">CGST / SGST / IGST</p>
        </div>

        <div className="fc-card p-4 space-y-1">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Collected</p>
          <p className="text-xl font-black text-emerald-600 dark:text-emerald-400 font-mono">
            ₹{Math.round(counts.totalPaidValue).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">{counts.paid} settled</p>
        </div>

        <div className="fc-card p-4 space-y-1">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Balance Due</p>
          <p className="text-xl font-black text-rose-600 dark:text-rose-400 font-mono">
            ₹{Math.round(counts.totalOutstandingDue).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold">{counts.due} pending</p>
        </div>
      </div>

      {/* Search & Filter Pills */}
      <div className="fc-card p-3.5 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search invoice #, reg #, customer, phone..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="fc-input pl-9 pr-8 py-2 text-xs"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 md:pb-0">
          {[
            { id: 'ALL' as const, label: `All (${counts.total})`, activeClass: 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900' },
            { id: 'DUE' as const, label: `Due (${counts.due})`, activeClass: 'bg-rose-600 text-white' },
            { id: 'PAID' as const, label: `Paid (${counts.paid})`, activeClass: 'bg-emerald-600 text-white' },
            { id: 'READY' as const, label: `Ready to Bill (${counts.ready})`, activeClass: 'bg-blue-600 text-white' },
            { id: 'CARS24' as const, label: `Cars24 (${counts.cars24})`, activeClass: 'bg-orange-600 text-white' },
          ].map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setStatusFilter(pill.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                statusFilter === pill.id
                  ? pill.activeClass
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {/* Invoice Ledger Table */}
      {filteredInvoices.length === 0 ? (
        <div className="fc-card text-center py-14 space-y-2">
          <Receipt className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
          <h3 className="font-bold text-slate-800 dark:text-slate-200 text-sm">No matching invoices</h3>
          <p className="text-xs text-slate-500">Adjust the search filter or issue a GST invoice for a job card.</p>
        </div>
      ) : (
        <div className="fc-card overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800">
                <th className="p-3.5 pl-4">Invoice & Job Card</th>
                <th className="p-3.5">Client</th>
                <th className="p-3.5">Vehicle</th>
                <th className="p-3.5 text-right font-mono">Taxable</th>
                <th className="p-3.5 text-right font-mono">GST</th>
                <th className="p-3.5 text-right font-mono">Total</th>
                <th className="p-3.5 text-right font-mono">Balance</th>
                <th className="p-3.5 text-center">Status</th>
                <th className="p-3.5 text-right pr-4">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredInvoices.map((item) => {
                const { card, invNum, invDate, taxable, totalTax, grandTotal, balanceDue, isFullyPaid, hasPendingAdditionalWork } = item;
                const waUrl = getWhatsAppShareUrl(
                  card.customer.phone,
                  buildCustomerInvoiceShareText(card, item)
                );

                return (
                  <tr key={card.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="p-3.5 pl-4 space-y-0.5">
                      <p className="font-mono font-bold text-slate-900 dark:text-slate-100">{invNum}</p>
                      <p className="text-[11px] text-slate-500 font-mono">{card.id} · {invDate}</p>
                      {hasPendingAdditionalWork && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-1.5 py-0.5 rounded">
                          <AlertTriangle className="w-3 h-3" /> Pending extra work excluded
                        </span>
                      )}
                    </td>

                    <td className="p-3.5 space-y-0.5">
                      <p className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        {card.isCars24 ? (
                          <Building2 className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                        ) : (
                          <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate max-w-[160px]">{card.customer.name}</span>
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono">{card.customer.phone}</p>
                    </td>

                    <td className="p-3.5 space-y-0.5">
                      <p className="font-mono font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1">
                        <Car className="w-3.5 h-3.5 shrink-0" />
                        <span>{card.vehicle.registrationNumber}</span>
                      </p>
                      <p className="text-[11px] text-slate-500">{card.vehicle.make} {card.vehicle.model}</p>
                    </td>

                    <td className="p-3.5 text-right font-mono text-slate-700 dark:text-slate-300">
                      ₹{Math.round(taxable).toLocaleString('en-IN')}
                    </td>

                    <td className="p-3.5 text-right font-mono font-semibold text-amber-600 dark:text-amber-400">
                      ₹{Math.round(totalTax).toLocaleString('en-IN')}
                    </td>

                    <td className="p-3.5 text-right font-mono font-black text-slate-900 dark:text-white">
                      ₹{Math.round(grandTotal).toLocaleString('en-IN')}
                    </td>

                    <td className="p-3.5 text-right font-mono font-bold">
                      {balanceDue > 0.5 ? (
                        <span className="text-rose-600 dark:text-rose-400">
                          ₹{Math.round(balanceDue).toLocaleString('en-IN')}
                        </span>
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400">₹0</span>
                      )}
                    </td>

                    <td className="p-3.5 text-center">
                      {card.isCars24 ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-orange-500/25">
                          Cars24
                        </span>
                      ) : isFullyPaid ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Paid
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Due
                        </span>
                      )}
                    </td>

                    <td className="p-3.5 pr-4">
                      <div className="flex items-center justify-end gap-1.5">
                        {balanceDue > 0.5 && (
                          <button
                            type="button"
                            onClick={() => openQuickPaymentModal(item)}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                            title="Record customer payment"
                          >
                            <Wallet className="w-3.5 h-3.5" />
                            <span>Pay</span>
                          </button>
                        )}

                        {!card.isCars24 && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 transition-colors"
                            title="Send bill summary on WhatsApp"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => setSelectedInvoiceCard(card)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                          title="Open / Print GST Tax Invoice"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Invoice</span>
                        </button>

                        {onSelectJobCard && (
                          <button
                            type="button"
                            onClick={() => onSelectJobCard(card.id)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                            title="Open Job Card"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Quick 1-Tap Customer Payment Modal */}
      {paymentTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveQuickPayment}
            className="fc-card w-full max-w-sm p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-black text-sm text-slate-900 dark:text-white">Record Customer Payment</h3>
                <p className="text-[11px] text-slate-500 font-mono">
                  {paymentTarget.card.vehicle.registrationNumber} · {paymentTarget.invNum}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-semibold">Balance Due</span>
              <span className="font-mono font-black text-rose-600 dark:text-rose-400 text-base">
                ₹{Math.round(paymentTarget.balanceDue).toLocaleString('en-IN')}
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Amount Received (₹)</label>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={paymentAmount}
                onChange={(e) => setPaymentAmount(e.target.value)}
                className="fc-input font-mono font-bold text-base"
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Payment Mode</label>
              <div className="grid grid-cols-4 gap-1.5">
                {(['UPI', 'CASH', 'CARD', 'BANK'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPaymentMode(mode)}
                    className={`py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      paymentMode === mode
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPaymentTarget(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Save Payment</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full GST Invoice Modal */}
      {selectedInvoiceCard && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-5xl p-5 sm:p-7 space-y-4 shadow-2xl my-8 relative">
            <button
              type="button"
              onClick={() => {
                setSelectedInvoiceCard(null);
                refreshCards();
              }}
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-700 dark:hover:text-white p-2 rounded-lg bg-slate-100 dark:bg-slate-800 transition-colors z-10 cursor-pointer"
              aria-label="Close invoice"
            >
              <X className="w-5 h-5" />
            </button>

            <GSTInvoiceView
              card={selectedInvoiceCard}
              onRefreshCard={() => {
                refreshCards();
                const updated = getJobCards().find((c) => c.id === selectedInvoiceCard.id);
                if (updated) setSelectedInvoiceCard(updated);
              }}
              currentRole={currentRole}
            />
          </div>
        </div>
      )}

      {/* Generate Invoice Modal */}
      {showGenerateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="fc-card w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Receipt className="w-5 h-5 text-amber-500" />
                <h3 className="font-black text-base text-slate-900 dark:text-slate-100">Issue GST Invoice</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGenerateModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block font-bold text-slate-700 dark:text-slate-300">Select Job Card</label>
              <select
                value={selectedCardForCreation}
                onChange={(e) => setSelectedCardForCreation(e.target.value)}
                className="fc-input font-mono font-bold text-xs"
              >
                <option value="">-- Choose Job Card --</option>
                {jobCards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.id} · {c.vehicle.registrationNumber} · {c.customer.name}{c.invoiceNumber ? ' (Invoiced)' : ''}
                  </option>
                ))}
              </select>

              <p className="text-[11px] text-slate-500 bg-slate-50 dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                Assigns the next GST invoice number and includes only approved tasks and parts (respecting tax-inclusive prices).
              </p>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowGenerateModal(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!selectedCardForCreation}
                  onClick={handleGenerateInvoiceForCard}
                  className="fc-btn-primary text-xs disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Generate & Open</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
