import React, { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Inbox,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  fetchAllBookingsForStaff,
  fetchAllEnquiriesForStaff,
  fetchPendingPaymentSubmissionsForStaff,
  PaymentSubmissionRow,
  ServiceBookingRow,
  ServiceEnquiryRow,
  updateBookingStatusForStaff,
  updateEnquiryStatusForStaff,
  updatePaymentSubmissionStatus,
} from '../lib/customerPortalApi';
import { recordJobCardPayment } from '../lib/paymentLedger';
import { dispatchToastNotification, getJobCards, updateJobCard } from '../lib/storage';
import { getWhatsAppShareUrl } from '../lib/invoiceMetrics';
import { subscribeToStaffInboxRealtime } from '../lib/realtimePortal';
import { FuelType } from '../types';

interface CustomerRequestsInboxViewProps {
  onSelectJobCard: (id: string) => void;
  onOpenNewJobCardWithPrefill: (prefill: {
    regNo: string;
    make?: string;
    model?: string;
    variant?: string;
    fuelType?: FuelType;
    customerName?: string;
    customerPhone?: string;
    workOrderNotes?: string;
    cityId?: string;
    cityName?: string;
    workshopId?: string;
    workshopName?: string;
    isCars24?: boolean;
  }) => void;
}

export function CustomerRequestsInboxView({
  onSelectJobCard,
  onOpenNewJobCardWithPrefill,
}: CustomerRequestsInboxViewProps) {
  const [tab, setTab] = useState<'BOOKINGS' | 'ENQUIRIES' | 'UPI_CLAIMS'>('BOOKINGS');
  const [bookings, setBookings] = useState<ServiceBookingRow[]>([]);
  const [enquiries, setEnquiries] = useState<ServiceEnquiryRow[]>([]);
  const [claims, setClaims] = useState<PaymentSubmissionRow[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const loadInbox = useCallback(async () => {
    setIsLoading(true);
    try {
      const [b, e, c] = await Promise.all([
        fetchAllBookingsForStaff(),
        fetchAllEnquiriesForStaff(),
        fetchPendingPaymentSubmissionsForStaff(),
      ]);
      setBookings(b);
      setEnquiries(e);
      setClaims(c);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInbox();
    return subscribeToStaffInboxRealtime({
      onChange: () => void loadInbox(),
      showToasts: false,
    });
  }, [loadInbox]);

  const handleConvertBooking = async (b: ServiceBookingRow) => {
    const servicesText = b.selectedServices.map((s) => `• ${s.title} (₹${Math.round(s.price)})`).join('\n');
    await updateBookingStatusForStaff(b.id, 'CONVERTED');
    setBookings((prev) => prev.map((row) => (row.id === b.id ? { ...row, status: 'CONVERTED' } : row)));
    onOpenNewJobCardWithPrefill({
      regNo: b.registrationNumber,
      make: b.make,
      model: b.model,
      variant: b.variant,
      fuelType: b.fuelType as FuelType | undefined,
      customerName: b.customerName,
      customerPhone: b.customerPhone,
      cityId: b.cityId,
      cityName: b.cityName,
      workshopId: b.workshopId,
      workshopName: b.workshopName,
      isCars24: false,
      workOrderNotes: [
        `Online Booking: ${b.id}`,
        b.preferredDate ? `Preferred: ${b.preferredDate}${b.preferredSlot ? ` (${b.preferredSlot})` : ''}` : '',
        b.pickupRequested ? `Pickup Address: ${b.pickupAddress || 'Requested'}` : '',
        servicesText ? `Requested Services:\n${servicesText}` : '',
        b.notes ? `Notes: ${b.notes}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    });
  };

  const handleVerifyClaim = async (claim: PaymentSubmissionRow) => {
    const ledgerRes = await recordJobCardPayment({
      jobCardId: claim.jobCardId,
      workshopId: claim.workshopId,
      amount: claim.amount,
      paymentMode: 'UPI',
      transactionRef: claim.utrRef,
      notes: `Verified online UPI claim${claim.utrRef ? ` (UTR: ${claim.utrRef})` : ''}`,
    });

    if (!ledgerRes.success) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Ledger Insert Failed',
        message: ledgerRes.error || 'Could not credit payment_records.',
      });
      return;
    }

    const card = getJobCards().find((j) => j.id === claim.jobCardId);
    if (card) {
      updateJobCard(card.id, (prev) => ({
        ...prev,
        advancePaid: (prev.advancePaid || 0) + claim.amount,
      }));
    }

    await updatePaymentSubmissionStatus(claim.id, 'VERIFIED');
    setClaims((prev) => prev.map((c) => (c.id === claim.id ? { ...c, status: 'VERIFIED' } : c)));
    dispatchToastNotification({
      type: 'SUCCESS',
      title: 'UPI Payment Verified',
      message: `₹${Math.round(claim.amount).toLocaleString('en-IN')} credited to ${claim.jobCardId}.`,
      jobCardId: claim.jobCardId,
    });
  };

  const pendingBookings = bookings.filter((b) => b.status === 'PENDING').length;
  const openEnquiries = enquiries.filter((e) => e.status === 'OPEN').length;
  const pendingClaims = claims.filter((c) => c.status === 'PENDING_VERIFICATION').length;

  return (
    <div className="space-y-5 fc-animate-in">
      <div className="fc-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Inbox className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
              Online Bookings, Enquiries &amp; UPI Claims
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Requests submitted directly from the FixoCar customer website (`/`).
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadInbox}
          disabled={isLoading}
          className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>{isLoading ? 'Refreshing...' : 'Refresh'}</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {([
          { id: 'BOOKINGS', label: `Bookings (${pendingBookings} pending)` },
          { id: 'ENQUIRIES', label: `Enquiries (${openEnquiries} open)` },
          { id: 'UPI_CLAIMS', label: `UPI Claims (${pendingClaims} pending)` },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
              tab === t.id
                ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Bookings List */}
      {tab === 'BOOKINGS' && (
        <div className="space-y-3">
          {bookings.length === 0 ? (
            <div className="fc-card p-8 text-center text-xs text-slate-500">
              No online service bookings yet.
            </div>
          ) : (
            bookings.map((b) => (
              <div key={b.id} className="fc-card p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-black text-xs px-2 py-0.5 rounded bg-slate-900 text-white">
                        {b.registrationNumber}
                      </span>
                      <span className="font-bold text-sm text-slate-900 dark:text-white">
                        {b.make} {b.model}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">
                        {b.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      <strong>{b.customerName}</strong> · {b.customerPhone}
                      {b.workshopName ? ` · ${b.workshopName}` : ''}
                    </p>
                    {b.preferredDate && (
                      <p className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {b.preferredDate} {b.preferredSlot || ''}
                        {b.pickupRequested ? ' · Pickup Requested' : ''}
                      </p>
                    )}
                    {b.selectedServices.length > 0 && (
                      <p className="text-[11px] text-slate-500">
                        Services: {b.selectedServices.map((s) => s.title).join(', ')} (Est. ₹{Math.round(b.estimatedTotal).toLocaleString('en-IN')})
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap justify-end shrink-0">
                    <a
                      href={`tel:${b.customerPhone}`}
                      className="px-2.5 py-1.5 rounded-lg bg-blue-500/10 text-blue-700 dark:text-blue-300 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Call
                    </a>
                    {b.status === 'PENDING' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await updateBookingStatusForStaff(b.id, 'CONFIRMED');
                          setBookings((prev) => prev.map((r) => (r.id === b.id ? { ...r, status: 'CONFIRMED' } : r)));
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Confirm
                      </button>
                    )}
                    {b.status !== 'CONVERTED' && b.status !== 'CANCELLED' && (
                      <button
                        type="button"
                        onClick={() => handleConvertBooking(b)}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Convert to Job Card
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Enquiries List */}
      {tab === 'ENQUIRIES' && (
        <div className="space-y-3">
          {enquiries.length === 0 ? (
            <div className="fc-card p-8 text-center text-xs text-slate-500">
              No website enquiries yet.
            </div>
          ) : (
            enquiries.map((e) => (
              <div key={e.id} className="fc-card p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-slate-900 dark:text-white">{e.name}</span>
                    <span className="font-mono text-slate-500">{e.phone}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300">
                      {e.status}
                    </span>
                  </div>
                  {e.vehicleInfo && <p className="text-slate-500">Vehicle: {e.vehicleInfo}</p>}
                  <p className="text-slate-700 dark:text-slate-200">{e.message}</p>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                  <a
                    href={`tel:${e.phone}`}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-500/10 text-blue-700 dark:text-blue-300 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Call
                  </a>
                  <a
                    href={getWhatsAppShareUrl(e.phone, `Hello ${e.name}, thanks for contacting FixoCar! How can we help with your vehicle?`)}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                  {e.status !== 'RESOLVED' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateEnquiryStatusForStaff(e.id, 'RESOLVED');
                        setEnquiries((prev) => prev.map((r) => (r.id === e.id ? { ...r, status: 'RESOLVED' } : r)));
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-[11px] font-bold cursor-pointer"
                    >
                      Mark Done
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* UPI Payment Claims */}
      {tab === 'UPI_CLAIMS' && (
        <div className="space-y-3">
          {claims.length === 0 ? (
            <div className="fc-card p-8 text-center text-xs text-slate-500">
              No customer UPI payment claims waiting for verification.
            </div>
          ) : (
            claims.map((c) => (
              <div key={c.id} className="fc-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Wallet className="w-4 h-4 text-emerald-500" />
                    <span className="font-mono font-black text-sm text-slate-900 dark:text-white">
                      ₹{Math.round(c.amount).toLocaleString('en-IN')}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectJobCard(c.jobCardId)}
                      className="font-mono font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                    >
                      {c.jobCardId}
                    </button>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {c.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-slate-500">
                    UTR: <strong className="font-mono">{c.utrRef || 'Not provided'}</strong>
                    {c.notes ? ` · ${c.notes}` : ''}
                  </p>
                </div>

                {c.status === 'PENDING_VERIFICATION' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleVerifyClaim(c)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Verify &amp; Credit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await updatePaymentSubmissionStatus(c.id, 'REJECTED');
                        setClaims((prev) => prev.map((r) => (r.id === c.id ? { ...r, status: 'REJECTED' } : r)));
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
