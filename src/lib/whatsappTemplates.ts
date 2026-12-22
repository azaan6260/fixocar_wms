import { JobCard } from '../types';
import { getWhatsAppShareUrl } from './invoiceMetrics';

export type WorkshopMessageType =
  | 'CHECK_IN'
  | 'ESTIMATE'
  | 'WORK_PROOF'
  | 'READY_PICKUP'
  | 'PAYMENT_RECEIPT'
  | 'SERVICE_REMINDER';

export function buildWorkshopWhatsAppMessage(
  card: JobCard,
  type: WorkshopMessageType,
  extra?: { totalInclGst?: number; amountPaid?: number; balanceDue?: number; paymentMode?: string; nextServiceDate?: string }
): string {
  const reg = card.vehicle.registrationNumber;
  const carName = `${card.vehicle.make} ${card.vehicle.model}`.trim();
  const total = Math.round(extra?.totalInclGst ?? 0);
  const paid = Math.round(extra?.amountPaid ?? card.advancePaid ?? 0);
  const due = Math.round(extra?.balanceDue ?? Math.max(0, total - paid));

  switch (type) {
    case 'CHECK_IN':
      return [
        `*FixoCar Workshop — Vehicle Check-In Confirmed*`,
        `Hello ${card.customer.name},`,
        `Your *${carName}* (${reg}) has been checked in safely.`,
        `Job Card: *${card.id}*`,
        `We'll share the inspection & GST-inclusive estimate shortly.`,
      ].join('\n');

    case 'ESTIMATE': {
      const approvedTasks = card.tasks.filter(t => t.approvalStatus !== 'REJECTED' && t.isCustomerApproved !== false);
      const itemLines = approvedTasks.slice(0, 10).map(
        (t, idx) => `${idx + 1}. ${t.title} — ₹${Math.round(t.customerPrice || 0).toLocaleString('en-IN')}`
      );
      return [
        `*FixoCar Workshop — Estimate (Inclusive of GST)*`,
        `Hello ${card.customer.name},`,
        `Vehicle: *${carName}* (${reg}) · Job Card: *${card.id}*`,
        ``,
        ...itemLines,
        approvedTasks.length > 10 ? `...and ${approvedTasks.length - 10} more items.` : ``,
        ``,
        `*Total Estimate: ₹${total.toLocaleString('en-IN')}* (incl. GST)`,
        `Reply *YES* to approve and start work.`,
      ].filter(Boolean).join('\n');
    }

    case 'WORK_PROOF': {
      const proofCount = card.tasks.reduce((sum, t) => sum + (t.proofMedia?.length || 0), 0);
      return [
        `*FixoCar Workshop — Work Progress Update*`,
        `Hello ${card.customer.name},`,
        `Work is in progress on your *${carName}* (${reg}).`,
        `Job Card: *${card.id}* · ${proofCount} work proof photo/video item(s) uploaded.`,
      ].join('\n');
    }

    case 'READY_PICKUP':
      return [
        `*FixoCar Workshop — Vehicle Ready for Pickup*`,
        `Hello ${card.customer.name},`,
        `Your *${carName}* (${reg}) has passed QC and is ready for delivery!`,
        `Job Card: *${card.id}*`,
        total > 0 ? `• Total Bill (incl. GST): *₹${total.toLocaleString('en-IN')}*` : ``,
        paid > 0 ? `• Paid / Advance: ₹${paid.toLocaleString('en-IN')}` : ``,
        due > 0 ? `• Balance Due: *₹${due.toLocaleString('en-IN')}*` : `• Payment Status: *Paid in Full*`,
        `Thank you for choosing FixoCar!`,
      ].filter(Boolean).join('\n');

    case 'PAYMENT_RECEIPT':
      return [
        `*FixoCar Workshop — Payment Receipt*`,
        `Received *₹${paid.toLocaleString('en-IN')}*${extra?.paymentMode ? ` via ${extra.paymentMode}` : ''} for *${carName}* (${reg}).`,
        `Job Card: *${card.id}*`,
        due > 0 ? `Remaining Balance: *₹${due.toLocaleString('en-IN')}*` : `Invoice is now *Paid in Full*.`,
        `Thank you!`,
      ].join('\n');

    case 'SERVICE_REMINDER':
      return [
        `*FixoCar Workshop — Service Reminder*`,
        `Hello ${card.customer.name},`,
        `Your *${carName}* (${reg}) is due for its periodic service${extra?.nextServiceDate ? ` on *${extra.nextServiceDate}*` : ' soon'}.`,
        `Reply to book a pickup or workshop slot!`,
      ].join('\n');
  }
}

export function getWorkshopWhatsAppUrl(
  card: JobCard,
  type: WorkshopMessageType,
  extra?: { totalInclGst?: number; amountPaid?: number; balanceDue?: number; paymentMode?: string; nextServiceDate?: string }
): string {
  return getWhatsAppShareUrl(card.customer.phone, buildWorkshopWhatsAppMessage(card, type, extra));
}
