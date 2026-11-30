const fs = require('fs');

let appCode = fs.readFileSync('src/App.jsx', 'utf8');

// App.jsx patching
// 1. Remove pending calculation
appCode = appCode.replace(/\/\/\s*Pending sync count calculation[\s\S]*?let pendingCount = 0;[\s\S]*?for \(const t of tables\) \{[\s\S]*?const rows = await dbAdapter\.query\(t, 'select'\);[\s\S]*?pendingCount \+= rows\.filter\(r => r\.sync_status === 'PENDING'\)\.length;[\s\S]*?\}/g, '');

// 2. Remove pending from setStats
appCode = appCode.replace(/,\s*pending:\s*pendingCount/g, '');
appCode = appCode.replace(/,\s*pending:\s*0/g, '');

// 3. handleAuthSubmit fixes
appCode = appCode.replace('notify("Invalid operator username or password.", "error");', 'setAuthError("Invalid operator username or password.");');
appCode = appCode.replace('notify("Use the Company Setup page to register.", "info");', 'setAuthError("Use the Company Setup page to register.");');

// 4. auth form notification & error
appCode = appCode.replace('<div className="form-section"', `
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
        <div className="form-section"`);

appCode = appCode.replace('<form onSubmit={handleAuthSubmit}>', `<form onSubmit={handleAuthSubmit}>
            {authError && <div style={{ color: 'var(--danger)', marginBottom: '16px', textAlign: 'center', fontSize: '0.9rem', padding: '8px', background: 'rgba(239, 68, 68, 0.1)', borderRadius: '6px', border: '1px solid rgba(239, 68, 68, 0.3)' }}>{authError}</div>}`);

// 5. Remove Sync Alert indicator badge
appCode = appCode.replace(/\{\/\* Sync Alert indicator badge \*\/\}[\s\S]*?\{\/\* Theme Switch Toggle Button \*\/\}/g, '{/* Theme Switch Toggle Button */}');

// Remove Connection Toggle Pill
appCode = appCode.replace(/\{\/\* Connection Toggle Pill \*\/\}[\s\S]*?<\/header>/, '</header>');

// Remove isOnline state completely
appCode = appCode.replace(/const \[isOnline, setIsOnline\] = useState\(false\);\s*/, '');
appCode = appCode.replace(/const handleToggleOnline = \(\) => setIsOnline\(prev => !prev\);\s*/, '');

// 6. Remove Pending Sync Queue card
appCode = appCode.replace(/<div className="card" onClick=\{[^}]+\} style=\{\{ cursor: 'pointer' \}\}>\s*<div className="card-title">Pending Sync Queue<\/div>[\s\S]*?<div className="card-desc">Mutations awaiting cloud upload<\/div>\s*<\/div>/, '');

fs.writeFileSync('src/App.jsx', appCode);

let compCode = fs.readFileSync('src/components/CompanyProfile.jsx', 'utf8');

// CompanyProfile.jsx patching
// 1. Remove props
compCode = compCode.replace(/export default function CompanyProfile\(\{[^}]+\}\) \{/, 'export default function CompanyProfile({ onNotify, onSave, isFirstRun }) {');

// 2. Remove settingsTab state
compCode = compCode.replace(/const \[settingsTab, setSettingsTab\] = useState\('profile'\); \/\/ 'profile' \| 'sync'\n?/, '');

// 3. Remove Settings Sub Tabs
compCode = compCode.replace(/\{\/\* Settings Sub Tabs \*\/\}[\s\S]*?<\/div>\s*<>\s*<form/, '<form');

// 4. Remove ternary settingsTab === 'profile' ? ( <> ) : ( SyncManager )
compCode = compCode.replace(/\{settingsTab === 'profile' \? \(\s*<>\s*/, '');
// Depending on how I replaced SyncManager earlier
compCode = compCode.replace(/<\/div>\s*<\/>\s*\)\s*:\s*\([\s\S]*?Cloud Sync Manager[\s\S]*?<\/div>\s*\)\}/, '</div>');

fs.writeFileSync('src/components/CompanyProfile.jsx', compCode);
console.log('Successfully patched both files');
