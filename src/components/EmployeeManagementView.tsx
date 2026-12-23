import React, { useState, useEffect, useMemo } from 'react';
import { UserRole, Employee, AttendanceRecord, SalaryRecord, SpecializedTeam, Workshop } from '../types';
import { 
  getEmployees, saveEmployeeAsync, deleteEmployeeAsync,
  getAttendances, createAttendance,
  getSalaries, createSalaryRecord, updateSalaryStatus,
  getWorkshops, subscribeToStore, getAuthUser, dispatchToastNotification
} from '../lib/storage';
import { getSupabaseClient } from '../lib/supabaseClient';
import {
  isAdminRole,
  isManagerRole,
  canManageEmployees,
  canDeleteEmployee,
  canEditEmployee,
  getAssignableRoles,
  getVisibleEmployees,
  getScopedWorkshops,
  ROLE_DESCRIPTIONS
} from '../lib/rbac';
import { RoleBadge } from './RoleBadge';
import { syncAllEmployeesToSupabase } from '../lib/supabaseClient';
import { syncFromSupabase } from '../lib/syncService';
import { SupabaseSettingsModal } from './SupabaseSettingsModal';
import { 
  Users, UserPlus, Save, Trash2, Edit2, Key, CheckCircle, 
  MapPin, DollarSign, Clock, Lock, Building2, AlertTriangle, Database, RefreshCw, Stethoscope, ShieldCheck, Info
} from 'lucide-react';

interface EmployeeManagementProps {
  currentRole: UserRole;
}

export function EmployeeManagementView({ currentRole }: EmployeeManagementProps) {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [attendances, setAttendances] = useState<AttendanceRecord[]>([]);
  const [salaries, setSalaries] = useState<SalaryRecord[]>([]);
  const [workshops, setWorkshops] = useState<Workshop[]>([]);
  const [isSyncingSupabase, setIsSyncingSupabase] = useState(false);
  const [supabaseSyncNotice, setSupabaseSyncNotice] = useState<string | null>(null);
  const [isSupabaseModalOpen, setIsSupabaseModalOpen] = useState(false);
  const [showRoleGuide, setShowRoleGuide] = useState(false);
  const [workshopFilter, setWorkshopFilter] = useState<string>('ALL');
  const [isSavingEmployee, setIsSavingEmployee] = useState(false);
  const [saveEmployeeError, setSaveEmployeeError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'DIRECTORY' | 'ATTENDANCE' | 'PAYROLL'>('DIRECTORY');
  const [employmentFilter, setEmploymentFilter] = useState<'ALL' | 'PAYROLL' | 'CONTRACT'>('ALL');
  
  // Create/Edit employee state
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [isNewEmployee, setIsNewEmployee] = useState(false);

  // Attendance state
  const [markingAttendance, setMarkingAttendance] = useState<boolean>(false);

  const authUser = getAuthUser();
  const actorWorkshopId = authUser?.workshopId || '';
  const isAdmin = isAdminRole(currentRole);
  const isManager = isManagerRole(currentRole);
  const canManage = canManageEmployees(currentRole);
  const assignableRoles = useMemo(() => getAssignableRoles(currentRole), [currentRole]);
  const scopedWorkshops = useMemo(
    () => getScopedWorkshops(currentRole, actorWorkshopId, workshops),
    [currentRole, actorWorkshopId, workshops]
  );
  const visibleEmployees = useMemo(() => {
    const base = getVisibleEmployees(currentRole, actorWorkshopId, employees);
    if (isAdmin && workshopFilter !== 'ALL') {
      return base.filter(e => e.workshopId === workshopFilter);
    }
    return base;
  }, [currentRole, actorWorkshopId, employees, isAdmin, workshopFilter]);
  const managerWorkshop = useMemo(
    () => workshops.find(w => w.id === actorWorkshopId) || null,
    [workshops, actorWorkshopId]
  );

  useEffect(() => {
    refreshData();
    syncFromSupabase().then(() => refreshData()).catch(() => {});
    const unsubscribe = subscribeToStore(refreshData);
    return () => { unsubscribe(); };
  }, []);

  const refreshData = () => {
    setEmployees(getEmployees());
    setAttendances(getAttendances());
    setSalaries(getSalaries());
    setWorkshops(getWorkshops());
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmployee) return;

    const draft: Employee = { ...editingEmployee };

    // Enforce RBAC role restrictions before saving
    if (!assignableRoles.includes(draft.role)) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Permission Denied',
        message: 'You are not allowed to assign this role.'
      });
      return;
    }

    // Managers can ONLY create/edit employees strictly inside their own workshop
    if (isManager) {
      if (!actorWorkshopId) {
        dispatchToastNotification({
          type: 'WARNING',
          title: 'Workshop Not Assigned',
          message: 'Your manager account must be linked to a workshop before adding staff.'
        });
        return;
      }
      draft.workshopId = actorWorkshopId;
    }

    if (!isNewEmployee && !canEditEmployee(currentRole, actorWorkshopId, draft)) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Permission Denied',
        message: 'You can only edit staff belonging to your assigned workshop.'
      });
      return;
    }

    // Ensure work email address is set properly
    if (!draft.email) {
      const cleanName = (draft.name || 'staff').toLowerCase().replace(/\s+/g, '.');
      draft.email = `${cleanName}@fixocar.com`;
    }
    draft.loginId = draft.email;

    // Super Admins don't need a specific workshop assignment
    if (draft.role === 'SUPER_ADMIN' && (!draft.workshopId || draft.workshopId === '')) {
      draft.workshopName = 'Global Oversight (All Hubs)';
      draft.cityName = 'All Cities';
      draft.workshopId = '';
      draft.cityId = '';
    } else if (draft.workshopId) {
      const selectedWs = workshops.find(w => w.id === draft.workshopId);
      if (selectedWs) {
        draft.workshopName = selectedWs.name;
        draft.cityId = selectedWs.cityId;
        draft.cityName = selectedWs.cityName;
      }
    }

    setIsSavingEmployee(true);
    setSaveEmployeeError(null);
    const res = await saveEmployeeAsync(draft, isNewEmployee);
    setIsSavingEmployee(false);

    if (!res.success) {
      setSaveEmployeeError(res.error || 'Failed to save employee to Supabase database.');
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Save Failed',
        message: res.error || 'Could not save employee to Supabase database.'
      });
      return;
    }

    dispatchToastNotification({
      type: res.authSynced ? 'SUCCESS' : 'INFO',
      title: isNewEmployee ? 'Employee Saved to Database' : 'Employee Updated',
      message: res.message || `${draft.name} saved as ${ROLE_DESCRIPTIONS[draft.role]?.label || draft.role}.`
    });
    setEditingEmployee(null);
    setIsNewEmployee(false);
    setSaveEmployeeError(null);
    refreshData();
  };

  const handleDeleteEmployee = async (emp: Employee) => {
    if (!canDeleteEmployee(currentRole, actorWorkshopId, emp)) return;
    if (!confirm(`Remove ${emp.name} from the database and Auth?`)) return;
    const res = await deleteEmployeeAsync(emp);
    if (!res.success) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Delete Failed',
        message: res.error || 'Could not delete employee.'
      });
      return;
    }
    dispatchToastNotification({
      type: 'SUCCESS',
      title: 'Employee Removed',
      message: `${emp.name} was deleted from the database.`
    });
    refreshData();
  };

  const handleMarkAttendance = async () => {
    const myEmpId = authUser?.id || '';
    if (!myEmpId) {
      dispatchToastNotification({
        type: 'WARNING',
        title: 'Sign-In Required',
        message: 'Please sign in with your staff account to mark attendance.'
      });
      return;
    }

    let locationLabel = 'Workshop (GPS unavailable)';
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 5000, enableHighAccuracy: true });
        });
        locationLabel = `LAT: ${pos.coords.latitude.toFixed(5)}, LNG: ${pos.coords.longitude.toFixed(5)}`;
      } catch {
        locationLabel = 'Workshop (GPS permission skipped)';
      }
    }

    const today = new Date().toISOString().split('T')[0];
    const nowTime = new Date().toLocaleTimeString();
    const recordId = `att-${Date.now()}`;

    createAttendance({
      employeeId: myEmpId,
      date: today,
      clockInTime: nowTime,
      status: 'PRESENT',
      clockInLocation: locationLabel,
      photoUrl: ''
    });

    // Persist directly to Supabase public.attendance_records
    const client = getSupabaseClient();
    if (client) {
      const { error } = await client.from('attendance_records').upsert({
        id: recordId,
        employee_id: myEmpId,
        date: today,
        clock_in_time: nowTime,
        status: 'PRESENT',
        clock_in_location: locationLabel,
        photo_url: null
      });
      if (error) {
        console.warn('Attendance Supabase save warning:', error.message);
      }
    }

    setMarkingAttendance(false);
    dispatchToastNotification({
      type: 'SUCCESS',
      title: 'Attendance Marked',
      message: `${authUser?.name || 'Staff'} clocked in at ${nowTime}.`
    });
    refreshData();
  };

  const handleGenerateSalary = (empId: string) => {
    const emp = employees.find(e => e.id === empId);
    if (!emp) return;
    const base = emp.baseSalary || 20000;
    createSalaryRecord({
      employeeId: emp.id,
      month: new Date().toISOString().slice(0, 7),
      baseSalary: base,
      deductions: 0,
      bonuses: 1000,
      netPay: base + 1000,
      status: 'PENDING'
    });
    refreshData();
  };

  const handleTransferSalary = (salId: string) => {
    updateSalaryStatus(salId, 'TRANSFERRED');
    refreshData();
  };

  return (
    <div className="space-y-6">
      {/* Header Tabs */}
      <div className="flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 pb-4 overflow-x-auto">
        <button
          onClick={() => setActiveTab('DIRECTORY')}
          className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-colors whitespace-nowrap ${
            activeTab === 'DIRECTORY' ? 'bg-blue-600 text-white shadow-md' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          <Users className="w-4 h-4" /> Employee Directory
        </button>
        
        <button
          onClick={() => setActiveTab('ATTENDANCE')}
          className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-colors whitespace-nowrap ${
            activeTab === 'ATTENDANCE' ? 'bg-blue-600 text-white shadow-md' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          <Clock className="w-4 h-4" /> Attendance Tracker
        </button>

        {(isAdmin || isManager) && (
          <button
            onClick={() => setActiveTab('PAYROLL')}
            className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-colors whitespace-nowrap ${
              activeTab === 'PAYROLL' ? 'bg-blue-600 text-white shadow-md' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <DollarSign className="w-4 h-4" /> Payroll & Salary
          </button>
        )}
      </div>

      {/* DIRECTORY TAB */}
      {activeTab === 'DIRECTORY' && (
        <div className="space-y-4">
          {/* RBAC Scope Banner */}
          <div className="fc-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 text-xs">
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                isAdmin ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}>
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <p className="font-bold text-slate-900 dark:text-slate-100">
                  {isAdmin
                    ? 'Admin Access · All Workshops'
                    : `Manager Access · ${managerWorkshop?.name || 'Assigned Workshop Only'}`}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isAdmin
                    ? 'You can add, edit, or delete employees across all workshops and assign any role.'
                    : 'You can add and edit employees for your workshop and assign workshop roles (Service Advisor, Mechanic, Denter, Painter, Delivery).'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowRoleGuide(prev => !prev)}
              className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Info className="w-3.5 h-3.5" />
              <span>{showRoleGuide ? 'Hide Role Guide' : 'Role Permissions'}</span>
            </button>
          </div>

          {showRoleGuide && (
            <div className="fc-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {(['SUPER_ADMIN', 'ADMIN', 'FLOOR_MANAGER', 'SERVICE_ADVISOR', 'MECHANIC', 'DENTER', 'PAINTER', 'DELIVERY_BOY'] as UserRole[]).map((role) => (
                <div key={role} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 space-y-1">
                  <RoleBadge role={role} />
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide pt-0.5">{ROLE_DESCRIPTIONS[role].scope}</p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">{ROLE_DESCRIPTIONS[role].capabilities}</p>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {/* Employment Filter Pills */}
              <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                <button
                  onClick={() => setEmploymentFilter('ALL')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    employmentFilter === 'ALL'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  All ({visibleEmployees.length})
                </button>
                <button
                  onClick={() => setEmploymentFilter('PAYROLL')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    employmentFilter === 'PAYROLL'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-blue-600'
                  }`}
                >
                  Payroll ({visibleEmployees.filter(e => e.employmentType === 'PAYROLL').length})
                </button>
                <button
                  onClick={() => setEmploymentFilter('CONTRACT')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    employmentFilter === 'CONTRACT'
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Contract ({visibleEmployees.filter(e => e.employmentType === 'CONTRACT').length})
                </button>
              </div>

              {isAdmin && workshops.length > 0 && (
                <select
                  value={workshopFilter}
                  onChange={e => setWorkshopFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200"
                  aria-label="Filter by workshop"
                >
                  <option value="ALL">All Workshops</option>
                  {workshops.map(ws => (
                    <option key={ws.id} value={ws.id}>
                      {ws.cityName ? `${ws.cityName} · ` : ''}{ws.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {canManage && (
              <div className="flex items-center gap-2 flex-wrap">
                {isAdmin && (
                  <>
                    <button
                      onClick={async () => {
                        setIsSyncingSupabase(true);
                        setSupabaseSyncNotice(null);
                        try {
                          const res = await syncAllEmployeesToSupabase(employees);
                          setIsSyncingSupabase(false);
                          setSupabaseSyncNotice(`Synced ${res.dbSynced} to Database Table & ${res.authSynced} to Supabase Auth (${res.total} total staff).`);
                          setTimeout(() => setSupabaseSyncNotice(null), 5000);
                        } catch (err: any) {
                          setIsSyncingSupabase(false);
                          setSupabaseSyncNotice(`Sync warning: ${err.message}`);
                        }
                      }}
                      disabled={isSyncingSupabase}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                      title="Push all staff user records to Supabase Auth and Database"
                    >
                      {isSyncingSupabase ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-500" />
                      ) : (
                        <Database className="w-3.5 h-3.5 text-blue-500" />
                      )}
                      <span>{isSyncingSupabase ? 'Syncing...' : 'Sync to Supabase'}</span>
                    </button>

                    <button
                      onClick={() => setIsSupabaseModalOpen(true)}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      title="Run Supabase auth.users & employees sync diagnostic"
                    >
                      <Stethoscope className="w-3.5 h-3.5 text-slate-500" />
                      <span>Sync Check</span>
                    </button>
                  </>
                )}

                <button
                  onClick={() => {
                    const defaultWs = isManager ? managerWorkshop : scopedWorkshops[0];
                    setEditingEmployee({
                      id: '', 
                      name: '', 
                      role: 'MECHANIC', 
                      phone: '', 
                      email: '', 
                      specializedTeam: 'Mechanical', 
                      status: 'AVAILABLE', 
                      activeJobsCount: 0,
                      employmentType: 'PAYROLL',
                      loginId: '', 
                      password: '', 
                      baseSalary: 25000,
                      workshopId: defaultWs?.id || actorWorkshopId || '',
                      workshopName: defaultWs?.name || '',
                      cityId: defaultWs?.cityId || '',
                      cityName: defaultWs?.cityName || ''
                    });
                    setIsNewEmployee(true);
                  }}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold shadow-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" /> Add Employee
                </button>
              </div>
            )}
          </div>

          {supabaseSyncNotice && (
            <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-700 dark:text-blue-300 text-xs font-semibold flex items-center justify-between animate-in fade-in">
              <span>{supabaseSyncNotice}</span>
              <button onClick={() => setSupabaseSyncNotice(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">✕</button>
            </div>
          )}

          {visibleEmployees.filter(emp => employmentFilter === 'ALL' || emp.employmentType === employmentFilter).length === 0 ? (
            <div className="fc-card p-10 text-center space-y-2">
              <Users className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="font-bold text-sm text-slate-800 dark:text-slate-200">No employees found for this scope</p>
              <p className="text-xs text-slate-500">
                {isManager && !actorWorkshopId
                  ? 'Ask an Admin to link your manager account to a workshop first.'
                  : 'Click "Add Employee" to onboard staff and assign a role.'}
              </p>
            </div>
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleEmployees
              .filter(emp => employmentFilter === 'ALL' || emp.employmentType === employmentFilter)
              .map(emp => {
                const isContract = emp.employmentType === 'CONTRACT';
                const allowEdit = canEditEmployee(currentRole, actorWorkshopId, emp);
                const allowDelete = canDeleteEmployee(currentRole, actorWorkshopId, emp);

                // Resolve Workshop & City info with fallback lookup for mobile/desktop
                const wsInfo = (() => {
                  if (emp.role === 'SUPER_ADMIN') {
                    return { name: 'All Workshops', city: 'All Cities', isGlobal: true, isAssigned: false };
                  }
                  if (emp.workshopName && emp.workshopName.trim() !== '') {
                    return { name: emp.workshopName, city: emp.cityName || '', isGlobal: false, isAssigned: true };
                  }
                  if (emp.workshopId) {
                    const found = workshops.find(w => w.id === emp.workshopId);
                    if (found) {
                      return { name: found.name, city: found.cityName, isGlobal: false, isAssigned: true };
                    }
                  }
                  return { name: 'Unassigned', city: '—', isGlobal: false, isAssigned: false };
                })();

                return (
                  <div key={emp.id} className="fc-card p-4 sm:p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-slate-800 text-white font-bold text-sm flex items-center justify-center shrink-0">
                            {emp.avatarUrl ? <img src={emp.avatarUrl} alt={emp.name} className="w-full h-full object-cover rounded-xl" /> : emp.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm truncate">{emp.name}</h3>
                            <div className="flex items-center gap-1.5 flex-wrap mt-1">
                              <RoleBadge role={emp.role} />
                              <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                                {isContract ? 'Contract' : 'Payroll'}
                              </span>
                            </div>
                          </div>
                        </div>
                        
                        {(allowEdit || allowDelete) && (
                          <div className="flex items-center gap-1 shrink-0">
                            {allowEdit && (
                              <button 
                                onClick={() => {
                                  setEditingEmployee(emp);
                                  setIsNewEmployee(false);
                                }} 
                                title="Edit Employee & Role"
                                className="p-1.5 text-slate-400 hover:text-blue-600 transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                            )}
                            {allowDelete && (
                              <button 
                                onClick={() => handleDeleteEmployee(emp)} 
                                title="Delete Employee"
                                className="p-1.5 text-slate-400 hover:text-rose-600 transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Prominent Assigned Workshop & City Display (Visible on Mobile & Laptop) */}
                      <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200/80 dark:border-slate-700/60 space-y-1.5">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className="text-slate-500 font-semibold flex items-center gap-1.5 shrink-0">
                            <Building2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                            Assigned Hub:
                          </span>
                          {wsInfo.isGlobal ? (
                            <span className="font-extrabold text-[11px] text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/60 px-2.5 py-0.5 rounded-full border border-amber-300 dark:border-amber-800">
                              🌐 Global Oversight (All Hubs)
                            </span>
                          ) : wsInfo.isAssigned ? (
                            <span className="font-extrabold text-xs text-blue-900 dark:text-blue-200 bg-blue-100/80 dark:bg-blue-900/50 px-2.5 py-0.5 rounded-full border border-blue-300 dark:border-blue-700/80 text-right">
                              {wsInfo.name}
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold text-amber-600 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20">
                              Unassigned
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className="text-slate-500 font-semibold flex items-center gap-1.5 shrink-0">
                            <MapPin className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            City Location:
                          </span>
                          <span className="font-bold text-slate-800 dark:text-slate-200">
                            {wsInfo.city || 'N/A'}
                          </span>
                        </div>
                      </div>

                      <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1 font-medium">
                        <p><strong>Team:</strong> {emp.specializedTeam}</p>
                        <p><strong>Phone:</strong> {emp.phone || 'N/A'}</p>
                        <p><strong>Status:</strong> {emp.status}</p>
                      </div>
                    </div>

                    {(isAdmin || isManager) && (
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1"><Key className="w-3.5 h-3.5" /> Login ID:</span>
                          <strong className="text-slate-700 dark:text-slate-300 font-mono">{emp.loginId || 'Not Set'}</strong>
                        </div>

                        {isContract ? (
                          <div className="p-2 rounded-lg bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/60 text-[11px] text-purple-800 dark:text-purple-300">
                            <strong>Piece-Rate / Job Basis:</strong> Earns payout per job allocation (Denting & Painting). Settled via Contractor Desk.
                          </div>
                        ) : (
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-1"><DollarSign className="w-3.5 h-3.5" /> Base Salary:</span>
                            <strong className="text-slate-700 dark:text-slate-300 font-mono">₹{(emp.baseSalary || 0).toLocaleString('en-IN')} / mo</strong>
                          </div>
                        )}

                        {allowEdit && (
                          <button
                            onClick={() => {
                              setEditingEmployee(emp);
                              setIsNewEmployee(false);
                            }}
                            className="w-full mt-2 py-1.5 px-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-bold rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" /> Edit Role / Details
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
          )}
        </div>
      )}

      {/* ATTENDANCE TAB */}
      {activeTab === 'ATTENDANCE' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <h2 className="text-lg font-bold text-slate-800 dark:text-slate-200">Daily Attendance</h2>
            
            <button
              onClick={() => setMarkingAttendance(true)}
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 cursor-pointer"
            >
              <Clock className="w-4 h-4" /> Mark My Attendance
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="p-4 font-bold text-xs uppercase tracking-wider">Date</th>
                    <th className="p-4 font-bold text-xs uppercase tracking-wider">Employee</th>
                    <th className="p-4 font-bold text-xs uppercase tracking-wider">Status</th>
                    <th className="p-4 font-bold text-xs uppercase tracking-wider">Clock In</th>
                    <th className="p-4 font-bold text-xs uppercase tracking-wider">Verification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {attendances.map(att => {
                    const emp = employees.find(e => e.id === att.employeeId);
                    return (
                      <tr key={att.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors">
                        <td className="p-4 font-mono text-slate-700 dark:text-slate-300">{att.date}</td>
                        <td className="p-4 font-bold text-slate-900 dark:text-slate-100">{emp?.name || 'Unknown'}</td>
                        <td className="p-4">
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                            {att.status}
                          </span>
                        </td>
                        <td className="p-4 font-mono text-slate-500 text-xs">{att.clockInTime || '-'}</td>
                        <td className="p-4 text-xs text-slate-500">
                          {att.clockInLocation ? (
                            <div className="flex items-center gap-1.5 text-emerald-500 font-medium">
                              <MapPin className="w-3.5 h-3.5" /> GPS Verified
                            </div>
                          ) : '-'}
                        </td>
                      </tr>
                    );
                  })}
                  {attendances.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-slate-500">No attendance records found.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PAYROLL TAB */}
      {activeTab === 'PAYROLL' && (isAdmin || isManager) && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-800 dark:text-slate-200">Payroll & Salary Transfers</h2>
              <p className="text-xs text-slate-500">Monthly salary processing for full-time payroll staff. Piece-rate contractors (Denters & Painters) are managed in Contractor Payouts Desk.</p>
            </div>
          </div>

          <div className="p-4 bg-purple-50/80 dark:bg-purple-950/40 rounded-2xl border border-purple-200 dark:border-purple-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-purple-600 text-white flex items-center justify-center font-bold text-lg shrink-0">
                📜
              </div>
              <div>
                <h4 className="font-extrabold text-xs text-purple-900 dark:text-purple-200">Contract Basis Staff (Denters & Painters)</h4>
                <p className="text-xs text-purple-700 dark:text-purple-300">Contractors earn piece-rate job payouts per allocated job card panel instead of a monthly fixed salary.</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            
            {/* Generate Salary List */}
            <div className="lg:col-span-1 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4">
              <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center justify-between">
                <span>Eligible Payroll Staff</span>
                <span className="text-xs text-blue-600 font-bold bg-blue-50 dark:bg-blue-900/30 px-2 py-0.5 rounded">Fixed Salary</span>
              </h3>
              
              <div className="space-y-3">
                {employees.map(emp => {
                  const isContract = emp.employmentType === 'CONTRACT';
                  
                  return (
                    <div key={`sal-gen-${emp.id}`} className="flex items-center justify-between p-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <p className="font-bold text-sm text-slate-800 dark:text-slate-200">{emp.name}</p>
                          {isContract ? (
                            <span className="text-[9px] font-black uppercase text-purple-600 bg-purple-100 dark:bg-purple-950 px-1.5 py-0.5 rounded">Contract</span>
                          ) : (
                            <span className="text-[9px] font-bold uppercase text-emerald-600 bg-emerald-100 dark:bg-emerald-950 px-1.5 py-0.5 rounded">Payroll</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">
                          {isContract ? 'Piece-rate payouts per job' : `₹${(emp.baseSalary || 0).toLocaleString('en-IN')} / mo`}
                        </p>
                      </div>

                      {isAdmin && (
                        isContract ? (
                          <span className="text-[10px] font-bold text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                            Contract Desk
                          </span>
                        ) : (
                          <button onClick={() => handleGenerateSalary(emp.id)} className="px-3 py-1.5 rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 text-xs font-bold hover:bg-blue-200 dark:hover:bg-blue-900/50 transition-colors">
                            Generate
                          </button>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Generated Salary Records */}
            <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4">
              <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">Pending & Transferred Salaries</h3>
              
              <div className="space-y-3">
                {salaries.map(sal => {
                  const emp = employees.find(e => e.id === sal.employeeId);
                  return (
                    <div key={sal.id} className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-bold text-slate-900 dark:text-slate-100">{emp?.name || 'Unknown'}</span>
                          <span className="text-xs font-mono text-slate-400">({sal.month})</span>
                        </div>
                        <p className="text-xs text-slate-500">
                          Base: ₹{sal.baseSalary.toLocaleString('en-IN')} | Bonus: ₹{sal.bonuses.toLocaleString('en-IN')}
                        </p>
                      </div>
                      
                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <p className="text-[10px] text-slate-400 uppercase font-bold">Net Pay</p>
                          <p className="text-lg font-black text-slate-900 dark:text-slate-100 font-mono">₹{sal.netPay.toLocaleString('en-IN')}</p>
                        </div>
                        
                        {sal.status === 'PENDING' ? (
                          <button 
                            onClick={() => handleTransferSalary(sal.id)}
                            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold shadow-md whitespace-nowrap"
                          >
                            Transfer Now
                          </button>
                        ) : (
                          <span className="px-4 py-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold border border-emerald-500/20 flex items-center gap-1">
                            <CheckCircle className="w-4 h-4" /> Paid
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
                {salaries.length === 0 && (
                  <div className="p-8 text-center text-slate-500">No salary records generated for this month.</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CREATE / EDIT EMPLOYEE MODAL */}
      {editingEmployee && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 w-full max-w-xl shadow-2xl p-5 sm:p-8 space-y-6 my-auto max-h-[90vh] overflow-y-auto">
            <h3 className="text-xl font-black text-slate-900 dark:text-slate-100">
              {isNewEmployee ? 'Add New Employee' : 'Edit Employee Profile'}
            </h3>
            
            <form onSubmit={handleSaveEmployee} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">Full Name</label>
                  <input type="text" required value={editingEmployee.name} onChange={e => setEditingEmployee({...editingEmployee, name: e.target.value})} className="w-full p-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100" />
                </div>
                
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">System Role</label>
                  <select 
                    value={editingEmployee.role} 
                    onChange={e => {
                      const newRole = e.target.value as UserRole;
                      const isContractRole = newRole === 'DENTER' || newRole === 'PAINTER';
                      const defaultTeam: SpecializedTeam = 
                        newRole === 'DENTER' ? 'Denting' : 
                        newRole === 'PAINTER' ? 'Paint' : 
                        newRole === 'MECHANIC' ? 'Mechanical' : 
                        newRole === 'DELIVERY_BOY' ? 'Logistics' : editingEmployee.specializedTeam;

                      setEditingEmployee({
                        ...editingEmployee, 
                        role: newRole,
                        specializedTeam: defaultTeam,
                        employmentType: isContractRole ? 'CONTRACT' : 'PAYROLL'
                      });
                    }} 
                    className="w-full p-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  >
                    {assignableRoles.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_DESCRIPTIONS[r]?.label || r}
                        {r === 'DENTER' || r === 'PAINTER' ? ' (Contract Basis)' : ''}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-500 mt-1">
                    {ROLE_DESCRIPTIONS[editingEmployee.role]?.capabilities}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">Phone</label>
                  <input type="text" value={editingEmployee.phone} onChange={e => setEditingEmployee({...editingEmployee, phone: e.target.value})} className="w-full p-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100" />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">Specialized Team</label>
                  <select 
                    value={editingEmployee.specializedTeam} 
                    onChange={e => {
                      const team = e.target.value as SpecializedTeam;
                      const isContractTeam = team === 'Denting' || team === 'Paint';
                      setEditingEmployee({
                        ...editingEmployee, 
                        specializedTeam: team,
                        employmentType: isContractTeam ? 'CONTRACT' : editingEmployee.employmentType || 'PAYROLL'
                      });
                    }} 
                    className="w-full p-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Mechanical">Mechanical</option>
                    <option value="Denting">Denting (Contract Payouts)</option>
                    <option value="Paint">Paint (Contract Payouts)</option>
                    <option value="Detailing & Washing">Detailing & Washing</option>
                    <option value="Management">Management</option>
                    <option value="Logistics">Logistics</option>
                  </select>
                </div>

                {/* Employment Basis Selector (Payroll vs Contract) */}
                <div className="col-span-1 sm:col-span-2 bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-2">
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <DollarSign className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                      Employment Basis & Pay Structure *
                    </span>
                    <span className="text-[10px] text-purple-600 dark:text-purple-400 font-bold uppercase">Denters & Painters default to Contract Basis</span>
                  </label>
                  
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setEditingEmployee({ ...editingEmployee, employmentType: 'PAYROLL' })}
                      className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all ${
                        editingEmployee.employmentType === 'PAYROLL' || !editingEmployee.employmentType
                          ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-500 text-blue-900 dark:text-blue-100 ring-2 ring-blue-500/30 font-bold'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100'
                      }`}
                    >
                      <span className="font-extrabold text-xs flex items-center gap-1.5">
                        💼 Full-Time Payroll
                      </span>
                      <span className="text-[10px] opacity-80 font-normal">Monthly fixed base salary + monthly payroll</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setEditingEmployee({ ...editingEmployee, employmentType: 'CONTRACT' })}
                      className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all ${
                        editingEmployee.employmentType === 'CONTRACT'
                          ? 'bg-purple-50 dark:bg-purple-950/60 border-purple-500 text-purple-900 dark:text-purple-100 ring-2 ring-purple-500/30 font-bold'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100'
                      }`}
                    >
                      <span className="font-extrabold text-xs flex items-center gap-1.5">
                        📜 Contract Basis
                      </span>
                      <span className="text-[10px] opacity-80 font-normal">Piece-rate / job-based payout (Denters, Painters)</span>
                    </button>
                  </div>
                </div>

                {/* Mandatory Assigned Workshop Dropdown */}
                <div className="col-span-1 sm:col-span-2 bg-blue-50/50 dark:bg-blue-950/30 p-3.5 rounded-2xl border border-blue-200 dark:border-blue-800/60 space-y-1.5">
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-blue-600" />
                      Assigned Workshop Hub {editingEmployee.role === 'SUPER_ADMIN' ? '(Optional for Super Admin)' : '* (Required)'}
                    </span>
                    <span className="text-[10px] text-blue-600 dark:text-blue-400 font-bold uppercase">Associated City</span>
                  </label>
                  
                  {scopedWorkshops.length > 0 ? (
                    <select
                      required={editingEmployee.role !== 'SUPER_ADMIN'}
                      disabled={isManager}
                      value={isManager ? actorWorkshopId : (editingEmployee.workshopId || '')}
                      onChange={e => {
                        const selectedWsId = e.target.value;
                        if (!selectedWsId) {
                          setEditingEmployee({
                            ...editingEmployee,
                            workshopId: '',
                            workshopName: 'Global Oversight (All Hubs)',
                            cityId: '',
                            cityName: 'All Cities'
                          });
                        } else {
                          const ws = workshops.find(w => w.id === selectedWsId);
                          setEditingEmployee({
                            ...editingEmployee,
                            workshopId: selectedWsId,
                            workshopName: ws?.name || '',
                            cityId: ws?.cityId || '',
                            cityName: ws?.cityName || ''
                          });
                        }
                      }}
                      className="w-full p-2.5 text-sm font-semibold rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 shadow-xs focus:ring-2 focus:ring-blue-500 disabled:opacity-80 disabled:cursor-not-allowed"
                    >
                      {currentRole === 'SUPER_ADMIN' && (
                        <option value="">All Workshops (Global Super Admin)</option>
                      )}
                      {scopedWorkshops.map(ws => (
                        <option key={ws.id} value={ws.id}>
                          {ws.cityName ? `${ws.cityName} · ` : ''}{ws.name}{ws.isCars24Partner ? ' (Cars24 Partner)' : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-700 dark:text-amber-400 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        {isManager
                          ? 'Your manager account is not linked to a workshop yet. Ask an Admin to assign your workshop.'
                          : 'No Workshops found! An Admin must create a Workshop in Cities & Workshops first.'}
                      </span>
                    </div>
                  )}
                  {editingEmployee.cityName && (
                    <p className="text-[11px] text-slate-500 flex items-center gap-1 pt-0.5">
                      <MapPin className="w-3 h-3 text-slate-400" />
                      Assigned to City: <strong className="text-slate-700 dark:text-slate-300">{editingEmployee.cityName}</strong>
                    </p>
                  )}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-700 space-y-4">
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2"><Lock className="w-4 h-4"/> Security & Payroll</h4>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">Work Email Address (Sign-In ID) *</label>
                    <input type="email" required placeholder="e.g. employee@fixocar.com" value={editingEmployee.email || ''} onChange={e => setEditingEmployee({...editingEmployee, email: e.target.value, loginId: e.target.value})} className="w-full p-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                      {isNewEmployee ? 'Initial Password (6+ chars for login)' : 'New Password (optional — leave blank to keep)'}
                    </label>
                    <input type="password" minLength={6} placeholder="Minimum 6 characters" value={editingEmployee.password || ''} onChange={e => setEditingEmployee({...editingEmployee, password: e.target.value})} className="w-full p-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">Monthly Base Salary (₹)</label>
                    <input type="number" value={editingEmployee.baseSalary || 0} onChange={e => setEditingEmployee({...editingEmployee, baseSalary: Number(e.target.value)})} className="w-full p-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono" />
                  </div>
                </div>
              </div>

              {saveEmployeeError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                  <span>{saveEmployeeError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isSavingEmployee}
                  onClick={() => { setEditingEmployee(null); setSaveEmployeeError(null); }}
                  className="px-5 py-2.5 rounded-xl text-sm font-bold text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEmployee}
                  className="px-6 py-2.5 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-sm flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {isSavingEmployee ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>{isSavingEmployee ? 'Saving to Database...' : 'Save Employee'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* REAL CLOCK-IN ATTENDANCE MODAL */}
      {markingAttendance && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="fc-card w-full max-w-sm p-6 text-center space-y-5 shadow-2xl">
            <div className="w-14 h-14 rounded-2xl bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
              <Clock className="w-7 h-7" />
            </div>

            <div className="space-y-1">
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Confirm Clock-In</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Recording attendance for <strong className="text-slate-900 dark:text-white">{authUser?.name || 'current staff'}</strong> at {new Date().toLocaleTimeString()}.
              </p>
              <p className="text-[11px] text-slate-500 flex items-center justify-center gap-1 pt-1">
                <MapPin className="w-3.5 h-3.5 text-emerald-500" /> Optional GPS location captured on tap
              </p>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setMarkingAttendance(false)}
                className="grow py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleMarkAttendance}
                className="grow py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs cursor-pointer"
              >
                Clock In Now
              </button>
            </div>
          </div>
        </div>
      )}

      <SupabaseSettingsModal 
        isOpen={isSupabaseModalOpen} 
        onClose={() => setIsSupabaseModalOpen(false)} 
      />

    </div>
  );
}
