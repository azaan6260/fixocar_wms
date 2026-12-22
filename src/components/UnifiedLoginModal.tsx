import React, { useState, useEffect } from 'react';
import { 
  X, Lock, Mail, User, ShieldCheck, Wrench, AlertCircle, ArrowRight, Phone, MapPin, Building2, Fingerprint, ScanFace, Smartphone, CheckCircle2, Database
} from 'lucide-react';
import { AuthUser } from '../types';
import { authenticateUser, saveAuthUser, getCities, getEmployees, saveEmployees } from '../lib/storage';
import { authenticateViaSupabase, fetchServerSupabaseConfig, getStoredSupabaseConfig } from '../lib/supabaseClient';
import { syncFromSupabase } from '../lib/syncService';
import { getApiUrl } from '../lib/mobileBridge';
import { SupabaseSettingsModal } from './SupabaseSettingsModal';
import { 
  getSavedBiometricBinding, 
  authenticateWithBiometrics, 
  registerBiometricForUser, 
  checkBiometricSupport,
  BiometricBinding 
} from '../lib/biometricAuth';

interface UnifiedLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (user: AuthUser) => void;
  initialTab?: 'STAFF' | 'CUSTOMER';
  defaultTab?: 'STAFF' | 'CUSTOMER';
  forcedMode?: 'STAFF' | 'CUSTOMER';
  isEmbedded?: boolean;
}

export const UnifiedLoginModal: React.FC<UnifiedLoginModalProps> = ({
  isOpen,
  onClose,
  onLoginSuccess,
  initialTab = 'CUSTOMER',
  defaultTab,
  forcedMode,
  isEmbedded = false,
}) => {
  const [activeTab, setActiveTab] = useState<'STAFF' | 'CUSTOMER'>(forcedMode || defaultTab || initialTab);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [selectedCity, setSelectedCity] = useState('Mumbai');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [isBiometricScanning, setIsBiometricScanning] = useState(false);
  const [showDbSettings, setShowDbSettings] = useState(false);
  const [isSupabaseConnected, setIsSupabaseConnected] = useState(() => getStoredSupabaseConfig().isConfigured);
  const [savedBinding, setSavedBinding] = useState<BiometricBinding | null>(null);
  const [biometricNotice, setBiometricNotice] = useState<string | null>(null);
  const [postLoginUser, setPostLoginUser] = useState<AuthUser | null>(null);
  const [isRegisteringPostLogin, setIsRegisteringPostLogin] = useState(false);
  const [postLoginSuccessMsg, setPostLoginSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (forcedMode) {
      setActiveTab(forcedMode);
    } else if (defaultTab) {
      setActiveTab(defaultTab);
    } else if (initialTab) {
      setActiveTab(initialTab);
    }
    setError(null);
    setBiometricNotice(null);
    setPostLoginUser(null);
    setPostLoginSuccessMsg(null);
    setIdentifier('');
    setPassword('');
    setSavedBinding(getSavedBiometricBinding());
  }, [isOpen, initialTab, defaultTab, forcedMode]);

  if (!isOpen) return null;

  const handleBiometricLogin = async () => {
    setIsBiometricScanning(true);
    setError(null);
    setBiometricNotice(null);

    try {
      const res = await authenticateWithBiometrics();
      setIsBiometricScanning(false);

      if (res.success && res.user) {
        onLoginSuccess(res.user);
        onClose();
      } else {
        setError(res.error || 'Biometric scan failed. Please verify with your password.');
      }
    } catch (err: any) {
      setIsBiometricScanning(false);
      setError('Biometric authentication failed. Please enter your work password.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = identifier.trim().toLowerCase();
    const cleanPass = password.trim();

    if (!cleanId) {
      setError(activeTab === 'STAFF' ? 'Please enter your Work Email Address (e.g. admin@fixocar.com)' : 'Please enter your Mobile Number or Email ID');
      return;
    }

    if (activeTab === 'STAFF' && !cleanPass) {
      setError('Password is required for staff & admin sign-in.');
      return;
    }

    setIsLoading(true);
    setSyncStatus('Verifying login credentials...');
    setError(null);

    try {
      // Ensure mobile has the latest server Supabase configuration
      setSyncStatus('Synchronizing cloud parameters...');
      await fetchServerSupabaseConfig();

      let result: { success: boolean; user?: AuthUser; error?: string } = { success: false };

      if (activeTab === 'STAFF') {
        setSyncStatus('Connecting to secure authentication gateway...');
        let lastAuthError: string | undefined;

        // Step 1: Try central server authentication endpoint first (when self-hosted backend is available)
        try {
          const centralRes = await fetch(getApiUrl('/api/central/auth/login'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: cleanId, password: cleanPass })
          });
          if (centralRes.ok) {
            const data = await centralRes.json().catch(() => null);
            if (data && data.success && data.user) {
              result = { success: true, user: data.user };
            }
          }
        } catch (cErr) {
          console.warn('[LOGIN_FLOW] Central auth exception:', cErr);
        }

        // Step 2: Try direct Supabase auth
        if (!result.success) {
          try {
            const supaRes = await authenticateViaSupabase(cleanId, cleanPass);
            if (supaRes.success && supaRes.user) {
              result = { success: true, user: supaRes.user };
            } else if (supaRes.error) {
              lastAuthError = supaRes.error;
            }
          } catch (supaErr: any) {
            lastAuthError = supaErr?.message || lastAuthError;
            console.warn('[LOGIN_FLOW] Supabase auth exception:', supaErr);
          }
        }

        // Step 3: Fallback to local user store
        if (!result.success) {
          const localRes = authenticateUser(cleanId, cleanPass, { isCustomerLogin: false });
          result = localRes.success
            ? localRes
            : { success: false, error: lastAuthError || localRes.error };
        }
      } else {
        // Customer login
        result = authenticateUser(cleanId, cleanPass, {
          isCustomerLogin: true,
          customerName: customerName.trim() || undefined,
          city: selectedCity
        });
      }

      if (result.success && result.user) {
        saveAuthUser(result.user);

        // Step 4: Automatically sync & load full central database across devices
        setSyncStatus('Securing database credentials...');
        
        const statusSteps = [
          'Connecting to central database...',
          'Downloading operational work orders...',
          'Hydrating employee & technician registries...',
          'Merging parts & inventory logs...',
          'Finalizing workspace setup...'
        ];
        
        let stepIdx = 0;
        const statusInterval = setInterval(() => {
          if (stepIdx < statusSteps.length) {
            setSyncStatus(statusSteps[stepIdx]);
            stepIdx++;
          }
        }, 800);

        try {
          // Promise.race prevents lagging on slow or offline cellular networks
          await Promise.race([
            syncFromSupabase(),
            new Promise(resolve => setTimeout(resolve, 4500))
          ]);
        } catch (syncErr) {
          console.warn('[LOGIN_FLOW] Central database sync warning:', syncErr);
        } finally {
          clearInterval(statusInterval);
        }

        setSyncStatus('Synchronized successfully!');
        await new Promise(resolve => setTimeout(resolve, 300));

        // Re-save session after sync to ensure full user attributes are retained
        saveAuthUser(result.user);

        setIsLoading(false);
        setSyncStatus(null);

        // Check if biometric credential is already registered on this device for this employee
        onLoginSuccess(result.user);
        const currentBinding = getSavedBiometricBinding();
        if (activeTab === 'STAFF' && (!currentBinding || currentBinding.userId !== result.user.id)) {
          setPostLoginUser(result.user);
          return;
        }

        onClose();
      } else {
        setIsLoading(false);
        setSyncStatus(null);
        setError(result.error || 'Authentication failed. Please verify your credentials.');
      }
    } catch (err: any) {
      setIsLoading(false);
      setSyncStatus(null);
      setError('An unexpected login error occurred. Please try again.');
    }
  };

  if (postLoginUser) {
    const promptContent = (
      <div className="bg-slate-900 border border-slate-800 text-white rounded-3xl w-full max-w-md shadow-2xl p-6 space-y-5 text-center relative overflow-hidden">
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-500 flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/20">
          <Fingerprint className="w-8 h-8 text-white animate-pulse" />
        </div>

        <div className="space-y-1.5">
          <h3 className="text-lg font-black text-white">Enable 1-Tap Biometric Sign-In?</h3>
          <p className="text-xs text-slate-300">
            Welcome <span className="font-bold text-amber-400">{postLoginUser.name}</span>! Link your Fingerprint / Touch ID / Face ID on this device so you won't need to type your password next time.
          </p>
        </div>

        {postLoginSuccessMsg ? (
          <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>{postLoginSuccessMsg}</span>
          </div>
        ) : (
          <div className="space-y-2.5 pt-2">
            <button
              type="button"
              disabled={isRegisteringPostLogin}
              onClick={async () => {
                setIsRegisteringPostLogin(true);
                try {
                  const regRes = await registerBiometricForUser(postLoginUser);
                  setIsRegisteringPostLogin(false);
                  if (regRes.success) {
                    setPostLoginSuccessMsg(`Biometrics linked for ${postLoginUser.name}!`);
                    setTimeout(() => {
                      onLoginSuccess(postLoginUser);
                      onClose();
                    }, 1100);
                  } else {
                    onLoginSuccess(postLoginUser);
                    onClose();
                  }
                } catch {
                  setIsRegisteringPostLogin(false);
                  onLoginSuccess(postLoginUser);
                  onClose();
                }
              }}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-sm shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
            >
              {isRegisteringPostLogin ? (
                <>
                  <ScanFace className="w-4 h-4 animate-spin" />
                  <span>Scanning Biometrics...</span>
                </>
              ) : (
                <>
                  <Fingerprint className="w-4 h-4" />
                  <span>Register Fingerprint / Face ID Now</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onLoginSuccess(postLoginUser);
                onClose();
              }}
              className="w-full py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs cursor-pointer transition-all"
            >
              Skip for Now & Proceed to App
            </button>
          </div>
        )}

        <p className="text-[10px] text-slate-500">
          You can also register or manage biometrics anytime from the top bar header.
        </p>
      </div>
    );

    if (isEmbedded) {
      return <div className="w-full flex justify-center">{promptContent}</div>;
    }

    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-fadeIn">
        {promptContent}
      </div>
    );
  }

  const modalContent = (
    <div className="bg-slate-900 border border-slate-800 text-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden relative">
      
      {/* Dynamic Database Sync & Login Progress Overlay */}
      {isLoading && (
        <div className="absolute inset-0 z-50 bg-slate-950/95 flex flex-col items-center justify-center p-6 space-y-4">
          <div className="relative">
            <div className="w-16 h-16 rounded-full border-4 border-blue-500/10 border-t-blue-500 animate-spin" />
            <div className="absolute inset-0 flex items-center justify-center">
              <Wrench className="w-6 h-6 text-blue-400 animate-pulse" />
            </div>
          </div>
          <div className="text-center space-y-1.5">
            <h3 className="text-base font-black text-white tracking-tight">
              Preparing Workspace
            </h3>
            <p className="text-xs text-slate-400 font-medium px-4 max-w-xs mx-auto">
              {syncStatus || 'Loading operations database...'}
            </p>
          </div>
          <div className="w-48 h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-blue-500 rounded-full animate-pulse" style={{ width: '100%' }} />
          </div>
          <p className="text-[10px] text-slate-500 font-mono">
            Do not close or refresh this page
          </p>
        </div>
      )}

      {/* Header */}
      <div className="px-6 pt-6 pb-4 border-b border-slate-800/80 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/20">
            {activeTab === 'STAFF' ? (
              <ShieldCheck className="w-5 h-5 text-white" />
            ) : (
              <User className="w-5 h-5 text-white" />
            )}
          </div>
          <div>
            <h2 className="text-lg font-black text-white tracking-tight">
              {activeTab === 'STAFF' ? 'WMS Staff & Admin Login' : 'Customer Portal Sign In'}
            </h2>
            <p className="text-xs text-slate-400">
              {activeTab === 'STAFF' 
                ? 'Access allotted tasks & workshop operations' 
                : 'Track your car live, view invoices & book services'}
            </p>
          </div>
        </div>
        {!isEmbedded && (
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

        {/* Tab Selection (only if not forced) */}
        {!forcedMode && (
          <div className="px-6 pt-4">
            <div className="grid grid-cols-2 p-1 bg-slate-950 rounded-2xl border border-slate-800">
              <button
                type="button"
                onClick={() => { setActiveTab('CUSTOMER'); setError(null); }}
                className={`py-2 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  activeTab === 'CUSTOMER'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <User className="w-3.5 h-3.5" />
                Customer
              </button>
              <button
                type="button"
                onClick={() => { setActiveTab('STAFF'); setError(null); }}
                className={`py-2 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  activeTab === 'STAFF'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Wrench className="w-3.5 h-3.5" />
                Staff / Admin
              </button>
            </div>
          </div>
        )}

        {/* Form Body */}
        <div className="p-6 space-y-4">
          {!isSupabaseConnected && (
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-center justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <Database className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                <div>
                  <p className="font-bold text-amber-300">Database Not Connected</p>
                  <p className="text-[11px] text-amber-100/80">
                    Connect Supabase URL & publishable key to sign in.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDbSettings(true)}
                className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] shrink-0 cursor-pointer"
              >
                Connect
              </button>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {activeTab === 'STAFF' ? (
              <>
                {/* Biometric Quick Login Banner / Button */}
                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-indigo-950/80 to-blue-950/80 border border-blue-500/30 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-blue-300">
                      <Fingerprint className="w-4 h-4 text-emerald-400 animate-pulse" />
                      <span>Biometric Mobile Quick Sign-In</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold">
                      Touch ID / Face ID
                    </span>
                  </div>

                  {savedBinding ? (
                    <div className="text-xs text-slate-300 flex items-center justify-between bg-slate-900/80 p-2.5 rounded-xl border border-slate-800">
                      <div>
                        <div className="font-bold text-white flex items-center gap-1.5">
                          <span>{savedBinding.userName}</span>
                          <span className="text-[10px] font-mono text-blue-400 bg-blue-500/10 px-1.5 py-0.2 rounded">{savedBinding.userRole}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">Bound on this mobile device</div>
                      </div>
                      <button
                        type="button"
                        onClick={handleBiometricLogin}
                        disabled={isBiometricScanning}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 transition-all shadow-md shadow-emerald-600/30 cursor-pointer disabled:opacity-50"
                      >
                        {isBiometricScanning ? (
                          <>
                            <ScanFace className="w-3.5 h-3.5 animate-spin" />
                            <span>Scanning...</span>
                          </>
                        ) : (
                          <>
                            <Fingerprint className="w-3.5 h-3.5" />
                            <span>1-Tap Scan</span>
                          </>
                        )}
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] text-slate-400">
                        Log in once with your work password to link Fingerprint/Face ID for instant 1-tap mobile access.
                      </p>
                      <button
                        type="button"
                        onClick={handleBiometricLogin}
                        disabled={isBiometricScanning}
                        className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-blue-300 border border-blue-500/30 text-xs font-bold shrink-0 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isBiometricScanning ? (
                          <>
                            <ScanFace className="w-3.5 h-3.5 animate-spin" />
                            <span>Scanning...</span>
                          </>
                        ) : (
                          <>
                            <Fingerprint className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Scan Biometrics</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>

                <div className="relative flex items-center my-1">
                  <div className="flex-grow border-t border-slate-800"></div>
                  <span className="flex-shrink mx-3 text-[10px] text-slate-500 uppercase tracking-wider font-semibold">Or Work Password</span>
                  <div className="flex-grow border-t border-slate-800"></div>
                </div>

                {/* Staff Sign In Fields */}
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5 flex items-center justify-between">
                    <span>Work Email Address</span>
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <Mail className="w-4 h-4 text-blue-400" />
                    </div>
                    <input
                      type="email"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="Enter work email"
                      required
                      autoFocus
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">
                    Work Password
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter work password"
                      required
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                    />
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Customer Sign In Fields */}
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">
                    Mobile Number or Email ID
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <Phone className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="e.g. 9820011223 or customer@gmail.com"
                      required
                      autoFocus
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">
                    Your Name <span className="text-slate-500 font-normal">(Optional for new customers)</span>
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <User className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g. Rohan Mehra"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">
                    City Location
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <MapPin className="w-4 h-4" />
                    </div>
                    <select
                      value={selectedCity}
                      onChange={(e) => setSelectedCity(e.target.value)}
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                    >
                      {getCities().length > 0 ? (
                        getCities().map((c) => (
                          <option key={c.id} value={c.name} className="bg-slate-900 text-white">
                            {c.name} {c.state ? `(${c.state})` : ''}
                          </option>
                        ))
                      ) : (
                        <option value="Mumbai" className="bg-slate-900 text-white">Mumbai</option>
                      )}
                    </select>
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="w-full mt-2 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-black text-sm transition-all shadow-lg shadow-blue-600/30 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isLoading ? (
                <span>Authenticating...</span>
              ) : (
                <>
                  <span>
                    {activeTab === 'STAFF' ? 'Sign In to Staff Workspace' : 'Continue to Customer Dashboard'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>

      </div>
  );

  const dbSettingsModal = (
    <SupabaseSettingsModal
      isOpen={showDbSettings}
      onClose={() => {
        setShowDbSettings(false);
        setIsSupabaseConnected(getStoredSupabaseConfig().isConfigured);
        setError(null);
      }}
    />
  );

  if (isEmbedded) {
    return (
      <div className="w-full">
        {modalContent}
        {dbSettingsModal}
      </div>
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn">
        {modalContent}
      </div>
      {dbSettingsModal}
    </>
  );
};
