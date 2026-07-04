import React, { useState, useEffect } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import { Plus, Edit3, Trash2, Package, Save, X } from 'lucide-react';

export default function ProductCatalog({ onNotify, onSave }) {
  const [products, setProducts] = useState([]);
  const [editingProduct, setEditingProduct] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formData, setFormData] = useState({
    product_name: '',
    hsn_code: '',
    default_basic_cost: '',
    gst_percentage: '18'
  });

  useEffect(() => {
    loadProducts();
  }, []);

  const loadProducts = async () => {
    try {
      const data = await dbAdapter.query('ProductCatalog', 'select');
      setProducts(data);
    } catch (err) {
      console.error(err);
      onNotify("Error loading products", "error");
    }
  };

  const handleOpenAdd = () => {
    setEditingProduct(null);
    setFormData({
      product_name: '',
      hsn_code: '',
      default_basic_cost: '',
      gst_percentage: '18'
    });
    setIsFormOpen(true);
  };

  const handleOpenEdit = (product) => {
    setEditingProduct(product);
    setFormData({
      product_name: product.product_name,
      hsn_code: product.hsn_code,
      default_basic_cost: product.default_basic_cost.toString(),
      gst_percentage: product.gst_percentage.toString()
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
      gst_percentage: parseInt(formData.gst_percentage, 10)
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
      if (onSave) onSave();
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
        <h2 style={{fontSize: '1.25rem', fontWeight: '600'}}>Global Goods & Services Index</h2>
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
                  placeholder="e.g. Copper Rods 8mm" 
                />
              </div>

              <div className="form-group">
                <label>HSN Code *</label>
                <input 
                  type="text" 
                  name="hsn_code" 
                  value={formData.hsn_code} 
                  onChange={handleInputChange} 
                  placeholder="e.g. 7407" 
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
                  placeholder="e.g. 450.00" 
                />
              </div>

              <div className="form-group">
                <label>GST Rate % *</label>
                <select name="gst_percentage" value={formData.gst_percentage} onChange={handleInputChange}>
                  <option value="0">0% (Exempt)</option>
                  <option value="5">5%</option>
                  <option value="12">12%</option>
                  <option value="18">18%</option>
                  <option value="28">28%</option>
                </select>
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
              <th style={{width: '60px', textAlign: 'center'}}><Package size={16} /></th>
              <th>Description of Goods</th>
              <th>HSN Code</th>
              <th style={{textAlign: 'right'}}>Default Base Rate</th>
              <th style={{textAlign: 'center'}}>GST Bracket</th>
              <th style={{width: '120px', textAlign: 'center'}}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {products.length === 0 ? (
              <tr>
                <td colSpan="6" style={{textAlign: 'center', color: 'var(--text-muted)'}}>
                  No products registered. Click "Create Product" to build your catalog.
                </td>
              </tr>
            ) : (
              products.map(p => (
                <tr key={p.id}>
                  <td style={{textAlign: 'center', color: 'var(--text-muted)'}}>
                    <Package size={16} />
                  </td>
                  <td><strong>{p.product_name}</strong></td>
                  <td><code style={{background: 'var(--bg-tertiary)', padding: '2px 6px', borderRadius: '4px'}}>{p.hsn_code}</code></td>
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
                    <button className="btn btn-secondary" style={{padding: '6px'}} onClick={() => handleOpenEdit(p)}>
                      <Edit3 size={14} />
                    </button>
                    <button className="btn btn-danger" style={{padding: '6px'}} onClick={() => handleDeleteProduct(p)}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
