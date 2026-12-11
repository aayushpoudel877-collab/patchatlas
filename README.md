# Hisab Kitab · हिसाब किताब

[Open the web ledger](https://aayushpoudel877-collab.github.io/patchatlas/) · [Download the Android preview APK](https://aayushpoudel877-collab.github.io/patchatlas/HisabKitab.apk)

Record household and shop bills, partial payments and repayments in Nepalese rupees. Switch between money you owe and money owed to you. Search names, notes, dates and amounts. Each correction appends a version. The statement export follows the current search.

For a रु 2,450 bill with रु 1,500 paid, record the total and initial payment in one bill. Later choose Payment for the same account and person and enter रु 500. The remaining balance is रु 450.

Photo attachments and optional English/Nepali OCR run on device. Labeled amounts are suggestions to review before saving. Manual entry accepts Devanagari digits. The web app caches its interface after the first online visit. First use of OCR requires downloading the reading tools. The Android build packages those tools. The ledger uses local IndexedDB in each installation. A statement is a readable export. Browser storage deletion or uninstalling the app can erase the ledger.

## Install

Android users can open the web app, install it using the browser menu, or download the preview APK. iPhone users can use Safari’s Share → Add to Home Screen. The APK is a debug-signed preview. Independent CI builds may have different signing keys. This release has no shared accounts or device synchronization.

## Build

Run `node --test tests/ledger.test.cjs`, then `python tools/icons.py` and `python -m http.server 8000 --directory site`. The GitHub Actions workflow bundles Tesseract.js with English and Nepali trained data, assembles the Android package using Gradle 8.9 and Java 17, and publishes the static web app and APK.