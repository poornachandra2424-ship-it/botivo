# Botivo - Product Specification

## Overview
Botivo is a modern, cross-platform GST Billing and Invoicing Software designed for small to medium-sized enterprises (SMEs) to simplify their billing processes, maintain accurate records, and ensure GST compliance.

## Target Audience
- Retailers and Wholesalers
- Freelancers and Service Providers
- Small Business Owners

## Core Features
1. **Invoice Generation**
   - Create GST-compliant invoices with customizable templates.
   - Auto-calculation of CGST, SGST, and IGST based on product tax slabs.
2. **Product & Inventory Management**
   - Track stock levels, maintain product variants, and manage SKUs.
3. **Customer Management**
   - Save customer details (GSTIN, address, contact info) for quick billing.
4. **Export & Reporting**
   - Export sales data and reports to Excel for accounting.
   - Generate daily, weekly, and monthly sales summaries.
5. **QR Code Integration**
   - Generate UPI payment QR codes on invoices for quick payments.
   - Scan product QR codes to quickly add items to the cart.

## Platforms
- **Desktop (Windows & macOS)**: Built with Electron for a native-like desktop experience. Ideal for heavy counter billing.
- **Mobile (Android & iOS)**: Built with Capacitor for on-the-go billing, inventory checks, and mobile-first businesses.
- **Web**: Accessible via modern browsers for remote management.

## Roadmap (Future Enhancements)
- **Cloud Syncing**: Seamlessly sync data across desktop and mobile devices via a centralized database.
- **Analytics Dashboard**: Visual charts for revenue, popular products, and customer trends.
- **WhatsApp Integration**: Send invoices directly to clients via WhatsApp in a single click.
- **Multi-user Support**: Role-based access control for admins, cashiers, and managers.

## Business Rules
- Invoices cannot be permanently deleted once finalized to maintain audit trails (they can only be cancelled or refunded).
- Tax rates and calculations must adhere strictly to the latest government GST rules.
- Mandatory fields for B2B billing include Customer Name and valid GSTIN.
