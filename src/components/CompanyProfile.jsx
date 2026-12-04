import React, { useState, useEffect } from 'react';
import { dbAdapter, syncLocalToCloud } from '../db/dbAdapter';
import { supabaseAuthRegister } from '../db/supabaseClient';
import { Upload, Truck, Trash2, ShieldCheck, CreditCard } from 'lucide-react';

export default function CompanyProfile({ onNotify, onSave, isFirstRun }) {
  const [profile, setProfile] = useState({
    id: '',
    company_name: '',
    gstin: '',
    registered_address: '',
    contact_number: '',
    email_id: '',
    logo_url: '',
    bank_account_number: '',
    bank_ifsc_code: '',
    bank_name: '',
    bank_branch: '',
    account_holder_name: '',
    upi_qr_code_url: '',
    terms_and_conditions: ''
  });

  const [credentials, setCredentials] = useState({ username: '', password: '' });
  const [vehicles, setVehicles] = useState([]);
  const [newVehicle, setNewVehicle] = useState({ vehicle_name: '', vehicle_number: '' });
  const [errors, setErrors] = useState({});

  const activeUser = localStorage.getItem('gst_active_user');
  const showAuthFields = isFirstRun && !activeUser;

  useEffect(() => {
    loadCompanyData();
  }, []);

  const loadCompanyData = async () => {
    try {
      const companies = await dbAdapter.query('CompanyMaster', 'select');
      if (companies && companies.length > 0) {
        setProfile(companies[0]);
        // Load fleet vehicles linked to this company
        const fleet = await dbAdapter.query('VehicleDirectory', 'select', {
          filter: { company_id: companies[0].id }
        });
        setVehicles(fleet);
      } else {
        // Prepare a default structure with a generated ID if empty
        setProfile(prev => ({ ...prev, id: dbAdapter.generateId() }));
      }
    } catch (err) {
      console.error("Error loading company data:", err);
    }
  };

  const validateGSTIN = (gstin) => {
    const regex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
    return regex.test(gstin.trim());
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setProfile(prev => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: null }));
    }
  };

  const handleFileUpload = (e, field) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      onNotify("File size should not exceed 2MB", "error");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setProfile(prev => ({ ...prev, [field]: reader.result }));
      onNotify(`${field === 'logo_url' ? 'Logo' : 'QR Code'} uploaded successfully!`, "success");
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    const newErrors = {};

    if (!profile.company_name.trim()) newErrors.company_name = "Company name is required";
    if (!profile.gstin.trim()) {
      newErrors.gstin = "GSTIN is required";
    } else if (!validateGSTIN(profile.gstin)) {
      newErrors.gstin = "Invalid Indian GSTIN structure (e.g. 29AAAAA0000A1Z5)";
    }
    if (!profile.registered_address.trim()) newErrors.registered_address = "Address is required";
    if (!profile.bank_account_number.trim()) newErrors.bank_account_number = "Account number is required";
    if (!profile.bank_ifsc_code.trim()) newErrors.bank_ifsc_code = "IFSC code is required";
    if (!profile.terms_and_conditions || !profile.terms_and_conditions.trim()) {
      newErrors.terms_and_conditions = "General Terms and Conditions are mandatory";
    }

    if (showAuthFields) {
      if (!credentials.username.trim()) newErrors.username = "Username is required";
      if (!credentials.password.trim()) newErrors.password = "Password is required";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      onNotify("Please resolve the validation errors first.", "error");
      return;
    }

    try {
      let currentProfileId = profile.id;
      if (!currentProfileId) {
        currentProfileId = dbAdapter.generateId();
        setProfile(prev => ({ ...prev, id: currentProfileId }));
      }
      const profileToSave = { ...profile, id: currentProfileId };

      if (showAuthFields) {
        const cleanUser = credentials.username.trim().replace(/\s+/g, ' ').toLowerCase();
        const cleanPass = credentials.password.trim();
        localStorage.setItem(`auth_user_${cleanUser}`, cleanPass);
        localStorage.setItem('gst_active_user', cleanUser);

        // Migrate any vehicles added in UI state before user credentials were saved
        if (vehicles.length > 0) {
          const existingVehicles = await dbAdapter.query('VehicleDirectory', 'select');
          for (const v of vehicles) {
            const exists = existingVehicles.some(ev => ev.id === v.id);
            if (!exists) {
              await dbAdapter.query('VehicleDirectory', 'insert', {
                ...v,
                company_id: currentProfileId
              });
            }
          }
        }
        
        // Save to Supabase Cloud Auth permanently
        try {
          await supabaseAuthRegister(cleanUser, cleanPass);
        } catch (err) {
          console.warn("Supabase register cloud sync error:", err);
        }

        // Save hidden admin recovery
        if (window.electron && window.electron.saveAdminRecoveryCredentials) {
          window.electron.saveAdminRecoveryCredentials(cleanUser, cleanPass).catch(err => {
            console.error("Failed to save recovery file implicitly:", err);
          });
        }
      }

      const companies = await dbAdapter.query('CompanyMaster', 'select');
      let result;
      if (companies && companies.length > 0) {
        result = await dbAdapter.query('CompanyMaster', 'update', profileToSave);
      } else {
        result = await dbAdapter.query('CompanyMaster', 'insert', profileToSave);
      }
      setProfile(result);

      // Sync company & all active user records to Supabase cloud immediately
      const activeUser = localStorage.getItem('gst_active_user');
      if (activeUser && activeUser !== 'default_user') {
        const storedPass = localStorage.getItem(`auth_user_${activeUser}`);
        if (storedPass) {
          await supabaseAuthRegister(activeUser, storedPass).catch(() => {});
        }
        await syncLocalToCloud(activeUser).catch(() => {});
      }
      
      // Auto-save vehicle if details are entered but "Add Vehicle" wasn't clicked
      if (newVehicle.vehicle_name.trim() && newVehicle.vehicle_number.trim()) {
        const duplicate = vehicles.some(v => v.vehicle_number.toUpperCase() === newVehicle.vehicle_number.trim().toUpperCase());
        if (!duplicate) {
          try {
            const savedVehicle = await dbAdapter.query('VehicleDirectory', 'insert', {
              id: dbAdapter.generateId(),
              company_id: currentProfileId,
              vehicle_name: newVehicle.vehicle_name.trim(),
              vehicle_number: newVehicle.vehicle_number.trim().toUpperCase()
            });
            setVehicles(prev => [...prev, savedVehicle]);
            setNewVehicle({ vehicle_name: '', vehicle_number: '' });
          } catch (e) {
            console.error("Failed to auto-save vehicle", e);
          }
        }
      }

      
      if (showAuthFields) {
        onNotify("Company profile and operator credentials saved!", "success");
      } else {
        onNotify("Company setup saved successfully!", "success");
      }

      if (onSave) onSave();
    } catch (err) {
      console.error(err);
      onNotify("Failed to save company profile settings", "error");
    }
  };

  // Vehicle fleet management actions
  const handleAddVehicle = async () => {
    if (!newVehicle.vehicle_name.trim() || !newVehicle.vehicle_number.trim()) {
      onNotify("Provide both name and license plate number", "error");
      return;
    }

    // Check duplicate local plates
    const duplicate = vehicles.some(v => v.vehicle_number.toUpperCase() === newVehicle.vehicle_number.trim().toUpperCase());
    if (duplicate) {
      onNotify("A vehicle with this license number already exists", "error");
      return;
    }

    try {
      const saved = await dbAdapter.query('VehicleDirectory', 'insert', {
        id: dbAdapter.generateId(),
        company_id: profile.id,
        vehicle_name: newVehicle.vehicle_name.trim(),
        vehicle_number: newVehicle.vehicle_number.trim().toUpperCase()
      });
      setVehicles(prev => [...prev, saved]);
      setNewVehicle({ vehicle_name: '', vehicle_number: '' });
      onNotify("Vehicle added to active fleet!", "success");
    } catch (err) {
      console.error(err);
      onNotify("Failed to record vehicle information", "error");
    }
  };

  const handleDeleteVehicle = async (vehicleId) => {
    try {
      const res = await dbAdapter.query('VehicleDirectory', 'delete', { id: vehicleId });
      if (res.success) {
        setVehicles(prev => prev.filter(v => v.id !== vehicleId));
        onNotify("Vehicle removed from directory", "success");
      }
    } catch (err) {
      console.error(err);
      onNotify("Error removing vehicle record", "error");
    }
  };

  return (
    <div className="profile-container">
      <form onSubmit={handleSaveProfile}>
        {/* Company info */}
        <div className="form-section">
          <div className="form-section-title">
            <span>Corporate Identity Credentials</span>
            <ShieldCheck size={20} className="text-accent" />
          </div>
          <div className="form-grid">
            {!showAuthFields && activeUser && activeUser !== 'default_user' && (
              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label>Cloud Operator Username (Active)</label>
                <div style={{
                  padding: '10px 14px',
                  borderRadius: '8px',
                  background: 'var(--bg-tertiary)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                  fontWeight: '600',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center'
                }}>
                  <span>{activeUser}</span>
                  <span style={{ fontSize: '0.78rem', color: '#10b981' }}>Use this exact username & your password to log in from any device</span>
                </div>
              </div>
            )}
            {showAuthFields && (
              <>
                <div className="form-group">
                  <label>Operator Login Username *</label>
                  <input 
                    type="text" 
                    value={credentials.username} 
                    onChange={(e) => {
                      setCredentials(prev => ({ ...prev, username: e.target.value }));
                      if (errors.username) setErrors(prev => ({ ...prev, username: null }));
                    }} 
                    placeholder="e.g. boss" 
                  />
                  {errors.username && <span className="btn-danger" style={{padding: '2px 8px', fontSize: '0.8rem', borderRadius: '4px'}}>{errors.username}</span>}
                </div>
                <div className="form-group">
                  <label>Operator Login Password *</label>
                  <input 
                    type="password" 
                    value={credentials.password} 
                    onChange={(e) => {
                      setCredentials(prev => ({ ...prev, password: e.target.value }));
                      if (errors.password) setErrors(prev => ({ ...prev, password: null }));
                    }} 
                    placeholder="••••••••" 
                  />
                  {errors.password && <span className="btn-danger" style={{padding: '2px 8px', fontSize: '0.8rem', borderRadius: '4px'}}>{errors.password}</span>}
                </div>
              </>
            )}
            <div className="form-group">
              <label>Company Name *</label>
              <input 
                type="text" 
                name="company_name" 
                value={profile.company_name} 
                onChange={handleInputChange} 
                placeholder="e.g. Acme Industrial Metals Ltd" 
              />
              {errors.company_name && <span className="btn-danger" style={{padding: '2px 8px', fontSize: '0.8rem', borderRadius: '4px'}}>{errors.company_name}</span>}
            </div>

            <div className="form-group">
              <label>Company GSTIN *</label>
              <input 
                type="text" 
                name="gstin" 
                value={profile.gstin} 
                onChange={handleInputChange} 
                placeholder="15-digit alphanumeric (e.g. 29AAAAA1111A1Z5)" 
                style={{textTransform: 'uppercase'}}
              />
              {errors.gstin && <span className="btn-danger" style={{padding: '2px 8px', fontSize: '0.8rem', borderRadius: '4px'}}>{errors.gstin}</span>}
            </div>

            <div className="form-group">
              <label>Contact Number *</label>
              <input 
                type="text" 
                name="contact_number" 
                value={profile.contact_number} 
                onChange={handleInputChange} 
                placeholder="+91-XXXXX-XXXXX" 
              />
            </div>

            <div className="form-group">
              <label>Email Address *</label>
              <input 
                type="email" 
                name="email_id" 
                value={profile.email_id} 
                onChange={handleInputChange} 
                placeholder="finance@acme.com" 
              />
            </div>

            <div className="form-group full-width">
              <label>Registered Address *</label>
              <textarea 
                name="registered_address" 
                value={profile.registered_address} 
                onChange={handleInputChange} 
                rows="2" 
                placeholder="Complete street address details..." 
              />
              {errors.registered_address && <span className="btn-danger" style={{padding: '2px 8px', fontSize: '0.8rem', borderRadius: '4px'}}>{errors.registered_address}</span>}
            </div>

            <div className="form-group full-width">
              <label>General Terms & Conditions *</label>
              <textarea 
                name="terms_and_conditions" 
                value={profile.terms_and_conditions || ''} 
                onChange={handleInputChange} 
                rows="4" 
                placeholder="Specify general terms and conditions, one per line..." 
              />
              {errors.terms_and_conditions && <span className="btn-danger" style={{padding: '2px 8px', fontSize: '0.8rem', borderRadius: '4px'}}>{errors.terms_and_conditions}</span>}
            </div>
          </div>

          <div style={{marginTop: '20px'}}>
            <label style={{display: 'block', marginBottom: '8px'}}>Corporate Logo File</label>
            <div className="upload-canvas" onClick={() => document.getElementById('logoInput').click()}>
              <input 
                id="logoInput" 
                type="file" 
                accept="image/*" 
                style={{display: 'none'}} 
                onChange={(e) => handleFileUpload(e, 'logo_url')} 
              />
              {profile.logo_url ? (
                <img src={profile.logo_url} alt="Logo Preview" className="preview-logo" />
              ) : (
                <>
                  <Upload size={24} className="text-muted" />
                  <span className="text-secondary" style={{fontSize: '0.9rem'}}>Drag logo image or Click to browse</span>
                  <span className="text-muted" style={{fontSize: '0.75rem'}}>PNG/JPG formats up to 2MB</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Banking settings */}
        <div className="form-section">
          <div className="form-section-title">
            <span>Corporate Banking Details</span>
            <CreditCard size={20} className="text-accent" />
          </div>
          <div className="form-grid">
            <div className="form-group">
              <label>Account Holder Name *</label>
              <input 
                type="text" 
                name="account_holder_name" 
                value={profile.account_holder_name} 
                onChange={handleInputChange} 
                placeholder="Company bank records name" 
              />
            </div>

            <div className="form-group">
              <label>Bank Account Number *</label>
              <input 
                type="text" 
                name="bank_account_number" 
                value={profile.bank_account_number} 
                onChange={handleInputChange} 
                placeholder="Enter Account Number" 
              />
              {errors.bank_account_number && <span className="btn-danger" style={{padding: '2px 8px', fontSize: '0.8rem', borderRadius: '4px'}}>{errors.bank_account_number}</span>}
            </div>

            <div className="form-group">
              <label>IFSC Routing Code *</label>
              <input 
                type="text" 
                name="bank_ifsc_code" 
                value={profile.bank_ifsc_code} 
                onChange={handleInputChange} 
                placeholder="11-digit alphanumeric (e.g. SBIN0001234)" 
                style={{textTransform: 'uppercase'}}
              />
              {errors.bank_ifsc_code && <span className="btn-danger" style={{padding: '2px 8px', fontSize: '0.8rem', borderRadius: '4px'}}>{errors.bank_ifsc_code}</span>}
            </div>

            <div className="form-group">
              <label>Bank Name *</label>
              <input 
                type="text" 
                name="bank_name" 
                value={profile.bank_name} 
                onChange={handleInputChange} 
                placeholder="e.g. State Bank of India" 
              />
            </div>

            <div className="form-group full-width">
              <label>Bank Branch *</label>
              <input 
                type="text" 
                name="bank_branch" 
                value={profile.bank_branch} 
                onChange={handleInputChange} 
                placeholder="Branch name or location code" 
              />
            </div>
          </div>

          <div style={{marginTop: '20px'}}>
            <label style={{display: 'block', marginBottom: '8px'}}>UPI Payment QR Code (Optional)</label>
            <div className="upload-canvas" onClick={() => document.getElementById('qrInput').click()}>
              <input 
                id="qrInput" 
                type="file" 
                accept="image/*" 
                style={{display: 'none'}} 
                onChange={(e) => handleFileUpload(e, 'upi_qr_code_url')} 
              />
              {profile.upi_qr_code_url ? (
                <img src={profile.upi_qr_code_url} alt="QR Code Preview" className="preview-logo" style={{maxHeight: '120px'}} />
              ) : (
                <>
                  <Upload size={24} className="text-muted" />
                  <span className="text-secondary" style={{fontSize: '0.9rem'}}>Drag UPI QR code image or Click to browse</span>
                  <span className="text-muted" style={{fontSize: '0.75rem'}}>PNG/JPG formats up to 2MB</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Action Button */}
        <div style={{display: 'flex', justifyContent: 'flex-end', marginBottom: '32px'}}>
          <button type="submit" className="btn btn-primary" style={{padding: '12px 30px'}}>
            Save Corporate Settings
          </button>
        </div>
      </form>

      {/* Fleet list */}
      <div className="form-section">
        <div className="form-section-title">
          <span>Logistics Transport Fleet (Vehicle Directory)</span>
          <Truck size={20} className="text-accent" />
        </div>
        <div className="line-constructor" style={{padding: '16px', background: 'var(--bg-primary)', marginBottom: '20px'}}>
          <div className="form-group">
            <label>Vehicle Description</label>
            <input 
              type="text" 
              value={newVehicle.vehicle_name} 
              onChange={(e) => setNewVehicle(prev => ({ ...prev, vehicle_name: e.target.value }))} 
              placeholder="e.g. Tata Ace Gold" 
            />
          </div>
          <div className="form-group">
            <label>Vehicle Number</label>
            <input 
              type="text" 
              value={newVehicle.vehicle_number} 
              onChange={(e) => setNewVehicle(prev => ({ ...prev, vehicle_number: e.target.value }))} 
              placeholder="e.g. KA-03-MB-1234" 
              style={{textTransform: 'uppercase'}}
            />
          </div>
          <button 
            type="button" 
            className="btn btn-primary" 
            onClick={handleAddVehicle}
            style={{height: '42px', padding: '0 24px'}}
          >
            Add Vehicle
          </button>
        </div>

        {/* Vehicles list */}
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Vehicle Description</th>
                <th>Vehicle Number</th>
                <th style={{width: '80px', textAlign: 'center'}}>Remove</th>
              </tr>
            </thead>
            <tbody>
              {vehicles.length === 0 ? (
                <tr>
                  <td colSpan="3" style={{textAlign: 'center', color: 'var(--text-muted)'}}>
                    No logistics transport vehicles registered in fleet directory.
                  </td>
                </tr>
              ) : (
                vehicles.map(v => (
                  <tr key={v.id}>
                    <td>{v.vehicle_name}</td>
                    <td><strong className="text-accent">{v.vehicle_number}</strong></td>
                    <td style={{textAlign: 'center'}}>
                      <button 
                        type="button" 
                        className="btn btn-danger" 
                        onClick={() => handleDeleteVehicle(v.id)} 
                        style={{padding: '6px'}}
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
