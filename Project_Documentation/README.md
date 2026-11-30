# Botivo - GST Billing Software: Complete Project Report

## 1. Project Overview
**Botivo** is a comprehensive, offline-first GST Billing Software designed to operate seamlessly across multiple platforms, including Web, Desktop (Windows/macOS), and Mobile (Android/iOS). The application is designed to function entirely offline without the need for an external cloud database connection, making it highly reliable for POS (Point of Sale) systems and local billing terminals.

## 2. Technology Stack & Tools Used
The application is built using a modern JavaScript stack tailored for cross-platform deployment from a single codebase.

### Core Frameworks
* **Frontend Library**: React 19 (using modern React Hooks)
* **Build Tool & Bundler**: Vite (for extremely fast development and optimized production builds)
* **Desktop Application Wrapper**: Electron (packages the web app into a native desktop executable)
* **Mobile Application Wrapper**: Capacitor (syncs the web build to native Android and iOS projects)

### Dependencies & Libraries
* **Styling**: Vanilla CSS (`App.css`, `index.css`)
* **Icons**: `lucide-react` (clean, modern SVG icons)
* **Excel Integration**: `exceljs` (for generating and exporting robust Excel reports)
* **QR Code Generation**: `qrcode` (for generating UPI or product QR codes)
* **Development Tools**: ESLint (code quality), concurrently & cross-env (cross-platform build scripts)

## 3. System Architecture
Botivo follows a **Monorepo-style hybrid architecture**, where a single React web application is wrapped by different environment containers.

### A. Frontend Architecture
The React application acts as the core engine. 
* **Entry Point**: `src/main.jsx` and `src/App.jsx`
* **State Management**: Utilizes React's native state (`useState`, `useEffect`) avoiding the overhead of external libraries like Redux.
* **Component-Based UI**: The interface is broken down into modular, feature-specific components located in `src/components/`.

### B. Desktop Architecture (Electron)
The `electron/` directory contains the Node.js backend for the desktop environment.
* **`main.cjs`**: The main process. It initializes the Chromium browser window, hides the default menus, and acts as the bridge to the local filesystem.
* **`preload.js`**: A Context Bridge script that safely exposes specific native Node.js APIs (like the database adapter and PDF generator) to the React frontend via the `window.electron` global object.

### C. Mobile Architecture (Capacitor)
Capacitor bridges the web app to native mobile APIs. It takes the output from the Vite `dist/` folder and injects it into the native WebView containers in the `android/` and `ios/` directories.

## 4. Database Design & Data Persistence
Botivo utilizes a custom **File-System JSON Database** approach to achieve its offline-first capabilities. All interactions go through a centralized abstraction layer (`src/db/dbAdapter.js`).

### Dynamic Environment Routing
* **If running in Electron (Desktop)**: The adapter sends IPC (Inter-Process Communication) requests to the Electron backend. The backend reads and writes directly to physical JSON files located in the OS's safe AppData directory (`userData/db_data/{username}/{table_name}.json`).
* **If running in Web/Mobile (Browser)**: The adapter gracefully falls back to using the browser's `localStorage` API, storing stringified JSON arrays (`gst_db_{username}_{table_name}`).

### Database Schema (Collections)
* **`CompanyMaster`**: Stores the user's business profile, logo, and GST details.
* **`CustomerMaster`**: Client directory with billing addresses and contact info.
* **`ProductCatalog`**: Inventory of items/services, including HSN codes, base prices, and tax slabs.
* **`InvoiceHeader`**: Metadata for generated invoices (Invoice Number, Date, Customer ID, Total Amounts).
* **`InvoiceItems`**: Line items linked to an Invoice Header.
* **`VehicleDirectory` & `DeliveryProfiles` & `CustomerCustomRates`**: Logistics and custom pricing schemas.

## 5. UI/UX Design Flow
The user interface is built to be fast, responsive, and easy to navigate for non-technical users.
* **Theming**: Native support for Light and Dark modes. The user's preference is saved locally.
* **Navigation**: A sidebar/top-bar layout (handled in `App.jsx`) allows switching between core modules without full page reloads.
* **Splash Screen & Onboarding**: A timed splash screen runs on application boot, followed by a Terms of Service acceptance screen for first-time users.

## 6. Proper Application Workflow
The software follows a logical flow for the end-user:

1. **Authentication & Initialization**:
   * App boots -> Shows Splash Screen -> Checks initialization flag.
   * If new, prompts for Terms & Conditions.
   * User logs in (Session is saved if "Remember Me" is checked).
2. **Dashboard Setup**:
   * User is directed to the Dashboard showing metrics (Total Invoices, Customers, Products).
   * **First Step**: User configures **Company Profile** (adding their own GST details and logo).
3. **Data Entry**:
   * User adds **Products** (Product Catalog) setting default prices and tax rates.
   * User adds **Customers** (Customer Management).
4. **Billing Workflow (`BillingEngine.jsx`)**:
   * User selects a Customer from the dropdown.
   * User adds Products to the cart (calculating quantities, dynamic taxes, and discounts).
   * The app generates a unique Invoice Number.
   * User finalizes the invoice. The system saves it to `InvoiceHeader` and `InvoiceItems`.
5. **Output & Reporting**:
   * The invoice can be **Printed** directly or **Saved as PDF** (via Electron's native print-to-PDF).
   * Users can view the **Statement of Invoices** to track history and export financial reports to Excel.

## 7. Development & Deployment Workflow
The `package.json` defines a streamlined workflow for developers:

* **Development**: 
  * `npm run dev`: Starts the Vite web server for browser testing.
  * `npm run start`: Uses `concurrently` to start the Vite server AND launch the Electron desktop wrapper simultaneously in development mode.
* **Production Builds**:
  * `npm run build`: Bundles the React app into the `dist/` folder.
  * `npm run build:desktop`: Builds the web app, then uses `electron-packager` to compile Windows (`.exe`) and macOS binaries, placing them in the `release/` folder.
  * `npm run build:android` / `npm run build:ios`: Builds the web app and syncs the files into the Capacitor native project structures for mobile deployment.
