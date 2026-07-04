# Botivo - GST Billing Software

Botivo is a comprehensive GST billing and invoicing software built for modern businesses. It is a cross-platform application available for Windows, macOS, Android, and iOS, providing a seamless billing experience across all your devices.

## Features

- **Cross-Platform**: Run on Desktop (Electron) and Mobile (Capacitor for Android/iOS).
- **GST Compliance**: Easily generate GST-compliant invoices.
- **Excel Export**: Export your data to Excel using `exceljs`.
- **QR Code Integration**: Generate and scan QR codes for quick data entry and payments.
- **Modern UI**: Built with React and Vite for blazing fast performance and a responsive user interface.

## Getting Started

### Prerequisites

- Node.js (v18 or higher)
- npm, yarn, or pnpm
- Java SDK & Android Studio (for Android build)
- Xcode (for iOS build - macOS only)

### Installation

1. Clone the repository and install dependencies:
   ```bash
   npm install
   ```

2. Start the development server (Web):
   ```bash
   npm run dev
   ```

3. Start the application in Desktop (Electron) mode:
   ```bash
   npm run start
   ```

## Build Instructions

- **Desktop (Windows/macOS)**: 
  ```bash
  npm run build:desktop
  ```
  *Output will be available in the `release/` directory.*

- **Android**:
  ```bash
  npm run build:android
  npx cap open android
  ```

- **iOS**:
  ```bash
  npm run build:ios
  npx cap open ios
  ```

## Documentation

- [Product Specification](PRODUCT.md) - Overview of Botivo's features, audience, and roadmap.
- [Error Handling Guide](ERROR_HANDLING.md) - Learn how Botivo handles and logs errors.
- [Troubleshooting](TROUBLESHOOTING.md) - Common issues and how to resolve them.
