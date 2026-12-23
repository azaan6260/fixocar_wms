import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertCircle,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  ClipboardList,
  Edit2,
  FileText,
  History,
  LogOut,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  User,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { FuelType, JobCard } from '../types';
import { WORKFLOW_STAGES, getWorkflowStageIndex } from '../lib/workflow';
import { calculateCardInvoiceMetrics } from '../lib/invoiceMetrics';
import { getSupabaseClient } from '../lib/supabaseClient';
import {
  buildUpiPaymentUri,
  CustomerPaymentRow,
  CustomerProfileRow,
  CustomerVehicleRow,
  DEFAULT_WORKSHOP_UPI_ID,
  DEFAULT_WORKSHOP_UPI_NAME,
  deleteCustomerVehicleRow,
  ensureCustomerProfile,
  fetchCustomerBookings,
  fetchCustomerPortalSnapshot,
  fetchCustomerVehicles,
  fetchPublicCatalog,
  PaymentSubmissionRow,
  PublicCatalog,
  respondAdditionalWorkAsCustomer,
  saveCustomerVehicle,
  ServiceBookingRow,
  submitServiceBooking,
  submitServiceEnquiry,
  submitUpiPaymentClaim,
} from '../lib/customerPortalApi';
import { CustomerAuthPanel } from './CustomerAuthPanel';
import { dispatchToastNotification } from '../lib/storage';
import { subscribeToCustomerGarageRealtime } from '../lib/realtimePortal';

interface CustomerWebsiteProps {
  onOpenStaffLogin: () => void;
  onGoToWms: () => void;
}

type GarageTab = 'CARS' | 'PROGRESS' | 'APPROVALS' | 'INVOICES' | 'BOOKINGS' | 'HISTORY';

export function CustomerWebsite({ onOpenStaffLogin, onGoToWms }: CustomerWebsiteProps) {
  const [catalog, setCatalog] = useState<PublicCatalog>({
    services: [],
    cities: [],
    workshops: [],
    carModels: [],
  });
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [sessionEmail, setSessionEmail] = useState<string>('');
  const [customerProfile, setCustomerProfile] = useState<CustomerProfileRow | null>(null);
  const [vehicles, setVehicles] = useState<CustomerVehicleRow[]>([]);
  const [jobCards, setJobCards] = useState<JobCard[]>([]);
  const [payments, setPayments] = useState<CustomerPaymentRow[]>([]);
  const [paymentSubmissions, setPaymentSubmissions] = useState<PaymentSubmissionRow[]>([]);
  const [bookings, setBookings] = useState<ServiceBookingRow[]>([]);
  const [viewMode, setViewMode] = useState<'HOME' | 'GARAGE'>('HOME');
  const [garageTab, setGarageTab] = useState<GarageTab>('CARS');
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isLoadingGarage, setIsLoadingGarage] = useState(false);

  // Public Estimator state
  const [estCityId, setEstCityId] = useState('');
  const [estWorkshopId, setEstWorkshopId] = useState('');
  const [estMake, setEstMake] = useState('');
  const [estModel, setEstModel] = useState('');
  const [estCategoryFilter, setEstCategoryFilter] = useState('ALL');
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);

  // Booking Modal state
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [bkName, setBkName] = useState('');
  const [bkPhone, setBkPhone] = useState('');
  const [bkReg, setBkReg] = useState('');
  const [bkDate, setBkDate] = useState('');
  const [bkSlot, setBkSlot] = useState('10:00 AM');
  const [bkPickup, setBkPickup] = useState(false);
  const [bkAddress, setBkAddress] = useState('');
  const [bkNotes, setBkNotes] = useState('');
  const [isSubmittingBooking, setIsSubmittingBooking] = useState(false);

  // Enquiry Form state
  const [enqName, setEnqName] = useState('');
  const [enqPhone, setEnqPhone] = useState('');
  const [enqVehicle, setEnqVehicle] = useState('');
  const [enqMessage, setEnqMessage] = useState('');
  const [isSubmittingEnquiry, setIsSubmittingEnquiry] = useState(false);

  // Vehicle Modal state
  const [isVehicleModalOpen, setIsVehicleModalOpen] = useState(false);
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);
  const [vehReg, setVehReg] = useState('');
  const [vehMake, setVehMake] = useState('Maruti Suzuki');
  const [vehModel, setVehModel] = useState('');
  const [vehVariant, setVehVariant] = useState('');
  const [vehFuel, setVehFuel] = useState<FuelType>('Petrol');
  const [vehYear, setVehYear] = useState('2022');
  const [vehColor, setVehColor] = useState('');
  const [vehOdo, setVehOdo] = useState('');

  // UPI Payment & Invoice Modal state
  const [payCard, setPayCard] = useState<JobCard | null>(null);
  const [upiAmount, setUpiAmount] = useState('');
  const [upiUtr, setUpiUtr] = useState('');
  const [isSubmittingUpi, setIsSubmittingUpi] = useState(false);
  const [invoiceCard, setInvoiceCard] = useState<JobCard | null>(null);

  // Google user missing phone banner
  const [phoneInput, setPhoneInput] = useState('');

  const loadCatalog = useCallback(async () => {
    const data = await fetchPublicCatalog();
    setCatalog(data);
    if (data.cities.length > 0) setEstCityId((prev) => prev || data.cities[0].id);
    if (data.workshops.length > 0) setEstWorkshopId((prev) => prev || data.workshops[0].id);
  }, []);

  const loadCustomerGarage = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) return;
    const { data: sessionData } = await client.auth.getSession();
    const user = sessionData.session?.user;
    if (!user) {
      setSessionUserId(null);
      setCustomerProfile(null);
      return;
    }

    // Ignore staff accounts inside customer garage auto-link
    const appRole = (user.app_metadata as any)?.role;
    setSessionUserId(user.id);
    setSessionEmail(user.email || '');
    if (appRole && appRole !== 'CUSTOMER') {
      return;
    }

    setIsLoadingGarage(true);
    try {
      const profile = await ensureCustomerProfile();
      setCustomerProfile(profile);
      if (profile) {
        if (profile.name && !bkName) setBkName(profile.name);
        if (profile.phone && !profile.phone.startsWith('email:') && !bkPhone) setBkPhone(profile.phone);
      }
      const [snapshot, vehRows, bkRows] = await Promise.all([
        fetchCustomerPortalSnapshot(),
        fetchCustomerVehicles(),
        fetchCustomerBookings(),
      ]);
      setCustomerProfile(snapshot.customer || profile);
      setJobCards(snapshot.jobCards);
      setPayments(snapshot.payments);
      setPaymentSubmissions(snapshot.paymentSubmissions);
      setVehicles(vehRows);
      setBookings(bkRows);
    } catch (err: any) {
      console.warn('[CUSTOMER_WEBSITE] Garage load error:', err);
    } finally {
      setIsLoadingGarage(false);
    }
  }, [bkName, bkPhone]);

  useEffect(() => {
    loadCatalog();
    loadCustomerGarage();
    const client = getSupabaseClient();
    if (!client) return;
    const { data: sub } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session?.user) {
        const appRole = (session.user.app_metadata as any)?.role;
        if (!appRole || appRole === 'CUSTOMER') {
          setViewMode('GARAGE');
          loadCustomerGarage();
        }
      } else if (event === 'SIGNED_OUT') {
        setSessionUserId(null);
        setCustomerProfile(null);
        setVehicles([]);
        setJobCards([]);
        setBookings([]);
        setViewMode('HOME');
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [loadCatalog, loadCustomerGarage]);

  useEffect(() => {
    if (!sessionUserId) return;
    return subscribeToCustomerGarageRealtime(() => {
      void loadCustomerGarage();
    });
  }, [sessionUserId, loadCustomerGarage]);

  const serviceCategories = useMemo(() => {
    const set = new Set<string>();
    catalog.services.forEach((s) => set.add(s.category));
    return ['ALL', ...Array.from(set)];
  }, [catalog.services]);

  const uniqueMakes = useMemo(() => {
    const set = new Set<string>();
    catalog.carModels.forEach((m) => set.add(m.make));
    return Array.from(set);
  }, [catalog.carModels]);

  const filteredModels = useMemo(() => {
    return catalog.carModels.filter((m) => !estMake || m.make === estMake);
  }, [catalog.carModels, estMake]);

  const filteredWorkshops = useMemo(() => {
    return catalog.workshops.filter((w) => !estCityId || w.cityId === estCityId);
  }, [catalog.workshops, estCityId]);

  const selectedServices = useMemo(
    () => catalog.services.filter((s) => selectedServiceIds.includes(s.id)),
    [catalog.services, selectedServiceIds]
  );

  const estimateTotal = useMemo(
    () => selectedServices.reduce((sum, s) => sum + s.retailPrice, 0),
    [selectedServices]
  );

  const estimateHours = useMemo(
    () => selectedServices.reduce((sum, s) => sum + s.estimatedHours, 0),
    [selectedServices]
  );

  const visibleCatalogServices = useMemo(() => {
    return catalog.services
      .filter((s) => estCategoryFilter === 'ALL' || s.category === estCategoryFilter)
      .slice(0, 24);
  }, [catalog.services, estCategoryFilter]);

  const activeJobCards = useMemo(
    () => jobCards.filter((c) => !['DELIVERED', 'CLOSED'].includes(c.status)),
    [jobCards]
  );

  const pastJobCards = useMemo(
    () => jobCards.filter((c) => ['DELIVERED', 'CLOSED'].includes(c.status)),
    [jobCards]
  );

  const pendingApprovals = useMemo(() => {
    const list: Array<{ card: JobCard; task: JobCard['tasks'][number] }> = [];
    jobCards.forEach((card) => {
      (card.tasks || []).forEach((task) => {
        if (
          (task.requiresCustomerApproval || task.isAdditionalWork) &&
          task.approvalStatus !== 'APPROVED' &&
          task.approvalStatus !== 'REJECTED' &&
          task.isCustomerApproved !== true &&
          task.isCustomerApproved !== false
        ) {
          list.push({ card, task });
        }
      });
    });
    return list;
  }, [jobCards]);

  const toggleService = (id: string) => {
    setSelectedServiceIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bkName.trim() || !bkPhone.trim() || !bkReg.trim()) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Missing Details',
        message: 'Please enter your name, phone number, and vehicle registration number.',
      });
      return;
    }
    setIsSubmittingBooking(true);
    const city = catalog.cities.find((c) => c.id === estCityId);
    const ws = catalog.workshops.find((w) => w.id === estWorkshopId);
    const res = await submitServiceBooking({
      customerId: customerProfile?.id || null,
      authUserId: sessionUserId,
      customerName: bkName,
      customerPhone: bkPhone,
      customerEmail: sessionEmail || undefined,
      cityId: city?.id,
      cityName: city?.name,
      workshopId: ws?.id,
      workshopName: ws?.name,
      registrationNumber: bkReg,
      make: estMake || 'Vehicle',
      model: estModel || 'Model',
      selectedServices: selectedServices.map((s) => ({
        id: s.id,
        title: s.title,
        price: s.retailPrice,
      })),
      estimatedTotal: estimateTotal,
      preferredDate: bkDate || undefined,
      preferredSlot: bkSlot,
      pickupRequested: bkPickup,
      pickupAddress: bkAddress,
      notes: bkNotes,
    });
    setIsSubmittingBooking(false);
    if (!res.success) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Booking Failed',
        message: res.error || 'Could not save booking.',
      });
      return;
    }
    dispatchToastNotification({
      type: 'SUCCESS',
      title: 'Service Booked!',
      message: `Booking ${res.bookingId} received. Our workshop team will confirm shortly.`,
    });
    setIsBookingModalOpen(false);
    setBkNotes('');
    if (sessionUserId) loadCustomerGarage();
  };

  const handleEnquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmittingEnquiry(true);
    const city = catalog.cities.find((c) => c.id === estCityId);
    const res = await submitServiceEnquiry({
      name: enqName,
      phone: enqPhone,
      email: sessionEmail || undefined,
      cityName: city?.name,
      vehicleInfo: enqVehicle,
      message: enqMessage,
    });
    setIsSubmittingEnquiry(false);
    if (!res.success) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Enquiry Failed',
        message: res.error || 'Could not send enquiry.',
      });
      return;
    }
    dispatchToastNotification({
      type: 'SUCCESS',
      title: 'Enquiry Sent',
      message: 'Thanks! A FixoCar advisor will contact you shortly.',
    });
    setEnqName('');
    setEnqPhone('');
    setEnqVehicle('');
    setEnqMessage('');
  };

  const openAddVehicle = () => {
    setEditingVehicleId(null);
    setVehReg('');
    setVehMake('Maruti Suzuki');
    setVehModel('');
    setVehVariant('');
    setVehFuel('Petrol');
    setVehYear('2022');
    setVehColor('');
    setVehOdo('');
    setIsVehicleModalOpen(true);
  };

  const openEditVehicle = (v: CustomerVehicleRow) => {
    setEditingVehicleId(v.id);
    setVehReg(v.registrationNumber);
    setVehMake(v.make);
    setVehModel(v.model);
    setVehVariant(v.variant || '');
    setVehFuel((v.fuelType as FuelType) || 'Petrol');
    setVehYear(v.year ? String(v.year) : '2022');
    setVehColor(v.color || '');
    setVehOdo(v.lastOdometer ? String(v.lastOdometer) : '');
    setIsVehicleModalOpen(true);
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerProfile?.id) return;
    const res = await saveCustomerVehicle(customerProfile.id, {
      id: editingVehicleId || undefined,
      registrationNumber: vehReg,
      make: vehMake,
      model: vehModel,
      variant: vehVariant || undefined,
      fuelType: vehFuel,
      year: Number(vehYear) || undefined,
      color: vehColor || undefined,
      lastOdometer: Number(vehOdo) || undefined,
    });
    if (!res.success) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Could Not Save Car',
        message: res.error || 'Please check details and try again.',
      });
      return;
    }
    dispatchToastNotification({
      type: 'SUCCESS',
      title: editingVehicleId ? 'Car Updated' : 'Car Added to Garage',
      message: `${vehReg.toUpperCase()} saved to your profile.`,
    });
    setIsVehicleModalOpen(false);
    loadCustomerGarage();
  };

  const handleRespondAdditional = async (jobCardId: string, taskId: string, approved: boolean) => {
    const res = await respondAdditionalWorkAsCustomer({ jobCardId, taskId, approved });
    if (!res.success) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Action Failed',
        message: res.error || 'Could not update approval.',
      });
      return;
    }
    dispatchToastNotification({
      type: 'SUCCESS',
      title: approved ? 'Additional Work Approved' : 'Additional Work Declined',
      message: 'Workshop team has been updated.',
    });
    loadCustomerGarage();
  };

  const handleSubmitUpiClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payCard || !sessionUserId) return;
    const amount = Number(upiAmount);
    if (!Number.isFinite(amount) || amount <= 0) return;
    setIsSubmittingUpi(true);
    const res = await submitUpiPaymentClaim({
      jobCardId: payCard.id,
      workshopId: payCard.workshopId,
      customerId: customerProfile?.id,
      authUserId: sessionUserId,
      amount,
      utrRef: upiUtr,
      notes: 'Submitted from Customer Portal',
    });
    setIsSubmittingUpi(false);
    if (!res.success) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Could Not Submit UTR',
        message: res.error || 'Please try again.',
      });
      return;
    }
    dispatchToastNotification({
      type: 'SUCCESS',
      title: 'Payment Submitted for Verification',
      message: 'Our workshop manager will verify your UPI transfer and update your GST invoice.',
    });
    setPayCard(null);
    setUpiUtr('');
    loadCustomerGarage();
  };

  const handleSignOut = async () => {
    const client = getSupabaseClient();
    if (client) await client.auth.signOut();
    setSessionUserId(null);
    setCustomerProfile(null);
    setViewMode('HOME');
  };

  const needsPhoneLink =
    Boolean(customerProfile) &&
    (!customerProfile!.phone || customerProfile!.phone.startsWith('email:'));

  const upiUri = payCard && DEFAULT_WORKSHOP_UPI_ID
    ? buildUpiPaymentUri({
        upiId: DEFAULT_WORKSHOP_UPI_ID,
        payeeName: DEFAULT_WORKSHOP_UPI_NAME,
        amount: Number(upiAmount) || calculateCardInvoiceMetrics(payCard).balanceDue,
        note: `FixoCar ${payCard.id}`,
      })
    : '';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Website Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setViewMode('HOME')}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center font-black">
              <Wrench className="w-5 h-5" />
            </div>
            <div className="text-left">
              <span className="font-black text-base tracking-tight block leading-none">FixoCar</span>
              <span className="text-[10px] text-slate-500 font-semibold">Car Care &amp; Service</span>
            </div>
          </button>

          <nav className="flex items-center gap-2">
            {sessionUserId && (
              <button
                type="button"
                onClick={() => setViewMode(viewMode === 'GARAGE' ? 'HOME' : 'GARAGE')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  viewMode === 'GARAGE'
                    ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                }`}
              >
                {viewMode === 'GARAGE' ? 'Estimate & Book' : 'My Garage'}
                {pendingApprovals.length > 0 && viewMode !== 'GARAGE' && (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px]">
                    {pendingApprovals.length}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={sessionUserId ? handleSignOut : () => setIsAuthOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
            >
              {sessionUserId ? (
                <>
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </>
              ) : (
                <>
                  <User className="w-3.5 h-3.5" />
                  <span>Customer Login</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onGoToWms}
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Staff WMS
            </button>
          </nav>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 sm:py-8 space-y-8">
        {/* PUBLIC HOME: Estimate, Book Service & Enquiry */}
        {viewMode === 'HOME' && (
          <>
            {/* Hero */}
            <section className="fc-card p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div className="lg:col-span-7 space-y-4">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-xs font-bold">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Transparent GST-Inclusive Pricing
                </span>
                <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-slate-900 dark:text-white leading-tight">
                  Book Trusted Car Service, Track Live Repairs &amp; Pay with Ease
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-300 max-w-xl">
                  Get an instant estimate, book pickup or workshop drop-off, watch real photos &amp; videos of the work on your car, approve additional work online, and download GST invoices anytime.
                </p>
                <div className="flex items-center gap-3 flex-wrap pt-1">
                  <a
                    href="#estimate-section"
                    className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm inline-flex items-center gap-1.5"
                  >
                    <ClipboardList className="w-4 h-4" />
                    Get Instant Estimate
                  </a>
                  <button
                    type="button"
                    onClick={() => (sessionUserId ? setViewMode('GARAGE') : setIsAuthOpen(true))}
                    className="px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 font-bold text-sm cursor-pointer"
                  >
                    {sessionUserId ? 'Open My Garage' : 'Track My Car'}
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5 grid grid-cols-2 gap-3 text-xs">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
                  <Wrench className="w-5 h-5 text-amber-500" />
                  <p className="font-bold">Live Work Progress</p>
                  <p className="text-slate-500">6-stage tracker with photo &amp; video proof.</p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
                  <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                  <p className="font-bold">Approve Extra Work</p>
                  <p className="text-slate-500">No surprise bills — 1-tap approval.</p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
                  <QrCode className="w-5 h-5 text-blue-500" />
                  <p className="font-bold">UPI / Pay at Workshop</p>
                  <p className="text-slate-500">Scan QR or settle at delivery.</p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
                  <FileText className="w-5 h-5 text-slate-500" />
                  <p className="font-bold">GST Invoices</p>
                  <p className="text-slate-500">Full history &amp; service reminders.</p>
                </div>
              </div>
            </section>

            {/* Instant GST-Inclusive Estimate Calculator */}
            <section id="estimate-section" className="fc-card p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-xl font-black text-slate-900 dark:text-white">
                    Instant Estimate &amp; Service Booking
                  </h2>
                  <p className="text-xs text-slate-500">
                    All prices are inclusive of GST. Select services below to see your estimated bill.
                  </p>
                </div>
                <div className="px-4 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-right">
                  <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 block uppercase">
                    Estimated Total (incl. GST)
                  </span>
                  <span className="text-lg font-black font-mono text-emerald-700 dark:text-emerald-300">
                    ₹{Math.round(estimateTotal).toLocaleString('en-IN')}
                  </span>
                  {selectedServices.length > 0 && (
                    <span className="text-[10px] text-slate-500 block">
                      {selectedServices.length} service{selectedServices.length === 1 ? '' : 's'} · ~{estimateHours.toFixed(1)} hrs
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">City</label>
                  <select
                    value={estCityId}
                    onChange={(e) => {
                      setEstCityId(e.target.value);
                      const firstWs = catalog.workshops.find((w) => w.cityId === e.target.value);
                      setEstWorkshopId(firstWs?.id || '');
                    }}
                    className="fc-input text-xs"
                  >
                    <option value="">All Cities</option>
                    {catalog.cities.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">Workshop Hub</label>
                  <select
                    value={estWorkshopId}
                    onChange={(e) => setEstWorkshopId(e.target.value)}
                    className="fc-input text-xs"
                  >
                    <option value="">Nearest Hub</option>
                    {filteredWorkshops.map((w) => (
                      <option key={w.id} value={w.id}>{w.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">Car Make</label>
                  <select
                    value={estMake}
                    onChange={(e) => {
                      setEstMake(e.target.value);
                      setEstModel('');
                    }}
                    className="fc-input text-xs"
                  >
                    <option value="">Select Make</option>
                    {uniqueMakes.map((make) => (
                      <option key={make} value={make}>{make}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">Car Model</label>
                  <select
                    value={estModel}
                    onChange={(e) => setEstModel(e.target.value)}
                    className="fc-input text-xs"
                  >
                    <option value="">Select Model</option>
                    {filteredModels.map((m) => (
                      <option key={m.id} value={m.model}>{m.model}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {serviceCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setEstCategoryFilter(cat)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer ${
                      estCategoryFilter === cat
                        ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {cat.replace('_', ' ')}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {visibleCatalogServices.map((svc) => {
                  const selected = selectedServiceIds.includes(svc.id);
                  return (
                    <button
                      key={svc.id}
                      type="button"
                      onClick={() => toggleService(svc.id)}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-start justify-between gap-2 ${
                        selected
                          ? 'border-amber-500 bg-amber-500/10'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-xs text-slate-900 dark:text-white truncate">{svc.title}</p>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          {svc.category.replace('_', ' ')} · ~{svc.estimatedHours}h
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono font-black text-xs text-slate-900 dark:text-white block">
                          ₹{Math.round(svc.retailPrice).toLocaleString('en-IN')}
                        </span>
                        <span className="text-[9px] text-slate-500">
                          {selected ? 'Selected' : 'incl. GST'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsBookingModalOpen(true)}
                  className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Calendar className="w-4 h-4" />
                  <span>
                    {selectedServices.length > 0
                      ? `Book ${selectedServices.length} Service${selectedServices.length === 1 ? '' : 's'} (₹${Math.round(estimateTotal).toLocaleString('en-IN')})`
                      : 'Book a Service / Inspection'}
                  </span>
                </button>
              </div>
            </section>

            {/* Public Enquiry Section */}
            <section className="fc-card p-5 sm:p-6 grid grid-cols-1 md:grid-cols-12 gap-6">
              <div className="md:col-span-5 space-y-2">
                <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageSquare className="w-5 h-5 text-amber-500" />
                  Have a Question? Enquire Now
                </h2>
                <p className="text-xs text-slate-500">
                  Unsure about a noise, warning light, insurance claim, or dent/paint quote? Send us a quick enquiry and a service advisor will call you back.
                </p>
              </div>

              <form onSubmit={handleEnquirySubmit} className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <input
                  required
                  type="text"
                  value={enqName}
                  onChange={(e) => setEnqName(e.target.value)}
                  placeholder="Your Name *"
                  className="fc-input text-xs"
                />
                <input
                  required
                  type="tel"
                  value={enqPhone}
                  onChange={(e) => setEnqPhone(e.target.value)}
                  placeholder="Mobile Number *"
                  className="fc-input text-xs font-mono"
                />
                <input
                  type="text"
                  value={enqVehicle}
                  onChange={(e) => setEnqVehicle(e.target.value)}
                  placeholder="Car Make / Model / Reg #"
                  className="fc-input text-xs sm:col-span-2"
                />
                <textarea
                  required
                  rows={2}
                  value={enqMessage}
                  onChange={(e) => setEnqMessage(e.target.value)}
                  placeholder="Tell us what your car needs..."
                  className="fc-input text-xs sm:col-span-2"
                />
                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={isSubmittingEnquiry}
                    className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    {isSubmittingEnquiry ? 'Sending...' : 'Send Enquiry'}
                  </button>
                </div>
              </form>
            </section>
          </>
        )}

        {/* LOGGED-IN CUSTOMER PORTAL: My Garage */}
        {viewMode === 'GARAGE' && (
          <div className="space-y-5">
            {needsPhoneLink && (
              <div className="fc-card p-4 border-amber-500/40 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-bold text-amber-800 dark:text-amber-300">Link Your Mobile Number</p>
                  <p className="text-slate-600 dark:text-slate-300">
                    Add the phone number registered at FixoCar to automatically view your existing job cards &amp; invoices.
                  </p>
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await ensureCustomerProfile(customerProfile?.name, phoneInput);
                    setPhoneInput('');
                    loadCustomerGarage();
                  }}
                  className="flex items-center gap-2 shrink-0"
                >
                  <input
                    type="tel"
                    required
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="10-digit mobile"
                    className="fc-input text-xs font-mono w-40"
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 rounded-xl bg-amber-500 text-slate-950 font-black text-xs cursor-pointer"
                  >
                    Link
                  </button>
                </form>
              </div>
            )}

            <div className="fc-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-black text-slate-900 dark:text-white">
                  Welcome, {customerProfile?.name || 'Customer'}
                </h1>
                <p className="text-xs text-slate-500">
                  {sessionEmail} · {vehicles.length} car{vehicles.length === 1 ? '' : 's'} · {activeJobCards.length} active job{activeJobCards.length === 1 ? '' : 's'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={loadCustomerGarage}
                  disabled={isLoadingGarage}
                  className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingGarage ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setIsBookingModalOpen(true)}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  Book Service
                </button>
              </div>
            </div>

            {/* Garage Sub-tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {([
                { id: 'CARS', label: 'My Cars', icon: Car },
                { id: 'PROGRESS', label: `Live Progress (${activeJobCards.length})`, icon: Wrench },
                { id: 'APPROVALS', label: `Approvals (${pendingApprovals.length})`, icon: AlertCircle },
                { id: 'INVOICES', label: 'Pay & Invoices', icon: Wallet },
                { id: 'BOOKINGS', label: `Bookings (${bookings.length})`, icon: Calendar },
                { id: 'HISTORY', label: `Past Work (${pastJobCards.length})`, icon: History },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setGarageTab(t.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                    garageTab === t.id
                      ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <t.icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              ))}
            </div>

            {/* My Cars */}
            {garageTab === 'CARS' && (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={openAddVehicle}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add Car
                  </button>
                </div>
                {vehicles.length === 0 ? (
                  <div className="fc-card p-8 text-center text-xs text-slate-500">
                    No cars saved yet. Add your car to book services faster and track history.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {vehicles.map((v) => (
                      <div key={v.id} className="fc-card p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="font-mono font-black text-xs px-2 py-0.5 rounded bg-slate-900 text-white">
                              {v.registrationNumber}
                            </span>
                            <h3 className="font-bold text-base mt-1.5">{v.make} {v.model} {v.variant || ''}</h3>
                            <p className="text-xs text-slate-500">
                              {v.fuelType || 'Petrol'}{v.year ? ` · ${v.year}` : ''}{v.color ? ` · ${v.color}` : ''}
                              {v.lastOdometer ? ` · ${v.lastOdometer.toLocaleString('en-IN')} km` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditVehicle(v)}
                              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                              aria-label="Edit car"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteCustomerVehicleRow(v.id);
                                loadCustomerGarage();
                              }}
                              className="p-1.5 rounded-lg bg-rose-500/10 text-rose-600 cursor-pointer"
                              aria-label="Remove car"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setBkReg(v.registrationNumber);
                            setEstMake(v.make);
                            setEstModel(v.model);
                            setIsBookingModalOpen(true);
                          }}
                          className="w-full py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                        >
                          Book Service for {v.registrationNumber}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Live Progress */}
            {garageTab === 'PROGRESS' && (
              <div className="space-y-4">
                {activeJobCards.length === 0 ? (
                  <div className="fc-card p-8 text-center text-xs text-slate-500">
                    No active repairs in progress right now.
                  </div>
                ) : (
                  activeJobCards.map((card) => {
                    const stepIdx = getWorkflowStageIndex(card.status);
                    return (
                      <div key={card.id} className="fc-card p-5 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <span className="font-mono font-black text-xs px-2 py-0.5 rounded bg-slate-900 text-white">
                              {card.vehicle.registrationNumber}
                            </span>
                            <h3 className="font-bold text-base mt-1">{card.vehicle.make} {card.vehicle.model}</h3>
                            <p className="text-xs text-slate-500">
                              Job Card {card.id}{card.workshopName ? ` · ${card.workshopName}` : ''}{card.bayName ? ` · ${card.bayName}` : ''}
                            </p>
                          </div>
                          {card.nextServiceDueDate && (
                            <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                              Next Service: {card.nextServiceDueDate}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 overflow-x-auto pb-1">
                          {WORKFLOW_STAGES.map((stage, idx) => (
                            <span
                              key={stage.id}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap ${
                                idx === stepIdx
                                  ? 'bg-blue-600 text-white'
                                  : idx < stepIdx
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                              }`}
                            >
                              {stage.step}. {stage.shortLabel}
                            </span>
                          ))}
                        </div>

                        <div className="space-y-1.5 text-xs">
                          {(card.tasks || []).map((t) => (
                            <div
                              key={t.id}
                              className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between gap-2"
                            >
                              <span className="font-semibold">{t.title}</span>
                              <span className="text-[10px] font-bold uppercase text-slate-500">
                                {t.status}
                              </span>
                            </div>
                          ))}
                        </div>

                        {Array.isArray(card.proofMedia) && card.proofMedia.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-bold text-slate-500">Work Proof Photos &amp; Videos</p>
                            <div className="flex items-center gap-2 overflow-x-auto pb-1">
                              {card.proofMedia.map((m: any) => (
                                <a
                                  key={m.id || m.url}
                                  href={m.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="w-20 h-20 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-900"
                                >
                                  {m.mediaType === 'video' ? (
                                    <video src={m.url} className="w-full h-full object-cover" muted playsInline />
                                  ) : (
                                    <img src={m.url} alt={m.title || 'Work proof'} className="w-full h-full object-cover" loading="lazy" />
                                  )}
                                </a>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Additional Work Approvals */}
            {garageTab === 'APPROVALS' && (
              <div className="space-y-3">
                {pendingApprovals.length === 0 ? (
                  <div className="fc-card p-8 text-center text-xs text-slate-500">
                    All caught up! No pending additional work approvals.
                  </div>
                ) : (
                  pendingApprovals.map(({ card, task }) => (
                    <div key={task.id} className="fc-card p-4 space-y-3 border-amber-500/40">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                            Approval Needed · {card.vehicle.registrationNumber}
                          </span>
                          <h3 className="font-bold text-sm mt-1">{task.title}</h3>
                          {(task as any).concernNotes && (
                            <p className="text-xs text-slate-500 mt-0.5">{(task as any).concernNotes}</p>
                          )}
                        </div>
                        <span className="font-mono font-black text-base text-emerald-600 dark:text-emerald-400 shrink-0">
                          ₹{Math.round(task.customerPrice || 0).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 justify-end">
                        <button
                          type="button"
                          onClick={() => handleRespondAdditional(card.id, task.id, false)}
                          className="px-3.5 py-1.5 rounded-lg bg-rose-500/10 text-rose-600 font-bold text-xs cursor-pointer"
                        >
                          Decline
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespondAdditional(card.id, task.id, true)}
                          className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer"
                        >
                          Approve Work
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Payments & Invoices */}
            {garageTab === 'INVOICES' && (
              <div className="space-y-3">
                {jobCards.length === 0 ? (
                  <div className="fc-card p-8 text-center text-xs text-slate-500">
                    No invoices available yet.
                  </div>
                ) : (
                  jobCards.map((card) => {
                    const m = calculateCardInvoiceMetrics(card);
                    const cardSubs = paymentSubmissions.filter((s) => s.jobCardId === card.id);
                    const cardPays = payments.filter((p) => p.jobCardId === card.id);
                    return (
                      <div key={card.id} className="fc-card p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-black text-xs">{card.invoiceNumber || card.id}</span>
                              <span className="text-xs text-slate-500">{card.vehicle.registrationNumber}</span>
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Total (incl. GST): <strong className="font-mono text-slate-900 dark:text-white">₹{Math.round(m.grandTotal).toLocaleString('en-IN')}</strong> · Paid: ₹{Math.round(m.advancePaid).toLocaleString('en-IN')} ·{' '}
                              <span className={m.balanceDue > 0.5 ? 'text-rose-600 font-bold' : 'text-emerald-600 font-bold'}>
                                {m.balanceDue > 0.5 ? `Due ₹${Math.round(m.balanceDue).toLocaleString('en-IN')}` : 'Paid in Full'}
                              </span>
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            {m.balanceDue > 0.5 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPayCard(card);
                                  setUpiAmount(String(Math.round(m.balanceDue)));
                                  setUpiUtr('');
                                }}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                Pay UPI / QR
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setInvoiceCard(card)}
                              className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              Invoice
                            </button>
                          </div>
                        </div>

                        {(cardPays.length > 0 || cardSubs.length > 0) && (
                          <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                            {cardPays.map((p) => (
                              <span key={p.id} className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono">
                                Verified ₹{Math.round(p.amount).toLocaleString('en-IN')} ({p.paymentMode})
                              </span>
                            ))}
                            {cardSubs.filter((s) => s.status === 'PENDING_VERIFICATION').map((s) => (
                              <span key={s.id} className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-mono">
                                Pending Verification ₹{Math.round(s.amount).toLocaleString('en-IN')}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Bookings */}
            {garageTab === 'BOOKINGS' && (
              <div className="space-y-3">
                {bookings.length === 0 ? (
                  <div className="fc-card p-8 text-center text-xs text-slate-500">
                    No service bookings yet.
                  </div>
                ) : (
                  bookings.map((b) => (
                    <div key={b.id} className="fc-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold">{b.id}</span>
                          <span className="font-bold">{b.registrationNumber} · {b.make} {b.model}</span>
                        </div>
                        <p className="text-slate-500 mt-0.5">
                          {b.preferredDate ? `${b.preferredDate} ${b.preferredSlot || ''}` : 'Date pending'} · Est. ₹{Math.round(b.estimatedTotal).toLocaleString('en-IN')}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold text-[10px] self-start sm:self-auto">
                        {b.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Past Work */}
            {garageTab === 'HISTORY' && (
              <div className="space-y-3">
                {pastJobCards.length === 0 ? (
                  <div className="fc-card p-8 text-center text-xs text-slate-500">
                    No completed service history yet.
                  </div>
                ) : (
                  pastJobCards.map((card) => {
                    const m = calculateCardInvoiceMetrics(card);
                    return (
                      <div key={card.id} className="fc-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div>
                          <p className="font-bold text-sm">{card.vehicle.registrationNumber} · {card.vehicle.make} {card.vehicle.model}</p>
                          <p className="text-slate-500">
                            {card.id} · {card.tasks.length} job{card.tasks.length === 1 ? '' : 's'} · Total ₹{Math.round(m.grandTotal).toLocaleString('en-IN')}
                            {card.nextServiceDueDate ? ` · Next Service: ${card.nextServiceDueDate}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setInvoiceCard(card)}
                          className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold cursor-pointer self-start sm:self-auto"
                        >
                          View Invoice
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Book Service Modal */}
      {isBookingModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleBookSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-5 space-y-3.5 shadow-2xl text-xs max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <h3 className="font-black text-base">Book Car Service</h3>
              <button type="button" onClick={() => setIsBookingModalOpen(false)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input required value={bkName} onChange={(e) => setBkName(e.target.value)} placeholder="Your Name *" className="fc-input text-xs" />
            <input required type="tel" value={bkPhone} onChange={(e) => setBkPhone(e.target.value)} placeholder="Mobile Number *" className="fc-input text-xs font-mono" />
            <input required value={bkReg} onChange={(e) => setBkReg(e.target.value)} placeholder="Car Registration Number (e.g. MP09AB1234) *" className="fc-input text-xs font-mono uppercase" />
            <div className="grid grid-cols-2 gap-2">
              <input type="date" value={bkDate} onChange={(e) => setBkDate(e.target.value)} className="fc-input text-xs" />
              <select value={bkSlot} onChange={(e) => setBkSlot(e.target.value)} className="fc-input text-xs">
                <option>9:30 AM</option>
                <option>10:00 AM</option>
                <option>11:30 AM</option>
                <option>2:00 PM</option>
                <option>4:00 PM</option>
              </select>
            </div>
            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input type="checkbox" checked={bkPickup} onChange={(e) => setBkPickup(e.target.checked)} />
              <span>Request Doorstep Pickup &amp; Drop</span>
            </label>
            {bkPickup && (
              <input value={bkAddress} onChange={(e) => setBkAddress(e.target.value)} placeholder="Pickup Address" className="fc-input text-xs" />
            )}
            <textarea rows={2} value={bkNotes} onChange={(e) => setBkNotes(e.target.value)} placeholder="Any specific issue or notes?" className="fc-input text-xs" />
            <button
              type="submit"
              disabled={isSubmittingBooking}
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs cursor-pointer disabled:opacity-50"
            >
              {isSubmittingBooking ? 'Submitting...' : 'Confirm Booking Request'}
            </button>
          </form>
        </div>
      )}

      {/* Add/Edit Car Modal */}
      {isVehicleModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveVehicle}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-5 space-y-3 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h3 className="font-black text-base">{editingVehicleId ? 'Edit Car' : 'Add Car to Garage'}</h3>
              <button type="button" onClick={() => setIsVehicleModalOpen(false)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input required value={vehReg} onChange={(e) => setVehReg(e.target.value)} placeholder="Registration Number *" className="fc-input text-xs font-mono uppercase" />
            <div className="grid grid-cols-2 gap-2">
              <input required value={vehMake} onChange={(e) => setVehMake(e.target.value)} placeholder="Make *" className="fc-input text-xs" />
              <input required value={vehModel} onChange={(e) => setVehModel(e.target.value)} placeholder="Model *" className="fc-input text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input value={vehVariant} onChange={(e) => setVehVariant(e.target.value)} placeholder="Variant" className="fc-input text-xs" />
              <select value={vehFuel} onChange={(e) => setVehFuel(e.target.value as FuelType)} className="fc-input text-xs">
                <option>Petrol</option>
                <option>Diesel</option>
                <option>CNG</option>
                <option>Electric</option>
                <option>Hybrid</option>
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input type="number" value={vehYear} onChange={(e) => setVehYear(e.target.value)} placeholder="Year" className="fc-input text-xs" />
              <input value={vehColor} onChange={(e) => setVehColor(e.target.value)} placeholder="Color" className="fc-input text-xs" />
              <input type="number" value={vehOdo} onChange={(e) => setVehOdo(e.target.value)} placeholder="Odo km" className="fc-input text-xs" />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer">
              {editingVehicleId ? 'Save Changes' : 'Save Car'}
            </button>
          </form>
        </div>
      )}

      {/* UPI QR & Pay at Workshop Modal */}
      {payCard && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-sm p-5 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h3 className="font-black text-base flex items-center gap-1.5">
                <QrCode className="w-4 h-4 text-emerald-500" />
                Pay via UPI or at Workshop
              </h3>
              <button type="button" onClick={() => setPayCard(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {upiUri ? (
              <div className="text-center space-y-2">
                <div className="inline-block p-3 bg-white rounded-xl border border-slate-200">
                  <QRCodeSVG value={upiUri} size={160} />
                </div>
                <p className="font-mono font-bold text-slate-700 dark:text-slate-200">{DEFAULT_WORKSHOP_UPI_ID}</p>
                <a
                  href={upiUri}
                  className="inline-block px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs"
                >
                  Open UPI App to Pay ₹{Math.round(Number(upiAmount) || 0).toLocaleString('en-IN')}
                </a>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200">
                Pay by Cash, Card, or UPI QR at the workshop counter when picking up your car. (Set <code>VITE_WORKSHOP_UPI_ID</code> in Vercel to display your live UPI QR code here.)
              </div>
            )}

            <form onSubmit={handleSubmitUpiClaim} className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <p className="font-bold text-slate-700 dark:text-slate-200">Already paid via UPI? Submit UTR for verification:</p>
              <input
                type="number"
                min="1"
                required
                value={upiAmount}
                onChange={(e) => setUpiAmount(e.target.value)}
                placeholder="Amount Paid (₹)"
                className="fc-input text-xs font-mono"
              />
              <input
                type="text"
                value={upiUtr}
                onChange={(e) => setUpiUtr(e.target.value)}
                placeholder="12-digit UPI UTR / Ref # (optional)"
                className="fc-input text-xs font-mono"
              />
              <button
                type="submit"
                disabled={isSubmittingUpi}
                className="w-full py-2 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 font-black text-xs cursor-pointer disabled:opacity-50"
              >
                {isSubmittingUpi ? 'Submitting...' : 'Submit Payment for Verification'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Printable GST Invoice Modal */}
      {invoiceCard && (() => {
        const m = calculateCardInvoiceMetrics(invoiceCard);
        return (
          <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white text-slate-900 rounded-2xl w-full max-w-2xl p-6 space-y-4 shadow-2xl">
              <div className="flex items-start justify-between border-b border-slate-200 pb-3">
                <div>
                  <h3 className="font-black text-lg">GST Tax Invoice Summary</h3>
                  <p className="text-xs text-slate-500 font-mono">
                    {invoiceCard.invoiceNumber || invoiceCard.id} · {invoiceCard.vehicle.registrationNumber}
                  </p>
                </div>
                <button type="button" onClick={() => setInvoiceCard(null)} className="p-1.5 rounded-lg bg-slate-100 cursor-pointer print:hidden">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="text-xs grid grid-cols-2 gap-3">
                <div>
                  <p className="font-bold">{invoiceCard.customer.name}</p>
                  <p className="text-slate-500">{invoiceCard.customer.phone}</p>
                </div>
                <div className="text-right">
                  <p className="font-bold">{invoiceCard.vehicle.make} {invoiceCard.vehicle.model}</p>
                  <p className="text-slate-500">{invoiceCard.workshopName || 'FixoCar Workshop'}</p>
                </div>
              </div>
              <table className="w-full text-xs border-t border-b border-slate-200">
                <thead>
                  <tr className="text-left text-slate-500">
                    <th className="py-2">Work Item</th>
                    <th className="py-2 text-right">Amount (incl. GST)</th>
                  </tr>
                </thead>
                <tbody>
                  {(invoiceCard.tasks || [])
                    .filter((t) => t.approvalStatus !== 'REJECTED' && t.isCustomerApproved !== false)
                    .map((t) => (
                      <tr key={t.id} className="border-t border-slate-100">
                        <td className="py-2">{t.title}</td>
                        <td className="py-2 text-right font-mono">₹{Math.round(t.customerPrice || 0).toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <div className="text-xs space-y-1 text-right font-mono">
                <p>Taxable Value: ₹{Math.round(m.taxable).toLocaleString('en-IN')}</p>
                <p>GST ({invoiceCard.taxRate || 18}% incl.): ₹{Math.round(m.totalTax).toLocaleString('en-IN')}</p>
                <p className="text-base font-black">Grand Total: ₹{Math.round(m.grandTotal).toLocaleString('en-IN')}</p>
                <p className="text-emerald-700">Paid: ₹{Math.round(m.advancePaid).toLocaleString('en-IN')}</p>
                <p className="font-bold text-rose-600">Balance Due: ₹{Math.round(m.balanceDue).toLocaleString('en-IN')}</p>
              </div>
              <div className="flex justify-end gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print / Save PDF
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Customer Email + Password & Google Sign-In Modal */}
      <CustomerAuthPanel
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onAuthenticated={() => {
          setViewMode('GARAGE');
          loadCustomerGarage();
        }}
        onOpenStaffLogin={onOpenStaffLogin}
      />

      <footer className="border-t border-slate-200 dark:border-slate-800 py-6 mt-8 text-center text-xs text-slate-500">
        <p className="flex items-center justify-center gap-3 flex-wrap">
          <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> Multi-City FixoCar Workshops</span>
          <span className="inline-flex items-center gap-1"><Phone className="w-3.5 h-3.5" /> Support &amp; Roadside Help</span>
          <button type="button" onClick={onGoToWms} className="font-bold hover:text-amber-600 cursor-pointer">
            Staff WMS Portal →
          </button>
        </p>
      </footer>
    </div>
  );
}
