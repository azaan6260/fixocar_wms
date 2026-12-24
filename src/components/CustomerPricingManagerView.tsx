import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Edit2,
  Eye,
  EyeOff,
  Globe,
  Lock,
  MapPin,
  Percent,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { UserRole } from '../types';
import {
  bulkUpsertCityPrices,
  deleteCityPriceRow,
  deleteServiceProductForAdmin,
  fetchAllCitiesForStaff,
  fetchAllCityPrices,
  fetchAllServiceProductsForStaff,
  PublicCityItem,
  PublicServiceItem,
  saveServiceProductForAdmin,
  ServiceCityPriceRow,
  upsertCityPriceRow,
} from '../lib/customerPortalApi';
import { resolveServicePrice, VEHICLE_CATEGORIES } from '../lib/cityGeo';
import { dispatchToastNotification, getAuthUser, getEmployees, getWorkshops } from '../lib/storage';

interface CustomerPricingManagerViewProps {
  currentRole: UserRole;
  onNavigateCities?: () => void;
}

const SERVICE_CATEGORIES = [
  'SERVICE',
  'WASHING',
  'RUBBING_POLISHING',
  'MECHANICAL',
  'DENTING',
  'PAINT',
  'ACCESSORIES',
] as const;

export function CustomerPricingManagerView({
  currentRole,
  onNavigateCities,
}: CustomerPricingManagerViewProps) {
  const isAdmin = currentRole === 'SUPER_ADMIN' || currentRole === 'ADMIN';
  const isManager = currentRole === 'FLOOR_MANAGER';
  const canEditPrices = isAdmin || isManager;

  const authUser = getAuthUser();
  const managerCityId = useMemo(() => {
    if (!isManager) return null;
    if (authUser?.workshopId) {
      const ws = getWorkshops().find((w) => w.id === authUser.workshopId);
      if (ws?.cityId) return ws.cityId;
    }
    if (authUser?.employeeId) {
      const emp = getEmployees().find((e) => e.id === authUser.employeeId);
      if (emp?.cityId) return emp.cityId;
    }
    return null;
  }, [isManager, authUser]);

  const [activeSubTab, setActiveSubTab] = useState<'PRICING' | 'PRODUCTS'>('PRICING');
  const [cities, setCities] = useState<Array<PublicCityItem & { isActive: boolean }>>([]);
  const [services, setServices] = useState<PublicServiceItem[]>([]);
  const [cityPrices, setCityPrices] = useState<ServiceCityPriceRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // Pricing tab filters
  const [selectedCityId, setSelectedCityId] = useState<string>('ALL_CITIES');
  const [selectedVehicleCat, setSelectedVehicleCat] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [catFilter, setCatFilter] = useState('ALL');

  // Pending inline edits map: serviceId -> { price: string; isAvailable: boolean }
  const [drafts, setDrafts] = useState<Record<string, { price: string; isAvailable: boolean }>>({});
  const [bulkPercent, setBulkPercent] = useState('10');
  const [copySourceCityId, setCopySourceCityId] = useState('');

  // Service Product modal state (Admin only)
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [prodTitle, setProdTitle] = useState('');
  const [prodCategory, setProdCategory] = useState<string>('SERVICE');
  const [prodDescription, setProdDescription] = useState('');
  const [prodRetailPrice, setProdRetailPrice] = useState('2999');
  const [prodHours, setProdHours] = useState('2');
  const [prodGst, setProdGst] = useState('18');
  const [prodHsn, setProdHsn] = useState('998729');
  const [prodFeaturesText, setProdFeaturesText] = useState('');
  const [prodShowOnWebsite, setProdShowOnWebsite] = useState(true);
  const [prodIsFeatured, setProdIsFeatured] = useState(false);
  const [prodIsActive, setProdIsActive] = useState(true);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [cRows, sRows, pRows] = await Promise.all([
        fetchAllCitiesForStaff(),
        fetchAllServiceProductsForStaff(),
        fetchAllCityPrices(),
      ]);
      setCities(cRows);
      setServices(sRows);
      setCityPrices(pRows);

      if (isManager && managerCityId) {
        setSelectedCityId(managerCityId);
      } else if (isAdmin) {
        setSelectedCityId((prev) => {
          if (prev === 'ALL_CITIES' || cRows.some((c) => c.id === prev)) return prev;
          return cRows[0]?.id || 'ALL_CITIES';
        });
      }
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin, isManager, managerCityId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Clear drafts whenever target city or vehicle category changes
  useEffect(() => {
    setDrafts({});
  }, [selectedCityId, selectedVehicleCat]);

  const effectiveCityId: string | null =
    selectedCityId === 'ALL_CITIES' ? null : selectedCityId;

  const selectedCityObj = useMemo(
    () => cities.find((c) => c.id === effectiveCityId) || null,
    [cities, effectiveCityId]
  );

  const serviceCategories = useMemo(() => {
    const s = new Set<string>(SERVICE_CATEGORIES);
    services.forEach((item) => s.add(item.category));
    return ['ALL', ...Array.from(s)];
  }, [services]);

  const filteredServices = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return services.filter((svc) => {
      if (catFilter !== 'ALL' && svc.category !== catFilter) return false;
      if (q && !svc.title.toLowerCase().includes(q) && !(svc.description || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [services, catFilter, searchTerm]);

  const getExactRow = useCallback(
    (serviceId: string): ServiceCityPriceRow | undefined => {
      return cityPrices.find(
        (r) =>
          r.serviceId === serviceId &&
          r.cityId === effectiveCityId &&
          r.vehicleCategory === selectedVehicleCat
      );
    },
    [cityPrices, effectiveCityId, selectedVehicleCat]
  );

  const getEffectiveValue = (svc: PublicServiceItem) => {
    const draft = drafts[svc.id];
    const exact = getExactRow(svc.id);
    const resolved = resolveServicePrice(svc, cityPrices, effectiveCityId, selectedVehicleCat);
    return {
      exact,
      resolved,
      priceInput: draft ? draft.price : String(Math.round(exact ? exact.price : resolved.price)),
      isAvailable: draft ? draft.isAvailable : exact ? exact.isAvailable : resolved.isAvailable,
      isDirty: Boolean(draft),
    };
  };

  const setDraftField = (svc: PublicServiceItem, patch: Partial<{ price: string; isAvailable: boolean }>) => {
    setDrafts((prev) => {
      const existing = prev[svc.id];
      const exact = getExactRow(svc.id);
      const resolved = resolveServicePrice(svc, cityPrices, effectiveCityId, selectedVehicleCat);
      return {
        ...prev,
        [svc.id]: {
          price: patch.price ?? existing?.price ?? String(Math.round(exact ? exact.price : resolved.price)),
          isAvailable: patch.isAvailable ?? existing?.isAvailable ?? (exact ? exact.isAvailable : resolved.isAvailable),
        },
      };
    });
  };

  const dirtyCount = Object.keys(drafts).length;

  const handleSaveSingleRow = async (svc: PublicServiceItem) => {
    if (!canEditPrices) return;
    if (isManager && !effectiveCityId) return;
    const state = getEffectiveValue(svc);
    const numeric = Number(state.priceInput);
    if (!Number.isFinite(numeric) || numeric < 0) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Invalid Price',
        message: 'Enter a valid non-negative GST-inclusive amount.',
      });
      return;
    }
    setIsSaving(true);
    const res = await upsertCityPriceRow({
      serviceId: svc.id,
      cityId: effectiveCityId,
      vehicleCategory: selectedVehicleCat,
      price: numeric,
      isAvailable: state.isAvailable,
      updatedBy: authUser?.name || currentRole,
    });
    setIsSaving(false);
    if (!res.success || !res.row) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Save Failed',
        message: res.error || 'Could not update price. Check permissions.',
      });
      return;
    }
    setCityPrices((prev) => {
      const idx = prev.findIndex((r) => r.id === res.row!.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = res.row!;
        return next;
      }
      return [...prev, res.row!];
    });
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[svc.id];
      return next;
    });
    dispatchToastNotification({
      type: 'SUCCESS',
      title: 'Price Saved',
      message: `${svc.title} updated to ₹${Math.round(res.row.price).toLocaleString('en-IN')}.`,
    });
  };

  const handleSaveAllDrafts = async () => {
    const entries = Object.entries(drafts) as Array<[string, { price: string; isAvailable: boolean }]>;
    if (entries.length === 0) return;
    setIsSaving(true);
    const payload = entries.map(([serviceId, d]) => ({
      serviceId,
      cityId: effectiveCityId,
      vehicleCategory: selectedVehicleCat,
      price: Math.max(0, Math.round(Number(d.price) || 0)),
      isAvailable: d.isAvailable,
      updatedBy: authUser?.name || currentRole,
    }));
    const res = await bulkUpsertCityPrices(payload);
    setIsSaving(false);
    if (!res.success) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Bulk Save Failed',
        message: res.error || 'Could not save prices.',
      });
      return;
    }
    setDrafts({});
    await loadAll();
    dispatchToastNotification({
      type: 'SUCCESS',
      title: 'Prices Published',
      message: `Saved ${res.count} city price override(s) live to the customer website.`,
    });
  };

  const handleResetOverride = async (exact: ServiceCityPriceRow, title: string) => {
    setIsSaving(true);
    const res = await deleteCityPriceRow(exact.id);
    setIsSaving(false);
    if (!res.success) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Reset Failed',
        message: res.error || 'Could not reset price override.',
      });
      return;
    }
    setCityPrices((prev) => prev.filter((r) => r.id !== exact.id));
    dispatchToastNotification({
      type: 'SUCCESS',
      title: 'Reset to Default',
      message: `${title} now inherits the base/default rate.`,
    });
  };

  const handleBulkAdjustPercent = () => {
    const pct = Number(bulkPercent);
    if (!Number.isFinite(pct) || pct === 0) return;
    const factor = 1 + pct / 100;
    const nextDrafts: Record<string, { price: string; isAvailable: boolean }> = { ...drafts };
    filteredServices.forEach((svc) => {
      const current = getEffectiveValue(svc);
      const base = Number(current.priceInput) || svc.retailPrice;
      const adjusted = Math.max(0, Math.round((base * factor) / 10) * 10);
      nextDrafts[svc.id] = { price: String(adjusted), isAvailable: current.isAvailable };
    });
    setDrafts(nextDrafts);
    dispatchToastNotification({
      type: 'SUCCESS',
      title: 'Preview Updated',
      message: `Applied ${pct > 0 ? '+' : ''}${pct}% to ${filteredServices.length} visible service(s). Click "Save All Changes" to publish.`,
    });
  };

  const handleCopyFromCity = () => {
    if (!copySourceCityId) return;
    const sourceCityId = copySourceCityId === 'ALL_CITIES' ? null : copySourceCityId;
    const nextDrafts: Record<string, { price: string; isAvailable: boolean }> = { ...drafts };
    let copied = 0;
    filteredServices.forEach((svc) => {
      const src = resolveServicePrice(svc, cityPrices, sourceCityId, selectedVehicleCat);
      nextDrafts[svc.id] = { price: String(Math.round(src.price)), isAvailable: src.isAvailable };
      copied++;
    });
    setDrafts(nextDrafts);
    dispatchToastNotification({
      type: 'SUCCESS',
      title: 'Copied Into Drafts',
      message: `Loaded ${copied} prices. Review and click "Save All Changes" to publish.`,
    });
  };

  // Service Product modal helpers
  const openCreateProduct = () => {
    setEditingServiceId(null);
    setProdTitle('');
    setProdCategory('SERVICE');
    setProdDescription('');
    setProdRetailPrice('2999');
    setProdHours('2');
    setProdGst('18');
    setProdHsn('998729');
    setProdFeaturesText('Engine oil replacement\nOil filter change\n40-point inspection');
    setProdShowOnWebsite(true);
    setProdIsFeatured(false);
    setProdIsActive(true);
    setIsProductModalOpen(true);
  };

  const openEditProduct = (svc: PublicServiceItem) => {
    setEditingServiceId(svc.id);
    setProdTitle(svc.title);
    setProdCategory(svc.category);
    setProdDescription(svc.description || '');
    setProdRetailPrice(String(Math.round(svc.retailPrice)));
    setProdHours(String(svc.estimatedHours));
    setProdGst(String(svc.gstRate || 18));
    setProdHsn(svc.hsnSacCode || '998729');
    setProdFeaturesText((svc.includedFeatures || []).join('\n'));
    setProdShowOnWebsite(svc.showOnWebsite ?? true);
    setProdIsFeatured(svc.isFeatured ?? false);
    setProdIsActive(svc.isActive ?? true);
    setIsProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent, jumpToPricing = false) => {
    e.preventDefault();
    if (!isAdmin) return;
    setIsSaving(true);
    const features = prodFeaturesText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const res = await saveServiceProductForAdmin({
      id: editingServiceId || undefined,
      title: prodTitle,
      category: prodCategory,
      description: prodDescription,
      retailPrice: Number(prodRetailPrice) || 0,
      estimatedHours: Number(prodHours) || 1,
      gstRate: Number(prodGst) || 18,
      hsnSacCode: prodHsn,
      isActive: prodIsActive,
      showOnWebsite: prodShowOnWebsite,
      isFeatured: prodIsFeatured,
      includedFeatures: features,
    });
    setIsSaving(false);

    if (!res.success || !res.service) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Save Failed',
        message: res.error || 'Could not save service product.',
      });
      return;
    }

    dispatchToastNotification({
      type: 'SUCCESS',
      title: editingServiceId ? 'Service Updated' : 'Service Product Created',
      message: `${res.service.title} is now synced to the customer website catalog.`,
    });
    setIsProductModalOpen(false);
    await loadAll();
    if (jumpToPricing) {
      setSearchTerm(res.service.title);
      setActiveSubTab('PRICING');
    }
  };

  const handleDeleteProduct = async (svc: PublicServiceItem) => {
    if (!isAdmin) return;
    if (!confirm(`Delete service product "${svc.title}" and all its city price overrides?`)) return;
    setIsSaving(true);
    const res = await deleteServiceProductForAdmin(svc.id);
    setIsSaving(false);
    if (!res.success) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Delete Failed',
        message: res.error || 'Could not delete service product.',
      });
      return;
    }
    dispatchToastNotification({
      type: 'SUCCESS',
      title: 'Deleted',
      message: `${svc.title} removed from catalog.`,
    });
    await loadAll();
  };

  if (!canEditPrices) {
    return (
      <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl max-w-lg mx-auto my-12">
        <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-500 border border-rose-500/20 flex items-center justify-center mx-auto mb-4">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-black text-slate-900 dark:text-white">Access Restricted</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
          City pricing and customer service products are managed by Admins (all cities) and Floor Managers (their assigned city).
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      {/* Header Banner */}
      <div className="bg-slate-900 text-white p-5 sm:p-6 rounded-3xl border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/30">
              {isAdmin ? 'Admin · All Cities & Products' : 'Manager · My City Pricing Only'}
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              GST-Inclusive Customer Rates
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight">
            City Service Pricing &amp; Website Catalog
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {isAdmin
              ? 'Create customer-facing service products and set GST-inclusive prices per city and vehicle category.'
              : `Manage retail prices and availability for ${selectedCityObj?.name || 'your assigned city'} directly on the FixoCar website.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && onNavigateCities && (
            <button
              type="button"
              onClick={onNavigateCities}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-amber-400" />
              <span>Manage Cities &amp; GPS</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadAll()}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={openCreateProduct}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Service Product</span>
            </button>
          )}
        </div>
      </div>

      {/* Warning if Floor Manager has no city assigned */}
      {isManager && !managerCityId && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
          Your account is not yet assigned to a city/workshop. Ask an Admin to assign your city in Team Management so you can edit prices for your city.
        </div>
      )}

      {/* Sub Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSubTab('PRICING')}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'PRICING'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>City &amp; Vehicle Pricing Matrix</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('PRODUCTS')}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'PRODUCTS'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Service Products ({services.length})</span>
            {!isAdmin && <Lock className="w-3 h-3 opacity-60" />}
          </button>
        </div>

        {activeSubTab === 'PRICING' && dirtyCount > 0 && (
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSaveAllDrafts}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save All Changes ({dirtyCount})</span>
          </button>
        )}
      </div>

      {/* TAB 1: CITY & VEHICLE PRICING MATRIX */}
      {activeSubTab === 'PRICING' && (
        <div className="space-y-4">
          {/* Controls Card */}
          <div className="fc-card p-4 grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
            <div className="md:col-span-3">
              <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">
                Target City
              </label>
              <select
                value={selectedCityId}
                disabled={isManager}
                onChange={(e) => setSelectedCityId(e.target.value)}
                className="fc-input text-xs font-bold disabled:opacity-70"
              >
                {isAdmin && <option value="ALL_CITIES">All Cities (National Default)</option>}
                {cities
                  .filter((c) => isAdmin || c.id === managerCityId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.isActive ? '' : '(Inactive)'}
                    </option>
                  ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">
                Vehicle Category
              </label>
              <select
                value={selectedVehicleCat}
                onChange={(e) => setSelectedVehicleCat(e.target.value)}
                className="fc-input text-xs font-bold"
              >
                <option value="ALL">All Vehicle Types (City Default)</option>
                {VEHICLE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">
                Service Category
              </label>
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="fc-input text-xs"
              >
                {serviceCategories.map((c) => (
                  <option key={c} value={c}>
                    {c === 'ALL' ? 'All Categories' : c.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">
                Search Services
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filter by title..."
                  className="fc-input text-xs pl-8"
                />
              </div>
            </div>

            {/* Bulk Tools Row */}
            <div className="md:col-span-12 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold text-slate-500">Quick Bulk Adjust:</span>
                <div className="inline-flex items-center gap-1">
                  <input
                    type="number"
                    value={bulkPercent}
                    onChange={(e) => setBulkPercent(e.target.value)}
                    className="w-16 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                    aria-label="Bulk percent adjustment"
                  />
                  <span className="text-slate-500 font-bold">%</span>
                </div>
                <button
                  type="button"
                  onClick={handleBulkAdjustPercent}
                  disabled={isManager && !managerCityId}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/20 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Percent className="w-3 h-3" />
                  Apply to Visible
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={copySourceCityId}
                  onChange={(e) => setCopySourceCityId(e.target.value)}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                >
                  <option value="">Copy rates from...</option>
                  <option value="ALL_CITIES">National Default</option>
                  {cities
                    .filter((c) => c.id !== effectiveCityId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!copySourceCityId || (isManager && !managerCityId)}
                  onClick={handleCopyFromCity}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-500/20 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Copy className="w-3 h-3" />
                  Copy
                </button>
              </div>
            </div>
          </div>

          {/* Precedence info */}
          <p className="text-[11px] text-slate-500 px-1">
            Price priority: <strong>City + Vehicle Type</strong> → <strong>City Default (All Vehicles)</strong> → <strong>National Vehicle Type</strong> → <strong>Service Base Price</strong>. All rates are GST-inclusive (₹).
          </p>

          {/* Pricing Table */}
          <div className="fc-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Service Product</th>
                    <th className="py-3 px-3">Base Price</th>
                    <th className="py-3 px-3">Current Source</th>
                    <th className="py-3 px-3 w-36">
                      Price ({selectedCityObj?.name || 'All Cities'} · {selectedVehicleCat})
                    </th>
                    <th className="py-3 px-3 text-center">Available</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredServices.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        {isLoading ? 'Loading services & city prices...' : 'No services match your filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredServices.map((svc) => {
                      const val = getEffectiveValue(svc);
                      const sourceBadge =
                        val.resolved.source === 'CITY_VEHICLE'
                          ? { label: 'City + Car Type', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' }
                          : val.resolved.source === 'CITY'
                          ? { label: 'City Override', cls: 'bg-blue-500/15 text-blue-700 dark:text-blue-300' }
                          : val.resolved.source === 'CATEGORY'
                          ? { label: 'Car Category', cls: 'bg-purple-500/15 text-purple-700 dark:text-purple-300' }
                          : { label: 'Base Rate', cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300' };

                      return (
                        <tr
                          key={svc.id}
                          className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
                            val.isDirty ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''
                          }`}
                        >
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900 dark:text-white">{svc.title}</span>
                              {svc.isFeatured && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[9px] font-black">
                                  POPULAR
                                </span>
                              )}
                              {!svc.showOnWebsite && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[9px] font-bold">
                                  HIDDEN
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-slate-500">
                              {svc.category.replace('_', ' ')} · ~{svc.estimatedHours}h · GST {svc.gstRate}%
                            </span>
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-500">
                            ₹{Math.round(svc.retailPrice).toLocaleString('en-IN')}
                          </td>
                          <td className="py-3 px-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${sourceBadge.cls}`}>
                              {sourceBadge.label}
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <div className="relative">
                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold">₹</span>
                              <input
                                type="number"
                                min={0}
                                step={10}
                                disabled={isManager && !managerCityId}
                                value={val.priceInput}
                                onChange={(e) => setDraftField(svc, { price: e.target.value })}
                                className="w-28 pl-6 pr-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-bold text-xs disabled:opacity-50"
                              />
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center">
                            <button
                              type="button"
                              disabled={isManager && !managerCityId}
                              onClick={() => setDraftField(svc, { isAvailable: !val.isAvailable })}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer disabled:opacity-50 ${
                                val.isAvailable
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                              }`}
                            >
                              {val.isAvailable ? 'Active' : 'Paused'}
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {val.isDirty && (
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => void handleSaveSingleRow(svc)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black cursor-pointer disabled:opacity-50"
                                >
                                  Save
                                </button>
                              )}
                              {val.exact && (
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => void handleResetOverride(val.exact!, svc.title)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  title="Reset override to inherit default rate"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CUSTOMER SERVICE PRODUCTS (Admin edits, Manager read-only) */}
      {activeSubTab === 'PRODUCTS' && (
        <div className="space-y-4">
          {!isAdmin && (
            <div className="p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              Only Admins can create, edit, or delete global customer service products. You can customize prices for your city in the Pricing Matrix tab.
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {services.map((svc) => (
              <div
                key={svc.id}
                className="fc-card p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
                          {svc.category.replace('_', ' ')}
                        </span>
                        {svc.isFeatured && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-black inline-flex items-center gap-0.5">
                            <Sparkles className="w-2.5 h-2.5" />
                            Featured
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-0.5 ${
                            svc.showOnWebsite && svc.isActive
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {svc.showOnWebsite && svc.isActive ? (
                            <>
                              <Eye className="w-2.5 h-2.5" /> Live
                            </>
                          ) : (
                            <>
                              <EyeOff className="w-2.5 h-2.5" /> Hidden
                            </>
                          )}
                        </span>
                      </div>
                      <h3 className="font-black text-sm text-slate-900 dark:text-white mt-1.5">
                        {svc.title}
                      </h3>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono font-black text-base text-slate-900 dark:text-white">
                        ₹{Math.round(svc.retailPrice).toLocaleString('en-IN')}
                      </span>
                      <span className="block text-[9px] text-slate-500">Base · incl. {svc.gstRate}% GST</span>
                    </div>
                  </div>

                  {svc.description && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                      {svc.description}
                    </p>
                  )}

                  {svc.includedFeatures && svc.includedFeatures.length > 0 && (
                    <ul className="space-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                      {svc.includedFeatures.slice(0, 4).map((feat, idx) => (
                        <li key={idx} className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                          <span className="truncate">{feat}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">
                    ~{svc.estimatedHours} hrs · HSN {svc.hsnSacCode || '998729'}
                  </span>
                  {isAdmin && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSearchTerm(svc.title);
                          setActiveSubTab('PRICING');
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-500/15 text-blue-600 dark:text-blue-400 font-bold cursor-pointer"
                      >
                        City Prices
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditProduct(svc)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title="Edit product"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteProduct(svc)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        title="Delete product"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create / Edit Service Product Modal (Admin Only) */}
      {isProductModalOpen && isAdmin && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSaveProduct(e, false)}
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-slate-900 dark:text-white">
                {editingServiceId ? 'Edit Service Product' : 'Create New Service Product'}
              </h3>
              <button
                type="button"
                onClick={() => setIsProductModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Service Name *
                </label>
                <input
                  required
                  type="text"
                  value={prodTitle}
                  onChange={(e) => setProdTitle(e.target.value)}
                  placeholder="e.g. Standard Periodic Car Service"
                  className="fc-input text-xs"
                />
              </div>

              <div>
                <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">Category</label>
                <select
                  value={prodCategory}
                  onChange={(e) => setProdCategory(e.target.value)}
                  className="fc-input text-xs"
                >
                  {SERVICE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace('_', ' ')}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Base Retail Price (₹ incl. GST) *
                </label>
                <input
                  required
                  type="number"
                  min={0}
                  value={prodRetailPrice}
                  onChange={(e) => setProdRetailPrice(e.target.value)}
                  className="fc-input text-xs font-mono font-bold"
                />
              </div>

              <div>
                <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Est. Duration (Hours)
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={0.5}
                  value={prodHours}
                  onChange={(e) => setProdHours(e.target.value)}
                  className="fc-input text-xs font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">GST %</label>
                  <input
                    type="number"
                    min={0}
                    max={28}
                    value={prodGst}
                    onChange={(e) => setProdGst(e.target.value)}
                    className="fc-input text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">HSN/SAC</label>
                  <input
                    type="text"
                    value={prodHsn}
                    onChange={(e) => setProdHsn(e.target.value)}
                    className="fc-input text-xs font-mono"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Short Description
                </label>
                <textarea
                  rows={2}
                  value={prodDescription}
                  onChange={(e) => setProdDescription(e.target.value)}
                  placeholder="Shown to customers on the FixoCar website..."
                  className="fc-input text-xs"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  What's Included (one bullet per line)
                </label>
                <textarea
                  rows={3}
                  value={prodFeaturesText}
                  onChange={(e) => setProdFeaturesText(e.target.value)}
                  placeholder={'Engine oil replacement\nOil filter change\n40-point checkup'}
                  className="fc-input text-xs"
                />
              </div>

              <div className="sm:col-span-2 flex flex-wrap gap-4 pt-1">
                <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodShowOnWebsite}
                    onChange={(e) => setProdShowOnWebsite(e.target.checked)}
                    className="rounded"
                  />
                  Show on Customer Website
                </label>
                <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodIsFeatured}
                    onChange={(e) => setProdIsFeatured(e.target.checked)}
                    className="rounded"
                  />
                  Featured / Popular
                </label>
                <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodIsActive}
                    onChange={(e) => setProdIsActive(e.target.checked)}
                    className="rounded"
                  />
                  Active
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsProductModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={(e) => void handleSaveProduct(e as unknown as React.FormEvent, true)}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Save &amp; Set City Prices
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black cursor-pointer disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : editingServiceId ? 'Update Service' : 'Create Service'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
