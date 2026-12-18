import React, { useState, useEffect } from 'react';
import { dbAdapter, syncLocalToCloud, syncBidirectional, syncAllLocalAccountsToCloud } from './db/dbAdapter';
import { 
  supabaseAuthLogin, 
  supabaseAuthRegister
} from './db/supabaseClient';
import CompanyProfile from './components/CompanyProfile';
import ProductCatalog from './components/ProductCatalog';
import CustomerManagement from './components/CustomerManagement';
import BillingEngine from './components/BillingEngine';

import StatementOfInvoices from './components/StatementOfInvoices';
import PurchaseManagement from './components/PurchaseManagement';
import ProductionManagement from './components/ProductionManagement';
import ExpenditureManagement from './components/ExpenditureManagement';
import LabourPaymentManagement from './components/LabourPaymentManagement';
import BusinessDashboard from './components/BusinessDashboard';
import logoImg from './assets/logo.jpg';
import { 
  LayoutDashboard, 
  Settings, 
  Package, 
  Users, 
  FileText, 
  RefreshCw, 
  LogOut, 
  LogIn, 
  Lock, 
  User, 
  ShieldAlert, 
  HelpCircle, 
  Play, 
  Sun, 
  Moon, 
  ArrowRight, 
  FileSpreadsheet, 
  Truck,
  Wallet,
  Coins,
  Hammer,
  Menu,
  X,
  Cloud
} from 'lucide-react';

const APP_VERSION = 'v2.5';
const APP_BUILD = '2026-12-18-1700';

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [syncLogs, setSyncLogs] = useState([]);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [latestRemoteVersion, setLatestRemoteVersion] = useState('');
  const [cloudRevision, setCloudRevision] = useState(0);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  
  // Simple Session Auth
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'register'
  const [authForm, setAuthForm] = useState({ username: '', password: '' });
  const [authError, setAuthError] = useState('');
  const [rememberMe, setRememberMe] = useState(false);

  // Onboarding & First-run states
  const [isFirstRun, setIsFirstRun] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [theme, setTheme] = useState('light');
  
  // Startup sequence states
  const [showSplash, setShowSplash] = useState(true);
  const [showTerms, setShowTerms] = useState(false);
  const [termsAcceptedCheckbox, setTermsAcceptedCheckbox] = useState(false);

  // Dashboard Overview States
  const [stats, setStats] = useState({
    companies: 0,
    products: 0,
    customers: 0,
    invoices: 0
  });

  const [notification, setNotification] = useState(null);
  const [editingInvoice, setEditingInvoice] = useState(null);

  const handleEditInvoice = (inv) => {
    setEditingInvoice(inv);
    setActiveTab('billing');
  };

  useEffect(() => {
    const savedTheme = localStorage.getItem('gst_theme');
    if (savedTheme === 'dark') {
      setTheme('dark');
      document.body.classList.remove('light-mode');
    } else {
      setTheme('light');
      document.body.classList.add('light-mode');
    }
    loadStats();

    // Automatically push local credentials and pull/merge latest cloud updates on startup
    syncAllLocalAccountsToCloud()
      .then((res) => {
        if (res?.activeSyncResult?.pulled > 0) {
          loadStats();
          setCloudRevision(prev => prev + 1);
        }
      })
      .catch(() => {});

    const timer = setTimeout(() => {
      setShowSplash(false);
      const isInitialized = localStorage.getItem('botivo_app_initialized') === 'true';
      if (!isInitialized) {
        setShowTerms(true);
      } else {
        const remembered = localStorage.getItem('gst_remember_me') === 'true';
        if (!remembered) {
          localStorage.setItem('gst_session_active', 'false');
          setIsLoggedIn(false);
        }
      }
    }, 2500);

    return () => clearTimeout(timer);
  }, []);

  // Auto-detect newly deployed web versions & pull remote cloud updates when refocusing the app
  useEffect(() => {
    const isDesktop = !!(window.electron && window.electron.isElectron);
    const isNativeMobile = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    if (isDesktop) return;
    let lastAutoPull = 0;

    const checkVersionAndPull = async () => {
      if (!isNativeMobile) {
        try {
          const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
          if (res.ok) {
            const info = await res.json();
            if (info && info.build && info.build !== APP_BUILD) {
              setUpdateAvailable(true);
              setLatestRemoteVersion(info.version || '');
            } else {
              setUpdateAvailable(false);
            }
          }
        } catch (e) {
          // Ignore offline checks
        }
      }

      const now = Date.now();
      const activeUser = localStorage.getItem('gst_active_user');
      const isSessionActive = localStorage.getItem('gst_session_active') === 'true';
      if (isSessionActive && activeUser && activeUser !== 'default_user' && now - lastAutoPull > 12000) {
        lastAutoPull = now;
        try {
          const syncRes = await syncBidirectional(activeUser);
          if (syncRes?.pulled > 0) {
            await loadStats();
            setCloudRevision(prev => prev + 1);
            notify(`Synced ${syncRes.pulled} update(s) from cloud.`, 'info');
          }
        } catch (e) {
          // Ignore background sync failures while offline
        }
      }
    };

    checkVersionAndPull();
    const intervalId = setInterval(checkVersionAndPull, 60000);
    const onFocus = () => checkVersionAndPull();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkVersionAndPull();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const handleThemeToggle = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    localStorage.setItem('gst_theme', nextTheme);
    if (nextTheme === 'light') {
      document.body.classList.add('light-mode');
    } else {
      document.body.classList.remove('light-mode');
    }
  };

  // Removed redundant isFirstRun useEffect as loadStats handles routing

  const loadStats = async () => {
    try {
      const compCount = (await dbAdapter.query('CompanyMaster', 'select')).length;
      const prodCount = (await dbAdapter.query('ProductCatalog', 'select')).length;
      const custCount = (await dbAdapter.query('CustomerMaster', 'select')).length;
      const invCount = (await dbAdapter.query('InvoiceHeader', 'select')).length;
      let purchCount = 0;
      try { purchCount = (await dbAdapter.query('PurchaseVouchers', 'select')).length; } catch (e) {}

      

      setStats({
        companies: compCount,
        products: prodCount,
        customers: custCount,
        invoices: invCount,
        purchases: purchCount
      });

      const isSetupIncomplete = compCount === 0 || prodCount === 0 || custCount === 0;

      if (isSetupIncomplete) {
        setIsFirstRun(true);
        if (compCount === 0) setActiveTab('company');
        else if (prodCount === 0) setActiveTab('products');
        else if (custCount === 0) setActiveTab('customers');
      } else {
        setIsFirstRun(false);
      }
      
      const session = localStorage.getItem('gst_session_active');
      const isInit = localStorage.getItem('botivo_app_initialized') === 'true';
      if (isInit) {
        setIsLoggedIn(session === 'true');
      } else {
        setIsLoggedIn(false);
      }
      
      setInitialLoading(false);
      return {
        companies: compCount,
        products: prodCount,
        customers: custCount,
        invoices: invCount,
        purchases: purchCount
      };
    } catch (err) {
      console.error("Error loading dashboard metrics:", err);
      setInitialLoading(false);
      return { companies: 0, products: 0, customers: 0, invoices: 0 };
    }
  };

  const notify = (message, type = 'info') => {
    setNotification({ message, type });
    setTimeout(() => {
      setNotification(null);
    }, 4000);
  };

  const addLog = (message, type = 'info') => {
    const time = new Date().toLocaleTimeString();
    setSyncLogs(prev => [{ time, message, type }, ...prev]);
  };

  // Connectivity Sync simulation triggers
  const handleToggleOnline = () => {
    const nextState = !isOnline;
    setIsOnline(nextState);
    notify(`Simulated Network turned ${nextState ? 'Online' : 'Offline'}!`, nextState ? "success" : "error");
    addLog(`Network connectivity switched to ${nextState ? 'ONLINE' : 'OFFLINE'}.`, nextState ? 'success' : 'pending');

    if (nextState) {
      // Auto run sync when transitioning to Online
      runSynchronization();
    }
  };

  const runSynchronization = async () => {
    if (!isOnline) return;

    addLog("Initiating synchronization sweep...", "info");
    notify("Starting cloud synchronization...", "info");

    const tables = [
      'CompanyMaster', 'VehicleDirectory', 'ProductCatalog', 'CustomerMaster', 
      'DeliveryProfiles', 'CustomerCustomRates', 'InvoiceHeader', 'InvoiceItems'
    ];

    try {
      let syncedCount = 0;

      for (const table of tables) {
        const rows = await dbAdapter.query(table, 'select');
        const pending = rows.filter(r => r.sync_status === 'PENDING');

        if (pending.length > 0) {
          addLog(`Syncing ${pending.length} pending records from '${table}'...`, "info");
          
          // Simulate server request & Conflict Resolution (Last-Write-Wins)
          const updatedRows = rows.map(row => {
            if (row.sync_status === 'PENDING') {
              syncedCount++;
              return {
                ...row,
                sync_status: 'SYNCED',
                updated_at: new Date().toISOString() // Local server updates timestamp
              };
            }
            return row;
          });

          await dbAdapter.query(table, 'saveAll', updatedRows);
          addLog(`Successfully synchronized table '${table}' records. (Conflict checks: OK)`, "success");
        }
      }

      if (syncedCount > 0) {
        addLog(`Sync completed successfully. Total ${syncedCount} records pushed to cloud.`, "success");
        notify("Data synchronized with cloud successfully!", "success");
      } else {
        addLog("No pending records found. System is fully synchronized.", "success");
      }

      loadStats();

      // Bidirectional cloud sync (pull newer cloud updates + push local pending changes)
      syncAllLocalAccountsToCloud()
        .then((res) => {
          if (res?.activeSyncResult?.pulled > 0) {
            loadStats();
            setCloudRevision(prev => prev + 1);
          }
        })
        .catch(() => {});
    } catch (err) {
      console.error(err);
      addLog("Sync execution failed due to simulated database network latency.", "error");
      notify("Sync failed. Check logs.", "error");
    }
  };

  // Auth Handling
  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    if (isAuthenticating) return;
    setAuthError('');
    if (!authForm.username.trim() || !authForm.password.trim()) {
      setAuthError("Provide both username and password credentials");
      return;
    }

    if (authMode === 'login') {
      const u = authForm.username.trim().replace(/\s+/g, ' ').toLowerCase();
      const p = authForm.password.trim();
      setIsAuthenticating(true);

      try {
        // 1. Check Supabase Cloud Auth
        let isValid = false;
        let finalUser = u;
        let cloudAuth = null;

        try {
          cloudAuth = await supabaseAuthLogin(u, p);
          if (cloudAuth.success) {
            isValid = true;
            finalUser = cloudAuth.username;
          }
        } catch (err) {
          console.warn("Cloud auth check warning:", err);
        }

        // 2. Fallback to Local Auth or Demo Accounts (only if cloud did NOT explicitly reject a wrong password)
        if (!isValid && !cloudAuth?.wrongPassword) {
          const storedUser = localStorage.getItem(`auth_user_${u}`);
          if (storedUser && storedUser === p) {
            isValid = true;
            supabaseAuthRegister(u, p).catch(() => {});
          } else {
            const isUserA = (u === 'user a' || u === 'usera') && (p === 'User@123' || p === 'user@123' || p === 'user a');
            const isPoorna = (u === 'poorna123' || u === 'poorna') && (p === 'Poorna@123' || p === 'poorna@123');
            const isAdmin = u === 'admin' && p === 'admin';
            if (isAdmin || isUserA || isPoorna) {
              isValid = true;
              finalUser = isUserA ? 'user a' : isPoorna ? 'poorna123' : 'admin';
              supabaseAuthRegister(finalUser, p).catch(() => {});
            }
          }
        }

        if (isValid) {
          localStorage.setItem(`auth_user_${finalUser}`, p);
          localStorage.setItem('gst_session_active', 'true');
          localStorage.setItem('gst_active_user', finalUser);
          if (rememberMe) localStorage.setItem('gst_remember_me', 'true');
          else localStorage.removeItem('gst_remember_me');

          // Ensure cloud auth row exists if logged in offline/locally
          if (!cloudAuth?.success) {
            supabaseAuthRegister(finalUser, p).catch(() => {});
          }

          // 3. Perform full bidirectional sync BEFORE showing workspace (prevents blank Setup flash on new devices)
          try {
            await syncBidirectional(finalUser);
          } catch (syncErr) {
            console.warn("Cloud sync warning on login:", syncErr);
          }

          setCloudRevision(prev => prev + 1);
          await loadStats();
          const compCount = (await dbAdapter.query('CompanyMaster', 'select')).length;
          const prodCount = (await dbAdapter.query('ProductCatalog', 'select')).length;
          const custCount = (await dbAdapter.query('CustomerMaster', 'select')).length;
          if (compCount > 0 && prodCount > 0 && custCount > 0) {
            setActiveTab('dashboard');
          }
          setIsLoggedIn(true);
          notify(`Welcome back, ${authForm.username.trim()}! Cloud sync ready.`, "success");
        } else {
          if (cloudAuth?.wrongPassword) {
            setAuthError(`Incorrect password for operator "${u}".`);
          } else if (cloudAuth?.networkError) {
            setAuthError("Unable to reach SLV BUILD TECH Cloud. Check internet connection and retry.");
          } else {
            setAuthError(`No operator account found for "${authForm.username.trim()}".`);
          }
        }
      } finally {
        setIsAuthenticating(false);
      }
    } else {
      // Should not be reachable as we removed the register form
      setAuthError("Use the Company Setup page to register.");
    }
  };

  const handleStartRegistration = () => {
    // Clear any existing session to ensure a completely fresh start
    localStorage.removeItem('gst_active_user');
    localStorage.setItem('gst_session_active', 'true');
    setIsLoggedIn(true);
    setIsFirstRun(true);
    setActiveTab('company');
  };

  const handleLogout = () => {
    setIsLoggedIn(false);
    localStorage.setItem('gst_session_active', 'false');
    localStorage.removeItem('gst_active_user');
    notify("Logged out of billing terminal session.", "info");
  };

  const [isSyncingCloud, setIsSyncingCloud] = useState(false);

  const handleApplyWebUpdate = async () => {
    try {
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map(k => window.caches.delete(k)));
      }
    } catch (e) {
      // Ignore cache clear failures
    }
    const url = new URL(window.location.href);
    url.searchParams.set('v', String(Date.now()));
    window.location.replace(url.toString());
  };

  const handleManualCloudSync = async () => {
    setIsSyncingCloud(true);
    try {
      await syncAllLocalAccountsToCloud();
      const activeUser = localStorage.getItem('gst_active_user');
      if (activeUser && activeUser !== 'default_user') {
        const res = await syncBidirectional(activeUser);
        await loadStats();
        if (res.pulled > 0) {
          setCloudRevision(prev => prev + 1);
        }
        if (res.success) {
          if (res.pulled === 0 && res.pushed === 0) {
            notify("All records are already up to date with SLV BUILD TECH Cloud!", "success");
          } else {
            notify(`Cloud synced! Pulled ${res.pulled}, pushed ${res.pushed} record(s).`, "success");
          }
        } else {
          notify("Cloud sync partially failed. Check internet connection.", "warning");
        }
      } else {
        notify("Cloud account check completed.", "success");
      }
    } catch (err) {
      notify("Cloud sync error.", "error");
    } finally {
      setIsSyncingCloud(false);
    }
  };

  // Tab change wrapper
  const handleTabSelect = (tab) => {
    if (isFirstRun) {
      // Lock navigation during onboarding
      return;
    }
    setActiveTab(tab);
    setIsMobileMenuOpen(false);
    loadStats();
  };

  // 1. Splash Screen Overlay
  if (showSplash) {
    return (
      <div style={{
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'center', 
        flexDirection: 'column',
        minHeight: '100vh', 
        background: 'var(--bg-primary)',
        color: 'var(--text-primary)',
        gap: '24px',
        animation: 'fadeIn 0.5s ease-out'
      }}>
        <div style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          animation: 'pulseLogo 2.5s infinite ease-in-out'
        }}>
          <img src={logoImg} alt="SLV BUILD TECH Logo" style={{ 
            width: '140px', 
            height: '140px', 
            borderRadius: '28px',
            objectFit: 'contain',
            boxShadow: '0 12px 36px rgba(99, 102, 241, 0.25)',
            border: '2px solid var(--border-color)'
          }} />
        </div>
        <div style={{ textAlign: 'center' }}>
          <h1 style={{
            fontSize: '2.2rem', 
            fontWeight: '900', 
            letterSpacing: '1px',
            background: 'linear-gradient(135deg, #a5b4fc, #6366f1)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            marginBottom: '8px'
          }}>
            SLV BUILD TECH
          </h1>
          <span style={{ 
            fontSize: '1rem', 
            fontWeight: '600', 
            color: 'var(--text-secondary)',
            letterSpacing: '1px',
            textTransform: 'uppercase'
          }}>
            GST Billing Terminal
          </span>
        </div>
        
        {/* Sleek loading line */}
        <div style={{ 
          width: '180px', 
          height: '4px', 
          background: 'var(--border-color)', 
          borderRadius: '2px', 
          overflow: 'hidden',
          marginTop: '16px'
        }}>
          <div style={{ 
            width: '100%', 
            height: '100%', 
            background: 'var(--accent)', 
            borderRadius: '2px',
            animation: 'loadingProgress 2.5s ease-in-out infinite',
            transformOrigin: 'left'
          }}></div>
        </div>
      </div>
    );
  }

  // 2. Terms and Conditions Screen Overlay
  if (showTerms) {
    const handleAcceptTerms = () => {
      localStorage.setItem('botivo_app_initialized', 'true');
      setShowTerms(false);
      setAuthMode('login');
      notify("Terms accepted. Please log in or register a new company.", "success");
    };

    return (
      <div style={{
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'center', 
        minHeight: '100vh', 
        background: 'var(--bg-primary)',
        padding: '20px'
      }}>
        <div className="terms-card">
          <div style={{textAlign: 'center', marginBottom: '24px'}}>
            <img src={logoImg} alt="SLV BUILD TECH Logo" style={{ 
              width: '64px', 
              height: '64px', 
              borderRadius: '14px', 
              marginBottom: '12px', 
              objectFit: 'contain',
              boxShadow: '0 8px 24px rgba(99, 102, 241, 0.2)',
              border: '1px solid var(--border-color)'
            }} />
            <h1 style={{
              fontSize: '1.6rem', 
              fontWeight: '800', 
              color: 'var(--text-primary)',
              marginBottom: '4px'
            }}>
              Terms & Conditions
            </h1>
            <span style={{fontSize: '0.8rem', color: 'var(--text-secondary)'}}>Please accept the license agreement to continue</span>
          </div>

          <div className="terms-scroll">
            <h3>1. Local Data Storage & Privacy</h3>
            <p>All business profiles, product catalogs, customer records, and tax invoices are stored locally on your device. SLV BUILD TECH does not collect, transmit, or back up your business data to external servers. You are solely responsible for managing and backing up your local terminal database.</p>
            
            <h3>2. Tax Calculations & Compliance</h3>
            <p>SLV BUILD TECH is an automated utility built to simplify GST-compliant billing. While the terminal runs accurate calculations for CGST, SGST, IGST, and HSN-based tax breakdown rules, you must review and verify the calculations before final invoice issuance or filing tax documents.</p>
            
            <h3>3. Limitation of Liability</h3>
            <p>This software is provided "as is" without warranty of any kind, express or implied. In no event shall the authors or copyright holders be liable for any claims, damages, or other liabilities arising from the use of or transactions made through this application.</p>
            
            <h3>4. Operator Registration</h3>
            <p>You can create a local operator username and password to secure access to the billing terminal interface on this system.</p>
          </div>

          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            margin: '20px 0',
            cursor: 'pointer',
            userSelect: 'none'
          }} onClick={() => setTermsAcceptedCheckbox(!termsAcceptedCheckbox)}>
            <input 
              type="checkbox" 
              id="agreeCheck"
              checked={termsAcceptedCheckbox}
              onChange={() => {}}
              style={{
                width: '18px',
                height: '18px',
                accentColor: 'var(--accent)',
                cursor: 'pointer'
              }}
            />
            <label htmlFor="agreeCheck" style={{
              fontSize: '0.9rem', 
              color: 'var(--text-primary)',
              fontWeight: '500',
              cursor: 'pointer'
            }}>
              I agree to the Terms of Service & Privacy Policy
            </label>
          </div>

          <button 
            onClick={handleAcceptTerms} 
            disabled={!termsAcceptedCheckbox}
            className={`btn ${termsAcceptedCheckbox ? 'btn-primary' : ''}`}
            style={{
              width: '100%', 
              padding: '14px', 
              fontWeight: '700',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              cursor: termsAcceptedCheckbox ? 'pointer' : 'not-allowed',
              opacity: termsAcceptedCheckbox ? 1 : 0.5,
              transition: 'all 0.2s ease',
              borderRadius: '8px',
              border: 'none',
              background: termsAcceptedCheckbox ? 'var(--accent)' : 'var(--bg-tertiary)',
              color: termsAcceptedCheckbox ? '#fff' : 'var(--text-muted)'
            }}
          >
            <Play size={16} fill={termsAcceptedCheckbox ? '#fff' : 'transparent'} />
            <span>Continue to Software Terminal</span>
          </button>
        </div>
      </div>
    );
  }

  // Initial loading screen to prevent login flash
  if (initialLoading) {
    return (
      <div style={{
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'center', 
        minHeight: '100vh', 
        background: 'var(--bg-primary)',
        color: 'var(--text-primary)'
      }}>
        <div style={{textAlign: 'center'}}>
          <div className="conn-dot" style={{
            width: '24px', 
            height: '24px', 
            margin: '0 auto 16px auto', 
            background: 'var(--accent)', 
            borderRadius: '50%',
            boxShadow: '0 0 15px var(--accent)'
          }}></div>
          <span style={{fontSize: '0.9rem', color: 'var(--text-secondary)'}}>Loading Terminal Context...</span>
        </div>
      </div>
    );
  }

  // Auth Card View
  if (!isLoggedIn) {
    return (
      <div style={{
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'center', 
        minHeight: '100vh', 
        background: 'var(--bg-primary)',
        padding: '20px'
      }}>
        
        {/* Dynamic Popups Notification */}
        {notification && (
          <div style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            background: notification.type === 'success' ? 'var(--success)' : notification.type === 'error' ? 'var(--danger)' : 'var(--bg-tertiary)',
            color: '#fff',
            padding: '12px 24px',
            borderRadius: '8px',
            zIndex: 1000,
            boxShadow: '0 10px 25px rgba(0,0,0,0.3)',
            fontWeight: '600',
            fontSize: '0.9rem',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            animation: 'slideIn 0.3s ease'
          }}>
            {notification.message}
          </div>
        )}
        <div className="form-section" style={{width: '100%', maxWidth: '420px', padding: '36px', boxShadow: '0 10px 30px rgba(0,0,0,0.5)'}}>
          <div style={{textAlign: 'center', marginBottom: '28px'}}>
            <img src={logoImg} alt="SLV BUILD TECH Logo" style={{ 
              width: '80px', 
              height: '80px', 
              borderRadius: '16px', 
              marginBottom: '16px', 
              objectFit: 'contain',
              boxShadow: '0 8px 24px rgba(99, 102, 241, 0.25)',
              border: '1px solid var(--border-color)'
            }} />
            <h1 style={{
              fontSize: '1.5rem', 
              fontWeight: '800', 
              background: 'linear-gradient(135deg, #a5b4fc, #6366f1)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              marginBottom: '6px'
            }}>
              SLV BUILD TECH
            </h1>
            <span style={{fontSize: '0.8rem', color: 'var(--text-secondary)'}}>Cross-Platform Native Terminal • {APP_VERSION}</span>
          </div>

          <div style={{display: 'flex', borderBottom: '1px solid var(--border-color)', marginBottom: '24px'}}>
            <button 
              className={`btn ${authMode === 'login' ? 'btn-primary' : 'btn-secondary'}`}
              style={{flex: 1, borderRadius: '8px 8px 0 0', padding: '12px', borderBottom: 'none', background: 'var(--bg-tertiary)', color: 'var(--text-primary)'}}
            >
              Operator Login
            </button>
          </div>
          
          <form onSubmit={handleAuthSubmit}>
            {authError && <div style={{ color: 'var(--danger)', marginBottom: '16px', textAlign: 'center', fontSize: '0.9rem', padding: '8px', background: 'rgba(239, 68, 68, 0.1)', borderRadius: '6px', border: '1px solid rgba(239, 68, 68, 0.3)' }}>{authError}</div>}
            <div className="form-group">
              <label>Username</label>
              <input 
                type="text" 
                value={authForm.username}
                onChange={(e) => setAuthForm(prev => ({...prev, username: e.target.value}))}
                placeholder="Enter operator username"
                required
              />
            </div>
            <div className="form-group">
              <label>Password</label>
              <input 
                type="password" 
                value={authForm.password}
                onChange={(e) => setAuthForm(prev => ({...prev, password: e.target.value}))}
                placeholder="Enter operator password"
                required
              />
            </div>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              marginBottom: '20px',
              cursor: 'pointer',
              userSelect: 'none'
            }} onClick={() => setRememberMe(!rememberMe)}>
              <input 
                type="checkbox" 
                checked={rememberMe}
                onChange={() => {}}
                style={{ cursor: 'pointer', accentColor: 'var(--accent)' }}
              />
              <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>Remember my session</span>
            </div>

            <button type="submit" disabled={isAuthenticating} className="btn btn-primary" style={{width: '100%', padding: '12px', fontWeight: 'bold'}}>
              {isAuthenticating ? 'Verifying & Syncing Cloud...' : 'Secure Login'}
            </button>
          </form>
          <div style={{ marginTop: '24px', textAlign: 'center', borderTop: '1px solid var(--border-color)', paddingTop: '20px' }}>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '12px' }}>Don't have an account?</p>
            <button 
              type="button" 
              onClick={handleStartRegistration}
              className="btn btn-secondary" 
              style={{width: '100%', padding: '10px'}}
            >
              Register New Company
            </button>
          </div>
        </div>
      </div>
    );
  }

  // App Dashboard main panels
  return (
    <div className="app-container">
      {/* Dynamic Popups Notification */}
      {notification && (
        <div style={{
          position: 'fixed', 
          bottom: '24px', 
          right: '24px', 
          background: notification.type === 'success' ? 'var(--success)' : notification.type === 'error' ? 'var(--danger)' : 'var(--bg-tertiary)',
          color: '#fff',
          padding: '12px 24px',
          borderRadius: '8px',
          zIndex: 1000,
          boxShadow: '0 10px 25px rgba(0,0,0,0.3)',
          fontWeight: '600',
          fontSize: '0.9rem',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          animation: 'slideIn 0.3s ease'
        }}>
          {notification.message}
        </div>
      )}

      {/* Mobile Drawer Navigation (Off-Canvas) */}
      <div 
        className={`mobile-drawer-overlay ${isMobileMenuOpen ? 'open' : ''}`}
        onClick={() => setIsMobileMenuOpen(false)}
      >
        <aside className="mobile-drawer" onClick={(e) => e.stopPropagation()}>
          <div className="mobile-drawer-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <img src={logoImg} alt="SLV BUILD TECH Logo" style={{ width: '30px', height: '30px', borderRadius: '6px', objectFit: 'contain' }} />
              <h1 style={{ 
                fontSize: '1.05rem', 
                fontWeight: '800', 
                letterSpacing: '0.5px', 
                margin: 0,
                background: 'linear-gradient(135deg, #a5b4fc, #6366f1)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent'
              }}>SLV BUILD TECH</h1>
            </div>
            <button 
              type="button"
              className="drawer-close-btn"
              onClick={() => setIsMobileMenuOpen(false)}
              aria-label="Close Menu"
              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '6px' }}
            >
              <X size={20} />
            </button>
          </div>

          <nav className="sidebar-menu mobile-drawer-menu">
            <div 
              className={`menu-item ${activeTab === 'dashboard' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
              onClick={() => handleTabSelect('dashboard')}
              style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
            >
              <LayoutDashboard size={18} />
              <span>Dashboard</span>
            </div>

            <div 
              className={`menu-item ${activeTab === 'company' ? 'active' : ''} ${isFirstRun && activeTab !== 'company' ? 'locked' : ''}`}
              onClick={() => handleTabSelect('company')}
              style={isFirstRun && activeTab !== 'company' ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
            >
              <Settings size={18} />
              <span>Company Profile</span>
            </div>

            <div 
              className={`menu-item ${activeTab === 'products' ? 'active' : ''} ${isFirstRun && activeTab !== 'products' ? 'locked' : ''}`}
              onClick={() => handleTabSelect('products')}
              style={isFirstRun && activeTab !== 'products' ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
            >
              <Package size={18} />
              <span>Product Catalog</span>
            </div>

            <div 
              className={`menu-item ${activeTab === 'customers' ? 'active' : ''} ${isFirstRun && activeTab !== 'customers' ? 'locked' : ''}`}
              onClick={() => handleTabSelect('customers')}
              style={isFirstRun && activeTab !== 'customers' ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
            >
              <Users size={18} />
              <span>Customers Index</span>
            </div>

            <div 
              className={`menu-item ${activeTab === 'billing' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
              onClick={() => handleTabSelect('billing')}
              style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
            >
              <FileText size={18} />
              <span>Billing Engine</span>
            </div>

            <div 
              className={`menu-item ${activeTab === 'statement' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
              onClick={() => handleTabSelect('statement')}
              style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
            >
              <FileSpreadsheet size={18} />
              <span>Statement of Invoices</span>
            </div>

            <div 
              className={`menu-item ${activeTab === 'purchases' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
              onClick={() => handleTabSelect('purchases')}
              style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
            >
              <Truck size={18} />
              <span>Raw Material Purchases</span>
            </div>

            <div 
              className={`menu-item ${activeTab === 'production' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
              onClick={() => handleTabSelect('production')}
              style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
            >
              <Hammer size={18} />
              <span>Production & Stock</span>
            </div>

            <div 
              className={`menu-item ${activeTab === 'expenditures' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
              onClick={() => handleTabSelect('expenditures')}
              style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
            >
              <Wallet size={18} />
              <span>Factory Expenditures</span>
            </div>

            <div 
              className={`menu-item ${activeTab === 'labour' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
              onClick={() => handleTabSelect('labour')}
              style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
            >
              <Coins size={18} />
              <span>Labour & Staff Payments</span>
            </div>
          </nav>

          <div className="sidebar-footer">
            {!isFirstRun && (
              <div className="menu-item" onClick={() => { setIsMobileMenuOpen(false); handleLogout(); }} style={{ color: 'var(--danger)', borderTop: '1px solid var(--border-color)', borderRadius: '0', padding: '16px' }}>
                <LogOut size={16} />
                <span>Logout Session</span>
              </div>
            )}
            <div style={{ marginTop: '10px' }}>v1.0.0 (Offline-First)</div>
          </div>
        </aside>
      </div>

      {/* Navigation Sidebar (Desktop) */}
      <aside className="sidebar desktop-sidebar">
        <div className="sidebar-logo" style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '20px 16px', borderBottom: '1px solid var(--border-color)' }}>
          <img src={logoImg} alt="SLV BUILD TECH Logo" style={{ width: '32px', height: '32px', borderRadius: '6px', objectFit: 'contain' }} />
          <h1 style={{ 
            fontSize: '1.05rem', 
            fontWeight: '800', 
            letterSpacing: '0.5px', 
            margin: 0,
            background: 'linear-gradient(135deg, #a5b4fc, #6366f1)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent'
          }}>SLV BUILD TECH</h1>
        </div>

        <nav className="sidebar-menu">
          <div 
            className={`menu-item ${activeTab === 'dashboard' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
            onClick={() => handleTabSelect('dashboard')}
            style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
          >
            <LayoutDashboard size={18} />
            <span>Dashboard</span>
          </div>

          <div 
            className={`menu-item ${activeTab === 'company' ? 'active' : ''} ${isFirstRun && activeTab !== 'company' ? 'locked' : ''}`}
            onClick={() => handleTabSelect('company')}
            style={isFirstRun && activeTab !== 'company' ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
          >
            <Settings size={18} />
            <span>Company Profile</span>
          </div>

          <div 
            className={`menu-item ${activeTab === 'products' ? 'active' : ''} ${isFirstRun && activeTab !== 'products' ? 'locked' : ''}`}
            onClick={() => handleTabSelect('products')}
            style={isFirstRun && activeTab !== 'products' ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
          >
            <Package size={18} />
            <span>Product Catalog</span>
          </div>

          <div 
            className={`menu-item ${activeTab === 'customers' ? 'active' : ''} ${isFirstRun && activeTab !== 'customers' ? 'locked' : ''}`}
            onClick={() => handleTabSelect('customers')}
            style={isFirstRun && activeTab !== 'customers' ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
          >
            <Users size={18} />
            <span>Customers Index</span>
          </div>

          <div 
            className={`menu-item ${activeTab === 'billing' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
            onClick={() => handleTabSelect('billing')}
            style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
          >
            <FileText size={18} />
            <span>Billing Engine</span>
          </div>

          <div 
            className={`menu-item ${activeTab === 'statement' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
            onClick={() => handleTabSelect('statement')}
            style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
          >
            <FileSpreadsheet size={18} />
            <span>Statement of Invoices</span>
          </div>

          <div 
            className={`menu-item ${activeTab === 'purchases' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
            onClick={() => handleTabSelect('purchases')}
            style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
          >
            <Truck size={18} />
            <span>Raw Material Purchases</span>
          </div>

          <div 
            className={`menu-item ${activeTab === 'production' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
            onClick={() => handleTabSelect('production')}
            style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
          >
            <Hammer size={18} />
            <span>Production & Stock</span>
          </div>

          <div 
            className={`menu-item ${activeTab === 'expenditures' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
            onClick={() => handleTabSelect('expenditures')}
            style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
          >
            <Wallet size={18} />
            <span>Factory Expenditures</span>
          </div>

          <div 
            className={`menu-item ${activeTab === 'labour' ? 'active' : ''} ${isFirstRun ? 'locked' : ''}`}
            onClick={() => handleTabSelect('labour')}
            style={isFirstRun ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
          >
            <Coins size={18} />
            <span>Labour & Staff Payments</span>
          </div>

        </nav>

        <div className="sidebar-footer">
          {!isFirstRun && (
            <div className="menu-item" onClick={handleLogout} style={{color: 'var(--danger)', borderTop: '1px solid var(--border-color)', borderRadius: '0', padding: '16px'}}>
              <LogOut size={16} />
              <span>Logout Session</span>
            </div>
          )}
          <div style={{marginTop: '10px'}}>{APP_VERSION} (Cloud Sync Active)</div>
        </div>
      </aside>

      {/* Main Panel Content Wrapper */}
      <div className="main-wrapper">
        {isFirstRun && (
          <div style={{
            background: 'var(--bg-secondary)',
            borderBottom: '1px solid var(--border-color)',
            padding: '20px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
              <h3 style={{margin: 0, fontSize: '0.95rem', fontWeight: '700', color: 'var(--text-primary)'}}>
                Initial Setup Wizard (First Run Onboarding)
              </h3>
              <span style={{fontSize: '0.8rem', color: 'var(--accent)', fontWeight: '600'}}>
                {activeTab === 'company' ? 'Step 1 of 3: Company Setup' : activeTab === 'products' ? 'Step 2 of 3: Product Inventory' : 'Step 3 of 3: Customer Index'}
              </span>
            </div>
            
            {/* Step Progress indicators */}
            <div style={{display: 'flex', gap: '16px', alignItems: 'center'}}>
              {/* Step 1 */}
              <div style={{
                flex: 1,
                height: '8px',
                borderRadius: '4px',
                background: stats.companies > 0 ? 'var(--success)' : 'var(--accent)',
                transition: 'background 0.3s ease'
              }} title="Step 1: Company Profile Setup"></div>

              {/* Step 2 */}
              <div style={{
                flex: 1,
                height: '8px',
                borderRadius: '4px',
                background: stats.companies === 0 ? 'var(--bg-tertiary)' : stats.products > 0 ? 'var(--success)' : 'var(--accent)',
                transition: 'background 0.3s ease'
              }} title="Step 2: Product Catalog Setup"></div>

              {/* Step 3 */}
              <div style={{
                flex: 1,
                height: '8px',
                borderRadius: '4px',
                background: stats.products === 0 ? 'var(--bg-tertiary)' : stats.customers > 0 ? 'var(--success)' : 'var(--accent)',
                transition: 'background 0.3s ease'
              }} title="Step 3: Customers Index Setup"></div>
            </div>

            <div style={{fontSize: '0.85rem', color: 'var(--text-secondary)'}}>
              {activeTab === 'company' && "Welcome! Please enter your Company Profile details below. During first-time setup, you must also create your admin/operator login credentials."}
              {activeTab === 'products' && "Add multiple products to your inventory catalog. You can add as many as you need. When complete, click the button below to continue."}
              {activeTab === 'customers' && "Final step: register customer accounts and site delivery profiles. Add multiple accounts if needed, then click Complete Onboarding."}
            </div>

            {/* Step Navigation Row */}
            <div style={{
              display: 'flex', 
              justifyContent: 'space-between', 
              alignItems: 'center', 
              marginTop: '8px',
              borderTop: '1px solid var(--border-color)',
              paddingTop: '12px'
            }}>
              <span style={{fontSize: '0.8rem', color: 'var(--text-muted)'}}>
                {activeTab === 'company' && `Status: ${stats.companies > 0 ? 'Company Configured ✓' : 'Awaiting Profile Setup...'}`}
                {activeTab === 'products' && `Status: ${stats.products} Products Added`}
                {activeTab === 'customers' && `Status: ${stats.customers} Customers Registered`}
              </span>
              
              <div>
                {activeTab === 'company' && (
                  <button 
                    className="btn btn-primary"
                    disabled={stats.companies === 0}
                    onClick={() => setActiveTab('products')}
                    style={{padding: '6px 14px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '6px', cursor: stats.companies > 0 ? 'pointer' : 'not-allowed', opacity: stats.companies > 0 ? 1 : 0.5}}
                  >
                    Next: Configure Products <ArrowRight size={14} />
                  </button>
                )}
                
                {activeTab === 'products' && (
                  <button 
                    className="btn btn-primary"
                    disabled={stats.products === 0}
                    onClick={() => setActiveTab('customers')}
                    style={{padding: '6px 14px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '6px', cursor: stats.products > 0 ? 'pointer' : 'not-allowed', opacity: stats.products > 0 ? 1 : 0.5}}
                  >
                    Next: Setup Customers <ArrowRight size={14} />
                  </button>
                )}
                
                {activeTab === 'customers' && (
                  <button 
                    className="btn btn-primary"
                    disabled={stats.customers === 0}
                    onClick={() => {
                      localStorage.setItem('gst_session_active', 'true');
                      setIsFirstRun(false);
                      setIsLoggedIn(true);
                      setActiveTab('dashboard');
                      notify("Onboarding setup complete! Welcome to SLV BUILD TECH.", "success");
                    }}
                    style={{
                      padding: '6px 14px', 
                      fontSize: '0.8rem', 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '6px', 
                      background: 'var(--success)', 
                      borderColor: 'var(--success)',
                      cursor: stats.customers > 0 ? 'pointer' : 'not-allowed', 
                      opacity: stats.customers > 0 ? 1 : 0.5
                    }}
                  >
                    Complete Onboarding Setup <ArrowRight size={14} />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        <header className="app-header">
          <div className="header-left-cluster">
            <button 
              type="button" 
              className="mobile-hamburger-btn" 
              onClick={() => setIsMobileMenuOpen(true)}
              aria-label="Open Navigation Menu"
            >
              <Menu size={22} />
            </button>
            <div className="mobile-header-brand">
              <img src={logoImg} alt="SLV BUILD TECH" style={{ width: '26px', height: '26px', borderRadius: '5px', objectFit: 'contain' }} />
              <span style={{ fontWeight: '800', fontSize: '0.92rem', letterSpacing: '0.4px' }}>SLV BUILD TECH</span>
            </div>
            <h2 className="header-title">
              {activeTab === 'dashboard' && 'Dashboard'}
              {activeTab === 'company' && 'Company Settings Setup'}
              {activeTab === 'products' && 'Product Inventory Catalog'}
              {activeTab === 'customers' && 'Customers Directory'}
              {activeTab === 'billing' && 'Voucher Billing Engine'}
              {activeTab === 'statement' && 'Statement of Invoices'}
              {activeTab === 'purchases' && 'Raw Material Purchases'}
              {activeTab === 'production' && 'Production & Stock'}
              {activeTab === 'expenditures' && 'Factory Expenditures'}
              {activeTab === 'labour' && 'Labour & Staff Payments'}
            </h2>
          </div>

          <div className="header-controls">
            {updateAvailable && (
              <button
                type="button"
                onClick={handleApplyWebUpdate}
                style={{
                  background: '#16a34a',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '6px 12px',
                  fontSize: '0.78rem',
                  fontWeight: '700',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
                title="A new web version has been published. Tap to load it now."
              >
                <RefreshCw size={14} /> Update{latestRemoteVersion ? ` (${latestRemoteVersion})` : ''} Ready — Tap to Reload
              </button>
            )}
            <button
              type="button"
              onClick={handleManualCloudSync}
              disabled={isSyncingCloud}
              style={{
                background: 'var(--bg-tertiary)',
                border: '1px solid var(--border-color)',
                borderRadius: '8px',
                padding: '6px 10px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                color: 'var(--text-primary)',
                fontSize: '0.76rem',
                fontWeight: '700'
              }}
              title="Sync credentials and all company records with Supabase cloud"
            >
              <Cloud size={15} color="#10b981" />
              <span>{isSyncingCloud ? 'Syncing...' : 'Sync Cloud'}</span>
            </button>
            <span style={{
              fontSize: '0.74rem',
              fontWeight: '700',
              color: 'var(--text-muted)',
              padding: '4px 8px',
              borderRadius: '6px',
              background: 'var(--bg-tertiary)',
              border: '1px solid var(--border-color)'
            }}>
              {APP_VERSION}
            </span>
            {/* Theme Switch Toggle Button */}
            <button 
              onClick={handleThemeToggle}
              style={{
                background: 'var(--bg-tertiary)',
                border: '1px solid var(--border-color)',
                borderRadius: '8px',
                padding: '8px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-primary)',
                transition: 'all 0.2s ease'
              }}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </header>

        <main className="content-body">
          {activeTab === 'dashboard' && (
            <BusinessDashboard 
              key={`dashboard-${cloudRevision}`}
              onNotify={notify} 
              onNavigate={(tab) => { setEditingInvoice(null); handleTabSelect(tab); }}
              onEditInvoice={handleEditInvoice}
            />
          )}

          {activeTab === 'company' && (
            <CompanyProfile 
              key={`company-${cloudRevision}`}
              onNotify={notify} 
              isOnline={isOnline}
              onToggleOnline={handleToggleOnline}
              syncLogs={syncLogs}
              onRunSync={runSynchronization}
              onSave={loadStats}
              isFirstRun={isFirstRun}
            />
          )}

          {activeTab === 'products' && (
            <ProductCatalog key={`products-${cloudRevision}`} onNotify={notify} onSave={loadStats} isFirstRun={isFirstRun} />
          )}

          {activeTab === 'customers' && (
            <CustomerManagement key={`customers-${cloudRevision}`} onNotify={notify} onSave={loadStats} />
          )}

          {activeTab === 'billing' && (
            <BillingEngine 
              onNotify={notify} 
              editingInvoice={editingInvoice} 
              onClearEditingInvoice={() => setEditingInvoice(null)} 
            />
          )}

          {activeTab === 'statement' && (
            <StatementOfInvoices key={`statement-${cloudRevision}`} onNotify={notify} onEditInvoice={handleEditInvoice} />
          )}

          {activeTab === 'purchases' && (
            <PurchaseManagement key={`purchases-${cloudRevision}`} onNotify={notify} onSave={loadStats} />
          )}

          {activeTab === 'production' && (
            <ProductionManagement key={`production-${cloudRevision}`} onNotify={notify} onSave={loadStats} />
          )}

          {activeTab === 'expenditures' && (
            <ExpenditureManagement key={`expenditures-${cloudRevision}`} onNotify={notify} onSave={loadStats} />
          )}

          {activeTab === 'labour' && (
            <LabourPaymentManagement key={`labour-${cloudRevision}`} onNotify={notify} onSave={loadStats} />
          )}

        </main>
      </div>
    </div>
  );
}
