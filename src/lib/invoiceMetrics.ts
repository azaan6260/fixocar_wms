import { JobCard, JobTask } from '../types';
import { getDefaultHSNForCategory } from './hsnData';

export function isTaskBillable(task: JobTask): boolean {
  if (task.isCustomerApproved === false) return false;
  if (task.approvalStatus === 'REJECTED') return false;
  if (task.isAdditionalWork && task.approvalStatus === 'PENDING') return false;
  return true;
}

export function splitGstAmount(
  amount: number,
  gstRate: number,
  isTaxInclusive?: boolean
): { taxable: number; tax: number; gross: number } {
  const safeAmount = Math.max(0, Number(amount) || 0);
  const safeRate = Math.max(0, Number(gstRate) || 0);

  if (isTaxInclusive && safeRate > 0) {
    const taxable = safeAmount / (1 + safeRate / 100);
    return {
      taxable,
      tax: safeAmount - taxable,
      gross: safeAmount,
    };
  }

  const tax = (safeAmount * safeRate) / 100;
  return {
    taxable: safeAmount,
    tax,
    gross: safeAmount + tax,
  };
}

export interface CardInvoiceMetrics {
  invNum: string;
  invDate: string;
  taxable: number;
  totalTax: number;
  gross: number;
  discount: number;
  grandTotal: number;
  advancePaid: number;
  balanceDue: number;
  isFullyPaid: boolean;
  hasPendingAdditionalWork: boolean;
}

export function calculateCardInvoiceMetrics(card: JobCard): CardInvoiceMetrics {
  let taxable = 0;
  let totalTax = 0;
  let hasPendingAdditionalWork = false;

  card.tasks.forEach((task) => {
    if (task.isAdditionalWork && task.approvalStatus === 'PENDING') {
      hasPendingAdditionalWork = true;
    }
    if (!isTaskBillable(task)) return;

    const taskItemId = `task-${task.id}`;
    const savedTaskTax = card.customItemTaxRates?.[taskItemId];
    const defaultTaskHsn = getDefaultHSNForCategory(task.category, false);
    const taskRate = savedTaskTax?.gstRate ?? task.gstRate ?? defaultTaskHsn.rate;
    // All workshop rates are GST-inclusive by default; only treat as exclusive if explicitly set to false
    const labor = splitGstAmount(task.customerPrice || 0, taskRate, task.isTaxInclusive !== false);
    taxable += labor.taxable;
    totalTax += labor.tax;

    if (task.requisitions && task.requisitions.length > 0) {
      task.requisitions.forEach((req) => {
        if (['APPROVED', 'ORDERED', 'RECEIVED', 'CONSUMED'].includes(req.status)) {
          const reqItemId = `req-${req.id}`;
          const savedReqTax = card.customItemTaxRates?.[reqItemId];
          const defaultPartHsn = getDefaultHSNForCategory(task.category, true);
          const partRate = savedReqTax?.gstRate ?? req.gstRate ?? defaultPartHsn.rate;
          const partVal = req.approvedPrice || (req.suggestedPrice || 0) * req.quantity;
          const partSplit = splitGstAmount(partVal, partRate, req.isTaxInclusive !== false);
          taxable += partSplit.taxable;
          totalTax += partSplit.tax;
        }
      });
    } else if (task.partsList && task.partsList.length > 0) {
      task.partsList.forEach((p) => {
        const partItemId = `part-${p.id}`;
        const savedPartTax = card.customItemTaxRates?.[partItemId];
        const defaultPartHsn = getDefaultHSNForCategory(task.category, true);
        const partRate = savedPartTax?.gstRate ?? p.gstRate ?? defaultPartHsn.rate;
        const partVal = p.totalPrice || p.unitPrice * p.quantity;
        const partSplit = splitGstAmount(partVal, partRate, p.isTaxInclusive !== false);
        taxable += partSplit.taxable;
        totalTax += partSplit.tax;
      });
    }
  });

  const gross = taxable + totalTax;
  const discount = card.discount || 0;
  const grandTotal = Math.max(0, gross - discount);
  const advancePaid = card.advancePaid || 0;
  const balanceDue = Math.max(0, grandTotal - advancePaid);
  const isFullyPaid = balanceDue <= 0.5;

  const invNum = card.invoiceNumber || `INV/2026-27/${card.id.replace('JC-', '')}`;
  const invDate = card.invoiceDate || card.createdAt;

  return {
    invNum,
    invDate,
    taxable,
    totalTax,
    gross,
    discount,
    grandTotal,
    advancePaid,
    balanceDue,
    isFullyPaid,
    hasPendingAdditionalWork,
  };
}

export function buildCustomerInvoiceShareText(
  card: JobCard,
  metrics: Pick<CardInvoiceMetrics, 'invNum' | 'grandTotal' | 'advancePaid' | 'balanceDue'>
): string {
  const lines = [
    `*FixoCar Workshop — GST Invoice Summary*`,
    `Invoice: *${metrics.invNum}*`,
    `Job Card: ${card.id}`,
    `Vehicle: *${card.vehicle.registrationNumber}* (${card.vehicle.make} ${card.vehicle.model})`,
    `Customer: ${card.customer.name}`,
    ``,
    `• Grand Total: *₹${Math.round(metrics.grandTotal).toLocaleString('en-IN')}*`,
    `• Paid / Advance: ₹${Math.round(metrics.advancePaid).toLocaleString('en-IN')}`,
    `• Balance Due: *₹${Math.round(metrics.balanceDue).toLocaleString('en-IN')}*`,
    ``,
    metrics.balanceDue > 0
      ? `Please complete the balance payment at vehicle handover. Thank you for choosing FixoCar!`
      : `Payment received in full. Thank you for choosing FixoCar!`,
  ];
  return lines.join('\n');
}

export function getWhatsAppShareUrl(phone: string | undefined, message: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  const encoded = encodeURIComponent(message);
  return normalized ? `https://wa.me/${normalized}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}
