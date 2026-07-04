# Error Handling Guide

This document outlines the error handling patterns and strategies used in Botivo to ensure stability and provide a seamless user experience.

## Global Error Boundaries (React)

Botivo uses React Error Boundaries to catch JavaScript errors anywhere in the child component tree, log those errors, and display a fallback UI instead of crashing the whole component tree.
- When an unexpected UI error occurs, the user is presented with a friendly "Something went wrong" screen.
- The error and component stack are logged for debugging.

## API & Network Errors

When communicating with backend services or databases:
- **Try-Catch Blocks**: Async functions wrap network calls in `try-catch` blocks.
- **User Feedback**: Toast notifications or inline error messages are displayed to inform the user if an invoice fails to generate or sync.
- **Timeout & Retries**: Network requests have defined timeouts and implement retry logic for transient errors.

## Electron (Desktop) Specific Errors

- **Main Process**: Uncaught exceptions and unhandled promise rejections in the Electron main process (`electron/main.cjs`) are caught using `process.on('uncaughtException')` and `process.on('unhandledRejection')` to prevent the application from closing unexpectedly.
- **IPC Communication**: Errors during Inter-Process Communication (IPC) are serialized and sent back to the renderer process to be handled gracefully in the UI.

## File System & Excel Generation

When dealing with `exceljs` or the file system:
- File write errors (e.g., file is open in another program, no permission) are caught and clearly explained to the user.
- Corrupt data handling ensures that partial or invalid invoices do not crash the generation process.

## Capacitor (Mobile) Specific Errors

- Native plugin errors are caught and surfaced via standard promise rejections.
- Ensure device capabilities (like camera for QR codes) are checked before use, and fallback UI is shown if permission is denied.
