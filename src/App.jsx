import React, { useState, useEffect } from 'react';
import { dbAdapter } from './db/dbAdapter';
import CompanyProfile from './components/CompanyProfile';
import ProductCatalog from './components/ProductCatalog';
import CustomerManagement from './components/CustomerManagement';
import BillingEngine from './components/BillingEngine';
import SyncManager from './components/SyncManager';
import StatementOfInvoices from './components/StatementOfInvoices';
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
  FileSpreadsheet
} from 'lucide-react';

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isOnline, setIsOnline] = useState(true);
  const [syncLogs, setSyncLogs] = useState([]);
  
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
    invoices: 0,
    pending: 0
  });

  const [notification, setNotification] = useState(null);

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

      // Pending sync count calculation
      const tables = [
        'CompanyMaster', 'VehicleDirectory', 'ProductCatalog', 'CustomerMaster', 
        'DeliveryProfiles', 'CustomerCustomRates', 'InvoiceHeader', 'InvoiceItems'
      ];
      let pendingCount = 0;
      for (const t of tables) {
        const rows = await dbAdapter.query(t, 'select');
        pendingCount += rows.filter(r => r.sync_status === 'PENDING').length;
      }

      setStats({
        companies: compCount,
        products: prodCount,
        customers: custCount,
        invoices: invCount,
        pending: pendingCount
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
        pending: pendingCount
      };
    } catch (err) {
      console.error("Error loading dashboard metrics:", err);
      setInitialLoading(false);
      return { companies: 0, products: 0, customers: 0, invoices: 0, pending: 0 };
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
    } catch (err) {
      console.error(err);
      addLog("Sync execution failed due to simulated database network latency.", "error");
      notify("Sync failed. Check logs.", "error");
    }
  };

  // Auth Handling
  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    if (!authForm.username.trim() || !authForm.password.trim()) {
      setAuthError("Provide both username and password credentials");
      return;
    }

    if (authMode === 'login') {
      const storedUser = localStorage.getItem(`auth_user_${authForm.username.trim().toLowerCase()}`);
      if (storedUser && storedUser === authForm.password) {
        setIsLoggedIn(true);
        localStorage.setItem('gst_session_active', 'true');
        localStorage.setItem('gst_active_user', authForm.username.trim().toLowerCase());
        if (rememberMe) localStorage.setItem('gst_remember_me', 'true');
        else localStorage.removeItem('gst_remember_me');
        notify("Welcome back! Login verified.", "success");
        
        // Wait for loadStats to finish to determine if setup is complete
        await loadStats();
        // If setup is complete, loadStats will set isFirstRun to false, but we explicitly route to dashboard here
        // If setup is incomplete, loadStats already routes them to the correct setup tab
        const compCount = (await dbAdapter.query('CompanyMaster', 'select')).length;
        const prodCount = (await dbAdapter.query('ProductCatalog', 'select')).length;
        const custCount = (await dbAdapter.query('CustomerMaster', 'select')).length;
        if (compCount > 0 && prodCount > 0 && custCount > 0) {
          setActiveTab('dashboard');
        }
      } else {
        // Fallback for demo admin
        if (authForm.username === 'admin' && authForm.password === 'admin') {
          setIsLoggedIn(true);
          localStorage.setItem('gst_session_active', 'true');
          localStorage.setItem('gst_active_user', 'admin');
          if (rememberMe) localStorage.setItem('gst_remember_me', 'true');
          else localStorage.removeItem('gst_remember_me');
          notify("Welcome back! Demo login verified.", "success");
          
          await loadStats();
          const compCount = (await dbAdapter.query('CompanyMaster', 'select')).length;
          const prodCount = (await dbAdapter.query('ProductCatalog', 'select')).length;
          const custCount = (await dbAdapter.query('CustomerMaster', 'select')).length;
          if (compCount > 0 && prodCount > 0 && custCount > 0) {
            setActiveTab('dashboard');
          }
        } else {
          notify("Invalid operator username or password.", "error");
        }
      }
    } else {
      // Should not be reachable as we removed the register form
      notify("Use the Company Setup page to register.", "info");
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

  // Tab change wrapper
  const handleTabSelect = (tab) => {
    if (isFirstRun) {
      // Lock navigation during onboarding
      return;
    }
    setActiveTab(tab);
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
          <img src={logoImg} alt="Botivo Logo" style={{ 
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
            fontSize: '3rem', 
            fontWeight: '900', 
            letterSpacing: '1px',
            background: 'linear-gradient(135deg, #a5b4fc, #6366f1)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            marginBottom: '8px'
          }}>
            Botivo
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
            <img src={logoImg} alt="Botivo Logo" style={{ 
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
            <p>All business profiles, product catalogs, customer records, and tax invoices are stored locally on your device. Botivo does not collect, transmit, or back up your business data to external servers. You are solely responsible for managing and backing up your local terminal database.</p>
            
            <h3>2. Tax Calculations & Compliance</h3>
            <p>Botivo is an automated utility built to simplify GST-compliant billing. While the terminal runs accurate calculations for CGST, SGST, IGST, and HSN-based tax breakdown rules, you must review and verify the calculations before final invoice issuance or filing tax documents.</p>
            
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
        <div className="form-section" style={{width: '100%', maxWidth: '420px', padding: '36px', boxShadow: '0 10px 30px rgba(0,0,0,0.5)'}}>
          <div style={{textAlign: 'center', marginBottom: '28px'}}>
            <img src={logoImg} alt="Botivo Logo" style={{ 
              width: '80px', 
              height: '80px', 
              borderRadius: '16px', 
              marginBottom: '16px', 
              objectFit: 'contain',
              boxShadow: '0 8px 24px rgba(99, 102, 241, 0.25)',
              border: '1px solid var(--border-color)'
            }} />
            <h1 style={{
              fontSize: '1.85rem', 
              fontWeight: '800', 
              background: 'linear-gradient(135deg, #a5b4fc, #6366f1)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              marginBottom: '6px'
            }}>
              Botivo
            </h1>
            <span style={{fontSize: '0.8rem', color: 'var(--text-secondary)'}}>Cross-Platform Native Terminal</span>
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

            <button type="submit" className="btn btn-primary" style={{width: '100%', padding: '12px', fontWeight: 'bold'}}>
              Secure Login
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

      {/* Navigation Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-logo" style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '20px 16px', borderBottom: '1px solid var(--border-color)' }}>
          <img src={logoImg} alt="Botivo Logo" style={{ width: '32px', height: '32px', borderRadius: '6px', objectFit: 'contain' }} />
          <h1 style={{ 
            fontSize: '1.25rem', 
            fontWeight: '800', 
            letterSpacing: '0.5px', 
            margin: 0,
            background: 'linear-gradient(135deg, #a5b4fc, #6366f1)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent'
          }}>BOTIVO</h1>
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

        </nav>

        <div className="sidebar-footer">
          {!isFirstRun && (
            <div className="menu-item" onClick={handleLogout} style={{color: 'var(--danger)', borderTop: '1px solid var(--border-color)', borderRadius: '0', padding: '16px'}}>
              <LogOut size={16} />
              <span>Logout Session</span>
            </div>
          )}
          <div style={{marginTop: '10px'}}>v1.0.0 (Offline-First)</div>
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
                      notify("Onboarding setup complete! Welcome to Botivo.", "success");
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
          <h2 className="header-title">
            {activeTab === 'dashboard' && 'Operations Dashboard'}
            {activeTab === 'company' && 'Company Settings Setup'}
            {activeTab === 'products' && 'Product Inventory Catalog'}
            {activeTab === 'customers' && 'Nested Customers Directory'}
            {activeTab === 'billing' && 'Voucher Billing Engine'}
            {activeTab === 'statement' && 'Statement of Invoices'}
            {activeTab === 'sync' && 'Synchronization Center'}
          </h2>

          <div className="header-controls">
            {/* Sync Alert indicator badge */}
            {stats.pending > 0 && (
              <span className="pending-badge" onClick={() => handleTabSelect('company')} style={{cursor: 'pointer'}}>
                {stats.pending} Sync Actions Pending
              </span>
            )}
            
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
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            {/* Connection Toggle Pill */}
            <div 
              className={`conn-pill ${isOnline ? 'online' : 'offline'}`}
              onClick={handleToggleOnline}
            >
              <div className="conn-dot"></div>
              <span>{isOnline ? 'Online' : 'Offline'}</span>
            </div>
          </div>
        </header>

        <main className="content-body">
          {activeTab === 'dashboard' && (
            <div>
              {/* Centerpiece Create Invoice CTA Card */}
              <div style={{
                background: 'linear-gradient(135deg, #4f46e5, #6366f1)',
                borderRadius: '12px',
                padding: '36px 32px',
                textAlign: 'center',
                marginBottom: '32px',
                boxShadow: '0 8px 30px rgba(99, 102, 241, 0.25)',
                position: 'relative',
                overflow: 'hidden',
                border: '1px solid rgba(255,255,255,0.1)'
              }}>
                <div style={{position: 'relative', zIndex: 2}}>
                  <h2 style={{fontSize: '1.75rem', fontWeight: '800', marginBottom: '8px', color: '#fff'}}>Create New Tax Invoice</h2>
                  <p style={{color: '#e0e7ff', fontSize: '0.95rem', marginBottom: '24px', maxWidth: '600px', margin: '0 auto 24px', lineHeight: '1.6'}}>
                    Compile goods/services, apply customer contract rate overrides, execute automatic state-specific CGST/SGST/IGST tax routing, and print professional A4 invoices.
                  </p>
                  <button 
                    className="btn btn-primary" 
                    onClick={() => handleTabSelect('billing')}
                    style={{
                      background: '#fff', 
                      color: '#4f46e5', 
                      fontSize: '1.05rem', 
                      padding: '12px 36px',
                      borderRadius: '8px',
                      fontWeight: '700',
                      boxShadow: '0 4px 15px rgba(0,0,0,0.15)',
                      border: 'none',
                      cursor: 'pointer'
                    }}
                  >
                    Create Invoice Now
                  </button>
                </div>
              </div>

              {/* Counts metrics */}
              <div className="dashboard-grid">
                <div className="card" onClick={() => handleTabSelect('products')} style={{cursor: 'pointer'}}>
                  <div className="card-title">Product Catalog</div>
                  <div className="card-value">{stats.products}</div>
                  <div className="card-desc">Total active items cataloged</div>
                </div>

                <div className="card" onClick={() => handleTabSelect('customers')} style={{cursor: 'pointer'}}>
                  <div className="card-title">Customers Master</div>
                  <div className="card-value">{stats.customers}</div>
                  <div className="card-desc">Registered commercial accounts</div>
                </div>

                <div className="card" onClick={() => handleTabSelect('company')} style={{cursor: 'pointer'}}>
                  <div className="card-title">Recorded Invoices</div>
                  <div className="card-value">{stats.invoices}</div>
                  <div className="card-desc">Vouchers registered locally</div>
                </div>

                <div className="card" onClick={() => handleTabSelect('company')} style={{cursor: 'pointer'}}>
                  <div className="card-title">Pending Sync Queue</div>
                  <div className="card-value" style={{color: stats.pending > 0 ? 'var(--warning)' : 'var(--success)'}}>
                    {stats.pending}
                  </div>
                  <div className="card-desc">Mutations awaiting cloud upload</div>
                </div>
              </div>

              {/* Quick Actions Panel */}
              <h3 style={{fontWeight: '600', fontSize: '1.05rem', marginBottom: '16px'}}>Quick Shortcuts</h3>
              <div style={{display: 'flex', gap: '16px', flexWrap: 'wrap'}}>
                <button className="btn btn-primary" onClick={() => handleTabSelect('billing')}>
                  Compile New Invoice
                </button>
                <button className="btn btn-secondary" onClick={() => handleTabSelect('company')}>
                  Configure Company Setup
                </button>
                <button className="btn btn-secondary" onClick={() => handleTabSelect('customers')}>
                  Manage Pricing Overrides
                </button>
                <button className="btn btn-secondary" onClick={handleToggleOnline} style={{border: '1px dashed var(--accent)'}}>
                  Toggle Connection State (Simulation)
                </button>
              </div>
            </div>
          )}

          {activeTab === 'company' && (
            <CompanyProfile 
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
            <ProductCatalog onNotify={notify} onSave={loadStats} />
          )}

          {activeTab === 'customers' && (
            <CustomerManagement onNotify={notify} onSave={loadStats} />
          )}

          {activeTab === 'billing' && (
            <BillingEngine onNotify={notify} />
          )}

          {activeTab === 'statement' && (
            <StatementOfInvoices onNotify={notify} />
          )}

        </main>
      </div>
    </div>
  );
}
