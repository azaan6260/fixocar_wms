import { createClient } from '@supabase/supabase-js';
import { getSupabaseClient, getStoredSupabaseConfig, fetchServerSupabaseConfig, isSupabaseQuotaRestricted } from './supabaseClient';
import { fetchCentralApi } from './mobileBridge';
import { 
  getAllEmployees, getEmployees, saveEmployees,
  getVendors, saveVendors,
  getCities, saveCities,
  getWorkshops, saveWorkshops,
  getAllJobCards, getJobCards, saveJobCards,
  getJobCardHistoryRecords, saveJobCardHistoryRecords,
  getVehicleCheckIns, saveVehicleCheckIns,
  getCarModels, saveCarModels,
  getStandardJobs, saveStandardJobs, getDeletedStandardJobIds,
  getInventoryItems, saveInventoryItems,
  getDeliveries, saveDeliveries,
  getPurchaseOrders, savePurchaseOrders,
  getWorkshopExpenses, saveWorkshopExpenses,
  getAttendances, saveAttendances,
  getSalaries, saveSalaries,
  dispatchToastNotification,
  syncIncomingNotifications,
  getAuthUser, saveAuthUser,
  getActiveWorkshopId, setActiveWorkshopId,
  serializeTaskMetaToNotes, extractTaskMetaFromNotes,
  healJobCardRecord, sanitizeGateCheckInId,
  getDeletedTaskIds, recordDeletedTaskIds, isTaskIdDeleted
} from './storage';
import { INITIAL_CITIES, INITIAL_WORKSHOPS } from './mockData';
import { JobCard, JobTask, JobCardStatus, VehicleCheckIn, CarModelRecord, StandardJob, Employee, City, Workshop, Vendor, JobCardHistoryRecord, InventoryItem, DeliveryRecord, PurchaseOrder, WorkshopExpense, AttendanceRecord, SalaryRecord } from '../types';

export interface SyncResult {
  success: boolean;
  isConfigured: boolean;
  missingTables: string[];
  employeesSynced: number;
  citiesSynced: number;
  workshopsSynced: number;
  vendorsSynced: number;
  jobCardsSynced: number;
  errors: string[];
}

export interface SyncHealth {
  lastSyncTime: number;
  isOnline: boolean;
  centralStoreConnected: boolean;
  supabaseConnected: boolean;
  isQuotaRestricted: boolean;
  errorMessage?: string;
}

let currentSyncHealth: SyncHealth = {
  lastSyncTime: Date.now(),
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  centralStoreConnected: true,
  supabaseConnected: true,
  isQuotaRestricted: false
};

export function getSyncHealth(): SyncHealth {
  return {
    ...currentSyncHealth,
    isQuotaRestricted: isSupabaseQuotaRestricted()
  };
}

export function updateSyncHealth(partial: Partial<SyncHealth>) {
  currentSyncHealth = { ...currentSyncHealth, ...partial, lastSyncTime: Date.now() };
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('fixocar_sync_health_changed', { detail: currentSyncHealth }));
  }
}

let lastProcessedServerStoreSignature = '';
let lastPushedLocalStoreSignature = '';

export function mergeJobCardsWithLocal(remoteCards: JobCard[], localCards: JobCard[], extraDeletedTaskIds?: string[]): JobCard[] {
  const deletedTaskIdSet = new Set<string>(
    [...getDeletedTaskIds(), ...(Array.isArray(extraDeletedTaskIds) ? extraDeletedTaskIds : [])]
      .map(id => String(id).toLowerCase().trim())
      .filter(Boolean)
  );
  const isDeletedTask = (t: any) => Boolean(t && t.id && deletedTaskIdSet.has(String(t.id).toLowerCase().trim()));

  const localMap = new Map<string, JobCard>();
  for (const card of localCards) {
    if (card && card.id) {
      localMap.set(String(card.id), card);
    }
  }

  const mergedList: JobCard[] = [];

  for (const remoteCard of remoteCards) {
    if (!remoteCard || !remoteCard.id) continue;
    const cardId = String(remoteCard.id);
    const localCard = localMap.get(cardId);

    if (!localCard) {
      mergedList.push({
        ...remoteCard,
        tasks: Array.isArray(remoteCard.tasks) ? remoteCard.tasks.filter(t => !isDeletedTask(t)) : []
      });
      continue;
    }

    // Merge tasks (excluding any explicitly deleted task tombstones)
    const localTasksMap = new Map<string, JobTask>();
    if (Array.isArray(localCard.tasks)) {
      for (const lt of localCard.tasks) {
        if (lt && lt.id && !isDeletedTask(lt)) {
          localTasksMap.set(String(lt.id), lt);
        }
      }
    }

    const mergedTasks: JobTask[] = [];
    if (Array.isArray(remoteCard.tasks)) {
      for (const rt of remoteCard.tasks) {
        if (!rt || !rt.id || isDeletedTask(rt)) continue;
        const rtId = String(rt.id);
        const lt = localTasksMap.get(rtId);
        if (!lt) {
          mergedTasks.push(rt);
        } else {
          // If local or remote task is COMPLETED, keep COMPLETED!
          const isLocalCompleted = lt.status === 'COMPLETED';
          const isRemoteCompleted = rt.status === 'COMPLETED';
          const isApprovedAddWork =
            lt.approvalStatus === 'APPROVED' ||
            rt.approvalStatus === 'APPROVED' ||
            lt.isCustomerApproved === true ||
            rt.isCustomerApproved === true;
          const isRejectedAddWork =
            !isApprovedAddWork &&
            (lt.approvalStatus === 'REJECTED' || rt.approvalStatus === 'REJECTED' || lt.isCustomerApproved === false || rt.isCustomerApproved === false);

          let finalStatus: JobTask['status'] = (isLocalCompleted || isRemoteCompleted)
            ? 'COMPLETED'
            : (lt.status === 'IN_PROGRESS' || rt.status === 'IN_PROGRESS'
                ? 'IN_PROGRESS'
                : (isApprovedAddWork
                    ? 'PENDING'
                    : (isRejectedAddWork
                        ? 'ON_HOLD'
                        : ((lt.status === 'ON_HOLD' || rt.status === 'ON_HOLD')
                            ? 'ON_HOLD'
                            : (lt.status || rt.status || 'PENDING')))));

          const finalCompletedAt = rt.completedAt || lt.completedAt || (finalStatus === 'COMPLETED' ? new Date().toLocaleTimeString() : undefined);

          // Merge requisitions so manager approvals & mechanic discoveries sync across devices
          const reqPriority: Record<string, number> = {
            'CONSUMED': 70,
            'RECEIVED': 60,
            'ORDERED': 50,
            'APPROVED': 40,
            'REJECTED': 35,
            'AWAITING_CUSTOMER_APPROVAL': 20,
            'PENDING_APPROVAL': 10
          };
          const reqMap = new Map<string, any>();
          for (const r of (rt.requisitions || [])) {
            if (r && r.id) reqMap.set(r.id, r);
          }
          for (const lReq of (lt.requisitions || [])) {
            if (!lReq || !lReq.id) continue;
            const rReq = reqMap.get(lReq.id);
            if (!rReq) {
              reqMap.set(lReq.id, lReq);
            } else {
              const rRank = reqPriority[rReq.status] || 0;
              const lRank = reqPriority[lReq.status] || 0;
              const bestReq = rRank > lRank ? { ...lReq, ...rReq } : { ...rReq, ...lReq };
              bestReq.photoUrl = lReq.photoUrl || rReq.photoUrl;
              bestReq.videoUrl = lReq.videoUrl || rReq.videoUrl;
              bestReq.proposedTasks = (lReq.proposedTasks && lReq.proposedTasks.length > 0)
                ? lReq.proposedTasks
                : rReq.proposedTasks;
              reqMap.set(lReq.id, bestReq);
            }
          }

          mergedTasks.push({
            ...rt,
            ...lt,
            status: finalStatus,
            completedAt: finalCompletedAt,
            approvalStatus: isApprovedAddWork
              ? 'APPROVED'
              : (isRejectedAddWork ? 'REJECTED' : (lt.approvalStatus || rt.approvalStatus)),
            requiresCustomerApproval: isApprovedAddWork || isRejectedAddWork
              ? false
              : (lt.requiresCustomerApproval ?? rt.requiresCustomerApproval),
            isCustomerApproved: isApprovedAddWork
              ? true
              : (isRejectedAddWork ? false : (lt.isCustomerApproved ?? rt.isCustomerApproved)),
            assignedToId: lt.assignedToId || rt.assignedToId,
            assignedToName: lt.assignedToName || rt.assignedToName,
            assignedType: lt.assignedType || rt.assignedType || 'EMPLOYEE',
            estimatedCost: lt.estimatedCost ?? rt.estimatedCost ?? 0,
            customerPrice: lt.customerPrice ?? rt.customerPrice ?? 0,
            contractorPayout: lt.contractorPayout ?? rt.contractorPayout,
            denterPayout: lt.denterPayout ?? rt.denterPayout,
            painterPayout: lt.painterPayout ?? rt.painterPayout,
            isContractBasis: lt.isContractBasis ?? rt.isContractBasis,
            panelKey: lt.panelKey || rt.panelKey,
            panelNameEn: lt.panelNameEn || rt.panelNameEn,
            paintScope: lt.paintScope || rt.paintScope,
            pairedDenterId: lt.pairedDenterId || rt.pairedDenterId,
            pairedDenterName: lt.pairedDenterName || rt.pairedDenterName,
            standardJobId: lt.standardJobId || rt.standardJobId,
            isAdditionalWork: lt.isAdditionalWork ?? rt.isAdditionalWork,
            additionalWorkRequestedBy: lt.additionalWorkRequestedBy || rt.additionalWorkRequestedBy,
            additionalWorkRequestedAt: lt.additionalWorkRequestedAt || rt.additionalWorkRequestedAt,
            additionalWorkPhotoUrl: lt.additionalWorkPhotoUrl || rt.additionalWorkPhotoUrl,
            additionalWorkVideoUrl: lt.additionalWorkVideoUrl || rt.additionalWorkVideoUrl,
            linkedRequisitionId: lt.linkedRequisitionId || rt.linkedRequisitionId,
            requisitions: Array.from(reqMap.values()),
          });
          localTasksMap.delete(rtId);
        }
      }
    }

    // Append any local tasks not in remoteCard
    for (const lt of localTasksMap.values()) {
      mergedTasks.push(lt);
    }

    // Status priority
    const statusPriority: Record<string, number> = {
      'CLOSED': 100,
      'DELIVERED': 90,
      'OUT_FOR_DELIVERY': 80,
      'RFC': 75,
      'READY_FOR_DELIVERY': 70,
      'QC_PENDING': 60,
      'IN_PROGRESS': 50,
      'JOB_ALLOCATED': 40,
      'ESTIMATE_PENDING': 30,
      'INSPECTION': 20,
      'CREATED': 10
    };

    const allTasksDone = mergedTasks.length > 0 && mergedTasks.every(t => t.status === 'COMPLETED' || t.status === 'ON_HOLD');

    let finalCardStatus = remoteCard.status;
    const remoteRank = statusPriority[remoteCard.status] || 0;
    const localRank = statusPriority[localCard.status] || 0;

    if (allTasksDone) {
      if (remoteRank < statusPriority['QC_PENDING'] && localRank < statusPriority['QC_PENDING']) {
        finalCardStatus = 'QC_PENDING';
      } else if (localRank > remoteRank) {
        finalCardStatus = localCard.status;
      }
    } else {
      if (localRank > remoteRank) {
        finalCardStatus = localCard.status;
      }
    }

    const remoteHasRealInPhoto = Boolean(remoteCard.checkInPhotoWithDriverUrl?.startsWith('data:image/'));
    const localHasRealInPhoto = Boolean(localCard.checkInPhotoWithDriverUrl?.startsWith('data:image/'));
    const bestCheckInPhoto = remoteHasRealInPhoto
      ? (localHasRealInPhoto && localCard.checkInPhotoWithDriverUrl!.length > remoteCard.checkInPhotoWithDriverUrl!.length
          ? localCard.checkInPhotoWithDriverUrl
          : remoteCard.checkInPhotoWithDriverUrl)
      : (localHasRealInPhoto ? localCard.checkInPhotoWithDriverUrl : (remoteCard.checkInPhotoWithDriverUrl || localCard.checkInPhotoWithDriverUrl));

    const remoteHasRealOutPhoto = Boolean(remoteCard.checkOutPhotoWithDriverUrl?.startsWith('data:image/'));
    const localHasRealOutPhoto = Boolean(localCard.checkOutPhotoWithDriverUrl?.startsWith('data:image/'));
    const bestCheckOutPhoto = remoteHasRealOutPhoto
      ? remoteCard.checkOutPhotoWithDriverUrl
      : (localHasRealOutPhoto ? localCard.checkOutPhotoWithDriverUrl : (remoteCard.checkOutPhotoWithDriverUrl || localCard.checkOutPhotoWithDriverUrl));

    mergedList.push(healJobCardRecord({
      ...remoteCard,
      ...localCard,
      floorManagerId: localCard.floorManagerId || remoteCard.floorManagerId,
      floorManagerName: localCard.floorManagerName || remoteCard.floorManagerName,
      workshopId: (localCard.workshopId && localCard.workshopId !== 'ws-mumbai-central')
        ? localCard.workshopId
        : (remoteCard.workshopId && remoteCard.workshopId !== 'ws-mumbai-central' ? remoteCard.workshopId : (localCard.workshopId || remoteCard.workshopId)),
      workshopName: (localCard.workshopId && localCard.workshopId !== 'ws-mumbai-central')
        ? localCard.workshopName
        : (remoteCard.workshopId && remoteCard.workshopId !== 'ws-mumbai-central' ? remoteCard.workshopName : (localCard.workshopName || remoteCard.workshopName)),
      cityId: (localCard.workshopId && localCard.workshopId !== 'ws-mumbai-central')
        ? localCard.cityId
        : (remoteCard.workshopId && remoteCard.workshopId !== 'ws-mumbai-central' ? remoteCard.cityId : (localCard.cityId || remoteCard.cityId)),
      cityName: (localCard.workshopId && localCard.workshopId !== 'ws-mumbai-central')
        ? localCard.cityName
        : (remoteCard.workshopId && remoteCard.workshopId !== 'ws-mumbai-central' ? remoteCard.cityName : (localCard.cityName || remoteCard.cityName)),
      checkInRecordId: remoteCard.checkInRecordId || localCard.checkInRecordId,
      checkedInAt: remoteCard.checkedInAt || localCard.checkedInAt,
      checkInDriverName: remoteCard.checkInDriverName || localCard.checkInDriverName,
      checkInDriverPhone: remoteCard.checkInDriverPhone || localCard.checkInDriverPhone,
      checkInPhotoWithDriverUrl: bestCheckInPhoto,
      checkOutPhotoWithDriverUrl: bestCheckOutPhoto,
      status: finalCardStatus,
      tasks: mergedTasks,
      estimatedCompletionDate: remoteCard.estimatedCompletionDate || localCard.estimatedCompletionDate,
      isUrgent: remoteCard.isUrgent !== undefined ? remoteCard.isUrgent : Boolean(localCard.isUrgent),
      huddleNotes: remoteCard.huddleNotes || localCard.huddleNotes,
      qcChecklist: (remoteCard.qcChecklist && remoteCard.qcChecklist.length > 0) ? remoteCard.qcChecklist : localCard.qcChecklist,
      comments: (remoteCard.comments && remoteCard.comments.length > 0) ? remoteCard.comments : localCard.comments,
      bayName: remoteCard.bayName || localCard.bayName,
      nextServiceDueDate: remoteCard.nextServiceDueDate || localCard.nextServiceDueDate,
      insuranceCompany: remoteCard.insuranceCompany || localCard.insuranceCompany,
      policyNumber: remoteCard.policyNumber || localCard.policyNumber,
      claimNumber: remoteCard.claimNumber || localCard.claimNumber,
      surveyorName: remoteCard.surveyorName || localCard.surveyorName,
      surveyorStatus: remoteCard.surveyorStatus || localCard.surveyorStatus,
      deductibleAmount: remoteCard.deductibleAmount ?? localCard.deductibleAmount
    }));
  }

  // Any local cards missing from remote
  for (const localCard of localCards) {
    if (!mergedList.some(m => String(m.id) === String(localCard.id))) {
      mergedList.push(healJobCardRecord(localCard));
    }
  }

  return mergedList;
}

function verifyAndUpdateAuthUserWorkshop(mergedEmployees: Employee[], sourceTag: string) {
  const authUser = getAuthUser();
  if (!authUser) {
    console.log(`[SYNC_WORKSHOP_TRACE] [${sourceTag}] No active authenticated user session in localStorage.`);
    return;
  }

  const matchedEmp = mergedEmployees.find(e => 
    (e.id && e.id === authUser.id) ||
    (e.email && authUser.email && e.email.toLowerCase().trim() === authUser.email.toLowerCase().trim()) ||
    (e.loginId && authUser.loginId && e.loginId.toLowerCase().trim() === authUser.loginId.toLowerCase().trim())
  );

  console.log(`[SYNC_WORKSHOP_TRACE] [${sourceTag}] Authenticated User Workshop Sync Check:`, {
    authUserId: authUser.id,
    authUserName: authUser.name,
    authUserRole: authUser.role,
    matchedEmployeeId: matchedEmp?.id || null,
    matchedEmployeeName: matchedEmp?.name || null,
    syncedWorkshopId: matchedEmp?.workshopId || null,
    syncedWorkshopName: matchedEmp?.workshopName || null,
    syncedCityId: matchedEmp?.cityId || null,
    syncedCityName: matchedEmp?.cityName || null,
    currentActiveWorkshopId: getActiveWorkshopId()
  });

  if (matchedEmp) {
    const wsId = matchedEmp.workshopId || null;
    const wsName = matchedEmp.workshopName || null;
    const cId = matchedEmp.cityId || null;
    const cName = matchedEmp.cityName || null;

    if (wsId && (authUser.workshopId !== wsId || authUser.workshopName !== wsName)) {
      console.log(`[SYNC_WORKSHOP_TRACE] [${sourceTag}] Synchronizing updated workshop_id (${wsId}) to authenticated user context.`);
      const updatedUser = {
        ...authUser,
        workshopId: wsId,
        workshopName: wsName,
        cityId: cId,
        cityName: cName
      };
      saveAuthUser(updatedUser);
      setActiveWorkshopId(wsId);
    } else if (wsId) {
      setActiveWorkshopId(wsId);
    } else {
      console.warn(`[SYNC_WORKSHOP_TRACE] [${sourceTag}] User '${authUser.name}' (${authUser.id}) has NO assigned workshop_id in employee registry (Unassigned).`);
    }
  }
}

export interface ChunkedFetchOptions {
  chunkSize?: number;
  selectQuery?: string;
  orderBy?: { column: string; ascending?: boolean };
}

/**
 * Downloads data from a Supabase table in smaller paginated batches/chunks.
 * Prevents HTTP request timeouts, payload truncation, and high memory usage during mobile synchronization.
 */
export async function fetchTableInChunks<T = any>(
  client: any,
  tableName: string,
  options: ChunkedFetchOptions = {}
): Promise<{ data: T[] | null; error: any }> {
  if (!client) {
    return { data: null, error: new Error('Supabase client is not available') };
  }

  const chunkSize = options.chunkSize || 100;
  const selectQuery = options.selectQuery || '*';
  let allRows: T[] = [];
  let page = 0;
  let hasMore = true;
  let lastError: any = null;

  while (hasMore) {
    const from = page * chunkSize;
    const to = from + chunkSize - 1;

    try {
      let query = client
        .from(tableName)
        .select(selectQuery)
        .range(from, to);

      if (options.orderBy) {
        query = query.order(options.orderBy.column, { ascending: options.orderBy.ascending ?? true });
      }

      const { data, error } = await query;

      if (error) {
        lastError = error;
        console.warn(`[CHUNKED_FETCH] Error fetching page ${page} (${from}-${to}) for table '${tableName}':`, error.message || error);
        break;
      }

      if (data && Array.isArray(data) && data.length > 0) {
        allRows = allRows.concat(data as T[]);
        console.log(`[CHUNKED_FETCH] Downloaded chunk ${page + 1} (${data.length} records, range ${from}-${to}) for table '${tableName}'`);
        if (data.length < chunkSize) {
          hasMore = false;
        } else {
          page++;
        }
      } else {
        hasMore = false;
      }
    } catch (chunkErr: any) {
      lastError = chunkErr;
      console.error(`[CHUNKED_FETCH] Exception on page ${page} for table '${tableName}':`, chunkErr);
      break;
    }
  }

  if (lastError && allRows.length === 0) {
    return { data: null, error: lastError };
  }

  return { data: allRows, error: null };
}

export async function syncFromSupabase(): Promise<SyncResult> {
  const missingTables: string[] = [];
  const errors: string[] = [];

  let employeesSynced = 0;
  let citiesSynced = 0;
  let workshopsSynced = 0;
  let vendorsSynced = 0;
  let jobCardsSynced = 0;

  // 0. Always initialize/sync server Supabase credentials first so mobile & server share context
  await fetchServerSupabaseConfig().catch(() => null);

  // 1. Always pull from central server store first (syncs laptop, web & mobile APK)
  try {
    const res = await fetchCentralApi(`/api/central/store?_t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache'
      }
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data && data.success && data.store) {
        const store = data.store;
        const serverSignature = JSON.stringify(store);
        
        if (serverSignature !== lastProcessedServerStoreSignature) {
          lastProcessedServerStoreSignature = serverSignature;

          if (Array.isArray(store.employees) && store.employees.length > 0) {
          const currentLocal = getEmployees();
          const empMap = new Map<string, Employee>();
          const serverWorkshops = Array.isArray(store.workshops) ? store.workshops : [];
          const serverCities = Array.isArray(store.cities) ? store.cities : [];
          
          for (const rawEmp of store.employees) {
            let wId = rawEmp.workshopId || rawEmp.workshop_id;
            let wName = rawEmp.workshopName || rawEmp.workshop_name;
            let cId = rawEmp.cityId || rawEmp.city_id;
            let cName = rawEmp.cityName || rawEmp.city_name;

            if (wId) {
              const matchedWs = serverWorkshops.find((w: any) => w.id === wId || (w.name && wName && w.name.toLowerCase() === wName.toLowerCase()));
              if (matchedWs) {
                if (!wName || wName.trim() === '') wName = matchedWs.name || matchedWs.workshop_name;
                if (!cId) cId = matchedWs.city_id || matchedWs.cityId;
                if (!cName) cName = matchedWs.city_name || matchedWs.cityName;
              }
            }

            if (cId && (!cName || cName.trim() === '')) {
              const matchedCity = serverCities.find((c: any) => c.id === cId || (c.name && cName && c.name.toLowerCase() === cName.toLowerCase()));
              if (matchedCity) {
                cName = matchedCity.name || matchedCity.city_name;
              }
            }

            const sEmp: Employee = {
              id: rawEmp.id,
              name: rawEmp.name || rawEmp.employee_name || rawEmp.full_name || 'Staff',
              role: rawEmp.role || 'MECHANIC',
              phone: rawEmp.phone || rawEmp.mobile || '',
              email: rawEmp.email || rawEmp.work_email || '',
              specializedTeam: rawEmp.specializedTeam || rawEmp.specialized_team || 'Mechanical',
              status: rawEmp.status || 'AVAILABLE',
              avatarUrl: rawEmp.avatarUrl || rawEmp.avatar_url,
              activeJobsCount: rawEmp.activeJobsCount || rawEmp.active_jobs_count || 0,
              loginId: rawEmp.loginId || rawEmp.login_id || rawEmp.email,
              password: rawEmp.password || rawEmp.password_hash || '123456',
              baseSalary: typeof rawEmp.baseSalary === 'number' ? rawEmp.baseSalary : (rawEmp.base_salary ? Number(rawEmp.base_salary) : 0),
              employmentType: rawEmp.employmentType || rawEmp.employment_type || 'PAYROLL',
              cityId: cId,
              cityName: cName,
              workshopId: wId,
              workshopName: wName
            };
            const key = (sEmp.id || sEmp.email || sEmp.loginId || sEmp.name || '').toLowerCase().trim();
            if (key) empMap.set(key, sEmp);
          }
          for (const lEmp of currentLocal) {
            const key = (lEmp.id || lEmp.email || lEmp.loginId || lEmp.name || '').toLowerCase().trim();
            if (key && !empMap.has(key)) {
              empMap.set(key, lEmp);
            }
          }
          const merged = Array.from(empMap.values());
          saveEmployees(merged, true);
          employeesSynced = merged.length;
          verifyAndUpdateAuthUserWorkshop(merged, 'Central Store');
        }

        const serverDeletedTaskIds = Array.isArray(store.deletedTaskIds) ? store.deletedTaskIds : [];
        if (serverDeletedTaskIds.length > 0) {
          recordDeletedTaskIds(serverDeletedTaskIds, true);
        }

        const serverJobCards = Array.isArray(store.jobCards) ? store.jobCards : [];
        const currentLocalJobCards = getAllJobCards();
        const mergedJobCards = mergeJobCardsWithLocal(serverJobCards, currentLocalJobCards, serverDeletedTaskIds);
        if (mergedJobCards.length > 0) {
          saveJobCards(mergedJobCards, true);
          jobCardsSynced = mergedJobCards.length;
        }

        const serverJobCardHistory = Array.isArray(store.jobCardHistory) ? store.jobCardHistory : [];
        const currentLocalHistory = getJobCardHistoryRecords();
        const mergedHistory: JobCardHistoryRecord[] = [...serverJobCardHistory];
        for (const loc of currentLocalHistory) {
          if (!mergedHistory.some(m => m.id === loc.id)) {
            mergedHistory.push(loc);
          }
        }
        if (mergedHistory.length > 0) {
          saveJobCardHistoryRecords(mergedHistory);
        }

        const serverInventoryItems = Array.isArray(store.inventoryItems) ? store.inventoryItems : [];
        const currentLocalInventory = getInventoryItems();
        const mergedInventory: InventoryItem[] = [...serverInventoryItems];
        for (const loc of currentLocalInventory) {
          if (!mergedInventory.some(m => m.id === loc.id)) {
            mergedInventory.push(loc);
          }
        }
        if (mergedInventory.length > 0) {
          saveInventoryItems(mergedInventory);
        }

        const serverDeliveryRecords = Array.isArray(store.deliveryRecords) ? store.deliveryRecords : [];
        const currentLocalDeliveries = getDeliveries();
        const mergedDeliveries: DeliveryRecord[] = [...serverDeliveryRecords];
        for (const loc of currentLocalDeliveries) {
          if (!mergedDeliveries.some(m => m.id === loc.id)) {
            mergedDeliveries.push(loc);
          }
        }
        if (mergedDeliveries.length > 0) {
          saveDeliveries(mergedDeliveries);
        }

        const serverPurchaseOrders = Array.isArray(store.purchaseOrders) ? store.purchaseOrders : [];
        const currentLocalPOs = getPurchaseOrders();
        const mergedPOs: PurchaseOrder[] = [...serverPurchaseOrders];
        for (const loc of currentLocalPOs) {
          if (!mergedPOs.some(m => m.id === loc.id)) {
            mergedPOs.push(loc);
          }
        }
        if (mergedPOs.length > 0) {
          savePurchaseOrders(mergedPOs);
        }

        const serverExpenses = Array.isArray(store.workshopExpenses) ? store.workshopExpenses : [];
        const currentLocalExpenses = getWorkshopExpenses();
        const mergedExpenses: WorkshopExpense[] = [...serverExpenses];
        for (const loc of currentLocalExpenses) {
          if (!mergedExpenses.some(m => m.id === loc.id)) {
            mergedExpenses.push(loc);
          }
        }
        if (mergedExpenses.length > 0) {
          saveWorkshopExpenses(mergedExpenses);
        }

        if (Array.isArray(store.standardJobs)) {
          saveStandardJobs(store.standardJobs, true);
        }

        const serverCarModels = Array.isArray(store.carModels) ? store.carModels : [];
        const currentLocalCarModels = getCarModels();
        const mergedCarModels: CarModelRecord[] = [...serverCarModels];
        for (const loc of currentLocalCarModels) {
          if (!mergedCarModels.some(m => m.id === loc.id || (m.make === loc.make && m.model === loc.model))) {
            mergedCarModels.push(loc);
          }
        }
        if (mergedCarModels.length > 0) {
          saveCarModels(mergedCarModels, true);
        }

        const serverAttendance = Array.isArray(store.attendanceRecords) ? store.attendanceRecords : [];
        const currentLocalAttendance = getAttendances();
        const mappedAttendance: AttendanceRecord[] = serverAttendance.map((a: any) => ({
          id: a.id,
          employeeId: a.employeeId || a.employee_id,
          date: a.date,
          status: a.status || 'PRESENT',
          clockInTime: a.clockInTime || a.clock_in_time || a.checkInTime || a.check_in_time,
          clockOutTime: a.clockOutTime || a.clock_out_time || a.checkOutTime || a.check_out_time,
          clockInLocation: a.clockInLocation || a.clock_in_location,
          clockOutLocation: a.clockOutLocation || a.clock_out_location,
          photoUrl: a.photoUrl || a.photo_url
        }));
        const mergedAttendance: AttendanceRecord[] = [...mappedAttendance];
        for (const loc of currentLocalAttendance) {
          if (!mergedAttendance.some(m => m.id === loc.id)) {
            mergedAttendance.push(loc);
          }
        }
        if (mergedAttendance.length > 0) {
          saveAttendances(mergedAttendance, true);
        }

        const serverSalaries = Array.isArray(store.salaryRecords) ? store.salaryRecords : [];
        const currentLocalSalaries = getSalaries();
        const mappedSalaries: SalaryRecord[] = serverSalaries.map((s: any) => ({
          id: s.id,
          employeeId: s.employeeId || s.employee_id,
          month: s.month,
          baseSalary: s.baseSalary ?? s.base_salary ?? 0,
          deductions: s.deductions ?? 0,
          bonuses: s.bonuses ?? s.bonus ?? 0,
          netPay: s.netPay ?? s.net_pay ?? s.netSalary ?? 0,
          status: s.status || 'PENDING',
          transferDate: s.transferDate || s.transfer_date || s.paymentDate || s.payment_date
        }));
        const mergedSalaries: SalaryRecord[] = [...mappedSalaries];
        for (const loc of currentLocalSalaries) {
          if (!mergedSalaries.some(m => m.id === loc.id)) {
            mergedSalaries.push(loc);
          }
        }
        if (mergedSalaries.length > 0) {
          saveSalaries(mergedSalaries, true);
        }

        const serverCities = Array.isArray(store.cities) ? store.cities : [];
        const currentLocalCities = getCities();
        const mergedCities: City[] = serverCities.map((c: any) => ({
          id: c.id,
          name: c.name || c.city_name || c.cityName || c.title || 'City',
          state: c.state || c.state_name || c.province || '',
          createdAt: c.createdAt || c.created_at || new Date().toISOString().split('T')[0]
        }));
        for (const loc of currentLocalCities) {
          if (!mergedCities.some(m => m.id === loc.id || (m.name && loc.name && m.name.toLowerCase().trim() === loc.name.toLowerCase().trim()))) {
            mergedCities.push(loc);
          }
        }
        for (const init of INITIAL_CITIES) {
          if (!mergedCities.some(m => m.id === init.id || (m.name && init.name && m.name.toLowerCase().trim() === init.name.toLowerCase().trim()))) {
            mergedCities.push(init);
          }
        }
        saveCities(mergedCities, true);
        citiesSynced = mergedCities.length;

        const serverWorkshops = Array.isArray(store.workshops) ? store.workshops : [];
        const currentLocalWorkshops = getWorkshops();
        const mergedWorkshops: Workshop[] = serverWorkshops.map((w: any) => ({
          id: w.id,
          name: w.name || w.workshop_name || w.workshopName || 'Workshop',
          code: w.code || 'WS',
          cityId: w.city_id || w.cityId,
          cityName: w.city_name || w.cityName || w.city || '',
          address: w.address || '',
          phone: w.phone || '',
          isCars24Partner: w.is_cars24_partner ?? w.isCars24Partner ?? false,
          managerName: w.manager_name || w.managerName || '',
          createdAt: w.created_at || w.createdAt
        }));
        for (const loc of currentLocalWorkshops) {
          if (!mergedWorkshops.some(m => m.id === loc.id || (m.name && loc.name && m.name.toLowerCase() === loc.name.toLowerCase()))) {
            mergedWorkshops.push(loc);
          }
        }
        saveWorkshops(mergedWorkshops, true);
        workshopsSynced = mergedWorkshops.length;

        const serverVendors = Array.isArray(store.vendors) ? store.vendors : [];
        const currentLocalVendors = getVendors();
        const mergedVendors: Vendor[] = [...serverVendors];
        for (const loc of currentLocalVendors) {
          if (!mergedVendors.some(m => m.id === loc.id)) {
            mergedVendors.push(loc);
          }
        }
        saveVendors(mergedVendors, true);
        vendorsSynced = mergedVendors.length;

        const serverCheckIns = Array.isArray(store.vehicleCheckIns) ? store.vehicleCheckIns : [];
        const currentLocalCheckIns = getVehicleCheckIns();
        const checkInMap = new Map<string, VehicleCheckIn>();
        for (const sci of serverCheckIns) {
          if (sci && sci.id) {
            const cleanId = sanitizeGateCheckInId(sci.id);
            if (cleanId === 'GATE-2026-106' || cleanId === 'GATE-2026-109') continue;
            checkInMap.set(cleanId, { ...sci, id: cleanId });
          }
        }
        for (const loc of currentLocalCheckIns) {
          if (!loc || !loc.id) continue;
          const cleanId = sanitizeGateCheckInId(loc.id);
          if (cleanId === 'GATE-2026-106' || cleanId === 'GATE-2026-109') continue;
          const existing = checkInMap.get(cleanId);
          if (!existing) {
            checkInMap.set(cleanId, { ...loc, id: cleanId });
          } else {
            const exRealPhoto = Boolean(existing.checkInPhotoWithDriverUrl?.startsWith('data:image/'));
            const locRealPhoto = Boolean(loc.checkInPhotoWithDriverUrl?.startsWith('data:image/'));
            const bestPhoto = exRealPhoto
              ? existing.checkInPhotoWithDriverUrl
              : (locRealPhoto ? loc.checkInPhotoWithDriverUrl : (existing.checkInPhotoWithDriverUrl || loc.checkInPhotoWithDriverUrl));

            const finalStatus: VehicleCheckIn['status'] =
              (existing.status === 'CHECKED_OUT' && loc.status === 'CHECKED_OUT')
                ? 'CHECKED_OUT'
                : (existing.status === 'JOB_CARD_CREATED' || loc.status === 'JOB_CARD_CREATED'
                    ? 'JOB_CARD_CREATED'
                    : (existing.status || loc.status || 'CHECKED_IN'));
            checkInMap.set(cleanId, {
              ...loc,
              ...existing,
              id: cleanId,
              status: finalStatus,
              checkInPhotoWithDriverUrl: bestPhoto,
              jobCardId: existing.jobCardId || loc.jobCardId,
              checkedOutAt: finalStatus === 'CHECKED_OUT' ? (existing.checkedOutAt || loc.checkedOutAt) : undefined,
              checkOutDriverName: existing.checkOutDriverName || loc.checkOutDriverName,
              checkOutDriverPhone: existing.checkOutDriverPhone || loc.checkOutDriverPhone,
              checkOutPhotoWithDriverUrl: existing.checkOutPhotoWithDriverUrl || loc.checkOutPhotoWithDriverUrl
            });
          }
        }
        const mergedCheckIns = Array.from(checkInMap.values());
        if (mergedCheckIns.length > 0) {
          saveVehicleCheckIns(mergedCheckIns, true);
          saveJobCards(getAllJobCards(), true);
        }

        if (Array.isArray(store.notifications) && store.notifications.length > 0) {
          syncIncomingNotifications(store.notifications);
        }
      }
    }
    }
  } catch (centralErr) {
    console.warn('[SYNC_TRACE] Central server store sync warning:', centralErr);
  }

  // 2. Direct Supabase table queries if client is configured and not quota-restricted
  const client = getSupabaseClient();
  if (!client || isSupabaseQuotaRestricted()) {
    return {
      success: true,
      isConfigured: true,
      missingTables: [],
      employeesSynced,
      citiesSynced,
      workshopsSynced,
      vendorsSynced,
      jobCardsSynced,
      errors: []
    };
  }

  try {

    // 1. EMPLOYEES (Chunked Fetch)
    const { data: employees, error: empErr } = await fetchTableInChunks<any>(client, 'employees', { chunkSize: 100 });
    if (isSupabaseQuotaRestricted()) {
      return {
        success: true,
        isConfigured: true,
        missingTables: [],
        employeesSynced,
        citiesSynced,
        workshopsSynced,
        vendorsSynced,
        jobCardsSynced,
        errors: []
      };
    }
    const { data: supaWorkshops } = await fetchTableInChunks<any>(client, 'workshops', { chunkSize: 100 }).catch(() => ({ data: null }));
    const { data: supaCities } = await fetchTableInChunks<any>(client, 'cities', { chunkSize: 100 }).catch(() => ({ data: null }));

    if (empErr) {
      if (empErr.code === '42P01') missingTables.push('employees');
      errors.push(`Employees table error: ${empErr.message || empErr}`);
    } else if (employees !== null) {
      const supaEmployees: Employee[] = employees.map((e: any) => {
        let wId = e.workshop_id || e.workshopId;
        let wName = e.workshop_name || e.workshopName;
        let cId = e.city_id || e.cityId;
        let cName = e.city_name || e.cityName;

        if (wId && supaWorkshops) {
          const matchedWs = supaWorkshops.find((w: any) => w.id === wId || (w.name && wName && w.name.toLowerCase() === wName.toLowerCase()));
          if (matchedWs) {
            if (!wName || wName.trim() === '') wName = matchedWs.name || matchedWs.workshop_name;
            if (!cId) cId = matchedWs.city_id || matchedWs.cityId;
            if (!cName) cName = matchedWs.city_name || matchedWs.cityName;
          }
        }

        if (cId && supaCities && (!cName || cName.trim() === '')) {
          const matchedCity = supaCities.find((c: any) => c.id === cId || (c.name && cName && c.name.toLowerCase() === cName.toLowerCase()));
          if (matchedCity) {
            cName = matchedCity.name || matchedCity.city_name;
          }
        }

        return {
          id: e.id,
          name: e.name,
          role: e.role,
          phone: e.phone,
          email: e.email || '',
          specializedTeam: e.specialized_team || e.specializedTeam || 'Mechanical',
          status: e.status || 'AVAILABLE',
          avatarUrl: e.avatar_url || e.avatarUrl,
          activeJobsCount: e.active_jobs_count || 0,
          loginId: e.login_id || e.loginId,
          password: e.password_hash || e.password || '123456',
          baseSalary: typeof e.base_salary === 'number' ? e.base_salary : (e.base_salary ? Number(e.base_salary) : 0),
          createdAt: e.created_at || e.createdAt,
          employmentType: e.employment_type || e.employmentType || 'PAYROLL',
          cityId: cId,
          cityName: cName,
          workshopId: wId,
          workshopName: wName
        };
      });

      // Merge remote Supabase DB employees with local employees so no records are lost
      const currentLocal = getEmployees();
      const empMap = new Map<string, Employee>();

      for (const sEmp of supaEmployees) {
        const key = (sEmp.id || sEmp.email || sEmp.loginId || sEmp.name || '').toLowerCase().trim();
        if (key) empMap.set(key, sEmp);
      }
      for (const lEmp of currentLocal) {
        const key = (lEmp.id || lEmp.email || lEmp.loginId || lEmp.name || '').toLowerCase().trim();
        if (key && !empMap.has(key)) {
          empMap.set(key, lEmp);
        }
      }
      const mergedEmployees = Array.from(empMap.values());
      saveEmployees(mergedEmployees, true);
      employeesSynced = mergedEmployees.length;
      verifyAndUpdateAuthUserWorkshop(mergedEmployees, 'Supabase DB');
    }

    // 2. CITIES (Chunked Fetch)
    const { data: cities, error: cityErr } = await fetchTableInChunks<any>(client, 'cities', { chunkSize: 100 });
    if (cityErr) {
      if (cityErr.code === '42P01') missingTables.push('cities');
      errors.push(`Cities table error: ${cityErr.message || cityErr}`);
    } else {
      const supaCities: City[] = (cities || []).map((c: any) => ({
        id: c.id,
        name: c.name || c.city_name || c.cityName || c.title || 'City',
        state: c.state || c.state_name || c.province || '',
        latitude: typeof c.latitude === 'number' ? c.latitude : undefined,
        longitude: typeof c.longitude === 'number' ? c.longitude : undefined,
        serviceRadiusKm: c.service_radius_km != null ? Number(c.service_radius_km) : 50,
        isActive: c.is_active ?? true,
        createdAt: c.created_at || c.createdAt || new Date().toISOString().split('T')[0]
      }));

      const currentLocal = getCities();
      const mergedCities: City[] = [...supaCities];
      for (const loc of [...currentLocal, ...INITIAL_CITIES]) {
        if (!mergedCities.some(m => m.id === loc.id || (m.name && loc.name && m.name.toLowerCase() === loc.name.toLowerCase()))) {
          mergedCities.push(loc);
        }
      }
      saveCities(mergedCities, true);
      citiesSynced = mergedCities.length;

      const missingFromDb = mergedCities.filter(m => !supaCities.some(s => s.id === m.id));
      if (missingFromDb.length > 0) {
        client.from('cities').upsert(
          missingFromDb.map(c => ({
            id: c.id,
            name: c.name,
            state: c.state || '',
            latitude: c.latitude ?? null,
            longitude: c.longitude ?? null,
            service_radius_km: c.serviceRadiusKm ?? 50,
            is_active: c.isActive ?? true,
          }))
        ).then(() => {}, () => {});
      }
    }

    // 3. WORKSHOPS (Chunked Fetch)
    const { data: workshops, error: wsErr } = await fetchTableInChunks<any>(client, 'workshops', { chunkSize: 100 });
    if (wsErr) {
      if (wsErr.code === '42P01') missingTables.push('workshops');
      errors.push(`Workshops table error: ${wsErr.message || wsErr}`);
    } else {
      const supaWorkshops: Workshop[] = (workshops || []).map((w: any) => ({
        id: w.id,
        name: w.name || w.workshop_name || w.workshopName || 'Workshop',
        code: w.code || 'WS',
        cityId: w.city_id || w.cityId,
        cityName: w.city_name || w.cityName || w.city || '',
        address: w.address || '',
        phone: w.phone || '',
        isCars24Partner: w.is_cars24_partner ?? w.isCars24Partner ?? false,
        managerName: w.manager_name || w.managerName || '',
        createdAt: w.created_at || w.createdAt
      }));

      const currentLocal = getWorkshops();
      const mergedWorkshops: Workshop[] = [...supaWorkshops];
      for (const loc of [...currentLocal, ...INITIAL_WORKSHOPS]) {
        if (!mergedWorkshops.some(m => m.id === loc.id || (m.name && loc.name && m.name.toLowerCase() === loc.name.toLowerCase()))) {
          mergedWorkshops.push(loc);
        }
      }
      saveWorkshops(mergedWorkshops, true);
      workshopsSynced = mergedWorkshops.length;

      if (mergedWorkshops.length > 0) {
        client.from('workshops').upsert(
          mergedWorkshops.map(w => ({
            id: w.id,
            name: w.name,
            city_id: w.cityId,
            city_name: w.cityName,
            code: w.code || 'WS',
            address: w.address || '',
            phone: w.phone || '',
            is_cars24_partner: w.isCars24Partner ?? false,
            manager_name: w.managerName || '',
          }))
        ).then(() => {}, () => {});
      }
    }

    // 4. VENDORS (Chunked Fetch)
    const { data: vendors, error: venErr } = await fetchTableInChunks<any>(client, 'vendors', { chunkSize: 100 });
    if (venErr) {
      if (venErr.code === '42P01') missingTables.push('vendors');
      errors.push(`Vendors table error: ${venErr.message || venErr}`);
    } else if (vendors !== null) {
      const supaVendors: Vendor[] = vendors.map((v: any) => ({
        id: v.id,
        name: v.name,
        category: v.category,
        contactPerson: v.contact_person,
        phone: v.phone,
        email: v.email,
        address: v.address,
        outstandingBalance: v.outstanding_balance,
        rating: v.rating,
        createdAt: v.created_at
      }));

      const currentLocal = getVendors();
      const mergedVendors: Vendor[] = [...supaVendors];
      for (const loc of currentLocal) {
        if (!mergedVendors.some(m => m.id === loc.id)) {
          mergedVendors.push(loc);
        }
      }
      saveVendors(mergedVendors, true);
      vendorsSynced = mergedVendors.length;
    }

    // 5. JOB CARDS & TASKS (Chunked Fetch)
    const { data: jobCards, error: jcErr } = await fetchTableInChunks<any>(client, 'job_cards', { chunkSize: 100 });
    const { data: jobTasks } = await fetchTableInChunks<any>(client, 'job_tasks', { chunkSize: 100 });
    if (jcErr) {
      if (jcErr.code === '42P01') missingTables.push('job_cards');
      errors.push(`Job cards table error: ${jcErr.message || jcErr}`);
    } else if (jobCards !== null) {
      const supaCards = jobCards.map((c: any): JobCard => {
        // Extract vehicle fields
        let vehicleObj: any = {};
        if (typeof c.vehicle === 'object' && c.vehicle !== null) {
          vehicleObj = c.vehicle;
        } else if (typeof c.vehicle === 'string') {
          try { vehicleObj = JSON.parse(c.vehicle); } catch {}
        }

        const regNo = c.registration_number || c.registrationNumber || c.reg_no || c.reg_number || c.regNo || c.vehicle_reg || c.vehicle_registration || vehicleObj.registrationNumber || vehicleObj.registration_number || vehicleObj.regNo || vehicleObj.reg_no || 'REG-PENDING';
        const makeVal = c.vehicle_make || c.vehicleMake || c.make || vehicleObj.make || vehicleObj.vehicle_make || 'Vehicle';
        const modelVal = c.vehicle_model || c.vehicleModel || c.model || vehicleObj.model || vehicleObj.vehicle_model || '';
        const yearVal = c.vehicle_year || c.vehicleYear || c.year || vehicleObj.year || vehicleObj.vehicle_year || 2022;
        const colorVal = c.vehicle_color || c.vehicleColor || c.color || vehicleObj.color || vehicleObj.vehicle_color || 'Standard';
        const vinVal = c.vehicle_vin || c.vehicleVin || c.vin || vehicleObj.vin || vehicleObj.vehicle_vin || '';
        const fuelVal = c.fuel_level ?? c.fuelLevel ?? c.fuel_type ?? c.fuelType ?? vehicleObj.fuelLevel ?? vehicleObj.fuel_level ?? 50;
        const mileageVal = c.mileage ?? c.odometer ?? vehicleObj.mileage ?? vehicleObj.odometer ?? 0;

        // Extract customer fields
        let customerObj: any = {};
        if (typeof c.customer === 'object' && c.customer !== null) {
          customerObj = c.customer;
        } else if (typeof c.customer === 'string') {
          try { customerObj = JSON.parse(c.customer); } catch {}
        }

        const custName = c.customer_name || c.customerName || c.name || customerObj.name || customerObj.customer_name || 'Customer';
        const custPhone = c.customer_phone || c.customerPhone || c.phone || customerObj.phone || customerObj.customer_phone || '';
        const custEmail = c.customer_email || c.customerEmail || c.email || customerObj.email || customerObj.customer_email || '';
        const custAddress = c.customer_address || c.customerAddress || c.address || customerObj.address || customerObj.customer_address || '';

        // Extract tasks
        let rowTasks: any[] = [];
        if (Array.isArray(c.tasks)) rowTasks = c.tasks;
        else if (Array.isArray(c.job_tasks)) rowTasks = c.job_tasks;
        else if (typeof c.tasks === 'string') {
          try { rowTasks = JSON.parse(c.tasks); } catch {}
        }

        const cardIdStr = String(c.id || c.job_card_id || c.jobCardId);
        const relTasks = (jobTasks || []).filter((t: any) => String(t.job_card_id || t.jobCardId) === cardIdStr);

        // Merge rowTasks (JSON from job_cards) and relTasks (from job_tasks table)
        const taskMap = new Map<string, any>();
        for (const t of rowTasks) {
          if (t && t.id) taskMap.set(String(t.id).toLowerCase().trim(), t);
        }
        for (const t of relTasks) {
          if (!t || !t.id) continue;
          const k = String(t.id).toLowerCase().trim();
          const existingTask = taskMap.get(k);
          if (!existingTask) {
            taskMap.set(k, t);
          } else {
            const isExDone = existingTask.status === 'COMPLETED';
            const isTDone = t.status === 'COMPLETED';
            const finalTaskStatus = (isExDone || isTDone) ? 'COMPLETED' : (existingTask.status === 'IN_PROGRESS' || t.status === 'IN_PROGRESS' ? 'IN_PROGRESS' : (t.status || existingTask.status || 'PENDING'));
            const finalCompletedAt = existingTask.completedAt || existingTask.completed_at || t.completed_at || t.completedAt || (finalTaskStatus === 'COMPLETED' ? new Date().toLocaleTimeString() : undefined);

            taskMap.set(k, {
              ...t,
              ...existingTask,
              status: finalTaskStatus,
              completedAt: finalCompletedAt,
              completed_at: finalCompletedAt,
              title: existingTask.title || t.title,
              category: existingTask.category || t.category,
              assignedToId: existingTask.assignedToId || existingTask.assigned_to_id || t.assigned_to_id || t.assignedToId,
              assignedToName: existingTask.assignedToName || existingTask.assigned_to_name || t.assigned_to_name || t.assignedToName,
              assignedType: existingTask.assignedType || existingTask.assigned_type || t.assigned_type || t.assignedType || 'EMPLOYEE',
              estimatedCost: existingTask.estimatedCost ?? existingTask.estimated_cost ?? t.estimated_cost ?? t.estimatedCost ?? 0,
              customerPrice: existingTask.customerPrice ?? existingTask.customer_price ?? t.customer_price ?? t.customerPrice ?? 0,
              contractorPayout: existingTask.contractorPayout ?? t.contractorPayout,
              painterPayout: existingTask.painterPayout ?? t.painterPayout,
              denterPayout: existingTask.denterPayout ?? t.denterPayout,
              isContractBasis: existingTask.isContractBasis ?? t.isContractBasis,
              pairedDenterId: existingTask.pairedDenterId || t.pairedDenterId,
              pairedDenterName: existingTask.pairedDenterName || t.pairedDenterName,
              panelKey: existingTask.panelKey || t.panelKey,
              panelNameEn: existingTask.panelNameEn || t.panelNameEn,
              paintScope: existingTask.paintScope || t.paintScope,
              standardJobId: existingTask.standardJobId || t.standardJobId
            });
          }
        }
        const rawTasks = Array.from(taskMap.values());

        const tasks: JobTask[] = rawTasks.map((t: any, idx: number) => {
          const { cleanNotes, meta } = extractTaskMetaFromNotes(t.notes || t.description);
          let parsedReqs: any[] | undefined = undefined;
          if (Array.isArray(t.requisitions) && t.requisitions.length > 0) {
            parsedReqs = t.requisitions;
          } else if (typeof t.requisitions === 'string' && t.requisitions.trim().startsWith('[')) {
            try { parsedReqs = JSON.parse(t.requisitions); } catch {}
          }
          if ((!parsedReqs || parsedReqs.length === 0) && Array.isArray(meta.reqs)) {
            parsedReqs = meta.reqs;
          }

          const rawAppStat =
            (t.approvalStatus === 'APPROVED' || t.approval_status === 'APPROVED' || meta.appStat === 'APPROVED')
              ? 'APPROVED'
              : (t.approvalStatus === 'REJECTED' || t.approval_status === 'REJECTED' || meta.appStat === 'REJECTED')
              ? 'REJECTED'
              : (t.approvalStatus || t.approval_status || meta.appStat);

          const isApproved = rawAppStat === 'APPROVED' || t.isCustomerApproved === true || t.is_customer_approved === true || meta.custApp === true;

          return {
            ...t,
            id: String(t.id || `task-${cardIdStr}-${idx}`),
            jobCardId: cardIdStr,
            title: t.title || cleanNotes || 'Service Task',
            category: t.category || 'REPAIR',
            assignedToId: t.assignedToId || t.assigned_to_id || t.assigned_to || undefined,
            assignedToName: t.assignedToName || t.assigned_to_name || undefined,
            assignedType: t.assignedType || t.assigned_type || 'EMPLOYEE',
            estimatedCost: Number(t.estimatedCost ?? t.estimated_cost ?? 0),
            customerPrice: Number(t.customerPrice ?? t.customer_price ?? t.estimatedCost ?? t.estimated_cost ?? 0),
            contractorPayout: t.contractorPayout !== undefined ? Number(t.contractorPayout) : (meta.cPay !== undefined ? Number(meta.cPay) : undefined),
            painterPayout: t.painterPayout !== undefined ? Number(t.painterPayout) : (meta.pPay !== undefined ? Number(meta.pPay) : undefined),
            denterPayout: t.denterPayout !== undefined ? Number(t.denterPayout) : (meta.dPay !== undefined ? Number(meta.dPay) : undefined),
            isContractBasis: Boolean(t.isContractBasis ?? meta.cb ?? (t.category === 'PAINT' || t.category === 'DENTING')),
            pairedDenterId: t.pairedDenterId || t.paired_denter_id || meta.pdId || undefined,
            pairedDenterName: t.pairedDenterName || t.paired_denter_name || meta.pdName || undefined,
            panelKey: t.panelKey || t.panel_key || meta.pKey || undefined,
            panelNameEn: t.panelNameEn || t.panel_name_en || meta.pName || undefined,
            paintScope: t.paintScope || t.paint_scope || meta.pScope || undefined,
            standardJobId: t.standardJobId || t.standard_job_id || meta.sjId || undefined,
            status: (isApproved && t.status === 'ON_HOLD') ? 'PENDING' : (t.status || 'PENDING'),
            requiresCustomerApproval: isApproved ? false : Boolean(t.requiresCustomerApproval ?? t.requires_customer_approval ?? meta.reqCustApp ?? false),
            isCustomerApproved: isApproved ? true : (t.isCustomerApproved !== undefined ? t.isCustomerApproved : (t.is_customer_approved !== null && t.is_customer_approved !== undefined ? Boolean(t.is_customer_approved) : meta.custApp)),
            rejectionReason: t.rejectionReason || t.rejection_reason,
            notes: cleanNotes || undefined,
            completedAt: t.completed_at || t.completedAt,
            isAdditionalWork: Boolean(t.isAdditionalWork ?? t.is_additional_work ?? meta.addWork),
            additionalWorkRequestedBy: t.additionalWorkRequestedBy || t.additional_work_requested_by || meta.reqBy,
            additionalWorkRequestedAt: t.additionalWorkRequestedAt || t.additional_work_requested_at || meta.reqAt,
            additionalWorkPhotoUrl: t.additionalWorkPhotoUrl || t.additional_work_photo_url || meta.addPhoto,
            additionalWorkVideoUrl: t.additionalWorkVideoUrl || t.additional_work_video_url || meta.addVideo,
            linkedRequisitionId: t.linkedRequisitionId || t.linked_requisition_id || meta.linkReq,
            approvalStatus: isApproved ? 'APPROVED' : rawAppStat,
            requisitions: parsedReqs || []
          };
        });

        // QC Checklist & Comments
        let qcChecklist: any[] = [];
        if (Array.isArray(c.qc_checklist)) qcChecklist = c.qc_checklist;
        else if (Array.isArray(c.qcChecklist)) qcChecklist = c.qcChecklist;
        else if (typeof c.qc_checklist === 'string') {
          try { qcChecklist = JSON.parse(c.qc_checklist); } catch {}
        }

        let comments: any[] = [];
        if (Array.isArray(c.comments)) comments = c.comments;
        else if (typeof c.comments === 'string') {
          try { comments = JSON.parse(c.comments); } catch {}
        }

        // Status normalization
        const rawStatus = (c.status || 'ESTIMATE_PENDING').toString().toUpperCase().trim();
        let normalizedStatus: JobCardStatus = 'ESTIMATE_PENDING';
        if (['CREATED', 'NEW'].includes(rawStatus)) normalizedStatus = 'CREATED';
        else if (['INSPECTION', 'PDI_IN_PROGRESS'].includes(rawStatus)) normalizedStatus = 'INSPECTION';
        else if (['JOB_ALLOCATED', 'APPROVAL_PENDING', 'AWAITING_CUSTOMER_APPROVAL'].includes(rawStatus)) normalizedStatus = 'JOB_ALLOCATED';
        else if (['IN_PROGRESS', 'WORK_IN_PROGRESS', 'WIP'].includes(rawStatus)) normalizedStatus = 'IN_PROGRESS';
        else if (['ESTIMATE_PENDING'].includes(rawStatus)) normalizedStatus = 'ESTIMATE_PENDING';
        else if (['QC_PENDING', 'QUALITY_CHECK_PENDING', 'WORK_COMPLETED'].includes(rawStatus)) normalizedStatus = 'QC_PENDING';
        else if (['READY_FOR_DELIVERY', 'QUALITY_CHECK_PASSED'].includes(rawStatus)) normalizedStatus = 'READY_FOR_DELIVERY';
        else if (['RFC'].includes(rawStatus)) normalizedStatus = 'RFC';
        else if (['OUT_FOR_DELIVERY'].includes(rawStatus)) normalizedStatus = 'OUT_FOR_DELIVERY';
        else if (['DELIVERED', 'INVOICED'].includes(rawStatus)) normalizedStatus = 'DELIVERED';
        else if (['CLOSED', 'CANCELLED'].includes(rawStatus)) normalizedStatus = 'CLOSED';
        else normalizedStatus = (rawStatus as JobCardStatus) || 'ESTIMATE_PENDING';

        return {
          id: cardIdStr,
          vehicle: {
            registrationNumber: regNo,
            make: makeVal,
            model: modelVal,
            year: Number(yearVal) || 2022,
            color: colorVal,
            vin: vinVal,
            fuelLevel: Number(fuelVal) || 50,
            mileage: Number(mileageVal) || 0
          },
          customer: {
            id: String(c.customer_id || c.customerId || customerObj.id || `cust-${cardIdStr}`),
            name: custName,
            phone: custPhone,
            email: custEmail,
            address: custAddress
          },
          status: normalizedStatus,
          serviceType: c.service_type || c.serviceType || 'REPAIR',
          packageName: c.package_name || c.packageName,
          floorManagerId: c.floor_manager_id || c.floorManagerId,
          floorManagerName: c.floor_manager_name || c.floorManagerName,
          pickupRequested: Boolean(c.pickup_requested ?? c.pickupRequested),
          deliveryRequested: Boolean(c.delivery_requested ?? c.deliveryRequested),
          discount: Number(c.discount) || 0,
          taxRate: Number(c.tax_rate ?? c.taxRate) || 18,
          advancePaid: Number(c.advance_paid ?? c.advancePaid) || 0,
          qcPassed: Boolean(c.qc_passed ?? c.qcPassed),
          qcNotes: c.qc_notes || c.qcNotes,
          cityId: c.city_id || c.cityId,
          cityName: c.city_name || c.cityName,
          workshopId: c.workshop_id || c.workshopId,
          workshopName: c.workshop_name || c.workshopName,
          isCars24: Boolean(c.is_cars24 ?? c.isCars24),
          cars24RefNo: c.cars24_ref_no || c.cars24RefNo,
          isUrgent: Boolean(c.is_urgent ?? c.isUrgent),
          huddleNotes: c.huddle_notes || c.notes || c.huddleNotes || undefined,
          tasks,
          qcChecklist,
          comments,
          createdAt: c.created_at || c.createdAt || new Date().toISOString(),
          estimatedCompletionDate: c.estimated_completion_date || c.estimatedCompletionDate,
          bayName: c.bay_name || c.bayName || undefined,
          nextServiceDueDate: c.next_service_due_date || c.nextServiceDueDate || undefined,
          insuranceCompany: c.insurance_company || c.insuranceCompany || undefined,
          policyNumber: c.policy_number || c.policyNumber || undefined,
          claimNumber: c.claim_number || c.claimNumber || undefined,
          surveyorName: c.surveyor_name || c.surveyorName || undefined,
          surveyorStatus: c.surveyor_status || c.surveyorStatus || undefined,
          deductibleAmount: c.deductible_amount != null ? Number(c.deductible_amount) : c.deductibleAmount
        };
      });

      // Opportunistically clean up any deleted task rows that still exist in Supabase job_tasks
      const staleRemoteDeletedIds = (jobTasks || [])
        .filter((t: any) => t && t.id && isTaskIdDeleted(t.id))
        .map((t: any) => String(t.id));
      if (staleRemoteDeletedIds.length > 0) {
        client.from('job_tasks').delete().in('id', staleRemoteDeletedIds).then(() => {}, () => {});
      }

      const currentLocal = getAllJobCards();
      const mergedCards = mergeJobCardsWithLocal(supaCards, currentLocal);

      saveJobCards(mergedCards, true);
      jobCardsSynced = mergedCards.length;
    }

    // 6. VEHICLE CHECK-INS (GATE PASS) (Chunked Fetch)
    const { data: vehicleCheckIns, error: vciErr } = await fetchTableInChunks<any>(client, 'vehicle_check_ins', { chunkSize: 100 });
    if (vciErr) {
      if (vciErr.code === '42P01') missingTables.push('vehicle_check_ins');
    } else if (vehicleCheckIns !== null) {
      const currentCheckIns = getVehicleCheckIns();
      const localCheckInMap = new Map<string, VehicleCheckIn>();
      for (const loc of currentCheckIns) {
        if (loc && loc.id) localCheckInMap.set(sanitizeGateCheckInId(loc.id), loc);
      }

      const supaCheckIns: VehicleCheckIn[] = vehicleCheckIns
        .filter((v: any) => v && v.id !== 'GATE-2026-106' && v.id !== 'GATE-2026-109')
        .map((v: any) => {
          const cleanId = sanitizeGateCheckInId(v.id);
          const existingLoc = localCheckInMap.get(cleanId);
          const vRealPhoto = typeof v.driver_photo_url === 'string' && v.driver_photo_url.startsWith('data:image/');
          const locRealPhoto = Boolean(existingLoc?.checkInPhotoWithDriverUrl?.startsWith('data:image/'));
          const bestPhoto = vRealPhoto
            ? v.driver_photo_url
            : (locRealPhoto ? existingLoc!.checkInPhotoWithDriverUrl : (v.driver_photo_url || existingLoc?.checkInPhotoWithDriverUrl));

          return {
            ...(existingLoc || {}),
            id: cleanId,
            registrationNumber: v.registration_number || existingLoc?.registrationNumber || 'UNKNOWN',
            make: v.make || existingLoc?.make || 'Vehicle',
            model: v.model || existingLoc?.model || '',
            variant: v.variant ?? existingLoc?.variant,
            fuelType: v.fuel_type || existingLoc?.fuelType || 'Petrol',
            color: v.color || existingLoc?.color || 'White',
            fuelLevel: v.fuel_level ?? existingLoc?.fuelLevel ?? 50,
            mileage: v.mileage ?? existingLoc?.mileage ?? 10000,
            isCars24: v.is_cars24 ?? existingLoc?.isCars24 ?? false,
            cars24RefNo: v.cars24_ref_no || existingLoc?.cars24RefNo,
            customerName: v.customer_name || existingLoc?.customerName || 'Customer',
            customerPhone: v.customer_phone || existingLoc?.customerPhone || '',
            cityId: v.city_id || existingLoc?.cityId || 'city-indore',
            cityName: v.city_name || existingLoc?.cityName || 'Indore',
            workshopId: v.workshop_id || existingLoc?.workshopId || 'ws-1787487534626',
            workshopName: v.workshop_name || existingLoc?.workshopName || 'FixoCar Main',
            checkedInAt: v.check_in_time || v.created_at || existingLoc?.checkedInAt || new Date().toISOString(),
            checkedInByName: v.check_in_driver_name || existingLoc?.checkedInByName || 'Security',
            checkInDriverName: v.check_in_driver_name || existingLoc?.checkInDriverName || 'Driver',
            checkInDriverPhone: v.check_in_driver_phone || existingLoc?.checkInDriverPhone || '',
            checkInPhotoWithDriverUrl: bestPhoto,
            checkInNotes: v.check_in_notes || existingLoc?.checkInNotes,
            status: (v.status === 'CHECKED_OUT' && existingLoc?.status === 'CHECKED_OUT')
              ? 'CHECKED_OUT'
              : (existingLoc?.status === 'JOB_CARD_CREATED' || v.status === 'JOB_CARD_CREATED'
                  ? 'JOB_CARD_CREATED'
                  : (v.status || existingLoc?.status || 'CHECKED_IN')),
            jobCardId: existingLoc?.jobCardId || v.job_card_id,
            checkedOutAt: v.check_out_time || existingLoc?.checkedOutAt,
            checkOutDriverName: v.check_out_driver_name || existingLoc?.checkOutDriverName,
            checkOutDriverPhone: v.check_out_driver_phone || existingLoc?.checkOutDriverPhone,
            checkOutPhotoWithDriverUrl: v.check_out_driver_photo_url || existingLoc?.checkOutPhotoWithDriverUrl
          };
        });

      const mergedCheckIns = [...supaCheckIns];
      for (const loc of currentCheckIns) {
        const cleanId = sanitizeGateCheckInId(loc.id);
        if (cleanId === 'GATE-2026-106' || cleanId === 'GATE-2026-109') continue;
        if (!mergedCheckIns.some(m => m.id === cleanId)) {
          mergedCheckIns.push({ ...loc, id: cleanId });
        }
      }
      saveVehicleCheckIns(mergedCheckIns, true);
      saveJobCards(getAllJobCards(), true);
    }

    // 7. CAR MODELS & VARIANTS (Chunked Fetch)
    const { data: carModels, error: cmErr } = await fetchTableInChunks<any>(client, 'car_models', { chunkSize: 100 });
    if (cmErr) {
      if (cmErr.code === '42P01') missingTables.push('car_models');
    } else if (carModels !== null) {
      const supaModels: CarModelRecord[] = carModels.map((m: any) => ({
        id: m.id,
        make: m.make,
        model: m.model,
        category: m.category || 'HATCHBACK',
        fuelTypes: Array.isArray(m.fuel_types) ? m.fuel_types : ['Petrol', 'Diesel'],
        variants: Array.isArray(m.variants) ? m.variants : [],
        engineOilSpec: m.engine_oil_spec || '',
        coolantSpec: m.coolant_spec || '',
        recommendedPsi: m.recommended_psi || '',
        notes: m.notes || '',
        createdAt: m.created_at || new Date().toISOString()
      }));

      const currentModels = getCarModels();
      const mergedModels = [...supaModels];
      for (const loc of currentModels) {
        if (!mergedModels.some(m => m.id === loc.id || (m.make === loc.make && m.model === loc.model))) {
          mergedModels.push(loc);
        }
      }
      saveCarModels(mergedModels, true);
    }

    // 8. STANDARD JOBS (Chunked Fetch)
    const deletedJobIdsList = getDeletedStandardJobIds();
    const deletedJobIdsSet = new Set(deletedJobIdsList);

    const { data: stdJobs, error: sjErr } = await fetchTableInChunks<any>(client, 'standard_jobs', { chunkSize: 100 });
    if (sjErr) {
      if (sjErr.code === '42P01') missingTables.push('standard_jobs');
    } else if (stdJobs !== null) {
      const supaStdJobs: StandardJob[] = stdJobs
        .filter((j: any) => !deletedJobIdsSet.has(j.id))
        .map((j: any) => ({
        id: j.id,
        title: j.title,
        category: j.category || 'REPAIR',
        hsnSacCode: j.hsn_sac_code || '998729',
        retailPrice: j.retail_price || j.default_price || 0,
        cars24Price: j.cars24_price || j.default_price || 0,
        isContractBasis: j.is_contract_basis ?? false,
        painterPayout: j.painter_payout || 0,
        denterPayout: j.denter_payout || 0,
        contractorPayout: j.contractor_payout || 0,
        estimatedHours: j.estimated_hours || 1.0,
        description: j.description || '',
        requiresCustomerApproval: j.requires_customer_approval ?? false,
        panelKey: j.panel_key,
        panelNameEn: j.panel_name_en,
        paintScope: j.paint_scope,
        retailPartialPrice: j.retail_partial_price || 0,
        cars24PartialPrice: j.cars24_partial_price || 0,
        retailInsidePrice: j.retail_inside_price || 0,
        cars24InsidePrice: j.cars24_inside_price || 0,
        retailFullOuterInsidePrice: j.retail_full_outer_inside_price || 0,
        cars24FullOuterInsidePrice: j.cars24_full_outer_inside_price || 0,
        retailPainterPayout: j.retail_painter_payout || 0,
        retailDenterPayout: j.retail_denter_payout || 0,
        retailContractorPayout: j.retail_contractor_payout || 0,
        cars24PainterPayout: j.cars24_painter_payout || 0,
        cars24DenterPayout: j.cars24_denter_payout || 0,
        cars24ContractorPayout: j.cars24_contractor_payout || 0,
        isActive: j.is_active ?? true,
        gstRate: j.gst_rate != null ? Number(j.gst_rate) : 18,
        showOnWebsite: j.show_on_website ?? true,
        isFeatured: j.is_featured ?? false,
        includedFeatures: Array.isArray(j.included_features) ? j.included_features : [],
      }));

      saveStandardJobs(supaStdJobs, true);

      if (deletedJobIdsList.length > 0) {
        client.from('standard_jobs').delete().in('id', deletedJobIdsList).then(({ error }) => {
          if (error) console.error('Supabase purge deleted standard_jobs error:', error);
        });
      }
    }

    // 9. JOB CARD HISTORY (Chunked Fetch)
    const { data: historyRows, error: histErr } = await fetchTableInChunks<any>(client, 'job_card_history', { chunkSize: 100 });
    if (histErr) {
      if (histErr.code === '42P01') missingTables.push('job_card_history');
    } else if (historyRows !== null) {
      const supaHistory: JobCardHistoryRecord[] = historyRows.map((h: any) => ({
        id: h.id || `hist-${Date.now()}`,
        jobCardId: h.job_card_id,
        previousStatus: h.previous_status,
        newStatus: h.new_status,
        actionType: h.action_type || 'STATUS_CHANGE',
        changedById: h.changed_by_id,
        changedByName: h.changed_by_name || 'System',
        changedByRole: h.changed_by_role,
        notes: h.notes,
        metadata: h.metadata,
        createdAt: h.created_at || new Date().toISOString()
      }));
      saveJobCardHistoryRecords(supaHistory);
    }

    // 10. INVENTORY ITEMS (Chunked Fetch)
    const { data: invItems, error: invErr } = await fetchTableInChunks<any>(client, 'inventory_items', { chunkSize: 100 });
    if (invErr) {
      if (invErr.code === '42P01') missingTables.push('inventory_items');
    } else if (invItems !== null) {
      const supaInventory: InventoryItem[] = invItems.map((i: any) => ({
        id: i.id,
        name: i.name,
        partNumber: i.part_number,
        category: i.category,
        stockQuantity: i.stock_quantity || 0,
        unit: i.unit || 'Pcs',
        minStockAlert: i.min_stock_alert || 5,
        unitCost: i.unit_cost || 0,
        sellingPrice: i.selling_price || 0,
        supplierVendorId: i.supplier_vendor_id,
        supplierVendorName: i.supplier_vendor_name,
        shelfLocation: i.shelf_location,
        workshopId: i.workshop_id,
        workshopName: i.workshop_name,
        lastRestockedAt: i.last_restocked_at
      }));
      saveInventoryItems(supaInventory);
    }

    // 11. DELIVERY RECORDS (Chunked Fetch)
    const { data: deliveries, error: delErr } = await fetchTableInChunks<any>(client, 'delivery_records', { chunkSize: 100 });
    if (delErr) {
      if (delErr.code === '42P01') missingTables.push('delivery_records');
    } else if (deliveries !== null) {
      const supaDeliveries: DeliveryRecord[] = deliveries.map((d: any) => ({
        id: d.id,
        jobCardId: d.job_card_id,
        vehicleReg: d.vehicle_reg,
        customerName: d.customer_name,
        customerPhone: d.customer_phone,
        deliveryBoyId: d.delivery_boy_id,
        deliveryBoyName: d.delivery_boy_name,
        deliveryBoyPhone: d.delivery_boy_phone,
        type: d.type || 'DELIVERY',
        pickupAddress: d.pickup_address,
        deliveryAddress: d.delivery_address,
        status: d.status || 'ASSIGNED',
        totalAmountDue: d.total_amount_due || 0,
        paymentStatus: d.payment_status || 'PENDING',
        paymentMethod: d.payment_method,
        collectedAt: d.collected_at,
        currentLat: d.current_lat,
        currentLng: d.current_lng,
        destinationLat: d.destination_lat,
        destinationLng: d.destination_lng,
        etaMinutes: d.eta_minutes || 20,
        notes: d.notes,
        updatedAt: d.updated_at
      }));
      saveDeliveries(supaDeliveries);
    }

    // 12. PURCHASE ORDERS (Chunked Fetch)
    const { data: purchaseOrders, error: poErr } = await fetchTableInChunks<any>(client, 'purchase_orders', { chunkSize: 100 });
    if (poErr) {
      if (poErr.code === '42P01') missingTables.push('purchase_orders');
    } else if (purchaseOrders !== null) {
      const supaPOs: PurchaseOrder[] = purchaseOrders.map((p: any) => ({
        id: p.id,
        jobCardId: p.job_card_id,
        vehicleReg: p.vehicle_reg,
        vendorId: p.vendor_id,
        vendorName: p.vendor_name,
        category: p.category,
        itemDescription: p.item_description,
        amount: p.amount || 0,
        status: p.status || 'ISSUED',
        createdAt: p.created_at
      }));
      savePurchaseOrders(supaPOs);
    }

    // 13. WORKSHOP EXPENSES (Chunked Fetch)
    const { data: expenses, error: expErr } = await fetchTableInChunks<any>(client, 'workshop_expenses', { chunkSize: 100 });
    if (expErr) {
      if (expErr.code === '42P01') missingTables.push('workshop_expenses');
    } else if (expenses !== null) {
      const supaExpenses: WorkshopExpense[] = expenses.map((e: any) => ({
        id: e.id,
        title: e.title,
        category: e.category,
        amount: e.amount || 0,
        date: e.date || new Date().toISOString().split('T')[0],
        workshopId: e.workshop_id,
        workshopName: e.workshop_name,
        paymentMode: e.payment_mode || 'UPI',
        paidByName: e.paid_by_name || 'Staff',
        vendorName: e.vendor_name,
        receiptNumber: e.receipt_number,
        notes: e.notes,
        isApproved: e.is_approved ?? true,
        approvedByName: e.approved_by_name,
        createdAt: e.created_at
      }));
      saveWorkshopExpenses(supaExpenses);
    }

    // 14. ATTENDANCE RECORDS (Chunked Fetch)
    const { data: attendanceRows, error: attErr } = await fetchTableInChunks<any>(client, 'attendance_records', { chunkSize: 100 });
    if (attErr) {
      if (attErr.code === '42P01') missingTables.push('attendance_records');
    } else if (attendanceRows !== null) {
      const supaAttendance: AttendanceRecord[] = attendanceRows.map((a: any) => ({
        id: a.id,
        employeeId: a.employee_id,
        date: a.date,
        status: a.status,
        clockInTime: a.check_in_time || a.clock_in_time,
        clockOutTime: a.check_out_time || a.clock_out_time,
        clockInLocation: a.clock_in_location,
        clockOutLocation: a.clock_out_location,
        photoUrl: a.photo_url
      }));
      const currentAtt = getAttendances();
      const mergedAtt = [...supaAttendance];
      for (const loc of currentAtt) {
        if (!mergedAtt.some(m => m.id === loc.id)) {
          mergedAtt.push(loc);
        }
      }
      saveAttendances(mergedAtt, true);
    }

    // 15. SALARY RECORDS (Chunked Fetch)
    const { data: salaryRows, error: salErr } = await fetchTableInChunks<any>(client, 'salary_records', { chunkSize: 100 });
    if (salErr) {
      if (salErr.code === '42P01') missingTables.push('salary_records');
    } else if (salaryRows !== null) {
      const supaSalaries: SalaryRecord[] = salaryRows.map((s: any) => ({
        id: s.id,
        employeeId: s.employee_id,
        month: s.month,
        baseSalary: s.base_salary || 0,
        bonuses: s.bonus || s.bonuses || 0,
        deductions: s.deductions || 0,
        netPay: s.net_salary || s.net_pay || 0,
        status: s.status || 'PENDING',
        transferDate: s.payment_date || s.transfer_date
      }));
      const currentSal = getSalaries();
      const mergedSal = [...supaSalaries];
      for (const loc of currentSal) {
        if (!mergedSal.some(m => m.id === loc.id)) {
          mergedSal.push(loc);
        }
      }
      saveSalaries(mergedSal, true);
    }

    // Automatically push merged dataset back to Supabase in background
    pushLocalDataToSupabase().catch(pushErr => {
      console.warn('[SYNC_TRACE] Background pushLocalDataToSupabase error after sync:', pushErr);
    });

    if (missingTables.length > 0) {
      console.warn(`[SYNC_TRACE] Database tables missing: ${missingTables.join(', ')}. Run SQL migration script if needed.`);
    }
  } catch (err: any) {
    console.error('Initial sync failed', err);
    errors.push(err.message || String(err));
  }

  return {
    success: errors.length === 0,
    isConfigured: true,
    missingTables,
    employeesSynced,
    citiesSynced,
    workshopsSynced,
    vendorsSynced,
    jobCardsSynced,
    errors
  };
}

export async function pushLocalDataToSupabase(): Promise<{
  success: boolean;
  message: string;
  details: { cities: number; workshops: number; employees: number; vendors: number; jobCards: number };
  errors: string[];
}> {
  const cities = getCities();
  const workshops = getWorkshops();
  const employees = getAllEmployees();
  const vendors = getVendors();
  const jobCards = getAllJobCards();
  const checkIns = getVehicleCheckIns();

  const storePayload = {
    employees,
    jobCards,
    cities,
    workshops,
    vendors,
    vehicleCheckIns: checkIns,
    standardJobs: getStandardJobs(),
    jobCardHistory: getJobCardHistoryRecords(),
    inventoryItems: getInventoryItems(),
    deliveryRecords: getDeliveries(),
    purchaseOrders: getPurchaseOrders(),
    workshopExpenses: getWorkshopExpenses(),
    attendanceRecords: getAttendances(),
    salaryRecords: getSalaries()
  };

  const localSignature = JSON.stringify(storePayload);
  if (localSignature === lastPushedLocalStoreSignature) {
    return {
      success: true,
      message: 'Local store unchanged, push skipped to conserve battery.',
      details: { cities: cities.length, workshops: workshops.length, employees: employees.length, vendors: vendors.length, jobCards: jobCards.length },
      errors: []
    };
  }
  lastPushedLocalStoreSignature = localSignature;

  const client = getSupabaseClient();
  if (!client) {
    return {
      success: false,
      message: 'Supabase is not connected.',
      details: { cities: cities.length, workshops: workshops.length, employees: employees.length, vendors: vendors.length, jobCards: jobCards.length },
      errors: ['Database not connected']
    };
  }

  const errors: string[] = [];
  let cPushed = 0;
  let wPushed = 0;
  let ePushed = 0;
  let vPushed = 0;
  let jcPushed = 0;

  // Push Cities
  for (const c of cities) {
    const { error } = await client.from('cities').upsert({
      id: c.id,
      name: c.name,
      state: c.state || '',
      latitude: c.latitude ?? null,
      longitude: c.longitude ?? null,
      service_radius_km: c.serviceRadiusKm ?? 50,
      is_active: c.isActive ?? true,
      updated_at: new Date().toISOString(),
    });
    if (error) errors.push(`Cities table error (${c.name}): ${error.message}`);
    else cPushed++;
  }

  // Push Workshops
  for (const w of workshops) {
    const fullPayload = {
      id: w.id,
      name: w.name,
      city_id: w.cityId,
      city_name: w.cityName,
      code: w.code || 'WS',
      address: w.address || '',
      phone: w.phone || '',
      is_cars24_partner: w.isCars24Partner ?? false,
      manager_name: w.managerName || '',
    };
    let { error } = await client.from('workshops').upsert(fullPayload);

    if (error && (error.message?.includes('is_cars24_partner') || error.message?.includes('manager_name') || error.message?.includes('schema cache'))) {
      const fallbackPayload = {
        id: w.id,
        name: w.name,
        city_id: w.cityId,
        city_name: w.cityName,
        code: w.code || 'WS',
        address: w.address || '',
        phone: w.phone || '',
      };
      const res = await client.from('workshops').upsert(fallbackPayload);
      error = res.error;
    }

    if (error) errors.push(`Workshops table error (${w.name}): ${error.message}`);
    else wPushed++;
  }

  // Push Employees
  for (const e of employees) {
    let { error } = await client.from('employees').upsert({
      id: e.id,
      name: e.name,
      role: e.role,
      phone: e.phone,
      email: e.email || `${e.id}@workshop.fixocar.com`,
      specialized_team: e.specializedTeam,
      status: e.status || 'AVAILABLE',
      active_jobs_count: e.activeJobsCount || 0,
      avatar_url: e.avatarUrl,
      login_id: e.loginId,
      password_hash: null,
      base_salary: e.baseSalary || 0,
      employment_type: e.employmentType || 'PAYROLL',
      city_id: e.cityId || null,
      city_name: e.cityName || null,
      workshop_id: e.workshopId || null,
      workshop_name: e.workshopName || null,
      updated_at: new Date().toISOString()
    });

    if (error && (error.message?.includes('foreign key') || error.message?.includes('fk_employees') || error.message?.includes('schema cache'))) {
      const fb = await client.from('employees').upsert({
        id: e.id,
        name: e.name,
        role: e.role,
        phone: e.phone,
        email: e.email || `${e.id}@workshop.fixocar.com`,
        specialized_team: e.specializedTeam,
        status: e.status || 'AVAILABLE',
        active_jobs_count: e.activeJobsCount || 0,
        avatar_url: e.avatarUrl,
        login_id: e.loginId,
        password_hash: null,
        base_salary: e.baseSalary || 0,
        employment_type: e.employmentType || 'PAYROLL',
        city_id: e.cityId || null,
        city_name: e.cityName || null,
        workshop_id: e.workshopId || null,
        workshop_name: e.workshopName || null,
        updated_at: new Date().toISOString()
      });
      error = fb.error;
    }

    if (error) errors.push(`Employees table error (${e.name}): ${error.message}`);
    else ePushed++;
  }

  // Push Vendors
  for (const v of vendors) {
    const { error } = await client.from('vendors').upsert({
      id: v.id,
      name: v.name,
      category: v.category,
      contact_person: v.contactPerson,
      phone: v.phone,
      email: v.email,
      address: v.address,
      outstanding_balance: v.outstandingBalance,
      rating: v.rating,
    });
    if (error) errors.push(`Vendors table error (${v.name}): ${error.message}`);
    else vPushed++;
  }

  // Push Job Cards & Tasks
  for (const card of jobCards) {
    const fullPayload = {
      id: card.id,
      registration_number: card.vehicle?.registrationNumber || 'UNKNOWN',
      vehicle_make: card.vehicle?.make || 'Vehicle',
      vehicle_model: card.vehicle?.model || '',
      vehicle_year: card.vehicle?.year || 2022,
      vehicle_color: card.vehicle?.color || 'Standard',
      vehicle_vin: card.vehicle?.vin || '',
      fuel_level: card.vehicle?.fuelLevel || 50,
      mileage: card.vehicle?.mileage || 0,
      customer_name: card.customer?.name || 'Customer',
      customer_phone: card.customer?.phone || '',
      customer_email: card.customer?.email || '',
      customer_address: card.customer?.address || '',
      status: card.status || 'CREATED',
      service_type: card.serviceType || 'CUSTOM_REPAIR',
      package_name: card.packageName || null,
      floor_manager_id: card.floorManagerId || null,
      floor_manager_name: card.floorManagerName || null,
      city_id: card.cityId || null,
      city_name: card.cityName || null,
      workshop_id: card.workshopId || null,
      workshop_name: card.workshopName || null,
      is_cars24: card.isCars24 || false,
      cars24_ref_no: card.cars24RefNo || null,
      pickup_requested: card.pickupRequested || false,
      delivery_requested: card.deliveryRequested || false,
      discount: card.discount || 0,
      tax_rate: card.taxRate || 18,
      advance_paid: card.advancePaid || 0,
      qc_passed: card.qcPassed || false,
      qc_notes: card.qcNotes || null,
      bay_name: card.bayName || null,
      next_service_due_date: card.nextServiceDueDate || null,
      insurance_company: card.insuranceCompany || null,
      policy_number: card.policyNumber || null,
      claim_number: card.claimNumber || null,
      surveyor_name: card.surveyorName || null,
      surveyor_status: card.surveyorStatus || null,
      deductible_amount: card.deductibleAmount != null ? card.deductibleAmount : null,
      updated_at: new Date().toISOString()
    };

    let { error } = await client.from('job_cards').upsert(fullPayload);

    if (error && (error.message?.includes('foreign key') || error.message?.includes('fk_job_cards') || error.message?.includes('schema cache'))) {
      const fallbackPayload = {
        ...fullPayload,
        floor_manager_id: null,
        city_id: null,
        workshop_id: null
      };
      const res = await client.from('job_cards').upsert(fallbackPayload);
      error = res.error;
    }

    if (Array.isArray(card.tasks) && card.tasks.length > 0) {
      for (const t of card.tasks) {
        if (!t || !t.id || isTaskIdDeleted(t.id)) continue;
        const encodedNotes = serializeTaskMetaToNotes(t);
        const parsedCompleted = t.completedAt ? new Date(t.completedAt) : null;
        const isoCompletedAt = parsedCompleted && !isNaN(parsedCompleted.getTime())
          ? parsedCompleted.toISOString()
          : (t.status === 'COMPLETED' ? new Date().toISOString() : null);
        const baseTaskPayload = {
          id: t.id,
          job_card_id: card.id,
          title: t.title || t.notes || 'Task',
          category: t.category || 'REPAIR',
          assigned_to_id: t.assignedToId || null,
          assigned_to_name: t.assignedToName || null,
          assigned_type: t.assignedType || 'EMPLOYEE',
          estimated_cost: t.estimatedCost || 0,
          customer_price: t.customerPrice || t.estimatedCost || 0,
          status: t.status || 'PENDING',
          requires_customer_approval: t.requiresCustomerApproval || false,
          is_customer_approved: t.isCustomerApproved !== undefined ? t.isCustomerApproved : null,
          rejection_reason: t.rejectionReason || null,
          notes: encodedNotes || null,
          completed_at: isoCompletedAt
        };
        const cleanAddPhoto = (t.additionalWorkPhotoUrl && !t.additionalWorkPhotoUrl.startsWith('data:')) ? t.additionalWorkPhotoUrl : null;
        const cleanAddVideo = (t.additionalWorkVideoUrl && !t.additionalWorkVideoUrl.startsWith('data:')) ? t.additionalWorkVideoUrl : null;
        const cleanReqs = Array.isArray(t.requisitions)
          ? t.requisitions.map(r => ({
              ...r,
              photoUrl: r.photoUrl && r.photoUrl.startsWith('data:') ? undefined : r.photoUrl,
              videoUrl: r.videoUrl && r.videoUrl.startsWith('data:') ? undefined : r.videoUrl
            }))
          : null;
        const { error: taskUpsertErr } = await client.from('job_tasks').upsert({
          ...baseTaskPayload,
          is_additional_work: Boolean(t.isAdditionalWork),
          approval_status: t.approvalStatus || null,
          additional_work_requested_by: t.additionalWorkRequestedBy || null,
          additional_work_requested_at: t.additionalWorkRequestedAt || null,
          additional_work_photo_url: cleanAddPhoto,
          additional_work_video_url: cleanAddVideo,
          linked_requisition_id: t.linkedRequisitionId || null,
          requisitions: cleanReqs
        });
        if (taskUpsertErr) {
          await client.from('job_tasks').upsert(baseTaskPayload);
        }
      }
    }

    if (error) errors.push(`Job Cards table error (${card.id}): ${error.message}`);
    else jcPushed++;
  }

  // Push Vehicle Check-Ins (Gate Pass)
  let vciPushed = 0;
  for (const ci of checkIns) {
    const parsedOut = ci.checkedOutAt ? new Date(ci.checkedOutAt) : null;
    const isoOut = parsedOut && !isNaN(parsedOut.getTime())
      ? parsedOut.toISOString()
      : (ci.status === 'CHECKED_OUT' ? new Date().toISOString() : null);
    const parsedIn = ci.checkedInAt ? new Date(ci.checkedInAt) : null;
    const isoIn = parsedIn && !isNaN(parsedIn.getTime())
      ? parsedIn.toISOString()
      : new Date().toISOString();

    const { error } = await client.from('vehicle_check_ins').upsert({
      id: ci.id,
      registration_number: ci.registrationNumber,
      make: ci.make,
      model: ci.model,
      variant: ci.variant,
      fuel_type: ci.fuelType,
      color: ci.color,
      fuel_level: ci.fuelLevel,
      mileage: ci.mileage,
      is_cars24: ci.isCars24,
      cars24_ref_no: ci.cars24RefNo,
      customer_name: ci.customerName,
      customer_phone: ci.customerPhone,
      workshop_id: ci.workshopId || null,
      check_in_time: isoIn,
      check_in_driver_name: ci.checkInDriverName,
      check_in_driver_phone: ci.checkInDriverPhone,
      driver_photo_url: ci.checkInPhotoWithDriverUrl,
      check_in_notes: ci.checkInNotes,
      status: ci.status,
      job_card_id: ci.jobCardId,
      check_out_time: isoOut,
      check_out_driver_name: ci.checkOutDriverName || null,
      check_out_driver_phone: ci.checkOutDriverPhone || null,
      check_out_driver_photo_url: ci.checkOutPhotoWithDriverUrl || null
    });
    if (error) errors.push(`Vehicle Check-ins table error (${ci.id}): ${error.message}`);
    else vciPushed++;
  }

  // Push Car Models & Variants
  const carModelsList = getCarModels();
  let cmPushed = 0;
  for (const m of carModelsList) {
    const { error } = await client.from('car_models').upsert({
      id: m.id,
      make: m.make,
      model: m.model,
      category: m.category,
      fuel_types: m.fuelTypes,
      variants: m.variants || [],
      engine_oil_spec: m.engineOilSpec || '',
      coolant_spec: m.coolantSpec || '',
      recommended_psi: m.recommendedPsi || '',
      notes: m.notes || '',
      updated_at: new Date().toISOString()
    });
    if (error) errors.push(`Car Models table error (${m.make} ${m.model}): ${error.message}`);
    else cmPushed++;
  }

  // Push Standard Jobs
  const stdJobsList = getStandardJobs();
  const deletedJobIds = getDeletedStandardJobIds();

  if (deletedJobIds.length > 0) {
    await client.from('standard_jobs').delete().in('id', deletedJobIds);
  }

  const { data: remoteJobRows } = await client.from('standard_jobs').select('id');
  if (remoteJobRows && remoteJobRows.length > 0) {
    const localIds = new Set(stdJobsList.map(j => j.id));
    const orphanIds = remoteJobRows
      .filter((r: any) => !localIds.has(r.id) || deletedJobIds.includes(r.id))
      .map((r: any) => r.id);
    if (orphanIds.length > 0) {
      await client.from('standard_jobs').delete().in('id', orphanIds);
    }
  }

  let sjPushed = 0;
  for (const j of stdJobsList) {
    if (!deletedJobIds.includes(j.id)) {
      const { error } = await client.from('standard_jobs').upsert({
        id: j.id,
        title: j.title,
        category: j.category,
        hsn_sac_code: j.hsnSacCode || '998729',
        default_price: j.retailPrice || 0,
        retail_price: j.retailPrice || 0,
        cars24_price: j.cars24Price || 0,
        is_contract_basis: j.isContractBasis || false,
        painter_payout: j.painterPayout || j.retailPainterPayout || 0,
        denter_payout: j.denterPayout || j.retailDenterPayout || 0,
        contractor_payout: j.contractorPayout || j.retailContractorPayout || 0,
        estimated_hours: j.estimatedHours || 1.0,
        description: j.description || '',
        requires_customer_approval: j.requiresCustomerApproval || false,
        gst_rate: j.gstRate ?? 18,
        is_active: j.isActive ?? true,
        show_on_website: j.showOnWebsite ?? true,
        is_featured: j.isFeatured ?? false,
        included_features: Array.isArray(j.includedFeatures) ? j.includedFeatures : [],
      });
      if (error) errors.push(`Standard Jobs table error (${j.title}): ${error.message}`);
      else sjPushed++;
    }
  }

  // Push Job Card History
  const historyList = getJobCardHistoryRecords();
  for (const h of historyList) {
    await client.from('job_card_history').upsert({
      id: h.id,
      job_card_id: h.jobCardId,
      previous_status: h.previousStatus || null,
      new_status: h.newStatus,
      action_type: h.actionType || 'STATUS_CHANGE',
      changed_by_id: h.changedById || null,
      changed_by_name: h.changedByName || 'System',
      changed_by_role: h.changedByRole || null,
      notes: h.notes || null,
      created_at: h.createdAt
    });
  }

  // Push Inventory Items
  const inventoryList = getInventoryItems();
  for (const item of inventoryList) {
    await client.from('inventory_items').upsert({
      id: item.id,
      name: item.name,
      part_number: item.partNumber,
      category: item.category,
      stock_quantity: item.stockQuantity || 0,
      unit: item.unit || 'Pcs',
      min_stock_alert: item.minStockAlert || 5,
      unit_cost: item.unitCost || 0,
      selling_price: item.sellingPrice || 0,
      supplier_vendor_id: item.supplierVendorId || null,
      supplier_vendor_name: item.supplierVendorName || null,
      shelf_location: item.shelfLocation || null,
      workshop_id: item.workshopId || null,
      workshop_name: item.workshopName || null,
      last_restocked_at: item.lastRestockedAt || new Date().toISOString()
    });
  }

  // Push Delivery Records
  const deliveriesList = getDeliveries();
  for (const del of deliveriesList) {
    await client.from('delivery_records').upsert({
      id: del.id,
      job_card_id: del.jobCardId,
      vehicle_reg: del.vehicleReg,
      customer_name: del.customerName,
      customer_phone: del.customerPhone,
      delivery_boy_id: del.deliveryBoyId || null,
      delivery_boy_name: del.deliveryBoyName || null,
      delivery_boy_phone: del.deliveryBoyPhone || null,
      type: del.type || 'DELIVERY',
      pickup_address: del.pickupAddress || null,
      delivery_address: del.deliveryAddress || null,
      status: del.status || 'ASSIGNED',
      total_amount_due: del.totalAmountDue || 0,
      payment_status: del.paymentStatus || 'PENDING',
      payment_method: del.paymentMethod || null,
      collected_at: del.collectedAt || null,
      current_lat: del.currentLat || null,
      current_lng: del.currentLng || null,
      destination_lat: del.destinationLat || null,
      destination_lng: del.destinationLng || null,
      eta_minutes: del.etaMinutes || 20,
      notes: del.notes || null,
      updated_at: (del as any).updatedAt || new Date().toISOString()
    });
  }

  // Push Purchase Orders
  const poList = getPurchaseOrders();
  for (const po of poList) {
    await client.from('purchase_orders').upsert({
      id: po.id,
      job_card_id: po.jobCardId,
      vehicle_reg: po.vehicleReg,
      vendor_id: po.vendorId,
      vendor_name: po.vendorName,
      category: po.category,
      item_description: po.itemDescription,
      amount: po.amount || 0,
      status: po.status || 'ISSUED',
      created_at: po.createdAt
    });
  }

  // Push Workshop Expenses
  const expList = getWorkshopExpenses();
  for (const exp of expList) {
    await client.from('workshop_expenses').upsert({
      id: exp.id,
      title: exp.title,
      category: exp.category,
      amount: exp.amount || 0,
      date: exp.date || new Date().toISOString().split('T')[0],
      workshop_id: exp.workshopId || null,
      workshop_name: exp.workshopName || null,
      payment_mode: exp.paymentMode || 'UPI',
      paid_by_name: exp.paidByName || 'Staff',
      vendor_name: exp.vendorName || null,
      receipt_number: exp.receiptNumber || null,
      notes: exp.notes || null,
      is_approved: exp.isApproved ?? true,
      approved_by_name: exp.approvedByName || null,
      created_at: exp.createdAt
    });
  }

  // Push Attendance Records
  const attList = getAttendances();
  for (const att of attList) {
    await client.from('attendance_records').upsert({
      id: att.id,
      employee_id: att.employeeId,
      date: att.date,
      status: att.status,
      check_in_time: att.clockInTime || null,
      check_out_time: att.clockOutTime || null
    });
  }

  // Push Salary Records
  const salList = getSalaries();
  for (const sal of salList) {
    await client.from('salary_records').upsert({
      id: sal.id,
      employee_id: sal.employeeId,
      month: sal.month,
      base_salary: sal.baseSalary || 0,
      bonus: sal.bonuses || 0,
      deductions: sal.deductions || 0,
      net_salary: sal.netPay || 0,
      status: sal.status || 'PENDING',
      payment_date: sal.transferDate || null
    });
  }

  const isSuccess = errors.length === 0;
  return {
    success: isSuccess,
    message: isSuccess
      ? `Successfully pushed ${cPushed} cities, ${wPushed} workshops, ${ePushed} employees, ${vPushed} vendors, ${jcPushed} job cards, ${vciPushed} gate pass check-ins, ${cmPushed} car models, ${sjPushed} standard jobs to Supabase database!`
      : `Pushed ${cPushed} cities, ${wPushed} workshops, ${ePushed} employees, ${cmPushed} car models (${errors.length} failed). Please check if tables exist.`,
    details: { cities: cPushed, workshops: wPushed, employees: ePushed, vendors: vPushed, jobCards: jcPushed },
    errors
  };
}

export interface AuthDiagnosticReport {
  timestamp: string;
  isConfigured: boolean;
  supabaseUrl: string | null;
  hasServiceRoleKey: boolean;
  serviceKeyRole: 'service_role' | 'anon' | 'unknown' | 'none';
  authServiceAvailable: boolean;
  canWriteToAuthUsers: boolean;
  userCountInAuthUsers: number | null;
  details: string[];
  recommendations: string[];
}

/**
 * Diagnostic tool function that checks the connection to Supabase specifically for authentication service availability.
 * Verifies whether the 'service_role' key has sufficient permissions to write to the 'auth.users' table,
 * logs a detailed diagnostic report to the console, and returns the report.
 */
export async function checkAuthServiceConnection(): Promise<AuthDiagnosticReport> {
  const timestamp = new Date().toISOString();
  const details: string[] = [];
  const recommendations: string[] = [];

  // 1. Fetch current configuration
  const serverConfig = await fetchServerSupabaseConfig().catch(() => null);
  const localConfig = getStoredSupabaseConfig();

  const supabaseUrl = serverConfig?.supabaseUrl || localConfig.supabaseUrl || null;
  const hasServiceRoleKey = Boolean(serverConfig?.hasServerServiceKey);

  details.push(`[${timestamp}] Starting Supabase Authentication Service Diagnostic...`);

  if (!supabaseUrl) {
    details.push('❌ Supabase URL is missing or not configured.');
    recommendations.push('Configure your Supabase Project URL via VITE_SUPABASE_URL or Database Settings.');

    const report: AuthDiagnosticReport = {
      timestamp,
      isConfigured: false,
      supabaseUrl: null,
      hasServiceRoleKey: false,
      serviceKeyRole: 'none',
      authServiceAvailable: false,
      canWriteToAuthUsers: false,
      userCountInAuthUsers: null,
      details,
      recommendations
    };

    logConsoleReport(report);
    return report;
  }

  details.push(`✅ Supabase Endpoint URL: ${supabaseUrl}`);

  const serviceKeyRole: 'service_role' | 'anon' | 'unknown' | 'none' = hasServiceRoleKey ? 'service_role' : 'none';
  if (!hasServiceRoleKey) {
    details.push('⚠️ Server-side SUPABASE_SERVICE_ROLE_KEY is not configured. Admin auth.users operations are disabled.');
    recommendations.push('Set SUPABASE_SERVICE_ROLE_KEY on the backend server environment (never in browser code).');
  } else {
    details.push('✅ Backend server reports SUPABASE_SERVICE_ROLE_KEY is configured.');
  }

  let authServiceAvailable = false;
  let canWriteToAuthUsers = false;
  let userCountInAuthUsers: number | null = null;

  // 2. Test server-side diagnostic endpoint (uses server env credentials only)
  try {
    const res = await fetch('/api/supabase/admin/diagnose-sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });

    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data && (data.success || data.isConfigured)) {
        authServiceAvailable = true;
        canWriteToAuthUsers = Boolean(data.canQueryAuthUsers);
        if (typeof data.authUsersCount === 'number') {
          userCountInAuthUsers = data.authUsersCount;
        }
        details.push('✅ Connection test to server Supabase API successful.');
      }
      if (Array.isArray(data?.warnings)) {
        details.push(...data.warnings.map((w: string) => `⚠️ ${w}`));
      }
      if (Array.isArray(data?.recommendations)) {
        recommendations.push(...data.recommendations);
      }
    } else {
      details.push(`⚠️ Backend diagnostic endpoint returned HTTP ${res.status}.`);
    }
  } catch (err: any) {
    details.push(`⚠️ Backend diagnostic check failed: ${err.message}`);
  }

  if (!canWriteToAuthUsers && recommendations.length === 0) {
    recommendations.push('Ensure SUPABASE_SERVICE_ROLE_KEY is configured on the server and Email Auth is enabled in Supabase Dashboard.');
  }

  const report: AuthDiagnosticReport = {
    timestamp,
    isConfigured: true,
    supabaseUrl,
    hasServiceRoleKey,
    serviceKeyRole,
    authServiceAvailable,
    canWriteToAuthUsers,
    userCountInAuthUsers,
    details,
    recommendations
  };

  logConsoleReport(report);
  return report;
}

function logConsoleReport(report: AuthDiagnosticReport) {
  console.group('%c 🔐 Supabase Auth Service Diagnostic Report', 'background: #0f172a; color: #38bdf8; font-weight: bold; padding: 6px 12px; border-radius: 6px;');
  console.log(`%cTimestamp:%c ${report.timestamp}`, 'font-weight: bold', 'color: #94a3b8');
  console.log(`%cSupabase URL:%c ${report.supabaseUrl || 'N/A'}`, 'font-weight: bold', 'color: #cbd5e1');
  console.log(`%cService Role Key:%c ${report.hasServiceRoleKey ? `Present (${report.serviceKeyRole})` : 'Missing'}`, 'font-weight: bold', report.hasServiceRoleKey && report.serviceKeyRole === 'service_role' ? 'color: #4ade80' : 'color: #f87171');
  console.log(`%cAuth Service Status:%c ${report.authServiceAvailable ? 'ONLINE ✅' : 'OFFLINE / UNREACHABLE ❌'}`, 'font-weight: bold', report.authServiceAvailable ? 'color: #4ade80' : 'color: #f87171');
  console.log(`%cWrite Permission ('auth.users'):%c ${report.canWriteToAuthUsers ? 'GRANTED ✅' : 'DENIED ❌'}`, 'font-weight: bold', report.canWriteToAuthUsers ? 'color: #4ade80' : 'color: #f87171');
  if (report.userCountInAuthUsers !== null) {
    console.log(`%cTotal Registered Auth Users:%c ${report.userCountInAuthUsers}`, 'font-weight: bold', 'color: #a78bfa');
  }

  console.group('%c Diagnostic Log Details:', 'color: #38bdf8; font-weight: bold');
  report.details.forEach(line => console.log(line));
  console.groupEnd();

  if (report.recommendations.length > 0) {
    console.group('%c Recommendations / Required Actions:', 'color: #fbbf24; font-weight: bold');
    report.recommendations.forEach(rec => console.log(`• ${rec}`));
    console.groupEnd();
  }

  console.groupEnd();
}

// Bind to window for instant dev console invocation
if (typeof window !== 'undefined') {
  (window as any).checkAuthServiceConnection = checkAuthServiceConnection;
}
