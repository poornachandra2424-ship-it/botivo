import React, { useState, useEffect } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import { Plus, Folder, MapPin, FileText, Settings, ChevronRight, ChevronDown, Save, Trash2, X, AlertCircle, ArrowLeft, Users } from 'lucide-react';

export default function CustomerManagement({ onNotify, onSave }) {
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  
  // Forms states
  const [isCustomerFormOpen, setIsCustomerFormOpen] = useState(false);
  const [customerFormData, setCustomerFormData] = useState({
    legal_name: '',
    primary_billing_address: '',
    customer_gstin: '',
    phone: '',
    default_credit_days: '0'
  });

  const [isProfileFormOpen, setIsProfileFormOpen] = useState(false);
  const [expandedProfileId, setExpandedProfileId] = useState(null);
  const [profiles, setProfiles] = useState([]);
  
  const [profileFormData, setProfileFormData] = useState({
    delivery_address: '',
    po_number: '',
    po_date: '',
    site_incharge_number: '',
    specific_terms: ''
  });

  const [editingProfileId, setEditingProfileId] = useState(null);
  const [editProfileFormData, setEditProfileFormData] = useState({
    id: '',
    delivery_address: '',
    po_number: '',
    po_date: '',
    site_incharge_number: '',
    specific_terms: ''
  });

  // Rates overrides dictionary: { [productId]: rateValue }
  const [customRates, setCustomRates] = useState({});

  useEffect(() => {
    loadInitialData();
  }, []);

  const loadInitialData = async () => {
    try {
      const custData = await dbAdapter.query('CustomerMaster', 'select');
      setCustomers(custData);
      const prodData = await dbAdapter.query('ProductCatalog', 'select');
      setProducts(prodData);
    } catch (err) {
      console.error(err);
      onNotify("Error loading customer data", "error");
    }
  };

  const loadCustomerProfiles = async (customerId) => {
    try {
      const data = await dbAdapter.query('DeliveryProfiles', 'select', {
        filter: { customer_id: customerId }
      });
      setProfiles(data);
    } catch (err) {
      console.error(err);
      onNotify("Error loading delivery profiles", "error");
    }
  };

  const handleSelectCustomer = (customer) => {
    setSelectedCustomer(customer);
    setIsProfileFormOpen(false);
    setExpandedProfileId(null);
    loadCustomerProfiles(customer.id);
  };

  const handleCustomerSubmit = async (e) => {
    e.preventDefault();
    if (!customerFormData.legal_name.trim()) {
      onNotify("Customer Legal Name is required", "error");
      return;
    }
    
    const gstinValue = customerFormData.customer_gstin.trim().toUpperCase();
    if (gstinValue) {
      // Simple verification check on customer GSTIN if provided
      const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (!gstRegex.test(gstinValue)) {
        onNotify("Invalid GSTIN format", "error");
        return;
      }
    }

    try {
      const saved = await dbAdapter.query('CustomerMaster', 'insert', {
        id: dbAdapter.generateId(),
        legal_name: customerFormData.legal_name.trim(),
        primary_billing_address: customerFormData.primary_billing_address.trim(),
        customer_gstin: gstinValue || 'URP',
        phone: customerFormData.phone?.trim() || null,
        default_credit_days: parseInt(customerFormData.default_credit_days || 0, 10)
      });
      setCustomers(prev => [...prev, saved]);
      setIsCustomerFormOpen(false);
      setCustomerFormData({ legal_name: '', primary_billing_address: '', customer_gstin: '', phone: '', default_credit_days: '0' });
      onNotify("Customer Master account created!", "success");
      if (onSave) onSave();
    } catch (err) {
      console.error(err);
      onNotify("Error saving customer master", "error");
    }
  };

  const handleDeleteCustomer = async (customer, e) => {
    e.stopPropagation();
    if (!confirm(`Are you sure you want to delete customer "${customer.legal_name}"? This deletes all associated delivery profiles and custom contract rates!`)) return;

    try {
      await dbAdapter.query('CustomerMaster', 'delete', { id: customer.id });
      setCustomers(prev => prev.filter(c => c.id !== customer.id));
      if (selectedCustomer && selectedCustomer.id === customer.id) {
        setSelectedCustomer(null);
        setProfiles([]);
      }
      onNotify("Customer record deleted and resources cascaded.", "success");
      if (onSave) onSave();
    } catch (err) {
      console.error(err);
      onNotify("Error deleting customer account", "error");
    }
  };

  const handleProfileSubmit = async (e) => {
    e.preventDefault();
    if (!profileFormData.delivery_address.trim()) {
      onNotify("Delivery Address is required", "error");
      return;
    }

    try {
      const saved = await dbAdapter.query('DeliveryProfiles', 'insert', {
        id: dbAdapter.generateId(),
        customer_id: selectedCustomer.id,
        delivery_address: profileFormData.delivery_address.trim(),
        po_number: profileFormData.po_number.trim() || null,
        po_date: profileFormData.po_date || null,
        site_incharge_number: profileFormData.site_incharge_number.trim() || null,
        specific_terms: profileFormData.specific_terms.trim() || null
      });
      setProfiles(prev => [...prev, saved]);
      setIsProfileFormOpen(false);
      setProfileFormData({ delivery_address: '', po_number: '', po_date: '', site_incharge_number: '', specific_terms: '' });
      onNotify("Delivery Profile added successfully!", "success");
      
      // Auto expand to configure rates
      handleExpandProfile(saved);
    } catch (err) {
      console.error(err);
      onNotify("Failed to create delivery profile", "error");
    }
  };

  const handleStartEditProfile = (profile, e) => {
    e.stopPropagation();
    setEditingProfileId(profile.id);
    setEditProfileFormData({
      id: profile.id,
      customer_id: profile.customer_id,
      delivery_address: profile.delivery_address || '',
      po_number: profile.po_number || '',
      po_date: profile.po_date || '',
      site_incharge_number: profile.site_incharge_number || '',
      specific_terms: profile.specific_terms || ''
    });
  };

  const handleCancelEditProfile = () => {
    setEditingProfileId(null);
  };

  const handleSaveProfileDetails = async (e) => {
    e.preventDefault();
    if (!editProfileFormData.delivery_address.trim()) {
      onNotify("Delivery Address is required", "error");
      return;
    }

    try {
      const updated = await dbAdapter.query('DeliveryProfiles', 'update', {
        id: editProfileFormData.id,
        customer_id: editProfileFormData.customer_id,
        delivery_address: editProfileFormData.delivery_address.trim(),
        po_number: editProfileFormData.po_number.trim() || null,
        po_date: editProfileFormData.po_date || null,
        site_incharge_number: editProfileFormData.site_incharge_number.trim() || null,
        specific_terms: editProfileFormData.specific_terms.trim() || null
      });

      // Update profiles state
      setProfiles(prev => prev.map(p => p.id === updated.id ? updated : p));
      setEditingProfileId(null);
      onNotify("Delivery Profile details updated!", "success");
    } catch (err) {
      console.error(err);
      onNotify("Failed to update delivery profile", "error");
    }
  };

  const handleExpandProfile = async (profile) => {
    if (expandedProfileId === profile.id) {
      setExpandedProfileId(null);
      setCustomRates({});
      return;
    }

    setExpandedProfileId(profile.id);
    // Load overrides for this profile
    try {
      const overrides = await dbAdapter.query('CustomerCustomRates', 'select', {
        filter: { delivery_profile_id: profile.id }
      });
      
      const ratesMap = {};
      overrides.forEach(o => {
        ratesMap[o.product_id] = o.custom_basic_rate;
      });
      setCustomRates(ratesMap);
    } catch (err) {
      console.error(err);
      onNotify("Error loading custom rates override matrix", "error");
    }
  };

  const handleRateOverrideChange = (productId, val) => {
    setCustomRates(prev => ({
      ...prev,
      [productId]: val
    }));
  };

  const handleSaveRates = async (profileId) => {
    try {
      // 1. Fetch current overrides in DB to make comparison
      const existing = await dbAdapter.query('CustomerCustomRates', 'select', {
        filter: { delivery_profile_id: profileId }
      });

      // 2. Loop through products and save updates
      for (const prod of products) {
        const rateValStr = customRates[prod.id];
        const rateVal = parseFloat(rateValStr);
        const existingRow = existing.find(e => e.product_id === prod.id);

        if (!isNaN(rateVal) && rateVal >= 0) {
          // If valid rate specified, save or update
          if (existingRow) {
            await dbAdapter.query('CustomerCustomRates', 'update', {
              id: existingRow.id,
              delivery_profile_id: profileId,
              product_id: prod.id,
              custom_basic_rate: rateVal
            });
          } else {
            await dbAdapter.query('CustomerCustomRates', 'insert', {
              id: dbAdapter.generateId(),
              delivery_profile_id: profileId,
              product_id: prod.id,
              custom_basic_rate: rateVal
            });
          }
        } else if (existingRow && (rateValStr === '' || isNaN(rateVal))) {
          // If cleared/empty input and rate existed, delete override
          await dbAdapter.query('CustomerCustomRates', 'delete', { id: existingRow.id });
        }
      }
      onNotify("Custom rates override cards updated successfully!", "success");
    } catch (err) {
      console.error(err);
      onNotify("Failed to save custom rates overrides", "error");
    }
  };

  const handleDeleteProfile = async (profileId, e) => {
    e.stopPropagation();
    if (!confirm("Are you sure you want to delete this delivery profile? All PO configurations and custom rate sheets will be deleted!")) return;

    try {
      await dbAdapter.query('DeliveryProfiles', 'delete', { id: profileId });
      setProfiles(prev => prev.filter(p => p.id !== profileId));
      if (expandedProfileId === profileId) {
        setExpandedProfileId(null);
        setCustomRates({});
      }
      onNotify("Delivery Profile and rates removed.", "success");
    } catch (err) {
      console.error(err);
      onNotify("Error deleting delivery profile", "error");
    }
  };

  return (
    <div className="customer-manager-container">
      {/* Customers List Sidebar Panel */}
      <div className={`customer-list-panel ${selectedCustomer ? 'has-selected' : ''}`}>
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px'}}>
          <h3 style={{fontWeight: '600', fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '8px'}}>
            <Users size={18} className="text-accent" />
            Customers Index
          </h3>
          <button className="btn btn-secondary" onClick={() => setIsCustomerFormOpen(true)} style={{padding: '6px 12px'}}>
            <Plus size={16} /> Add
          </button>
        </div>

        {isCustomerFormOpen && (
          <div className="form-section" style={{padding: '16px', marginBottom: '20px'}}>
            <div className="form-section-title" style={{fontSize: '0.9rem', marginBottom: '12px'}}>
              <span>Add Customer</span>
              <button className="btn btn-secondary" onClick={() => setIsCustomerFormOpen(false)} style={{padding: '2px'}}>
                <X size={12} />
              </button>
            </div>
            <form onSubmit={handleCustomerSubmit} style={{display: 'flex', flexDirection: 'column', gap: '12px'}}>
              <div className="form-group">
                <label>Legal Name *</label>
                <input 
                  type="text" 
                  value={customerFormData.legal_name}
                  onChange={(e) => setCustomerFormData(prev => ({...prev, legal_name: e.target.value}))}
                  placeholder="e.g. Reliance Projects Ltd"
                  style={{fontSize: '0.85rem', padding: '6px 10px'}}
                  required
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div className="form-group">
                  <label>Phone / Mobile</label>
                  <input 
                    type="text" 
                    value={customerFormData.phone}
                    onChange={(e) => setCustomerFormData(prev => ({...prev, phone: e.target.value}))}
                    placeholder="e.g. 9845012345"
                    style={{fontSize: '0.85rem', padding: '6px 10px'}}
                  />
                </div>
                <div className="form-group">
                  <label>Customer GSTIN</label>
                  <input 
                    type="text" 
                    value={customerFormData.customer_gstin}
                    onChange={(e) => setCustomerFormData(prev => ({...prev, customer_gstin: e.target.value}))}
                    placeholder="e.g. 29AAAAA0000A1Z5"
                    style={{fontSize: '0.85rem', padding: '6px 10px', textTransform: 'uppercase'}}
                  />
                </div>
              </div>

              {/* Fixed Credit Terms Window */}
              <div className="form-group">
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', marginBottom: '6px' }}>
                  Fixed Credit Terms *
                </label>
                <div style={{ display: 'flex', gap: '4px', marginBottom: '6px', flexWrap: 'wrap' }}>
                  {[
                    { label: 'Cash (0d)', value: '0', isCash: true },
                    { label: '15d', value: '15' },
                    { label: '30d', value: '30' },
                    { label: '40d', value: '40' },
                    { label: '45d', value: '45' },
                    { label: '60d', value: '60' },
                  ].map(opt => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setCustomerFormData(prev => ({ ...prev, default_credit_days: opt.value }))}
                      style={{
                        flex: '1 1 calc(33.333% - 4px)',
                        padding: '4px 0',
                        fontSize: '0.72rem',
                        fontWeight: '700',
                        borderRadius: '4px',
                        border: customerFormData.default_credit_days === opt.value
                          ? (opt.isCash ? '2px solid #16a34a' : '2px solid var(--accent)')
                          : '1px solid var(--border-color)',
                        background: customerFormData.default_credit_days === opt.value
                          ? (opt.isCash ? '#dcfce7' : 'rgba(99, 102, 241, 0.15)')
                          : 'var(--bg-tertiary)',
                        color: customerFormData.default_credit_days === opt.value
                          ? (opt.isCash ? '#15803d' : 'var(--accent)')
                          : 'var(--text-secondary)',
                        cursor: 'pointer'
                      }}
                    >
                      {customerFormData.default_credit_days === opt.value ? '✓ ' : ''}{opt.label}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <input
                    type="number"
                    min="0"
                    placeholder="Custom days"
                    value={customerFormData.default_credit_days}
                    onChange={(e) => setCustomerFormData(prev => ({ ...prev, default_credit_days: e.target.value }))}
                    style={{ width: '80px', padding: '4px 8px', fontSize: '0.8rem', textAlign: 'center' }}
                  />
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    {customerFormData.default_credit_days === '0' || !customerFormData.default_credit_days 
                      ? '🟢 Cash / Counter (0 days)' 
                      : `🟡 ${customerFormData.default_credit_days} days credit`}
                  </span>
                </div>
              </div>

              <div className="form-group">
                <label>Primary Billing Address *</label>
                <textarea 
                  value={customerFormData.primary_billing_address}
                  onChange={(e) => setCustomerFormData(prev => ({...prev, primary_billing_address: e.target.value}))}
                  placeholder="Billing HQ Address details..."
                  rows="2"
                  style={{fontSize: '0.85rem', padding: '6px 10px'}}
                  required
                />
              </div>
              <button type="submit" className="btn btn-primary" style={{padding: '8px', fontWeight: '700'}}>
                Save Customer
              </button>
            </form>
          </div>
        )}

        <div style={{display: 'flex', flexDirection: 'column', gap: '10px'}}>
          {customers.length === 0 ? (
            <div style={{textAlign: 'center', padding: '24px', color: 'var(--text-muted)', fontSize: '0.9rem'}}>
              No customers created. Click "Add" to start.
            </div>
          ) : (
            customers.map(c => (
              <div 
                key={c.id} 
                className={`menu-item ${selectedCustomer && selectedCustomer.id === c.id ? 'active' : ''}`}
                onClick={() => handleSelectCustomer(c)}
                style={{
                  display: 'flex', 
                  justifyContent: 'space-between', 
                  alignItems: 'center',
                  background: selectedCustomer && selectedCustomer.id === c.id ? 'var(--accent)' : 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                  cursor: 'pointer'
                }}
              >
                <div style={{display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0}}>
                  <span style={{fontWeight: '600', fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>
                    {c.legal_name}
                  </span>
                  <div style={{fontSize: '0.74rem', opacity: 0.85, display: 'flex', gap: '6px', alignItems: 'center'}}>
                    <span>GSTIN: {c.customer_gstin}</span>
                    {c.default_credit_days !== undefined && c.default_credit_days !== null && (
                      <span style={{
                        fontSize: '0.68rem',
                        fontWeight: '700',
                        padding: '1px 6px',
                        borderRadius: '10px',
                        background: c.default_credit_days === 0 ? '#dcfce7' : '#fef3c7',
                        color: c.default_credit_days === 0 ? '#15803d' : '#b45309'
                      }}>
                        {c.default_credit_days === 0 ? 'Cash' : `${c.default_credit_days}d`}
                      </span>
                    )}
                  </div>
                </div>
                <button 
                  className="btn" 
                  onClick={(e) => handleDeleteCustomer(c, e)} 
                  style={{
                    padding: '4px', 
                    background: 'transparent',
                    color: selectedCustomer && selectedCustomer.id === c.id ? '#fff' : 'var(--danger)'
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Selected Customer Nested Hub Configs Panel */}
      <div className={`customer-details-panel ${!selectedCustomer ? 'no-selected' : ''}`}>
        {selectedCustomer ? (
          <div>
            {/* Mobile Back Button to Return to Customers List */}
            <div className="mobile-customer-back-row" style={{ marginBottom: '14px' }}>
              <button 
                type="button" 
                className="btn btn-secondary mobile-back-btn" 
                onClick={() => setSelectedCustomer(null)}
                style={{ padding: '8px 14px', width: '100%', justifyContent: 'flex-start' }}
              >
                <ArrowLeft size={16} /> Back to Customers Index
              </button>
            </div>

            <div style={{
              background: 'var(--bg-secondary)', 
              border: '1px solid var(--border-color)', 
              borderRadius: '12px',
              padding: '18px',
              marginBottom: '24px'
            }}>
              <h2 style={{fontSize: '1.25rem', fontWeight: '700', marginBottom: '8px', color: 'var(--text-primary)'}}>
                {selectedCustomer.legal_name}
              </h2>
              <div className="form-grid-2col" style={{fontSize: '0.88rem'}}>
                <div>
                  <span style={{color: 'var(--text-secondary)', display: 'block'}}>GSTIN</span>
                  <strong>{selectedCustomer.customer_gstin}</strong>
                </div>
                <div>
                  <span style={{color: 'var(--text-secondary)', display: 'block'}}>Billing Address</span>
                  <span>{selectedCustomer.primary_billing_address}</span>
                </div>
              </div>
            </div>

            {/* Delivery sub folders */}
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px'}}>
              <h3 style={{fontWeight: '600', fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '8px'}}>
                <Folder size={18} className="text-accent" />
                Delivery Profiles (Nested Hubs)
              </h3>
              {!isProfileFormOpen && (
                <button className="btn btn-primary" onClick={() => setIsProfileFormOpen(true)} style={{padding: '8px 16px'}}>
                  <Plus size={16} /> Add Delivery Profile
                </button>
              )}
            </div>

            {isProfileFormOpen && (
              <div className="form-section">
                <div className="form-section-title">
                  <span>New Shipping Hub Setup</span>
                  <button className="btn btn-secondary" onClick={() => setIsProfileFormOpen(false)} style={{padding: '2px'}}>
                    <X size={14} />
                  </button>
                </div>
                <form onSubmit={handleProfileSubmit}>
                  <div className="form-group" style={{marginBottom: '16px'}}>
                    <label>Shipping / Delivery Address *</label>
                    <textarea 
                      value={profileFormData.delivery_address}
                      onChange={(e) => setProfileFormData(prev => ({ ...prev, delivery_address: e.target.value }))}
                      placeholder="Hub shipping address details..."
                      rows="2"
                    />
                  </div>
                  <div className="form-grid">
                    <div className="form-group">
                      <label>Default PO Contract Number (Optional)</label>
                      <input 
                        type="text" 
                        value={profileFormData.po_number}
                        onChange={(e) => setProfileFormData(prev => ({ ...prev, po_number: e.target.value }))}
                        placeholder="e.g. PO-779812-RELIANCE"
                      />
                    </div>
                    <div className="form-group">
                      <label>PO Agreement Date (Optional)</label>
                      <input 
                        type="date" 
                        value={profileFormData.po_date}
                        onChange={(e) => setProfileFormData(prev => ({ ...prev, po_date: e.target.value }))}
                      />
                    </div>
                    <div className="form-group">
                      <label>Site Incharge Number (Optional)</label>
                      <input 
                        type="text" 
                        value={profileFormData.site_incharge_number}
                        onChange={(e) => setProfileFormData(prev => ({ ...prev, site_incharge_number: e.target.value }))}
                        placeholder="e.g. +91-98765-43210"
                      />
                    </div>
                  </div>
                  <div className="form-group" style={{marginTop: '16px'}}>
                    <label>Specific Terms & Conditions (Optional - Falls back to General Company Terms if empty)</label>
                    <textarea 
                      value={profileFormData.specific_terms}
                      onChange={(e) => setProfileFormData(prev => ({ ...prev, specific_terms: e.target.value }))}
                      placeholder="Specify terms & conditions for this shipping hub location..."
                      rows="3"
                    />
                  </div>
                  <div style={{display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '16px'}}>
                    <button type="button" className="btn btn-secondary" onClick={() => setIsProfileFormOpen(false)}>Cancel</button>
                    <button type="submit" className="btn btn-primary">Save Delivery Profile</button>
                  </div>
                </form>
              </div>
            )}

            {/* Folders Accordion list */}
            <div className="folders-container">
              {profiles.length === 0 ? (
                <div style={{
                  background: 'var(--bg-secondary)', 
                  border: '1px dashed var(--border-color)', 
                  borderRadius: '8px', 
                  padding: '32px', 
                  textAlign: 'center', 
                  color: 'var(--text-muted)'
                }}>
                  No delivery addresses mapped for this customer. Click "Add Delivery Profile" above.
                </div>
              ) : (
                profiles.map(p => {
                  const isExpanded = expandedProfileId === p.id;
                  return (
                    <div key={p.id} className="folder-card">
                      <div className="folder-header" onClick={() => handleExpandProfile(p)}>
                        <div className="folder-title">
                          <Folder size={18} className="text-accent" />
                          <span style={{fontSize: '0.92rem', color: 'var(--text-primary)'}}>{p.delivery_address}</span>
                        </div>
                        <div style={{display: 'flex', alignItems: 'center', gap: '16px'}}>
                          {p.po_number && (
                            <span style={{fontSize: '0.75rem', background: 'var(--bg-primary)', padding: '2px 8px', borderRadius: '4px', color: 'var(--text-secondary)'}}>
                              PO: {p.po_number}
                            </span>
                          )}
                          <button 
                            className="btn btn-danger" 
                            style={{padding: '4px'}} 
                            onClick={(e) => handleDeleteProfile(p.id, e)}
                          >
                            <Trash2 size={12} />
                          </button>
                          {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="folder-body">
                          {/* PO config details */}
                          {editingProfileId === p.id ? (
                            /* EDIT MODE FORM */
                            <form onSubmit={handleSaveProfileDetails} style={{display: 'flex', flexDirection: 'column', gap: '16px', background: 'var(--bg-secondary)', padding: '20px', borderRadius: '8px', border: '1px solid var(--accent)', width: '100%'}}>
                              <div className="form-group">
                                <label>Delivery Address *</label>
                                <textarea
                                  value={editProfileFormData.delivery_address}
                                  onChange={(e) => setEditProfileFormData(prev => ({ ...prev, delivery_address: e.target.value }))}
                                  rows="2"
                                />
                              </div>
                              <div className="form-grid">
                                <div className="form-group">
                                  <label>PO Number</label>
                                  <input
                                    type="text"
                                    value={editProfileFormData.po_number}
                                    onChange={(e) => setEditProfileFormData(prev => ({ ...prev, po_number: e.target.value }))}
                                  />
                                </div>
                                <div className="form-group">
                                  <label>PO Date</label>
                                  <input
                                    type="date"
                                    value={editProfileFormData.po_date}
                                    onChange={(e) => setEditProfileFormData(prev => ({ ...prev, po_date: e.target.value }))}
                                  />
                                </div>
                                <div className="form-group">
                                  <label>Site Incharge Number</label>
                                  <input
                                    type="text"
                                    value={editProfileFormData.site_incharge_number}
                                    onChange={(e) => setEditProfileFormData(prev => ({ ...prev, site_incharge_number: e.target.value }))}
                                  />
                                </div>
                              </div>
                              <div className="form-group">
                                <label>Specific Terms & Conditions (Optional)</label>
                                <textarea
                                  value={editProfileFormData.specific_terms}
                                  onChange={(e) => setEditProfileFormData(prev => ({ ...prev, specific_terms: e.target.value }))}
                                  rows="3"
                                  placeholder="Falls back to general company terms if empty..."
                                />
                              </div>
                              <div style={{display: 'flex', justifyContent: 'flex-end', gap: '12px'}}>
                                <button type="button" className="btn btn-secondary" onClick={handleCancelEditProfile} style={{padding: '6px 16px', fontSize: '0.85rem'}}>Cancel</button>
                                <button type="submit" className="btn btn-primary" style={{padding: '6px 16px', fontSize: '0.85rem'}}>Save Changes</button>
                              </div>
                            </form>
                          ) : (
                            /* READ MODE DISPLAY */
                            <div style={{display: 'flex', flexDirection: 'column', gap: '16px', width: '100%'}}>
                              <div className="form-grid-2col" style={{background: 'var(--bg-secondary)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border-color)'}}>
                                <div>
                                  <label style={{color: 'var(--text-muted)', fontSize: '0.75rem'}}>Delivery Address</label>
                                  <p style={{fontSize: '0.85rem', fontWeight: '500'}}>{p.delivery_address}</p>
                                </div>
                                <div style={{display: 'flex', gap: '20px', flexWrap: 'wrap'}}>
                                  <div>
                                    <span style={{color: 'var(--text-muted)', fontSize: '0.75rem', display: 'block'}}>PO Context No.</span>
                                    <strong>{p.po_number || "N/A"}</strong>
                                  </div>
                                  <div>
                                    <span style={{color: 'var(--text-muted)', fontSize: '0.75rem', display: 'block'}}>PO Context Date</span>
                                    <strong>{p.po_date || "N/A"}</strong>
                                  </div>
                                  <div>
                                    <span style={{color: 'var(--text-muted)', fontSize: '0.75rem', display: 'block'}}>Site Incharge Contact</span>
                                    <strong>{p.site_incharge_number || "N/A"}</strong>
                                  </div>
                                </div>
                              </div>

                              <div style={{background: 'var(--bg-secondary)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border-color)'}}>
                                <label style={{color: 'var(--text-muted)', fontSize: '0.75rem', display: 'block', marginBottom: '4px'}}>Specific Terms & Conditions</label>
                                <p style={{fontSize: '0.85rem', whiteSpace: 'pre-line'}}>
                                  {p.specific_terms ? p.specific_terms : <em style={{color: 'var(--text-muted)'}}>None set (falls back to General Company Terms)</em>}
                                </p>
                              </div>

                              <div style={{display: 'flex', justifyContent: 'flex-end'}}>
                                <button className="btn btn-secondary" onClick={(e) => handleStartEditProfile(p, e)} style={{padding: '6px 14px', fontSize: '0.85rem'}}>
                                  Edit Profile Details
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Override pricing matrix */}
                          <div>
                            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px'}}>
                              <span style={{fontSize: '0.88rem', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '6px'}}>
                                <Settings size={14} /> Custom Product Rates Matrix
                              </span>
                              <button className="btn btn-primary" style={{padding: '6px 14px', fontSize: '0.85rem'}} onClick={() => handleSaveRates(p.id)}>
                                <Save size={14} /> Save Rate Rules
                              </button>
                            </div>

                            {products.length === 0 ? (
                              <div style={{fontSize: '0.85rem', color: 'var(--text-muted)', padding: '12px', background: 'var(--bg-secondary)', borderRadius: '6px'}}>
                                No products in catalog to configure overrides.
                              </div>
                            ) : (
                              <div className="pricing-override-grid">
                                {products.map(prod => (
                                  <div key={prod.id} className="price-card">
                                    <div className="price-card-label">
                                      <span className="price-card-name">{prod.product_name}</span>
                                      <span className="price-card-base">Base Cost: ₹{prod.default_basic_cost.toFixed(2)}</span>
                                    </div>
                                    <input 
                                      type="number" 
                                      className="price-card-input"
                                      value={customRates[prod.id] !== undefined ? customRates[prod.id] : ''}
                                      onChange={(e) => handleRateOverrideChange(prod.id, e.target.value)}
                                      placeholder={prod.default_basic_cost.toFixed(2)}
                                      step="0.01"
                                    />
                                  </div>
                                ))}
                              </div>
                            )}
                            <div style={{display: 'flex', alignItems: 'center', gap: '8px', marginTop: '10px', fontSize: '0.78rem', color: 'var(--text-muted)'}}>
                              <AlertCircle size={12} />
                              <span>Inputs left blank will automatically fallback to the global product Base Cost (shown as grey placeholders).</span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div style={{
            display: 'flex', 
            flexDirection: 'column', 
            alignItems: 'center', 
            justifyContent: 'center', 
            height: '100%', 
            minHeight: '300px',
            border: '2px dashed var(--border-color)', 
            borderRadius: '12px',
            color: 'var(--text-muted)'
          }}>
            <Folder size={36} style={{marginBottom: '12px', opacity: 0.5}} />
            <span>Select a Customer from the index panel to view and configure their delivery profiles and custom contract rates.</span>
          </div>
        )}
      </div>
    </div>
  );
}
