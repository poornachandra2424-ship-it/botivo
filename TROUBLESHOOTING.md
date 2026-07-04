# Troubleshooting

This guide provides solutions for common issues you might encounter while developing, building, or running Botivo.

## Build and Compilation Errors

### 1. `Vite` build fails or is stuck
- **Solution**: Clear the Vite cache by removing the `node_modules/.vite` directory and restarting the development server. Ensure all dependencies in `package.json` are installed correctly (`npm install`).

### 2. Electron App displays a white screen
- **Solution**: This usually means the renderer process failed to load the Vite server or the built assets.
  - In development: Ensure the Vite dev server is running on the correct port before Electron starts. Use `npm run start` which handles this via `concurrently`.
  - In production: Verify that `vite build` completed successfully and the `dist` folder exists and is populated.

## Desktop Packaging Issues (Electron)

### Electron Packager fails to build for Windows on macOS (or vice versa)
- **Solution**: You might need Wine installed on macOS to build Windows executables, though `electron-builder` often handles this via its own binaries. Ensure you are targeting the correct platform.
- **Error**: `Icon extraction fails`
  - **Solution**: Ensure your icon file (`electron/icon.ico`) is correctly formatted and is not corrupted.

## Mobile Build Issues (Capacitor)

### 1. `npx cap sync` fails
- **Solution**: Ensure you have run `npm run build` first. Capacitor syncs the contents of the web directory (typically `dist`), so it must exist.

### 2. Android Studio doesn't recognize the project
- **Solution**: Run `npx cap open android` from the root directory. Ensure you have the required Android SDKs installed (check Android Studio -> SDK Manager). 

### 3. iOS build fails with Cocoapods error
- **Solution**: Navigate into the `ios/App` directory and run `pod install` manually. Ensure your macOS environment has Cocoapods updated (`sudo gem install cocoapods`).

## Run-Time Issues

### Excel Export fails
- **Symptom**: Clicking "Export to Excel" does nothing or throws an error.
- **Solution**: If running on Desktop, ensure the application has write permissions to the target directory. If running on Web/Mobile, verify the Blob generation and FileSaver/Share API logic is supported by the environment.

### QR Code Scanning does not work
- **Symptom**: Camera does not open.
- **Solution**: Check app permissions. For mobile (Android/iOS), ensure camera permissions are requested and declared in `AndroidManifest.xml` and `Info.plist`. For desktop/web, ensure the browser allows camera access on localhost or HTTPS.
