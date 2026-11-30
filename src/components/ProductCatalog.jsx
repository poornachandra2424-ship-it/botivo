import React, { useState, useEffect } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import { Plus, Edit3, Trash2, Package, Save, X, Layers, AlertCircle } from 'lucide-react';
import { matchProductToStock, computeRawMaterialsStock, computeFinishedGoodsStock, getProductStockBadge } from '../utils/stockEngine';

export default function ProductCatalog({ onNotify, onSave, isFirstRun }) {
  const [products, setProducts] = useState([]);
  const [moulds, setMoulds] = useState([]);
  const [rawMaterials, setRawMaterials] = useState([]);
  const [dailyProductions, setDailyProductions] = useState([]);
  const [stockTransfers, setStockTransfers] = useState([]);
  const [purchaseVouchers, setPurchaseVouchers] = useState([]);
  const [invoiceItems, setInvoiceItems] = useState([]);

  const [editingProduct, setEditingProduct] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formData, setFormData] = useState({
    product_name: '',
    hsn_code: '',
    default_basic_cost: '',
    gst_percentage: '18',
    item_type: 'FINISHED_GOOD',
    linked_mould_id: '',
    linked_raw_material_id: ''
  });

  useEffect(() => {
    loadProducts();
  }, []);

  const loadProducts = async () => {
    try {
      const [prodData, mldData, rawData, prdData, trsData, purData, invItemsData] = await Promise.all([
        dbAdapter.query('ProductCatalog', 'select'),
        dbAdapter.query('ProductionMoulds', 'select'),
        dbAdapter.query('RawMaterials', 'select'),
        dbAdapter.query('DailyProduction', 'select'),
        dbAdapter.query('StockTransfers', 'select'),
        dbAdapter.query('PurchaseVouchers', 'select'),
        dbAdapter.query('InvoiceItems', 'select')
      ]);

      setProducts(prodData || []);
      setMoulds(mldData || []);
      setRawMaterials(rawData || []);
      setDailyProductions(prdData || []);
      setStockTransfers(trsData || []);
      setPurchaseVouchers(purData || []);
      setInvoiceItems(invItemsData || []);
    } catch (err) {
      console.error(err);
      onNotify("Error loading products catalog dependencies", "error");
    }
  };

  // Compute live stock maps
  const { rawStockMap } = computeRawMaterialsStock(rawMaterials, purchaseVouchers, dailyProductions, invoiceItems, products);
  const { finishedStockMap } = computeFinishedGoodsStock(moulds, dailyProductions, stockTransfers, invoiceItems, products);

  const handleOpenAdd = () => {
    setEditingProduct(null);
    setFormData({
      product_name: '',
      hsn_code: '',
      default_basic_cost: '',
      gst_percentage: '18',
      item_type: 'FINISHED_GOOD',
      linked_mould_id: moulds.length > 0 ? moulds[0].id : '',
      linked_raw_material_id: rawMaterials.length > 0 ? rawMaterials[0].id : ''
    });
    setIsFormOpen(true);
  };

  const handleOpenEdit = (product) => {
    setEditingProduct(product);
    setFormData({
      product_name: product.product_name || '',
      hsn_code: product.hsn_code || '',
      default_basic_cost: product.default_basic_cost ? product.default_basic_cost.toString() : '',
      gst_percentage: product.gst_percentage !== undefined ? product.gst_percentage.toString() : '18',
      item_type: product.item_type || 'FINISHED_GOOD',
      linked_mould_id: product.linked_mould_id || '',
      linked_raw_material_id: product.linked_raw_material_id || ''
    });
    setIsFormOpen(true);
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!formData.product_name.trim()) {
      onNotify("Product Name is required", "error");
      return;
    }
    if (!formData.hsn_code.trim()) {
      onNotify("HSN Code is required", "error");
      return;
    }
    const cost = parseFloat(formData.default_basic_cost);
    if (isNaN(cost) || cost < 0) {
      onNotify("Base cost must be a positive number", "error");
      return;
    }

    const payload = {
      product_name: formData.product_name.trim(),
      hsn_code: formData.hsn_code.trim(),
      default_basic_cost: cost,
      gst_percentage: parseInt(formData.gst_percentage, 10),
      item_type: formData.item_type,
      linked_mould_id: formData.item_type === 'FINISHED_GOOD' ? formData.linked_mould_id : null,
      linked_raw_material_id: formData.item_type === 'RAW_MATERIAL' ? formData.linked_raw_material_id : null
    };

    try {
      if (editingProduct) {
        await dbAdapter.query('ProductCatalog', 'update', {
          id: editingProduct.id,
          ...payload
        });
        onNotify("Product updated successfully", "success");
      } else {
        await dbAdapter.query('ProductCatalog', 'insert', {
          id: dbAdapter.generateId(),
          ...payload
        });
        onNotify("Product created successfully", "success");
      }
      setIsFormOpen(false);
      loadProducts();
      if (onSave && !isFirstRun) onSave();
    } catch (err) {
      console.error(err);
      onNotify("Failed to save product", "error");
    }
  };

  const handleDeleteProduct = async (product) => {
    if (!confirm(`Are you sure you want to delete "${product.product_name}"?`)) return;

    try {
      const res = await dbAdapter.query('ProductCatalog', 'delete', { id: product.id });
      if (res.success) {
        onNotify("Product removed from catalog", "success");
        loadProducts();
        if (onSave) onSave();
      }
    } catch (err) {
      console.error(err);
      onNotify("Error deleting product record", "error");
    }
  };

  return (
    <div className="products-container">
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px'}}>
        <div>
          <h2 style={{fontSize: '1.25rem', fontWeight: '700', margin: 0}}>Global Goods & Services Index</h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Configure saleable finished goods and traded raw materials with auto stock synchronization
          </p>
        </div>
        {!isFormOpen && (
          <button className="btn btn-primary" onClick={handleOpenAdd}>
            <Plus size={18} />
            Create Product
          </button>
        )}
      </div>

      {isFormOpen && (
        <div className="form-section">
          <div className="form-section-title">
            <span>{editingProduct ? 'Modify Product Properties' : 'Register New Goods / Service'}</span>
            <button className="btn btn-secondary" onClick={() => setIsFormOpen(false)} style={{padding: '4px'}}>
              <X size={16} />
            </button>
          </div>
          <form onSubmit={handleSubmit}>
            <div className="form-grid">
              <div className="form-group">
                <label>Product Name *</label>
                <input 
                  type="text" 
                  name="product_name" 
                  value={formData.product_name} 
                  onChange={handleInputChange} 
                  placeholder="e.g. 6-Inch Solid Concrete Block or M-Sand" 
                  required
                />
              </div>

              <div className="form-group">
                <label>HSN Code *</label>
                <input 
                  type="text" 
                  name="hsn_code" 
                  value={formData.hsn_code} 
                  onChange={handleInputChange} 
                  placeholder="e.g. 6810 (Blocks) or 2505 (Sand)" 
                  required
                />
              </div>

              <div className="form-group">
                <label>Default Base Cost (₹) *</label>
                <input 
                  type="number" 
                  step="0.01"
                  name="default_basic_cost" 
                  value={formData.default_basic_cost} 
                  onChange={handleInputChange} 
                  placeholder="e.g. 42.00" 
                  required
                />
              </div>

              <div className="form-group">
                <label>GST Rate % *</label>
                <select name="gst_percentage" value={formData.gst_percentage} onChange={handleInputChange}>
                  <option value="0">0% (Exempt)</option>
                  <option value="5">5% (Aggregates & Sand)</option>
                  <option value="12">12% (Concrete Pavers / Blocks)</option>
                  <option value="18">18% (Standard Blocks / Goods)</option>
                  <option value="28">28% (Cement)</option>
                </select>
              </div>
            </div>

            {/* Classification & Stock Synchronization */}
            <div style={{ 
              marginTop: '16px', 
              padding: '14px', 
              borderRadius: '8px', 
              background: 'var(--bg-primary)', 
              border: '1px solid var(--border-color)' 
            }}>
              <div style={{ fontWeight: '700', fontSize: '0.85rem', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Layers size={16} color="var(--accent)" />
                <span>Live Inventory Sync Type</span>
              </div>

              <div className="form-grid-2col" style={{ gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '4px' }}>
                    Item Classification
                  </label>
                  <select 
                    name="item_type" 
                    value={formData.item_type} 
                    onChange={handleInputChange}
                    className="input-field"
                    style={{ fontSize: '0.85rem', fontWeight: '600' }}
                  >
                    <option value="FINISHED_GOOD">🧱 Finished Good (Solid Block / Paver)</option>
                    <option value="RAW_MATERIAL">🪨 Raw Material (M-Sand / 6mm / Cement / Dust)</option>
                    <option value="GENERAL">📦 General Item / Other Service</option>
                  </select>
                </div>

                <div>
                  {formData.item_type === 'FINISHED_GOOD' && (
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '4px' }}>
                        Link to Production Mould (Deducts Ready Stock on Billing)
                      </label>
                      <select 
                        name="linked_mould_id" 
                        value={formData.linked_mould_id} 
                        onChange={handleInputChange}
                        className="input-field"
                        style={{ fontSize: '0.85rem' }}
                      >
                        <option value="">-- Auto-detect by Product Name --</option>
                        {moulds.map(m => (
                          <option key={m.id} value={m.id}>
                            {m.block_name} (1 Punch = {m.blocks_per_punch} {m.unit || 'Blocks'})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {formData.item_type === 'RAW_MATERIAL' && (
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '4px' }}>
                        Link to Raw Material (Deducts Yard Stock on Billing)
                      </label>
                      <select 
                        name="linked_raw_material_id" 
                        value={formData.linked_raw_material_id} 
                        onChange={handleInputChange}
                        className="input-field"
                        style={{ fontSize: '0.85rem' }}
                      >
                        <option value="">-- Auto-detect by Product Name --</option>
                        {rawMaterials.map(r => (
                          <option key={r.id} value={r.id}>
                            {r.material_name} ({r.unit})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {formData.item_type === 'GENERAL' && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', paddingTop: '18px' }}>
                      Standard item without auto-deducting factory raw/finished yard stocks.
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div style={{display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '16px'}}>
              <button type="button" className="btn btn-secondary" onClick={() => setIsFormOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                <Save size={18} />
                Save Product
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="table-wrapper">
        <table>
          <thead>
            <tr>
              <th style={{width: '50px', textAlign: 'center'}}><Package size={16} /></th>
              <th>Description of Goods</th>
              <th>HSN Code</th>
              <th>Inventory Link</th>
              <th style={{textAlign: 'right'}}>Live Stock</th>
              <th style={{textAlign: 'right'}}>Default Base Rate</th>
              <th style={{textAlign: 'center'}}>GST</th>
              <th style={{width: '100px', textAlign: 'center'}}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {products.length === 0 ? (
              <tr>
                <td colSpan="8" style={{textAlign: 'center', color: 'var(--text-muted)'}}>
                  No products registered. Click "Create Product" to build your catalog.
                </td>
              </tr>
            ) : (
              products.map(p => {
                const badge = getProductStockBadge(p, moulds, rawMaterials, rawStockMap, finishedStockMap);
                return (
                  <tr key={p.id}>
                    <td style={{textAlign: 'center', color: 'var(--text-muted)'}}>
                      <Package size={16} />
                    </td>
                    <td><strong>{p.product_name}</strong></td>
                    <td><code style={{background: 'var(--bg-tertiary)', padding: '2px 6px', borderRadius: '4px'}}>{p.hsn_code}</code></td>
                    <td>
                      {badge.type === 'FINISHED_GOOD' ? (
                        <span style={{ 
                          background: 'rgba(2, 132, 199, 0.1)', 
                          color: '#0284c7', 
                          padding: '3px 8px', 
                          borderRadius: '6px', 
                          fontSize: '0.74rem', 
                          fontWeight: '700' 
                        }}>
                          🧱 Finished Good ({badge.refName})
                        </span>
                      ) : badge.type === 'RAW_MATERIAL' ? (
                        <span style={{ 
                          background: 'rgba(217, 119, 6, 0.12)', 
                          color: '#b45309', 
                          padding: '3px 8px', 
                          borderRadius: '6px', 
                          fontSize: '0.74rem', 
                          fontWeight: '700' 
                        }}>
                          🪨 Raw Material ({badge.refName})
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>General</span>
                      )}
                    </td>
                    <td style={{textAlign: 'right'}}>
                      {badge.available !== null ? (
                        <span style={{
                          fontWeight: '800',
                          color: badge.available > 0 ? '#16a34a' : '#dc2626',
                          fontSize: '0.88rem'
                        }}>
                          {badge.available.toLocaleString('en-IN')} {badge.unit}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>-</span>
                      )}
                    </td>
                    <td style={{textAlign: 'right', fontWeight: '600'}}>₹ {parseFloat(p.default_basic_cost).toFixed(2)}</td>
                    <td style={{textAlign: 'center'}}>
                      <span style={{
                        padding: '2px 8px', 
                        borderRadius: '12px', 
                        fontSize: '0.8rem',
                        fontWeight: '600',
                        background: p.gst_percentage > 18 ? 'rgba(239, 68, 68, 0.15)' : 'rgba(99, 102, 241, 0.15)',
                        color: p.gst_percentage > 18 ? 'var(--danger)' : 'var(--accent)'
                      }}>
                        {p.gst_percentage}%
                      </span>
                    </td>
                    <td style={{textAlign: 'center', display: 'flex', gap: '8px', justifyContent: 'center'}}>
                      <button className="btn btn-secondary" style={{padding: '6px'}} onClick={() => handleOpenEdit(p)} title="Edit product">
                        <Edit3 size={14} />
                      </button>
                      <button className="btn btn-danger" style={{padding: '6px'}} onClick={() => handleDeleteProduct(p)} title="Delete product">
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {isFirstRun && products.length > 0 && (
        <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'flex-end' }}>
          <button className="btn btn-primary" onClick={() => onSave && onSave()} style={{ padding: '12px 24px', fontSize: '1rem' }}>
            Continue to Customers <span style={{marginLeft: '8px'}}>→</span>
          </button>
        </div>
      )}
    </div>
  );
}
