# Hisab Kitab · हिसाब किताब

[Open the web ledger](https://aayushpoudel877-collab.github.io/patchatlas/) · [Download the Android preview APK](https://aayushpoudel877-collab.github.io/patchatlas/HisabKitab.apk)

Record household and shop bills, partial payments and repayments in Nepalese rupees. Switch between money you owe and money owed to you. Search names, notes, dates and amounts. Each correction appends a version. The statement export follows the current search.

For a रु 2,450 bill with रु 1,500 paid, record the total and initial payment in one bill. Later choose Payment for the same account and person and enter रु 500. The remaining balance is रु 450.

Photo attachments and optional English/Nepali OCR run on device. Labeled amounts are suggestions to review before saving. Manual entry accepts Devanagari digits. The web app caches its interface after the first online visit. First use of OCR requires downloading the reading tools. The Android build packages those tools. The ledger uses local IndexedDB in each installation. A statement is a readable export. Browser storage deletion or uninstalling the app can erase the ledger.

## Quick entry and lists

Quick entry lists every person and shop with their balance. Type an amount beside a name and tap Add bill, I paid or Got paid to record it for today. Add regular customers or suppliers to the list before their first entry.

A photo or pasted text written as one name and amount per line, such as `Maya 500` or `सीता ३५०`, becomes a list to check. Lines with totals and dates are skipped. A misread name close to a saved one is replaced by the saved name and marked as matched. Save the ticked rows together with the account, type and date chosen in the form.

## Smart features on the device

- Photos are cleaned up (grey, higher contrast) before the on-device neural OCR (Tesseract LSTM, English and Nepali) reads them.
- Names are matched to saved people by spelling distance, so `Mya` becomes `Maya`.
- Choosing a known person fills the account they usually use and suggests their last bill.
- Search answers questions such as `payments this month`, `maya last month` or `आज` by finding the matching entries and adding up their bills and payments. Totals come from the entries themselves, not a chatbot.

Nothing is sent off the device.


Use Save backup to write one `.json` file with every entry, correction and photo. Restore backup adds the file's entries to the ledger on this device and skips those already there, so restoring twice is safe. A file that is damaged, from another app, or would leave a negative balance is refused and nothing changes. The file is not encrypted: anyone who has it can read the ledger. Backups also move a ledger between the web app and the Android app.

An installed web app picks up a new release the next time it is opened online.

## Install

Android users can open the web app, install it using the browser menu, or download the preview APK. iPhone users can use Safari’s Share → Add to Home Screen. The APK is a debug-signed preview. Independent CI builds may have different signing keys. This release has no shared accounts or device synchronization.

## Build

Run `node --test tests/ledger.test.cjs`, then `python tools/icons.py` and `python -m http.server 8000 --directory site`. The GitHub Actions workflow bundles Tesseract.js with English and Nepali trained data, assembles the Android package using Gradle 8.9 and Java 17, and publishes the static web app and APK.