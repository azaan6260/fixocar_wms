import { getSupabaseClient } from './supabaseClient';
import { getAuthUser } from './storage';

export interface JobPaymentRecord {
  id: string;
  jobCardId: string;
  workshopId?: string;
  amount: number;
  paymentMode: 'UPI' | 'CASH' | 'CARD' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';
  transactionRef?: string;
  notes?: string;
  recordedById?: string;
  recordedByName?: string;
  paidAt: string;
}

export async function recordJobCardPayment(params: {
  jobCardId: string;
  workshopId?: string;
  amount: number;
  paymentMode: 'UPI' | 'CASH' | 'CARD' | 'BANK' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';
  transactionRef?: string;
  notes?: string;
}): Promise<{ success: boolean; record?: JobPaymentRecord; error?: string }> {
  const normalizedMode =
    params.paymentMode === 'BANK' ? 'BANK_TRANSFER' : params.paymentMode;
  const user = getAuthUser();
  const id = `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const paidAt = new Date().toISOString();

  const record: JobPaymentRecord = {
    id,
    jobCardId: params.jobCardId,
    workshopId: params.workshopId,
    amount: params.amount,
    paymentMode: normalizedMode,
    transactionRef: params.transactionRef,
    notes: params.notes,
    recordedById: user?.id,
    recordedByName: user?.name || user?.role,
    paidAt,
  };

  const client = getSupabaseClient();
  if (!client) {
    return { success: true, record };
  }

  const { error } = await client.from('payment_records').insert({
    id,
    job_card_id: params.jobCardId,
    workshop_id: params.workshopId || null,
    amount: params.amount,
    payment_mode: normalizedMode,
    transaction_ref: params.transactionRef || null,
    notes: params.notes || null,
    recorded_by_id: user?.id || null,
    recorded_by_name: user?.name || user?.role || null,
    paid_at: paidAt,
  });

  if (error) {
    console.warn('[PAYMENT_LEDGER] Failed to insert payment_records row:', error.message);
    return { success: false, error: error.message };
  }

  return { success: true, record };
}

export async function fetchPaymentsForJobCard(jobCardId: string): Promise<JobPaymentRecord[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from('payment_records')
    .select('*')
    .eq('job_card_id', jobCardId)
    .order('paid_at', { ascending: false });

  if (error || !data) return [];
  return data.map((row: any) => ({
    id: row.id,
    jobCardId: row.job_card_id,
    workshopId: row.workshop_id || undefined,
    amount: Number(row.amount) || 0,
    paymentMode: row.payment_mode,
    transactionRef: row.transaction_ref || undefined,
    notes: row.notes || undefined,
    recordedById: row.recorded_by_id || undefined,
    recordedByName: row.recorded_by_name || undefined,
    paidAt: row.paid_at,
  }));
}
