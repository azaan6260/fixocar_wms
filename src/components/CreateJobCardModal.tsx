import React, { useState, useEffect } from 'react';
import { JobCard, StandardServicePackage, TaskCategory, SpecializedTeam, Employee, Vendor, City, Workshop, FuelType } from '../types';
import { STANDARD_PACKAGES } from '../lib/mockData';
import { getApiUrl } from '../lib/mobileBridge';
import { createJobCard, getActiveJobCardForRegNo, getDefaultWorkshopForCreation, normalizeRegNo, getCities, getWorkshops, getVehicleCheckIns, createVehicleCheckIn, updateVehicleCheckIn, updateJobCard, getAuthUser, dispatchToastNotification } from '../lib/storage';
import { CrmLookupMatch, findRepeatInLocalHistory, findRepeatInSupabaseCrm, syncCustomerAndVehicleToCrm } from '../lib/crm';
import { JobAllotmentPipeline, AllocatedTaskItem } from './JobAllotmentPipeline';
import { PaintBatchAllotmentControl } from './PaintBatchAllotmentControl';
import { AddCustomJobModal, CustomJobData } from './AddCustomJobModal';
import { QuickCustomTaskBar } from './QuickCustomTaskBar';
import { LicensePlateScannerModal } from './LicensePlateScannerModal';
import { CarModelSelector } from './CarModelSelector';
import { FuelTypeBadge } from './FuelTypeBadge';
import { VoiceDictationButton } from './VoiceDictationButton';
import { 
  X, 
  Car, 
  User, 
  Wrench, 
  Sparkles, 
  Plus, 
  Trash2, 
  CheckCircle2, 
  Fuel, 
  Gauge, 
  Building2,
  Hammer,
  Palette,
  Building,
  MapPin,
  Layers,
  Camera,
  AlertCircle,
  LogIn,
  FileText
} from 'lucide-react';

interface CreateJobCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  employees: Employee[];
  vendors: Vendor[];
  onCardCreated: (newCard: JobCard) => void;
  prefilledRegNum?: string | any;
}

export function CreateJobCardModal({
  isOpen,
  onClose,
  employees,
  vendors,
  onCardCreated,
  prefilledRegNum,
}: CreateJobCardModalProps) {
  if (!isOpen) return null;

  const [step, setStep] = useState<1 | 2>(1);

  // Helper to safely parse prefilled object or string prop
  const parsePrefill = (prefill: any) => {
    if (!prefill) {
      return {
        regNo: '',
        make: 'Toyota',
        model: 'Corolla Altis',
        variant: '',
        fuelType: 'Petrol' as FuelType,
        color: 'Metallic Silver',
        customerName: '',
        customerPhone: '',
        isCars24: false,
        cars24RefNo: '',
        workOrderNo: '',
        workOrderNotes: '',
        checkInRecordId: '',
        cityId: '',
        cityName: '',
        workshopId: '',
        workshopName: '',
      };
    }
    if (typeof prefill === 'string') {
      return {
        regNo: prefill,
        make: 'Toyota',
        model: 'Corolla Altis',
        variant: '',
        fuelType: 'Petrol' as FuelType,
        color: 'Metallic Silver',
        customerName: '',
        customerPhone: '',
        isCars24: false,
        cars24RefNo: '',
        workOrderNo: '',
        workOrderNotes: '',
        checkInRecordId: '',
        cityId: '',
        cityName: '',
        workshopId: '',
        workshopName: '',
      };
    }
    return {
      regNo: typeof prefill.regNo === 'string' ? prefill.regNo : '',
      make: prefill.make || 'Toyota',
      model: prefill.model || 'Corolla Altis',
      variant: prefill.variant || '',
      fuelType: (prefill.fuelType as FuelType) || 'Petrol',
      color: prefill.color || 'Metallic Silver',
      customerName: prefill.customerName || '',
      customerPhone: prefill.customerPhone || '',
      isCars24: !!prefill.isCars24,
      cars24RefNo: prefill.cars24RefNo || '',
      workOrderNo: prefill.workOrderNo || '',
      workOrderNotes: prefill.workOrderNotes || '',
      checkInRecordId: prefill.checkInRecordId || '',
      cityId: prefill.cityId || '',
      cityName: prefill.cityName || '',
      workshopId: prefill.workshopId || '',
      workshopName: prefill.workshopName || '',
    };
  };

  const initialParsed = parsePrefill(prefilledRegNum);

  // Cities & Workshops
  const [cities, setCities] = useState<City[]>([]);
  const [workshops, setWorkshops] = useState<Workshop[]>([]);
  const [selectedCityId, setSelectedCityId] = useState<string>('');
  const [selectedWorkshopId, setSelectedWorkshopId] = useState<string>('');
  const [showLocationOverride, setShowLocationOverride] = useState(false);
  const [isCars24, setIsCars24] = useState<boolean>(initialParsed.isCars24);
  const [cars24RefNo, setCars24RefNo] = useState<string>(initialParsed.cars24RefNo);

  // Form State
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [regNo, setRegNo] = useState<string>(initialParsed.regNo);
  const [make, setMake] = useState<string>(initialParsed.make);
  const [model, setModel] = useState<string>(initialParsed.model);
  const [variant, setVariant] = useState<string>(initialParsed.variant);
  const [fuelType, setFuelType] = useState<FuelType>(initialParsed.fuelType);
  const [year, setYear] = useState(2022);
  const [color, setColor] = useState<string>(initialParsed.color);
  const [vin, setVin] = useState('');
  const [fuelLevel, setFuelLevel] = useState(50);
  const [mileage, setMileage] = useState(35000);

  const [customerName, setCustomerName] = useState<string>(initialParsed.customerName);
  const [customerPhone, setCustomerPhone] = useState<string>(initialParsed.customerPhone);
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');

  const [workOrderNo, setWorkOrderNo] = useState<string>(initialParsed.workOrderNo);
  const [workOrderNotes, setWorkOrderNotes] = useState<string>(initialParsed.workOrderNotes);
  const [crmMatch, setCrmMatch] = useState<CrmLookupMatch | null>(null);
  const [crmDismissed, setCrmDismissed] = useState(false);
  const [initialStage, setInitialStage] = useState<'ESTIMATE_PENDING' | 'IN_PROGRESS'>(
    initialParsed.isCars24 ? 'IN_PROGRESS' : 'ESTIMATE_PENDING'
  );

  // Sync default starting stage when switching Cars24 vs Retail
  useEffect(() => {
    setInitialStage(isCars24 ? 'IN_PROGRESS' : 'ESTIMATE_PENDING');
  }, [isCars24]);

  // Debounced CRM repeat customer / vehicle lookup (local history instantly + live Supabase CRM)
  useEffect(() => {
    if (!isOpen) return;
    const cleanReg = normalizeRegNo(typeof regNo === 'string' ? regNo : '');
    const cleanPhone = customerPhone.replace(/\D/g, '').slice(-10);
    if (cleanReg.length < 6 && cleanPhone.length < 10) {
      setCrmMatch(null);
      setCrmDismissed(false);
      return;
    }

    let cancelled = false;
    const localHit = findRepeatInLocalHistory({ regNo: cleanReg, phone: cleanPhone });
    if (localHit) setCrmMatch(localHit);

    const timer = setTimeout(async () => {
      const remoteHit = await findRepeatInSupabaseCrm({ regNo: cleanReg, phone: cleanPhone });
      if (!cancelled) {
        setCrmMatch(remoteHit);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, regNo, customerPhone]);

  // Load cities & workshops on open and auto-select based on Check-In or assigned staff location
  useEffect(() => {
    if (isOpen) {
      setShowLocationOverride(false);
      const loadedCities = getCities();
      const loadedWorkshops = getWorkshops();
      setCities(loadedCities);
      setWorkshops(loadedWorkshops);

      const authUser = getAuthUser();
      const parsed = parsePrefill(prefilledRegNum);

      let targetCityId = parsed.cityId;
      let targetWorkshopId = parsed.workshopId;

      // Check if a check-in matches the prefilled registration or checkInRecordId
      const checkIns = getVehicleCheckIns();
      const matchedCheckIn = checkIns.find(c => 
        (parsed.checkInRecordId && c.id === parsed.checkInRecordId) ||
        (parsed.regNo && c.registrationNumber.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() === parsed.regNo.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())
      );

      if (matchedCheckIn) {
        targetCityId = matchedCheckIn.cityId || targetCityId;
        targetWorkshopId = matchedCheckIn.workshopId || targetWorkshopId;
      }

      // If no workshop set from check-in, check assigned staff workshop or smart operational default
      const defaultLoc = getDefaultWorkshopForCreation(authUser);
      if (!targetWorkshopId) {
        targetWorkshopId = authUser?.workshopId || defaultLoc.workshopId;
      }
      if (!targetCityId) {
        targetCityId = authUser?.cityId || loadedWorkshops.find(w => w.id === targetWorkshopId)?.cityId || defaultLoc.cityId;
      }

      // Final Fallbacks
      if (!targetCityId && loadedCities.length > 0) {
        targetCityId = loadedCities[0].id;
      }
      if (!targetWorkshopId && targetCityId) {
        const cityWorkshops = loadedWorkshops.filter(w => w.cityId === targetCityId);
        if (cityWorkshops.length > 0) {
          targetWorkshopId = cityWorkshops[0].id;
        }
      }

      if (targetCityId) setSelectedCityId(targetCityId);
      if (targetWorkshopId) {
        setSelectedWorkshopId(targetWorkshopId);
        const ws = loadedWorkshops.find(w => w.id === targetWorkshopId);
        if (ws && (!prefilledRegNum || typeof prefilledRegNum !== 'object')) {
          setIsCars24(!!ws.isCars24Partner);
          if (ws.isCars24Partner && !customerName) {
            setCustomerName('Cars24 Fleet Manager');
            setCustomerPhone('+91 9876543210');
          }
        }
      }
    }
  }, [isOpen, prefilledRegNum]);

  const handleCityChange = (cityId: string) => {
    setSelectedCityId(cityId);
    const cityWorkshops = workshops.filter(w => w.cityId === cityId);
    if (cityWorkshops.length > 0) {
      setSelectedWorkshopId(cityWorkshops[0].id);
      setIsCars24(!!cityWorkshops[0].isCars24Partner);
    } else {
      setSelectedWorkshopId('');
    }
  };

  const handleWorkshopChange = (workshopId: string) => {
    setSelectedWorkshopId(workshopId);
    const ws = workshops.find(w => w.id === workshopId);
    if (ws) {
      setIsCars24(!!ws.isCars24Partner);
      if (ws.isCars24Partner && (!customerName || customerName === 'Cars24 Fleet Manager')) {
        setCustomerName('Cars24 Fleet Manager');
        setCustomerPhone('+91 9876543210');
      }
    }
  };

  const [pickupRequested, setPickupRequested] = useState(false);
  const [deliveryRequested, setDeliveryRequested] = useState(true);

  const [serviceType, setServiceType] = useState<'STANDARD_PACKAGE' | 'CUSTOM_REPAIR' | 'ACCIDENT_BODYWORK'>('STANDARD_PACKAGE');
  const [selectedPackage, setSelectedPackage] = useState<StandardServicePackage | null>(null);

  // AI Symptoms
  const [symptomsInput, setSymptomsInput] = useState('');
  const [isAiDiagnosing, setIsAiDiagnosing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Custom Job Modal State
  const [isCustomJobModalOpen, setIsCustomJobModalOpen] = useState(false);

  // Tasks List (starts completely empty until user selects or adds jobs)
  const [tasks, setTasks] = useState<{
    id?: string;
    title: string;
    category: TaskCategory;
    team: SpecializedTeam;
    assignedToId?: string;
    assignedToName?: string;
    assignedType: 'EMPLOYEE' | 'VENDOR';
    estimatedCost: number;
    customerPrice: number;
    requiresCustomerApproval: boolean;
    isContractBasis?: boolean;
    contractorPayout?: number;
    painterPayout?: number;
    denterPayout?: number;
    pairedDenterId?: string;
    pairedDenterName?: string;
    standardJobId?: string;
    panelKey?: string;
    panelNameEn?: string;
    paintScope?: string;
    isOutsourced?: boolean;
    outsourcedVendorId?: string;
    outsourcedVendorName?: string;
  }[]>([]);

  // When package changes on explicit user click, populate tasks
  const handlePackageSelect = (pkg: StandardServicePackage) => {
    setSelectedPackage(pkg);
    const mappedTasks = pkg.includedTasks.map(t => {
      return {
        title: t.title,
        category: t.category,
        team: t.defaultTeam,
        assignedToId: undefined,
        assignedToName: undefined,
        assignedType: (t.category === 'SUBLET_VENDOR' || t.category === 'WASHING') ? ('VENDOR' as const) : ('EMPLOYEE' as const),
        estimatedCost: t.estimatedCost,
        customerPrice: t.price,
        requiresCustomerApproval: false,
      };
    });
    setTasks(mappedTasks);
  };

  // Get all checked-in vehicles that don't have job cards yet
  const availableCheckIns = React.useMemo(() => {
    return getVehicleCheckIns().filter(c => !c.jobCardId && c.status !== 'CHECKED_OUT');
  }, [isOpen]);

  // Find matching check-in record for typed registration number
  const safeRegStr = typeof regNo === 'string' ? regNo : ((regNo as any)?.regNo || '');

  const typedCheckInMatch = React.useMemo(() => {
    const cleanReg = safeRegStr.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (!cleanReg) return null;
    return availableCheckIns.find(c => c.registrationNumber.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() === cleanReg);
  }, [safeRegStr, availableCheckIns]);

  // Whenever typed registration matches a gate check-in record, auto-sync location and workshop
  useEffect(() => {
    if (typedCheckInMatch) {
      if (typedCheckInMatch.cityId) setSelectedCityId(typedCheckInMatch.cityId);
      if (typedCheckInMatch.workshopId) setSelectedWorkshopId(typedCheckInMatch.workshopId);
      if (typedCheckInMatch.isCars24 !== undefined) setIsCars24(typedCheckInMatch.isCars24);
    }
  }, [typedCheckInMatch]);

  // Reset form & clear tasks when modal opens
  React.useEffect(() => {
    if (isOpen) {
      setStep(1);
      setTasks([]);
      setSelectedPackage(null);
      setSymptomsInput('');
      
      if (prefilledRegNum) {
        if (typeof prefilledRegNum === 'object') {
          setRegNo(prefilledRegNum.regNo || '');
          setMake(prefilledRegNum.make || 'Toyota');
          setModel(prefilledRegNum.model || 'Corolla Altis');
          setVariant(prefilledRegNum.variant || '');
          setFuelType(prefilledRegNum.fuelType || 'Petrol');
          setColor(prefilledRegNum.color || 'Metallic Silver');
          setCustomerName(prefilledRegNum.customerName || '');
          setCustomerPhone(prefilledRegNum.customerPhone || '');
          setIsCars24(!!prefilledRegNum.isCars24);
          setCars24RefNo(prefilledRegNum.cars24RefNo || '');
          setWorkOrderNo(prefilledRegNum.workOrderNo || '');
          setWorkOrderNotes(prefilledRegNum.workOrderNotes || '');
          if (prefilledRegNum.workOrderNotes) {
            setSymptomsInput(prefilledRegNum.workOrderNotes);
          }
        } else {
          setRegNo(prefilledRegNum || '');
          setWorkOrderNo('');
          setWorkOrderNotes('');
        }
      } else {
        setRegNo('');
        setMake('Toyota');
        setModel('Corolla Altis');
        setVariant('');
        setFuelType('Petrol');
        setColor('Metallic Silver');
        setCustomerName('');
        setCustomerPhone('');
        setIsCars24(false);
        setCars24RefNo('');
        setWorkOrderNo('');
        setWorkOrderNotes('');
      }
    }
  }, [isOpen, prefilledRegNum]);

  // AI Diagnostics trigger
  const handleRunAiDiagnosis = async () => {
    if (!symptomsInput.trim()) return;
    setIsAiDiagnosing(true);
    setAiError(null);

    try {
      const res = await fetch(getApiUrl('/api/ai-diagnosis'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vehicleInfo: { make, model, year, mileage },
          reportedSymptoms: symptomsInput
        })
      });

      const data = await res.json();
      if (data.success && data.diagnosis?.suggestedTasks) {
        const generatedTasks = data.diagnosis.suggestedTasks.map((st: any) => {
          return {
            title: st.title,
            category: (st.category as TaskCategory) || 'MECHANICAL',
            team: (st.team as SpecializedTeam) || 'Mechanical',
            assignedToId: undefined,
            assignedToName: undefined,
            assignedType: 'EMPLOYEE' as const,
            estimatedCost: st.estimatedCost || 25,
            customerPrice: st.customerPrice || 50,
            requiresCustomerApproval: Boolean(st.requiresCustomerApproval),
          };
        });

        setTasks(prev => [...prev, ...generatedTasks]);
        setSymptomsInput('');
      } else {
        setAiError(data.error || 'Could not parse AI diagnosis. Added default task.');
      }
    } catch (err: any) {
      setAiError('API Request failed. Make sure server is running.');
    } finally {
      setIsAiDiagnosing(false);
    }
  };

  const handleAddTask = () => {
    setIsCustomJobModalOpen(true);
  };

  const handleRemoveTask = (idx: number) => {
    setTasks(prev => prev.filter((_, i) => i !== idx));
  };

  const activeDuplicateCard = getActiveJobCardForRegNo(safeRegStr);
  const isDuplicateCardIncomplete = Boolean(
    activeDuplicateCard && (!activeDuplicateCard.tasks || activeDuplicateCard.tasks.length === 0)
  );
  const isStrictDuplicateBlocked = Boolean(activeDuplicateCard && !isDuplicateCardIncomplete);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!safeRegStr.trim() || !customerName.trim() || !customerPhone.trim()) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Missing Required Details',
        message: 'Please enter vehicle registration number, customer name, and phone number.',
      });
      return;
    }

    const formattedRegNo = safeRegStr.toUpperCase().trim();
    const existingActive = getActiveJobCardForRegNo(formattedRegNo);
    if (existingActive && existingActive.tasks && existingActive.tasks.length > 0) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Duplicate Active Job Card Blocked',
        message: `${formattedRegNo} already has active Job Card ${existingActive.id}. Complete or deliver it before opening a new one.`,
        vehicleReg: formattedRegNo,
        jobCardId: existingActive.id,
      });
      return;
    }

    const selectedCity = cities.find(c => c.id === selectedCityId);
    const selectedWorkshop = workshops.find(w => w.id === selectedWorkshopId);

    // Sync Gate Check-In Record
    const existingCheckIns = getVehicleCheckIns();
    let matchingCheckIn = existingCheckIns.find(c => normalizeRegNo(c.registrationNumber) === normalizeRegNo(formattedRegNo) && c.status !== 'CHECKED_OUT');

    if (!matchingCheckIn) {
      // Create Gate Check-In record automatically upon Job Card creation if not already created
      matchingCheckIn = createVehicleCheckIn({
        registrationNumber: formattedRegNo,
        make,
        model,
        variant: variant.trim() || undefined,
        fuelType,
        color,
        fuelLevel: Number(fuelLevel),
        mileage: Number(mileage),
        isCars24,
        cars24RefNo: isCars24 ? (cars24RefNo || `C24-${Date.now().toString().slice(-6)}`) : undefined,
        customerName,
        customerPhone,
        checkInDriverName: isCars24 ? 'Cars24 Delivery Driver' : customerName,
        checkInDriverPhone: customerPhone,
        checkInPhotoWithDriverUrl: undefined,
        checkInNotes: 'Checked in at workshop counter during Job Card creation.',
        status: 'JOB_CARD_CREATED',
      });
    }

    const nowStr = new Date().toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' });
    const workshopManager =
      employees.find((e) => e.role === 'FLOOR_MANAGER' && e.workshopId === selectedWorkshopId) ||
      employees.find((e) => e.role === 'FLOOR_MANAGER') ||
      employees.find((e) => e.workshopId === selectedWorkshopId) ||
      employees[0];
    const resolvedInitialStatus = tasks.length === 0 ? 'INSPECTION' : initialStage;

    const newJobCard = createJobCard({
      cityId: selectedCityId,
      cityName: selectedCity?.name,
      workshopId: selectedWorkshopId,
      workshopName: selectedWorkshop?.name,
      isCars24,
      cars24RefNo: isCars24 ? (cars24RefNo || `C24-${Date.now().toString().slice(-6)}`) : undefined,
      workOrderNo: workOrderNo.trim() || undefined,
      workOrderNotes: workOrderNotes.trim() || undefined,
      estimatedCompletionDate: new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0],
      vehicle: {
        registrationNumber: formattedRegNo,
        make,
        model,
        variant: variant.trim() || undefined,
        fuelType,
        year: Number(year),
        color,
        vin,
        fuelLevel: Number(fuelLevel),
        mileage: Number(mileage),
      },
      customer: {
        id: crmMatch?.customerId || `cust-${Date.now().toString().slice(-4)}`,
        name: customerName,
        phone: customerPhone,
        email: customerEmail,
        address: customerAddress || 'Workshop Counter Check-in',
      },
      status: resolvedInitialStatus,
      serviceType,
      packageName: serviceType === 'STANDARD_PACKAGE' ? selectedPackage?.name : 'Custom Workshop Repair',
      floorManagerId: workshopManager?.id,
      floorManagerName: workshopManager?.name,
      pickupRequested,
      deliveryRequested,
      discount: 0,
      taxRate: 18,
      advancePaid: 0,

      // Gate Check-In Details
      isCheckedIn: true,
      checkInRecordId: matchingCheckIn.id,
      checkedInAt: matchingCheckIn.checkedInAt || nowStr,
      checkInDriverName: matchingCheckIn.checkInDriverName,
      checkInDriverPhone: matchingCheckIn.checkInDriverPhone,
      checkInPhotoWithDriverUrl: (matchingCheckIn.checkInPhotoWithDriverUrl && matchingCheckIn.checkInPhotoWithDriverUrl.length > 50000)
        ? undefined
        : matchingCheckIn.checkInPhotoWithDriverUrl,

      qcChecklist: [
        { id: 'qc-1', label: 'Engine oil cap & dipstick tightened', category: 'ENGINE', isPassed: false },
        { id: 'qc-2', label: 'Brake fluid reservoir level checked', category: 'ENGINE', isPassed: false },
        { id: 'qc-3', label: 'Wheel lug nuts torque check', category: 'BODY', isPassed: false },
        { id: 'qc-4', label: 'Tire pressure balanced (32 PSI)', category: 'BODY', isPassed: false },
        { id: 'qc-5', label: 'Interior seat & dashboard protection removed', category: 'INTERIOR', isPassed: false },
        { id: 'qc-6', label: 'Road test - no vibration/noise', category: 'TEST_DRIVE', isPassed: false },
      ],
      qcPassed: false,
      tasks: (() => {
        const finalJobCardTasks: any[] = [];
        // Find any batch painter or denter selected across PAINT tasks so no paint panel is accidentally left unassigned
        const fallbackPaintTaskWithPainter = tasks.find(t => t.category === 'PAINT' && t.assignedToId);
        const fallbackPaintTaskWithDenter = tasks.find(t => t.category === 'PAINT' && t.pairedDenterId);

        tasks.forEach((t, idx) => {
          const effectiveAssignedId = t.category === 'PAINT'
            ? (t.assignedToId || fallbackPaintTaskWithPainter?.assignedToId)
            : t.assignedToId;
          const effectiveAssignedName = t.category === 'PAINT'
            ? (t.assignedToName || fallbackPaintTaskWithPainter?.assignedToName)
            : t.assignedToName;
          const effectivePairedDenterId = t.category === 'PAINT'
            ? (t.pairedDenterId || fallbackPaintTaskWithDenter?.pairedDenterId)
            : t.pairedDenterId;
          const effectivePairedDenterName = t.category === 'PAINT'
            ? (t.pairedDenterName || fallbackPaintTaskWithDenter?.pairedDenterName)
            : t.pairedDenterName;

          finalJobCardTasks.push({
            id: (t as any).id || `task-gen-${Date.now()}-${idx}`,
            jobCardId: 'PENDING',
            title: t.title,
            category: t.category,
            assignedToId: effectiveAssignedId,
            assignedToName: effectiveAssignedName,
            assignedType: t.assignedType || 'EMPLOYEE',
            estimatedCost: Number(t.estimatedCost) || 0,
            customerPrice: Number(t.customerPrice ?? 0),
            retailPrice: Number((t as any).retailPrice ?? t.customerPrice ?? 0),
            cars24Price: Number((t as any).cars24Price ?? t.customerPrice ?? 0),
            partPrice: Number((t as any).partPrice ?? 0),
            labourPrice: Number((t as any).labourPrice ?? ((t.customerPrice ?? 0) - ((t as any).partPrice ?? 0))),
            isTaxInclusive: true,
            status: 'PENDING',
            requiresCustomerApproval: t.requiresCustomerApproval,
            isCustomerApproved: t.requiresCustomerApproval ? null : true,
            isContractBasis: t.isContractBasis ?? (t.category === 'PAINT' || t.category === 'DENTING'),
            contractorPayout: (t as any).contractorPayout ?? t.estimatedCost ?? 0,
            painterPayout: t.painterPayout,
            denterPayout: t.denterPayout,
            pairedDenterId: effectivePairedDenterId,
            pairedDenterName: effectivePairedDenterName,
            standardJobId: t.standardJobId,
            panelKey: (t as any).panelKey,
            panelNameEn: (t as any).panelNameEn,
            paintScope: (t as any).paintScope,
          });

          // Auto-generate explicit Pre-Denting task for Denter if paint panel has denter assigned
          if (t.category === 'PAINT' && (effectivePairedDenterId || (t.denterPayout && t.denterPayout > 0))) {
            const hasExistingDentTask = tasks.some(other => 
              other.category === 'DENTING' && 
              ((other as any).panelKey === (t as any).panelKey || (t.panelNameEn && other.title.toLowerCase().includes(t.panelNameEn.toLowerCase())))
            );

            if (!hasExistingDentTask) {
              const pName = t.panelNameEn || t.title.replace(/\(.*\)/, '').trim();
              finalJobCardTasks.push({
                id: `task-predent-${Date.now()}-${idx}`,
                jobCardId: 'PENDING',
                title: `${pName} - Pre-Denting & Panel Prep (डेंटिंग व पैनल तैयारी)`,
                category: 'DENTING',
                assignedToId: effectivePairedDenterId,
                assignedToName: effectivePairedDenterName,
                assignedType: 'EMPLOYEE',
                estimatedCost: t.denterPayout ?? 150,
                customerPrice: 0,
                status: 'PENDING',
                requiresCustomerApproval: false,
                isCustomerApproved: true,
                isContractBasis: true,
                contractorPayout: t.denterPayout ?? 150,
                denterPayout: t.denterPayout ?? 150,
                pairedDenterId: effectivePairedDenterId,
                pairedDenterName: effectivePairedDenterName,
                panelKey: (t as any).panelKey,
                panelNameEn: (t as any).panelNameEn,
                standardJobId: t.standardJobId
              });
            }
          }
        });
        return finalJobCardTasks;
      })()
    });

    // Update Gate Check-In status & link Job Card ID
    updateVehicleCheckIn(matchingCheckIn.id, (prev) => ({
      ...prev,
      status: 'JOB_CARD_CREATED',
      jobCardId: newJobCard.id,
    }));

    // Non-blocking CRM sync into Supabase customers & vehicles tables
    void syncCustomerAndVehicleToCrm({
      regNo: formattedRegNo,
      make,
      model,
      variant,
      fuelType,
      year: Number(year) || undefined,
      color,
      vin,
      odometer: Number(mileage) || undefined,
      customerName,
      customerPhone,
      customerEmail,
      customerAddress,
      isCars24,
      workshopId: selectedWorkshopId || undefined,
    });

    onCardCreated(newJobCard);
    onClose();
  };

  const authUser = getAuthUser();
  const isSuperAdmin = authUser?.role === 'SUPER_ADMIN';

  const selectedCityObj = cities.find(c => c.id === selectedCityId);
  const selectedWorkshopObj = workshops.find(w => w.id === selectedWorkshopId);

  const parsedPrefillObj = parsePrefill(prefilledRegNum);
  const activeCheckIn = typedCheckInMatch || (parsedPrefillObj.checkInRecordId ? availableCheckIns.find(c => c.id === parsedPrefillObj.checkInRecordId) : null);

  const displayCityName = selectedCityObj?.name || activeCheckIn?.cityName || parsedPrefillObj.cityName || 'Mumbai';
  const displayWorkshopName = selectedWorkshopObj?.name || activeCheckIn?.workshopName || parsedPrefillObj.workshopName || 'Branch Hub';

  const isLocationFromCheckIn = Boolean(activeCheckIn || parsedPrefillObj.workshopId || parsedPrefillObj.cityName);
  const isLocationFromAssignedStaff = Boolean(!isSuperAdmin && authUser?.workshopId);
  const isLocationLocked = (isLocationFromCheckIn || isLocationFromAssignedStaff) && !showLocationOverride;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-4xl shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col">
        
        {/* Header */}
        <div className="p-5 bg-slate-900 border-b border-slate-800 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30">
              <Plus className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div>
              <h2 className="font-bold text-lg">Create New Workshop Job Card</h2>
              <p className="text-xs text-slate-400">Step {step} of 2 • {step === 1 ? '1. Basic Vehicle & Customer Details' : '2. Tick Standard Services (Allot Later)'}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
          
          {step === 1 && (
            <div className="p-4 sm:p-6 space-y-4 sm:space-y-6 flex-1 overflow-y-auto min-h-0">

              {/* Quick prefill selector from Gate Pass */}
              {availableCheckIns.length > 0 && (
                <div className="bg-blue-500/10 dark:bg-blue-950/20 p-4 rounded-2xl border border-blue-500/20 dark:border-blue-900/30 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-black text-blue-700 dark:text-blue-400 uppercase tracking-wide flex items-center gap-1.5">
                      <LogIn className="w-4 h-4" />
                      Quick Prefill from Gate Check-In ({availableCheckIns.length} Vehicles Waiting)
                    </h3>
                    <span className="text-[10px] text-blue-600 dark:text-blue-400 font-semibold">Select a vehicle</span>
                  </div>
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
                    {availableCheckIns.map((checkIn) => (
                      <button
                        key={checkIn.id}
                        type="button"
                        onClick={() => {
                          setRegNo(checkIn.registrationNumber || '');
                          setMake(checkIn.make || 'Toyota');
                          setModel(checkIn.model || 'Corolla Altis');
                          setVariant(checkIn.variant || '');
                          setFuelType((checkIn.fuelType as FuelType) || 'Petrol');
                          setColor(checkIn.color || 'Metallic Silver');
                          setFuelLevel(checkIn.fuelLevel ?? 50);
                          setMileage(checkIn.mileage ?? 35000);
                          setIsCars24(!!checkIn.isCars24);
                          setCars24RefNo(checkIn.cars24RefNo || '');
                          setCustomerName(checkIn.customerName || '');
                          setCustomerPhone(checkIn.customerPhone || '');
                          setWorkOrderNo(checkIn.workOrderNo || '');
                          setWorkOrderNotes(checkIn.workOrderNotes || '');
                          if (checkIn.cityId) setSelectedCityId(checkIn.cityId);
                          if (checkIn.workshopId) setSelectedWorkshopId(checkIn.workshopId);
                          if (checkIn.workOrderNotes) {
                            setSymptomsInput(checkIn.workOrderNotes);
                          }
                        }}
                        className={`px-3 py-2 text-left rounded-xl bg-white dark:bg-slate-900 border transition-all shrink-0 w-60 hover:border-blue-500 hover:shadow-xs group ${
                          regNo.toUpperCase().trim() === checkIn.registrationNumber.toUpperCase().trim()
                            ? 'border-blue-600 ring-2 ring-blue-500/20 dark:border-blue-500'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between font-mono font-black text-xs text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400">
                          <span>{checkIn.registrationNumber}</span>
                          <span className="text-[10px] text-slate-400 font-semibold">{checkIn.id.split('-').pop()}</span>
                        </div>
                        <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400 mt-0.5 truncate">
                          {checkIn.make} {checkIn.model} {checkIn.variant ? `(${checkIn.variant})` : ''}
                        </p>
                        <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-500 mt-1.5 border-t border-dashed border-slate-100 dark:border-slate-800/80 pt-1">
                          <span className="truncate max-w-[120px] font-bold">{checkIn.customerName}</span>
                          <span className="font-mono text-[9px] bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded text-slate-600 dark:text-slate-300 font-bold">
                            {checkIn.isCars24 ? 'CARS24' : 'RETAIL'}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}


              
              {/* Vehicle Section */}
              <div className="space-y-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Car className="w-4 h-4 text-amber-500" />
                  Vehicle Make, Model, Variant & Powertrain Details
                </h3>

                {/* Make, Model, Variant & Fuel Type Selector */}
                <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
                  <CarModelSelector
                    make={make}
                    model={model}
                    variant={variant}
                    fuelType={fuelType}
                    onMakeChange={setMake}
                    onModelChange={setModel}
                    onVariantChange={setVariant}
                    onFuelTypeChange={setFuelType}
                    required
                  />
                </div>

                {/* License Plate, Year, Color, VIN, Fuel Level & Mileage */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div className="md:col-span-1">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Registration Number <span className="text-rose-500">*</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsScannerOpen(true)}
                        className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Scan</span>
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        required
                        value={regNo}
                        onChange={(e) => setRegNo(e.target.value)}
                        placeholder="e.g. MH02CB8811"
                        className="w-full px-3 py-2 text-xs font-mono font-bold uppercase rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 pr-9"
                      />
                      <button
                        type="button"
                        onClick={() => setIsScannerOpen(true)}
                        title="Scan license plate with live camera"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-amber-500 transition-colors"
                      >
                        <Camera className="w-4 h-4" />
                      </button>
                    </div>
                    {activeDuplicateCard && isDuplicateCardIncomplete && (
                      <div className="mt-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                        <div className="space-y-1.5">
                          <p className="font-bold">Incomplete Job Card Found ({activeDuplicateCard.id})</p>
                          <p className="text-[11px]">
                            Vehicle <strong className="font-mono">{regNo.toUpperCase()}</strong> has an incomplete Job Card (<strong className="font-mono">{activeDuplicateCard.id}</strong>) with 0 allotted tasks. Continuing will complete and allot tasks directly to <strong className="font-mono">{activeDuplicateCard.id}</strong>.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              onCardCreated(activeDuplicateCard);
                              onClose();
                            }}
                            className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[10px] transition-colors cursor-pointer"
                          >
                            Open {activeDuplicateCard.id} Directly
                          </button>
                        </div>
                      </div>
                    )}
                    {activeDuplicateCard && isStrictDuplicateBlocked && (
                      <div className="mt-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                        <div className="space-y-1.5">
                          <p className="font-bold">Active Job Card Exists ({activeDuplicateCard.id})</p>
                          <p className="text-[11px]">
                            Vehicle <strong className="font-mono">{regNo.toUpperCase()}</strong> already has an active Job Card with status <span className="font-bold underline">{activeDuplicateCard.status}</span> ({activeDuplicateCard.tasks?.length || 0} tasks). Same vehicle number can have multiple job cards over time, but only 1 active job card is allowed before check-out.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              onCardCreated(activeDuplicateCard);
                              onClose();
                            }}
                            className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-black text-[10px] transition-colors cursor-pointer"
                          >
                            Open Active Job Card ({activeDuplicateCard.id})
                          </button>
                        </div>
                      </div>
                    )}

                    {typedCheckInMatch && customerName !== typedCheckInMatch.customerName && (
                      <div className="mt-2 p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-700 dark:text-blue-300 text-xs flex items-start gap-2">
                        <LogIn className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold">Gate Check-In Found!</p>
                          <p className="text-[11px] mt-0.5">
                            This vehicle is currently checked in at the gate. Would you like to prefill all vehicle & customer details?
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setMake(typedCheckInMatch.make || 'Toyota');
                              setModel(typedCheckInMatch.model || 'Corolla Altis');
                              setVariant(typedCheckInMatch.variant || '');
                              setFuelType((typedCheckInMatch.fuelType as FuelType) || 'Petrol');
                              setColor(typedCheckInMatch.color || 'Metallic Silver');
                              setFuelLevel(typedCheckInMatch.fuelLevel ?? 50);
                              setMileage(typedCheckInMatch.mileage ?? 35000);
                              setIsCars24(!!typedCheckInMatch.isCars24);
                              setCars24RefNo(typedCheckInMatch.cars24RefNo || '');
                              setCustomerName(typedCheckInMatch.customerName || '');
                              setCustomerPhone(typedCheckInMatch.customerPhone || '');
                              setWorkOrderNo(typedCheckInMatch.workOrderNo || '');
                              setWorkOrderNotes(typedCheckInMatch.workOrderNotes || '');
                              if (typedCheckInMatch.workOrderNotes) {
                                setSymptomsInput(typedCheckInMatch.workOrderNotes);
                              }
                            }}
                            className="mt-1.5 px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-[10px] transition-colors"
                          >
                            Yes, Prefill Details
                          </button>
                        </div>
                      </div>
                    )}
                    {!activeDuplicateCard && !typedCheckInMatch && crmMatch && !crmDismissed && (
                      <div className="mt-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs flex items-start gap-2">
                        <User className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <p className="font-bold">
                            Repeat Customer Found ({crmMatch.previousVisits} previous visit{crmMatch.previousVisits === 1 ? '' : 's'})
                          </p>
                          <p className="text-[11px] mt-0.5 truncate">
                            {crmMatch.customerName || 'Customer'} • {crmMatch.make} {crmMatch.model}
                            {crmMatch.lastOdometer ? ` • Last Odo: ${crmMatch.lastOdometer.toLocaleString('en-IN')} km` : ''}
                          </p>
                          <div className="mt-1.5 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (crmMatch.regNo && !regNo.trim()) setRegNo(crmMatch.regNo);
                                if (crmMatch.make) setMake(crmMatch.make);
                                if (crmMatch.model) setModel(crmMatch.model);
                                if (crmMatch.variant) setVariant(crmMatch.variant);
                                if (crmMatch.fuelType) setFuelType(crmMatch.fuelType);
                                if (crmMatch.color) setColor(crmMatch.color);
                                if (crmMatch.year) setYear(crmMatch.year);
                                if (crmMatch.vin) setVin(crmMatch.vin);
                                if (crmMatch.lastOdometer) setMileage(crmMatch.lastOdometer);
                                if (crmMatch.customerName) setCustomerName(crmMatch.customerName);
                                if (crmMatch.customerPhone) setCustomerPhone(crmMatch.customerPhone);
                                if (crmMatch.customerEmail) setCustomerEmail(crmMatch.customerEmail);
                                if (crmMatch.customerAddress) setCustomerAddress(crmMatch.customerAddress);
                                if (typeof crmMatch.isCars24 === 'boolean') setIsCars24(crmMatch.isCars24);
                                setCrmDismissed(true);
                                dispatchToastNotification({
                                  type: 'SUCCESS',
                                  title: 'Repeat Customer Auto-Filled',
                                  message: `Loaded saved details for ${crmMatch.customerName || crmMatch.regNo}.`,
                                });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[10px] transition-colors cursor-pointer"
                            >
                              Auto-Fill Details
                            </button>
                            <button
                              type="button"
                              onClick={() => setCrmDismissed(true)}
                              className="px-2 py-1 rounded-lg text-[10px] font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Mfg Year</label>
                    <input
                      type="number"
                      value={year}
                      onChange={(e) => setYear(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Vehicle Color</label>
                    <input
                      type="text"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">VIN / Chassis No</label>
                    <input
                      type="text"
                      value={vin}
                      onChange={(e) => setVin(e.target.value)}
                      placeholder="Optional VIN"
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                  <div>
                    <div className="flex items-center justify-between text-xs font-semibold mb-1">
                      <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                        <Fuel className="w-3.5 h-3.5 text-amber-500" />
                        Fuel Gauge Level ({fuelLevel}%)
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={fuelLevel}
                      onChange={(e) => setFuelLevel(Number(e.target.value))}
                      className="w-full accent-amber-500"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs font-semibold mb-1">
                      <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                        <Gauge className="w-3.5 h-3.5 text-amber-500" />
                        Odometer Mileage (km)
                      </span>
                    </div>
                    <input
                      type="number"
                      value={mileage}
                      onChange={(e) => setMileage(Number(e.target.value))}
                      className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Customer Section */}
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 mb-3">
                  <User className="w-4 h-4 text-amber-500" />
                  Vehicle Owner Contact
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Customer Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g. John Doe"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Phone Number <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="e.g. +1 (555) 000-1234"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Email Address</label>
                    <input
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="john@example.com"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="mt-3">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Delivery Address</label>
                  <input
                    type="text"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="742 Evergreen Terrace, Sector 4..."
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="flex items-center gap-6 mt-4">
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pickupRequested}
                      onChange={(e) => setPickupRequested(e.target.checked)}
                      className="rounded accent-amber-500"
                    />
                    Customer requested vehicle pickup from home
                  </label>

                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deliveryRequested}
                      onChange={(e) => setDeliveryRequested(e.target.checked)}
                      className="rounded accent-amber-500"
                    />
                    Customer requested home delivery when repair done
                  </label>
                </div>
              </div>

            </div>
          )}

          {step === 2 && (
            <div className="p-4 sm:p-6 space-y-4 sm:space-y-6 flex-1 overflow-y-auto min-h-0">
              
              {/* Vehicle Context Banner */}
              <div className="p-3 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="px-2 py-0.5 rounded font-mono font-black text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700">
                    {regNo || 'REG-PENDING'}
                  </span>
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    {make} {model} {variant ? `• ${variant}` : ''}
                  </span>
                  <FuelTypeBadge fuelType={fuelType} size="sm" />
                  <span className="text-slate-500 dark:text-slate-400">
                    ({year} • {color})
                  </span>
                </div>
                <div className="text-slate-600 dark:text-slate-300 font-medium">
                  Customer: <span className="font-bold text-slate-900 dark:text-slate-100">{customerName || 'Counter Customer'}</span> ({customerPhone || 'N/A'})
                </div>
              </div>

              {/* Job Allotment Mode Selector */}
              <div className="p-4 rounded-2xl bg-slate-900 text-white border border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
                  <div>
                    <h3 className="text-sm font-extrabold text-amber-400 flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      Standard Job Allotment Pipeline
                    </h3>
                    <p className="text-xs text-slate-300 mt-0.5">
                      {isCars24 
                        ? '⚡ Cars24 Fleet Mode: Selecting paint panels creates painting jobs which include prepaint denting.'
                        : 'Select standard jobs from 8 categorized sections or run AI diagnostics below.'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-400">Total Allotted:</span>
                    <span className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-black text-xs font-mono">
                      {tasks.length} {tasks.length === 1 ? 'Job' : 'Jobs'}
                    </span>
                  </div>
                </div>

                {/* Categorized Job Allotment Pipeline Component */}
                <div className="pt-2">
                  <JobAllotmentPipeline
                    isCars24={isCars24}
                    cars24RefNo={cars24RefNo}
                    employees={employees}
                    vendors={vendors}
                    selectedTasks={tasks as AllocatedTaskItem[]}
                    onTasksChange={(updated) => setTasks(updated as any)}
                  />
                </div>
              </div>

              {/* Service Type & AI Diagnosis Assistant Accordion/Section */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-amber-500" />
                  Additional Preset Packages & AI Diagnosis
                </h3>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => setServiceType('STANDARD_PACKAGE')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      serviceType === 'STANDARD_PACKAGE'
                        ? 'border-amber-500 bg-amber-500/10 text-slate-900 dark:text-slate-100 font-semibold'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <p className="text-xs font-bold">Standard Service Package</p>
                    <p className="text-[11px] opacity-80">30-Point Checkup, Brake Overhaul, etc.</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setServiceType('CUSTOM_REPAIR')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      serviceType === 'CUSTOM_REPAIR'
                        ? 'border-amber-500 bg-amber-500/10 text-slate-900 dark:text-slate-100 font-semibold'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <p className="text-xs font-bold">Custom Repair / Diagnostic</p>
                    <p className="text-[11px] opacity-80">Ad-hoc mechanical issues & troubleshooting</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setServiceType('ACCIDENT_BODYWORK')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      serviceType === 'ACCIDENT_BODYWORK'
                        ? 'border-amber-500 bg-amber-500/10 text-slate-900 dark:text-slate-100 font-semibold'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <p className="text-xs font-bold">Accident & Body Paint</p>
                    <p className="text-[11px] opacity-80">Dent pulling, spray booth paint & polishing</p>
                  </button>
                </div>

                {serviceType === 'STANDARD_PACKAGE' && (
                  <div className="space-y-2 mb-4">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Choose Preset Package:</p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {STANDARD_PACKAGES.map((pkg) => (
                        <div
                          key={pkg.id}
                          onClick={() => handlePackageSelect(pkg)}
                          className={`p-3 rounded-xl border cursor-pointer transition-all ${
                            selectedPackage?.id === pkg.id
                              ? 'border-amber-500 bg-slate-900 text-white shadow-md'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-bold text-xs">{pkg.name}</span>
                            <span className="text-amber-400 font-extrabold text-xs">₹{pkg.basePrice.toLocaleString('en-IN')}</span>
                          </div>
                          <p className="text-[11px] text-slate-400">{pkg.tagline}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* AI Diagnostic Assistant Box */}
                <div className="p-4 rounded-2xl bg-slate-900 text-white border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-400">
                      <Sparkles className="w-4 h-4" />
                      Gemini AI Diagnostic Assistant
                    </div>
                    <span className="text-[10px] text-slate-400">Auto-suggest repair tasks based on vehicle symptoms</span>
                  </div>

                  <div className="flex gap-2 items-center">
                    <input
                      type="text"
                      value={symptomsInput}
                      onChange={(e) => setSymptomsInput(e.target.value)}
                      placeholder="Enter symptoms e.g. 'Engine knocking sound when accelerating, brake squeal'"
                      className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-slate-800 border border-slate-700 text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                    <VoiceDictationButton
                      currentValue={symptomsInput}
                      onTranscript={setSymptomsInput}
                      size="sm"
                      buttonText=""
                    />
                    <button
                      type="button"
                      onClick={handleRunAiDiagnosis}
                      disabled={isAiDiagnosing || !symptomsInput.trim()}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-colors disabled:opacity-50 shrink-0"
                    >
                      {isAiDiagnosing ? 'Analyzing...' : 'Generate Tasks'}
                    </button>
                  </div>
                  {aiError && <p className="text-[11px] text-rose-400">{aiError}</p>}
                </div>
              </div>

              {/* Itemized Allotted Tasks Table */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4">
                {/* Vehicle Paint Batch Allotment Control */}
                {tasks.some(t => t.category === 'PAINT') && (
                  <PaintBatchAllotmentControl
                    paintTasks={tasks.filter(t => t.category === 'PAINT').map((t, idx) => ({ ...t, id: t.id || `paint-task-${idx}` })) as any}
                    employees={employees}
                    vehicleReg={regNo}
                    isCars24={isCars24}
                    onApplyBatchAllotment={(pId, pName, dId, dName) => {
                      setTasks(prev => prev.map(t => {
                        if (t.category === 'PAINT') {
                          return {
                            ...t,
                            assignedToId: pId !== undefined ? pId : t.assignedToId,
                            assignedToName: pName !== undefined ? pName : t.assignedToName,
                            assignedType: 'EMPLOYEE',
                            pairedDenterId: dId !== undefined ? dId : t.pairedDenterId,
                            pairedDenterName: dName !== undefined ? dName : t.pairedDenterName,
                          };
                        }
                        return t;
                      }));
                    }}
                  />
                )}

                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Alloted Job Card Tasks List ({tasks.length})
                  </h3>
                  <button
                    type="button"
                    onClick={handleAddTask}
                    className="text-xs text-amber-600 dark:text-amber-400 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Advanced Custom Job
                  </button>
                </div>

                <div className="mb-3">
                  <QuickCustomTaskBar
                    employees={employees}
                    isCars24={isCars24}
                    compact
                    onAddTask={(qt) => {
                      setTasks(prev => [
                        ...prev,
                        {
                          title: qt.title,
                          category: qt.category,
                          team: qt.team,
                          assignedToId: qt.assignedToId,
                          assignedToName: qt.assignedToName,
                          assignedType: 'EMPLOYEE',
                          estimatedCost: Math.round(qt.customerPrice * 0.5),
                          customerPrice: qt.customerPrice,
                          retailPrice: qt.customerPrice,
                          cars24Price: isCars24 ? qt.customerPrice : undefined,
                          partPrice: qt.partPrice,
                          labourPrice: qt.labourPrice,
                          isTaxInclusive: true,
                          requiresCustomerApproval: false,
                          isContractBasis: qt.isContractBasis,
                          contractorPayout: 0
                        }
                      ]);
                    }}
                  />
                </div>

                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {tasks.length === 0 ? (
                    <div className="py-8 text-center text-slate-400 text-xs font-medium border border-dashed border-slate-300 dark:border-slate-800 rounded-2xl bg-slate-50/50 dark:bg-slate-900/50 p-4">
                      <p className="font-bold text-slate-700 dark:text-slate-300 mb-1">No jobs added to this job card yet</p>
                      <p className="text-[11px] text-slate-500">Select standard jobs section-by-section using the section tabs above (Painting & Denting, Mechanical, Washing, Accessories, etc.) by clicking "+ Add", or add a custom task above.</p>
                    </div>
                  ) : (
                    tasks.map((task, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex-1 w-full space-y-1">
                          <input
                            type="text"
                            value={task.title}
                            onChange={(e) => {
                              const val = e.target.value;
                              setTasks(prev => prev.map((t, i) => i === idx ? { ...t, title: val } : t));
                            }}
                            className="w-full font-semibold text-slate-900 dark:text-slate-100 bg-transparent border-b border-slate-200 dark:border-slate-700 focus:outline-none focus:border-amber-500"
                          />

                          <div className="flex items-center gap-3 text-[11px] text-slate-500 flex-wrap">
                            <span>Team: <strong>{task.team || 'General'}</strong></span>
                            <span>Category: <strong>{task.category}</strong></span>
                          </div>

                          {/* Editable Painter/Denter or Labor/Contractor Payouts inline for ALL tasks */}
                          <div className="flex items-center gap-2 pt-1 text-[11px] flex-wrap">
                            <span className="font-bold text-amber-600 dark:text-amber-400">Rate / Payout:</span>
                            {task.category === 'PAINT' ? (
                              <div className="flex items-center gap-2">
                                <label className="flex items-center gap-1 text-[10px] text-purple-600 dark:text-purple-400 font-medium">
                                  Painter: ₹
                                  <input
                                    type="number"
                                    value={task.painterPayout ?? 800}
                                    onChange={(e) => {
                                      const pVal = Number(e.target.value) || 0;
                                      setTasks(prev => prev.map((t, i) => i === idx ? {
                                        ...t,
                                        painterPayout: pVal,
                                        contractorPayout: pVal + (t.denterPayout || 0),
                                        estimatedCost: pVal + (t.denterPayout || 0)
                                      } : t));
                                    }}
                                    className="w-16 px-1.5 py-0.5 rounded bg-slate-50 dark:bg-slate-800 border border-purple-300 dark:border-purple-800 font-mono font-bold"
                                  />
                                </label>
                                <label className="flex items-center gap-1 text-[10px] text-orange-600 dark:text-orange-400 font-medium">
                                  Denter: ₹
                                  <input
                                    type="number"
                                    value={task.denterPayout ?? 150}
                                    onChange={(e) => {
                                      const dVal = Number(e.target.value) || 0;
                                      setTasks(prev => prev.map((t, i) => i === idx ? {
                                        ...t,
                                        denterPayout: dVal,
                                        contractorPayout: (t.painterPayout || 0) + dVal,
                                        estimatedCost: (t.painterPayout || 0) + dVal
                                      } : t));
                                    }}
                                    className="w-16 px-1.5 py-0.5 rounded bg-slate-50 dark:bg-slate-800 border border-orange-300 dark:border-orange-800 font-mono font-bold"
                                  />
                                </label>
                              </div>
                            ) : (
                              <label className="flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                                Cost/Payout: ₹
                                <input
                                  type="number"
                                  value={(task as any).contractorPayout ?? task.estimatedCost ?? 0}
                                  onChange={(e) => {
                                    const cost = Number(e.target.value) || 0;
                                    setTasks(prev => prev.map((t, i) => i === idx ? {
                                      ...t,
                                      estimatedCost: cost,
                                      contractorPayout: cost,
                                      denterPayout: t.category === 'DENTING' ? cost : t.denterPayout
                                    } : t));
                                  }}
                                  className="w-20 px-1.5 py-0.5 rounded bg-slate-50 dark:bg-slate-800 border border-amber-300 dark:border-amber-800 font-mono font-bold"
                                />
                              </label>
                            )}
                          </div>
                        </div>

                        {/* Team Assignment & Customer Price */}
                        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                          {task.category === 'PAINT' ? (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {/* Painter Select */}
                              <div className="flex flex-col">
                                <span className="text-[9px] font-bold text-purple-600 dark:text-purple-400 uppercase">Painter</span>
                                <select
                                  value={task.assignedToId || ''}
                                  onChange={(e) => {
                                    const selectedId = e.target.value;
                                    const emp = employees.find(emp => emp.id === selectedId);
                                    setTasks(prev => prev.map((t) => {
                                      if (t.category === 'PAINT') {
                                        return {
                                          ...t,
                                          assignedToId: selectedId || undefined,
                                          assignedToName: emp?.name || undefined,
                                          assignedType: 'EMPLOYEE'
                                        };
                                      }
                                      return t;
                                    }));
                                  }}
                                  className="px-1.5 py-1 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-purple-300 dark:border-purple-800 text-slate-900 dark:text-slate-100 font-medium"
                                  title="Select Painter for all paint panels on this vehicle"
                                >
                                  <option value="">-- Painter --</option>
                                  {employees.map(e => (
                                    <option key={e.id} value={e.id}>{e.name} ({e.role})</option>
                                  ))}
                                </select>
                              </div>

                              {/* Denter Select */}
                              <div className="flex flex-col">
                                <span className="text-[9px] font-bold text-orange-600 dark:text-orange-400 uppercase">Denter</span>
                                <select
                                  value={task.pairedDenterId || ''}
                                  onChange={(e) => {
                                    const selectedId = e.target.value;
                                    const emp = employees.find(emp => emp.id === selectedId);
                                    setTasks(prev => prev.map((t) => {
                                      if (t.category === 'PAINT') {
                                        return {
                                          ...t,
                                          pairedDenterId: selectedId || undefined,
                                          pairedDenterName: emp?.name || undefined,
                                        };
                                      }
                                      return t;
                                    }));
                                  }}
                                  className="px-1.5 py-1 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-orange-300 dark:border-orange-800 text-slate-900 dark:text-slate-100 font-medium"
                                  title="Select Denter for all paint panels on this vehicle"
                                >
                                  <option value="">-- Denter --</option>
                                  {employees.map(e => (
                                    <option key={e.id} value={e.id}>{e.name} ({e.role})</option>
                                  ))}
                                </select>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-col">
                              <span className="text-[9px] font-bold text-blue-600 dark:text-blue-400 uppercase">Dept / Staff</span>
                              <select
                                value={task.assignedToId || ''}
                                onChange={(e) => {
                                  const emp = employees.find(emp => emp.id === e.target.value);
                                  const ven = vendors.find(v => v.id === e.target.value);
                                  setTasks(prev => prev.map((t, i) => i === idx ? {
                                    ...t,
                                    assignedToId: e.target.value || undefined,
                                    assignedToName: emp?.name || ven?.name || undefined,
                                    assignedType: ven ? 'VENDOR' : 'EMPLOYEE'
                                  } : t));
                                }}
                                className="px-2 py-1 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-medium"
                              >
                                <option value="">-- Allot Staff / Dept --</option>
                                <optgroup label="Workshop Staff">
                                  {employees.map(e => (
                                    <option key={e.id} value={e.id}>{e.name} ({e.role})</option>
                                  ))}
                                </optgroup>
                                <optgroup label="Sublet Vendors">
                                  {vendors.map(v => (
                                    <option key={v.id} value={v.id}>{v.name} ({v.category})</option>
                                  ))}
                                </optgroup>
                              </select>
                            </div>
                          )}

                          <div className="flex flex-col">
                            <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400 uppercase">Customer Price</span>
                            <div className="flex items-center gap-1">
                              <span className="text-emerald-600 font-bold text-[10px]">₹</span>
                              <input
                                type="number"
                                value={task.customerPrice ?? 0}
                                onChange={(e) => {
                                  const price = Number(e.target.value) || 0;
                                  setTasks(prev => prev.map((t, i) => i === idx ? { ...t, customerPrice: price } : t));
                                }}
                                className="w-20 px-1.5 py-1 text-xs rounded-md bg-slate-50 dark:bg-slate-800 border border-emerald-300 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 font-mono font-bold"
                                title="Customer Billing Price"
                              />
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRemoveTask(idx)}
                            className="px-2 py-1 text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 border border-rose-200 dark:border-rose-900/50 rounded-lg flex items-center gap-1 font-bold text-xs transition-colors mt-3"
                            title="Remove job from card"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

            </div>
          )}

          {/* Modal Footer Controls */}
          <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
            {step === 1 ? (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                Cancel
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                Back to Vehicle Details
              </button>
            )}

            {step === 1 ? (
              <button
                type="button"
                onClick={() => {
                  if (!regNo.trim() || !customerName.trim() || !customerPhone.trim()) {
                    dispatchToastNotification({
                      type: 'WARNING',
                      title: 'Missing Required Details',
                      message: 'Please enter Registration Number, Customer Name, and Phone Number.',
                    });
                    return;
                  }
                  if (isStrictDuplicateBlocked && activeDuplicateCard) {
                    dispatchToastNotification({
                      type: 'WARNING',
                      title: 'Duplicate Active Job Card Blocked',
                      message: `${regNo.toUpperCase().trim()} already has active Job Card ${activeDuplicateCard.id} (${activeDuplicateCard.status}).`,
                      vehicleReg: regNo.toUpperCase().trim(),
                      jobCardId: activeDuplicateCard.id,
                    });
                    return;
                  }
                  setStep(2);
                }}
                disabled={isStrictDuplicateBlocked}
                className={`px-5 py-2.5 rounded-xl font-bold text-xs transition-colors shadow-md ${
                  isStrictDuplicateBlocked 
                    ? 'bg-slate-300 dark:bg-slate-800 text-slate-500 cursor-not-allowed opacity-60'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                }`}
              >
                {isDuplicateCardIncomplete && activeDuplicateCard
                  ? `Complete & Allot ${activeDuplicateCard.id} →`
                  : 'Continue to Task Allotments →'}
              </button>
            ) : (
              <div className="flex items-center gap-2 flex-wrap justify-end">
                {tasks.length > 0 && !isDuplicateCardIncomplete && (
                  <div className="inline-flex rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setInitialStage('ESTIMATE_PENDING')}
                      className={`px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                        initialStage === 'ESTIMATE_PENDING'
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Estimate
                    </button>
                    <button
                      type="button"
                      onClick={() => setInitialStage('IN_PROGRESS')}
                      className={`px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                        initialStage === 'IN_PROGRESS'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Start WIP
                    </button>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={isStrictDuplicateBlocked}
                  className={`px-6 py-2.5 rounded-xl font-extrabold text-xs transition-colors shadow-md flex items-center gap-2 ${
                    isStrictDuplicateBlocked
                      ? 'bg-slate-300 dark:bg-slate-800 text-slate-500 cursor-not-allowed opacity-60'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {isDuplicateCardIncomplete && activeDuplicateCard
                    ? `Save & Allot ${activeDuplicateCard.id}`
                    : tasks.length === 0
                    ? 'Create (Check-In)'
                    : initialStage === 'ESTIMATE_PENDING'
                    ? 'Create as Estimate'
                    : 'Create & Start Work'}
                </button>
              </div>
            )}
          </div>

        </form>

      </div>

      <LicensePlateScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanComplete={(scannedPlate) => setRegNo(scannedPlate)}
      />

      <AddCustomJobModal
        isOpen={isCustomJobModalOpen}
        onClose={() => setIsCustomJobModalOpen(false)}
        employees={employees}
        vendors={vendors}
        isCars24={isCars24}
        onAddJob={(newCustomJob) => {
          setTasks(prev => [...prev, newCustomJob]);
        }}
      />
    </div>
  );
}
