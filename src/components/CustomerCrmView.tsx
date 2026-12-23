import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Car,
  CheckCircle2,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Search,
  User,
  Users,
  Wallet,
} from 'lucide-react';
import { FuelType, JobCard } from '../types';
import { getJobCards, normalizeRegNo, subscribeToStore } from '../lib/storage';
import { getSupabaseClient } from '../lib/supabaseClient';
import { calculateCardInvoiceMetrics } from '../lib/invoiceMetrics';
import { getWorkshopWhatsAppUrl } from '../lib/whatsappTemplates';

interface CustomerCrmViewProps {
  onSelectJobCard: (id: string) => void;
  onOpenNewJobCardWithPrefill: (prefill: {
    regNo: string;
    make?: string;
    model?: string;
    variant?: string;
    fuelType?: FuelType;
    color?: string;
    customerName?: string;
    customerPhone?: string;
    isCars24?: boolean;
  }) => void;
}

interface CrmVehicleRow {
  key: string;
  regNo: string;
  make: string;
  model: string;
  variant?: string;
  fuelType?: FuelType;
  color?: string;
  lastOdometer?: number;
  nextServiceDueDate?: string;
  customerName: string;
  customerPhone: string;
  isCars24: boolean;
  visitCount: number;
  totalBilled: number;
  totalDue: number;
  lastVisitDate?: string;
  latestCard?: JobCard;
  source: 'supabase' | 'local';
}

function isUsablePhone(phone?: string | null): boolean {
  const digits = (phone || '').replace(/\D/g, '').slice(-10);
  return digits.length >= 10 && phone?.toUpperCase() !== 'N/A';
}

export function CustomerCrmView({
  onSelectJobCard,
  onOpenNewJobCardWithPrefill,
}: CustomerCrmViewProps) {
  const [jobCards, setJobCards] = useState<JobCard[]>(() => getJobCards());
  const [remoteCustomers, setRemoteCustomers] = useState<any[]>([]);
  const [remoteVehicles, setRemoteVehicles] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'RETAIL' | 'CARS24' | 'REPEAT' | 'SERVICE_DUE'>('ALL');

  const fetchCrmFromSupabase = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) return;
    setIsLoading(true);
    try {
      const [{ data: cRows }, { data: vRows }] = await Promise.all([
        client.from('customers').select('*').order('updated_at', { ascending: false }).limit(500),
        client.from('vehicles').select('*').order('updated_at', { ascending: false }).limit(500),
      ]);
      if (Array.isArray(cRows)) setRemoteCustomers(cRows);
      if (Array.isArray(vRows)) setRemoteVehicles(vRows);
    } catch (err) {
      console.warn('[CRM_VIEW] Could not load remote CRM rows:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCrmFromSupabase();
    return subscribeToStore(() => {
      setJobCards(getJobCards());
    });
  }, [fetchCrmFromSupabase]);

  const vehicleRows = useMemo<CrmVehicleRow[]>(() => {
    const map = new Map<string, CrmVehicleRow>();
    const custById = new Map<string, any>();
    remoteCustomers.forEach((c) => {
      if (c?.id) custById.set(c.id, c);
    });

    // Seed from live Supabase CRM vehicles first
    remoteVehicles.forEach((v) => {
      const key = normalizeRegNo(v.registration_number || '');
      if (key.length < 4) return;
      const cust = v.customer_id ? custById.get(v.customer_id) : null;
      map.set(key, {
        key,
        regNo: String(v.registration_number || '').toUpperCase(),
        make: v.make || 'Vehicle',
        model: v.model || '',
        variant: v.variant || undefined,
        fuelType: (v.fuel_type as FuelType) || undefined,
        color: v.color || undefined,
        lastOdometer: v.last_odometer ?? undefined,
        nextServiceDueDate: v.next_service_due_date || undefined,
        customerName: cust?.name || 'Customer',
        customerPhone: cust?.phone || '',
        isCars24: Boolean(cust?.is_cars24),
        visitCount: 0,
        totalBilled: 0,
        totalDue: 0,
        lastVisitDate: v.updated_at || v.created_at,
        source: 'supabase',
      });
    });

    // Enrich with local/synced Job Cards history (spend, visits, due balance, latest card)
    jobCards.forEach((card) => {
      const key = normalizeRegNo(card.vehicle?.registrationNumber || '');
      if (key.length < 4) return;
      const metrics = calculateCardInvoiceMetrics(card);
      const existing = map.get(key);

      if (!existing) {
        map.set(key, {
          key,
          regNo: card.vehicle.registrationNumber.toUpperCase(),
          make: card.vehicle.make || 'Vehicle',
          model: card.vehicle.model || '',
          variant: card.vehicle.variant,
          fuelType: card.vehicle.fuelType as FuelType | undefined,
          color: card.vehicle.color,
          lastOdometer: card.vehicle.mileage,
          nextServiceDueDate: card.nextServiceDueDate,
          customerName: card.customer?.name || 'Customer',
          customerPhone: card.customer?.phone || '',
          isCars24: Boolean(card.isCars24),
          visitCount: 1,
          totalBilled: metrics.grandTotal,
          totalDue: metrics.balanceDue,
          lastVisitDate: card.createdAt,
          latestCard: card,
          source: 'local',
        });
      } else {
        existing.visitCount += 1;
        existing.totalBilled += metrics.grandTotal;
        existing.totalDue += metrics.balanceDue;
        if (card.isCars24) existing.isCars24 = true;
        if (card.nextServiceDueDate && (!existing.nextServiceDueDate || card.nextServiceDueDate > existing.nextServiceDueDate)) {
          existing.nextServiceDueDate = card.nextServiceDueDate;
        }
        if (card.vehicle?.mileage && (!existing.lastOdometer || card.vehicle.mileage > existing.lastOdometer)) {
          existing.lastOdometer = card.vehicle.mileage;
        }
        if (
          !existing.customerPhone &&
          isUsablePhone(card.customer?.phone)
        ) {
          existing.customerPhone = card.customer.phone;
          existing.customerName = card.customer.name || existing.customerName;
        }
        if (!existing.latestCard || String(card.createdAt || '') > String(existing.latestCard.createdAt || '')) {
          existing.latestCard = card;
          existing.lastVisitDate = card.createdAt || existing.lastVisitDate;
        }
      }
    });

    return Array.from(map.values()).sort((a, b) =>
      String(b.lastVisitDate || '').localeCompare(String(a.lastVisitDate || ''))
    );
  }, [remoteCustomers, remoteVehicles, jobCards]);

  const todayIso = new Date().toISOString().split('T')[0];

  const isServiceDueSoon = (dateStr?: string) => {
    if (!dateStr) return false;
    const due = new Date(dateStr).getTime();
    if (Number.isNaN(due)) return false;
    const diffDays = (due - new Date(todayIso).getTime()) / (1000 * 60 * 60 * 24);
    return diffDays <= 30;
  };

  const stats = useMemo(() => {
    const distinctPhones = new Set<string>();
    let repeatVehicles = 0;
    let serviceDue = 0;
    vehicleRows.forEach((v) => {
      if (isUsablePhone(v.customerPhone)) {
        distinctPhones.add(v.customerPhone.replace(/\D/g, '').slice(-10));
      }
      if (v.visitCount >= 2) repeatVehicles += 1;
      if (isServiceDueSoon(v.nextServiceDueDate)) serviceDue += 1;
    });
    return {
      totalVehicles: vehicleRows.length,
      totalCustomers: Math.max(remoteCustomers.length, distinctPhones.size),
      repeatVehicles,
      serviceDue,
    };
  }, [vehicleRows, remoteCustomers.length]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return vehicleRows.filter((row) => {
      if (filter === 'RETAIL' && row.isCars24) return false;
      if (filter === 'CARS24' && !row.isCars24) return false;
      if (filter === 'REPEAT' && row.visitCount < 2) return false;
      if (filter === 'SERVICE_DUE' && !isServiceDueSoon(row.nextServiceDueDate)) return false;

      if (!q) return true;
      return (
        row.regNo.toLowerCase().includes(q) ||
        row.customerName.toLowerCase().includes(q) ||
        row.customerPhone.toLowerCase().includes(q) ||
        `${row.make} ${row.model}`.toLowerCase().includes(q)
      );
    });
  }, [vehicleRows, filter, searchTerm]);

  return (
    <div className="space-y-5 fc-animate-in">
      {/* Header */}
      <div className="fc-card p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2 flex-wrap">
              <span>Customers &amp; Vehicles CRM</span>
              <span className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-mono font-bold px-2 py-0.5 rounded-full">
                {stats.totalVehicles} vehicles
              </span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Repeat visit history, total billed, unpaid balances, and 1-tap WhatsApp service reminders.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={fetchCrmFromSupabase}
          disabled={isLoading}
          className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>{isLoading ? 'Syncing...' : 'Refresh CRM'}</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="fc-card p-4 space-y-1">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Tracked Vehicles</p>
          <p className="text-xl font-black text-slate-900 dark:text-white font-mono">{stats.totalVehicles}</p>
        </div>
        <div className="fc-card p-4 space-y-1">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Saved Customers</p>
          <p className="text-xl font-black text-slate-900 dark:text-white font-mono">{stats.totalCustomers}</p>
        </div>
        <div className="fc-card p-4 space-y-1">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Repeat Vehicles (2+)</p>
          <p className="text-xl font-black text-emerald-600 dark:text-emerald-400 font-mono">{stats.repeatVehicles}</p>
        </div>
        <div className="fc-card p-4 space-y-1">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Service Due (30d)</p>
          <p className="text-xl font-black text-amber-600 dark:text-amber-400 font-mono">{stats.serviceDue}</p>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="fc-card p-3 flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by reg #, customer name, phone, or car model..."
            className="fc-input pl-9 text-xs"
          />
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 md:pb-0">
          {([
            { id: 'ALL', label: 'All' },
            { id: 'RETAIL', label: 'Retail' },
            { id: 'CARS24', label: 'Cars24' },
            { id: 'REPEAT', label: 'Repeat (2+)' },
            { id: 'SERVICE_DUE', label: 'Service Due' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                filter === tab.id
                  ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Vehicle / Customer List */}
      <div className="space-y-2.5">
        {filteredRows.length === 0 ? (
          <div className="fc-card p-10 text-center space-y-2">
            <Car className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">No matching vehicles or customers</p>
            <p className="text-xs text-slate-500">Try clearing your search or filter, or check in a new vehicle.</p>
          </div>
        ) : (
          filteredRows.map((row) => {
            const hasPhone = isUsablePhone(row.customerPhone);
            const dueSoon = isServiceDueSoon(row.nextServiceDueDate);
            return (
              <div
                key={row.key}
                className="fc-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 text-white font-mono font-black text-xs tracking-wider shrink-0 border border-slate-700">
                    {row.regNo}
                  </div>

                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                        {row.make} {row.model}
                      </span>
                      {row.variant && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {row.variant}
                        </span>
                      )}
                      {row.isCars24 ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-700 dark:text-orange-300">
                          Cars24
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300">
                          Retail
                        </span>
                      )}
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                        {row.visitCount} visit{row.visitCount === 1 ? '' : 's'}
                      </span>
                      {dueSoon && row.nextServiceDueDate && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                          <Calendar className="w-3 h-3" />
                          Service Due {row.nextServiceDueDate}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
                        <User className="w-3 h-3" />
                        {row.customerName}
                      </span>
                      {hasPhone && (
                        <span className="font-mono">{row.customerPhone}</span>
                      )}
                      {row.lastOdometer != null && row.lastOdometer > 0 && (
                        <span>Odo: {row.lastOdometer.toLocaleString('en-IN')} km</span>
                      )}
                      {row.totalBilled > 0 && (
                        <span className="inline-flex items-center gap-1 font-mono font-bold text-slate-700 dark:text-slate-200">
                          <Wallet className="w-3 h-3 text-emerald-500" />
                          ₹{Math.round(row.totalBilled).toLocaleString('en-IN')}
                        </span>
                      )}
                      {!row.isCars24 && row.totalDue > 0.5 && (
                        <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                          Due ₹{Math.round(row.totalDue).toLocaleString('en-IN')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap shrink-0 justify-end">
                  {hasPhone && (
                    <a
                      href={`tel:${row.customerPhone}`}
                      className="px-2.5 py-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-500/20 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Call
                    </a>
                  )}
                  {hasPhone && !row.isCars24 && row.latestCard && (
                    <a
                      href={getWorkshopWhatsAppUrl(row.latestCard, 'SERVICE_REMINDER', {
                        nextServiceDate: row.nextServiceDueDate,
                      })}
                      target="_blank"
                      rel="noreferrer"
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WA Reminder
                    </a>
                  )}
                  {row.latestCard && (
                    <button
                      type="button"
                      onClick={() => onSelectJobCard(row.latestCard!.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Last Job
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onOpenNewJobCardWithPrefill({
                        regNo: row.regNo,
                        make: row.make,
                        model: row.model,
                        variant: row.variant,
                        fuelType: row.fuelType,
                        color: row.color,
                        customerName: row.customerName,
                        customerPhone: row.customerPhone,
                        isCars24: row.isCars24,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Job Card
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
