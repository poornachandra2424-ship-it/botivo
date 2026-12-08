import React, { useState, useEffect } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import { Plus, Edit3, Trash2, Package, Save, X, Layers, AlertCircle, Split } from 'lucide-react';
import {
  cleanStr,
  isProductMaterialNameMismatch,
  computeRawMaterialsStock,
  computeFinishedGoodsStock,
  getProductStockBadge
} from '../utils/stockEngine';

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
    linked_raw_material_id: '__CREATE_OWN__',
    material_unit: 'Ton'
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
      linked_mould_id: '',
      // NEVER default to rawMaterials[0] (M-Sand) — always default to own dedicated inventory domain
      linked_raw_material_id: '__CREATE_OWN__',
      material_unit: 'Ton'
    });
    setIsFormOpen(true);
  };

  const handleOpenEdit = (product) => {
    setEditingProduct(product);
    const linkedRaw = product.linked_raw_material_id
      ? rawMaterials.find(r => r.id === product.linked_raw_material_id)
      : null;
    setFormData({
      product_name: product.product_name || '',
      hsn_code: product.hsn_code || '',
      default_basic_cost: product.default_basic_cost !== undefined && product.default_basic_cost !== ''
        ? product.default_basic_cost.toString()
        : '',
      gst_percentage: product.gst_percentage !== undefined ? product.gst_percentage.toString() : '18',
      item_type: product.item_type || 'FINISHED_GOOD',
      linked_mould_id: product.linked_mould_id || '',
      linked_raw_material_id: product.linked_raw_material_id || '__CREATE_OWN__',
      material_unit: linkedRaw?.unit || product.unit || 'Ton'
    });
    setIsFormOpen(true);
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const trimmedName = formData.product_name.trim();
    if (!trimmedName) {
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

    let finalRawMaterialId = null;
    let finalUnit = 'Blocks';

    try {
      if (formData.item_type === 'RAW_MATERIAL') {
        if (formData.linked_raw_material_id === '__CREATE_OWN__' || !formData.linked_raw_material_id) {
          // Check if an unlinked RawMaterials entry with the exact same name already exists
          const exactExisting = rawMaterials.find(r => cleanStr(r.material_name) === cleanStr(trimmedName));
          const alreadyUsedByOther = exactExisting && products.some(
            p => p.id !== editingProduct?.id && p.linked_raw_material_id === exactExisting.id
          );

          if (exactExisting && !alreadyUsedByOther) {
            finalRawMaterialId = exactExisting.id;
            finalUnit = exactExisting.unit || formData.material_unit || 'Ton';
          } else {
            const newMat = {
              id: dbAdapter.generateId(),
              material_name: trimmedName,
              unit: formData.material_unit || 'Ton',
              default_gst_rate: String(formData.gst_percentage || '5'),
              description: `Dedicated purchase & sales inventory for ${trimmedName}`
            };
            await dbAdapter.query('RawMaterials', 'insert', newMat);
            finalRawMaterialId = newMat.id;
            finalUnit = newMat.unit;
          }
        } else {
          // Linking to a chosen RawMaterials entry: prevent accidental merge with mismatched name or another product
          const chosenMat = rawMaterials.find(r => r.id === formData.linked_raw_material_id);
          const otherProductsUsingIt = products.filter(
            p => p.id !== editingProduct?.id && p.linked_raw_material_id === formData.linked_raw_material_id
          );

          if (chosenMat && isProductMaterialNameMismatch(trimmedName, chosenMat.material_name)) {
            const proceed = window.confirm(
              `Warning: "${trimmedName}" does not match "${chosenMat.material_name}". Linking them will merge their stock together.\n\nClick OK only if they are the exact same material, or Cancel to choose "Create Dedicated Own Inventory" instead.`
            );
            if (!proceed) return;
          } else if (otherProductsUsingIt.length > 0) {
            const otherNames = otherProductsUsingIt.map(p => p.product_name).join(', ');
            const proceed = window.confirm(
              `"${chosenMat?.material_name || 'This material'}" is already linked to product "${otherNames}". Linking two products to one material combines their inventory.\n\nClick OK to share inventory, or Cancel to separate them.`
            );
            if (!proceed) return;
          }

          finalRawMaterialId = formData.linked_raw_material_id;
          finalUnit = chosenMat?.unit || 'Ton';
        }
      } else if (formData.item_type === 'FINISHED_GOOD') {
        const chosenMould = moulds.find(m => m.id === formData.linked_mould_id);
        finalUnit = chosenMould?.unit || 'Blocks';
      } else {
        finalUnit = 'Unit';
      }

      const payload = {
        product_name: trimmedName,
        hsn_code: formData.hsn_code.trim(),
        default_basic_cost: cost,
        gst_percentage: parseInt(formData.gst_percentage, 10),
        item_type: formData.item_type,
        unit: finalUnit,
        linked_mould_id: formData.item_type === 'FINISHED_GOOD' ? (formData.linked_mould_id || null) : null,
        linked_raw_material_id: formData.item_type === 'RAW_MATERIAL' ? finalRawMaterialId : null
      };

      let savedProductId = editingProduct?.id;
      if (editingProduct) {
        await dbAdapter.query('ProductCatalog', 'update', {
          id: editingProduct.id,
          ...payload
        });
        onNotify("Product & dedicated inventory link updated!", "success");
      } else {
        savedProductId = dbAdapter.generateId();
        await dbAdapter.query('ProductCatalog', 'insert', {
          id: savedProductId,
          ...payload
        });
        onNotify(
          formData.item_type === 'RAW_MATERIAL'
            ? `"${trimmedName}" created with its own Purchase & Sales inventory (${finalUnit})!`
            : "Product created successfully",
          "success"
        );
      }

      // Sync existing InvoiceItems for this product so past sales reflect the updated inventory link
      if (savedProductId && editingProduct) {
        const itemsToFix = invoiceItems.filter(it => it.product_id === savedProductId);
        const nextStockType = formData.item_type === 'RAW_MATERIAL'
          ? 'RAW_MATERIAL'
          : formData.item_type === 'FINISHED_GOOD'
            ? 'FINISHED_GOOD'
            : 'GENERAL';
        const nextRefId = formData.item_type === 'RAW_MATERIAL'
          ? finalRawMaterialId
          : formData.item_type === 'FINISHED_GOOD'
            ? (formData.linked_mould_id || null)
            : savedProductId;

        for (const it of itemsToFix) {
          if (it.stock_type !== nextStockType || (nextRefId && it.linked_ref_id !== nextRefId)) {
            await dbAdapter.query('InvoiceItems', 'update', {
              id: it.id,
              stock_type: nextStockType,
              linked_ref_id: nextRefId
            });
          }
        }
      }

      setIsFormOpen(false);
      await loadProducts();
      if (onSave && !isFirstRun) onSave();
    } catch (err) {
      console.error(err);
      onNotify("Failed to save product", "error");
    }
  };

  /**
   * Separates a product that was previously merged into another RawMaterial (e.g. "40mm" linked to "M-Sand")
   * into its own independent RawMaterials inventory domain, and re-links matching PurchaseVouchers & InvoiceItems.
   */
  const handleSeparateProductInventory = async (product) => {
    const confirmSep = window.confirm(
      `Give "${product.product_name}" its own separate Purchase & Sales Inventory?\n\nThis will create a dedicated "${product.product_name}" entry in Purchases & Yard Stock so it never mixes with M-Sand or other products.`
    );
    if (!confirmSep) return;

    try {
      const pNameClean = cleanStr(product.product_name);
      let ownMat = rawMaterials.find(
        r => cleanStr(r.material_name) === pNameClean && r.id !== product.linked_raw_material_id
      );

      if (!ownMat) {
        ownMat = {
          id: dbAdapter.generateId(),
          material_name: product.product_name.trim(),
          unit: product.unit || 'Ton',
          default_gst_rate: String(product.gst_percentage || '5'),
          description: `Dedicated purchase & sales inventory for ${product.product_name.trim()}`
        };
        await dbAdapter.query('RawMaterials', 'insert', ownMat);
      }

      await dbAdapter.query('ProductCatalog', 'update', {
        id: product.id,
        item_type: 'RAW_MATERIAL',
        unit: ownMat.unit || 'Ton',
        linked_raw_material_id: ownMat.id
      });

      // Re-point InvoiceItems belonging to this product
      const matchingInvItems = invoiceItems.filter(
        it => it.product_id === product.id || cleanStr(it.product_name_snapshot) === pNameClean
      );
      for (const it of matchingInvItems) {
        await dbAdapter.query('InvoiceItems', 'update', {
          id: it.id,
          stock_type: 'RAW_MATERIAL',
          linked_ref_id: ownMat.id
        });
      }

      // Re-point PurchaseVouchers whose snapshot name matches this product
      const matchingVouchers = purchaseVouchers.filter(
        v => cleanStr(v.material_name_snapshot) === pNameClean && v.raw_material_id !== ownMat.id
      );
      for (const v of matchingVouchers) {
        await dbAdapter.query('PurchaseVouchers', 'update', {
          id: v.id,
          raw_material_id: ownMat.id
        });
      }

      onNotify(`"${product.product_name}" now has its own dedicated inventory domain!`, "success");
      await loadProducts();
      if (onSave && !isFirstRun) onSave();
    } catch (err) {
      console.error(err);
      onNotify("Failed to separate product inventory", "error");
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

  // Detect any products that are currently sharing or mismatched onto another raw material
  const rawLinkUsageCounts = {};
  products.forEach(p => {
    if (p.item_type === 'RAW_MATERIAL' && p.linked_raw_material_id) {
      rawLinkUsageCounts[p.linked_raw_material_id] = (rawLinkUsageCounts[p.linked_raw_material_id] || 0) + 1;
    }
  });

  const formatQty = (val, unit) => {
    const num = Number(val) || 0;
    if (unit === 'Bags' || unit === 'Blocks') return num.toLocaleString('en-IN', { maximumFractionDigits: 0 });
    return num.toFixed(3);
  };

  return (
    <div className="products-container">
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px'}}>
        <div>
          <h2 style={{fontSize: '1.25rem', fontWeight: '700', margin: 0}}>Global Goods & Services Index</h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Each product maintains its own dedicated inventory domain — purchases add stock and sales invoices deduct stock automatically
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
            <span>{editingProduct ? 'Modify Product & Inventory Domain' : 'Register New Goods / Traded Material'}</span>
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
                  placeholder="e.g. 6-Inch Solid Block, P-Sand, or 40mm Aggregate" 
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
                  placeholder="e.g. 6810 (Blocks), 2505 (Sand), 2517 (40mm/Jelly)" 
                  required
                />
              </div>

              <div className="form-group">
                <label>Default Selling Base Cost (₹) *</label>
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
                  <option value="5">5% (Sand, 40mm & Aggregates)</option>
                  <option value="12">12% (Concrete Pavers / Blocks)</option>
                  <option value="18">18% (Standard Blocks / Goods)</option>
                  <option value="28">28% (Cement)</option>
                </select>
              </div>
            </div>

            {/* Classification & Dedicated Inventory Domain */}
            <div style={{ 
              marginTop: '16px', 
              padding: '14px', 
              borderRadius: '8px', 
              background: 'var(--bg-primary)', 
              border: '1px solid var(--border-color)' 
            }}>
              <div style={{ fontWeight: '700', fontSize: '0.85rem', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Layers size={16} color="var(--accent)" />
                <span>Dedicated Inventory Domain (No Cross-Product Merging)</span>
              </div>

              <div className="form-grid-2col" style={{ gap: '12px', alignItems: 'start' }}>
                <div style={{ minWidth: 0, width: '100%' }}>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '4px' }}>
                    Inventory Type
                  </label>
                  <select 
                    name="item_type" 
                    value={formData.item_type} 
                    onChange={handleInputChange}
                    className="input-field"
                    style={{ fontSize: '0.85rem', fontWeight: '600', width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}
                  >
                    <option value="FINISHED_GOOD">🧱 Manufactured Block / Paver</option>
                    <option value="RAW_MATERIAL">🪨 Purchased &amp; Traded Material</option>
                    <option value="GENERAL">📦 General Service / Non-Stock</option>
                  </select>
                </div>

                <div style={{ minWidth: 0, width: '100%' }}>
                  {formData.item_type === 'FINISHED_GOOD' && (
                    <div style={{ minWidth: 0, width: '100%' }}>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '4px' }}>
                        Link to Production Mould (Ready Stock)
                      </label>
                      <select 
                        name="linked_mould_id" 
                        value={formData.linked_mould_id} 
                        onChange={handleInputChange}
                        className="input-field"
                        style={{ fontSize: '0.85rem', width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}
                      >
                        <option value="">-- Match by Product Name --</option>
                        {moulds.map(m => (
                          <option key={m.id} value={m.id}>
                            {m.block_name} ({m.blocks_per_punch}/{m.unit || 'Blocks'})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {formData.item_type === 'RAW_MATERIAL' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0, width: '100%' }}>
                      <div style={{ minWidth: 0, width: '100%' }}>
                        <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '4px' }}>
                          Purchase &amp; Yard Inventory Link (1-to-1)
                        </label>
                        <select 
                          name="linked_raw_material_id" 
                          value={formData.linked_raw_material_id} 
                          onChange={handleInputChange}
                          className="input-field"
                          style={{ fontSize: '0.85rem', fontWeight: '600', width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}
                        >
                          <option value="__CREATE_OWN__">
                            ✨ Create Own Inventory ({formData.product_name.trim() || 'This Product'})
                          </option>
                          {rawMaterials.map(r => {
                            const usedByOther = products.find(
                              op => op.id !== editingProduct?.id && op.linked_raw_material_id === r.id
                            );
                            return (
                              <option key={r.id} value={r.id}>
                                {usedByOther
                                  ? `⚠️ ${r.material_name} (${r.unit}) — Used by ${usedByOther.product_name}`
                                  : `✅ ${r.material_name} (${r.unit})`}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      {formData.linked_raw_material_id === '__CREATE_OWN__' && (
                        <div style={{ minWidth: 0, width: '100%' }}>
                          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '4px' }}>
                            Inventory Unit (Purchases &amp; Billing)
                          </label>
                          <select
                            name="material_unit"
                            value={formData.material_unit}
                            onChange={handleInputChange}
                            className="input-field"
                            style={{ fontSize: '0.85rem', width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}
                          >
                            <option value="Ton">Ton (Metric Ton)</option>
                            <option value="Bags">Bags (50kg)</option>
                            <option value="Load">Load / Tipper</option>
                            <option value="Cft">Cft (Cubic Feet)</option>
                            <option value="Brass">Brass</option>
                            <option value="Kg">Kg</option>
                            <option value="Litre">Litre</option>
                          </select>
                        </div>
                      )}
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
              <th>Own Inventory Domain</th>
              <th style={{textAlign: 'right'}}>Live Yard / Ready Stock</th>
              <th style={{textAlign: 'right'}}>Default Base Rate</th>
              <th style={{textAlign: 'center'}}>GST</th>
              <th style={{width: '120px', textAlign: 'center'}}>Actions</th>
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
                const linkedRaw = p.linked_raw_material_id
                  ? rawMaterials.find(r => r.id === p.linked_raw_material_id)
                  : null;
                const isSharedOrMismatched = p.item_type === 'RAW_MATERIAL' && (
                  !linkedRaw ||
                  (rawLinkUsageCounts[linkedRaw.id] || 0) > 1 ||
                  isProductMaterialNameMismatch(p.product_name, linkedRaw.material_name)
                );

                return (
                  <tr key={p.id}>
                    <td style={{textAlign: 'center', color: 'var(--text-muted)'}}>
                      <Package size={16} />
                    </td>
                    <td>
                      <strong>{p.product_name}</strong>
                    </td>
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
                          🧱 Mould: {badge.refName}
                        </span>
                      ) : badge.type === 'RAW_MATERIAL' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                          <span style={{ 
                            background: isSharedOrMismatched ? 'rgba(220, 38, 38, 0.12)' : 'rgba(217, 119, 6, 0.12)', 
                            color: isSharedOrMismatched ? '#dc2626' : '#b45309', 
                            padding: '3px 8px', 
                            borderRadius: '6px', 
                            fontSize: '0.74rem', 
                            fontWeight: '700' 
                          }}>
                            {isSharedOrMismatched ? '⚠️' : '🪨'} Inv: {badge.refName} ({badge.unit})
                          </span>
                          {isSharedOrMismatched && (
                            <button
                              type="button"
                              onClick={() => handleSeparateProductInventory(p)}
                              style={{
                                background: '#fef3c7',
                                color: '#92400e',
                                border: '1px solid #f59e0b',
                                borderRadius: '6px',
                                padding: '2px 8px',
                                fontSize: '0.7rem',
                                fontWeight: '700',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                              title="Separate this product into its own Purchase & Sales inventory domain"
                            >
                              <Split size={12} /> Separate Into Own Inventory
                            </button>
                          )}
                        </div>
                      ) : p.item_type === 'RAW_MATERIAL' ? (
                        <button
                          type="button"
                          onClick={() => handleSeparateProductInventory(p)}
                          style={{
                            background: '#fef3c7',
                            color: '#92400e',
                            border: '1px solid #f59e0b',
                            borderRadius: '6px',
                            padding: '3px 8px',
                            fontSize: '0.72rem',
                            fontWeight: '700',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                        >
                          <AlertCircle size={12} /> Create Own Inventory
                        </button>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>General (Non-Stock)</span>
                      )}
                    </td>
                    <td style={{textAlign: 'right'}}>
                      {badge.available !== null ? (
                        <div>
                          <span style={{
                            fontWeight: '800',
                            color: badge.available > 0 ? '#16a34a' : '#dc2626',
                            fontSize: '0.88rem'
                          }}>
                            {formatQty(badge.available, badge.unit)} {badge.unit}
                          </span>
                          {badge.type === 'RAW_MATERIAL' && (
                            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                              Bought: +{formatQty(badge.purchased, badge.unit)} | Sold/Used: -{formatQty((badge.sold || 0) + (badge.consumed || 0), badge.unit)}
                            </div>
                          )}
                        </div>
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
