# Stock Tracker (PWA)

A fast, offline-ready retail stock tracker focused strictly on **Photo**, **Item Code**, **Size**, and **Qty**, with instant subtract/add stock controls and automatic **Saturday–Thursday** weekly reduction reports.

## Features
- **Quick Add**: Enter Item Code, Size, Qty, and optional photo (matching Item Code + Size merges qty automatically).
- **Subtract & Add Stock**: One-tap `−1` / `+1` buttons plus custom-amount subtract/add on every item, with instant **Undo**.
- **Weekly Reduced Stock Report (Saturday to Thursday)**: Every time you reduce a qty, it is saved automatically. At the end of the week, tap **Weekly** to view only that week's Saturday–Thursday reductions (Summary by item or Detailed Log) and tap **Send / Share File** (native iPhone Share Sheet) or **Download CSV**.
- **Photo Upload**: Upload from phone camera or library, auto-compressed client-side for smooth local storage, plus full lightbox preview.
- **Offline PWA**: Works offline via `sw.js` and installs cleanly to iPhone (**Safari → Share → Add to Home Screen**) and Android/Desktop.
- **Backup & Export**: Export spreadsheet CSV (`item_code,size,qty`) or full JSON backup/restore (including photos and weekly logs).

## Hosting on iPhone / Web
Drag and drop the `stock-tracker/` folder (or `stock-tracker.zip`) onto any static host (such as [Netlify Drop](https://app.netlify.com/drop), Cloudflare Pages, or GitHub Pages), open the URL in Safari on your iPhone, and tap **Share → Add to Home Screen**.
