# INDIAN BAKERY — Owner's 1-Page Website & Menu Guide

## 1. How Orders Come In (No New App Needed)
1. A customer opens your website from Google, Instagram, or a QR code at your counter.
2. They pick dishes, choose **Dine-In**, **Counter Pickup**, or **5 km Delivery**, and enter their **Name** (+ Table # or Delivery Address).
3. Tapping **Send Order on WhatsApp** opens your WhatsApp (`+91 96666 69169`) with the full item list, prices, and notes already written out.
4. You reply to confirm availability & prep time, then bill it in your usual counter billing machine as always.
5. Outside **10:00 AM – 12:00 AM IST**, the site automatically shows **Closed** and pauses WhatsApp checkout.

---

## 2. How to Edit Prices or Mark Items "Sold Out" Yourself (Optional Google Sheet Sync)
You can control the live menu from a simple Google Sheet without touching any code:

1. Create a Google Sheet with this exact first row (column headers):
   `id, category, name, description, price, veg, options, image, available, bestseller`
2. Example row:
   - `id`: `chicken-tikka-roll`
   - `category`: `Rolls & Cafe Bites`
   - `name`: `Chicken Tikka Roll`
   - `description`: `Flaky paratha wrapped around smoky tikka, crisp onions & mint.`
   - `price`: `40`
   - `veg`: `false` (`true` for Veg, `false` for Non-Veg)
   - `options`: `Chicken | Paneer | Extra Spicy`
   - `image`: `/assets/scenes/chicken-tikka-roll.webp`
   - `available`: `true` (change to `false` to show **Sold Out Today**)
   - `bestseller`: `true`
3. In Google Sheets: **File → Share → Publish to web → Entire Document / Sheet1 → Comma-separated values (.csv) → Publish**.
4. Copy that `.csv` link and set it in Vercel as Environment Variable `VITE_MENU_SHEET_URL` (or paste it into `sheetCsvUrl` inside `src/data/bakeryData.js`).
5. Whenever you change a price or set `available` to `false` in the sheet, the website updates automatically. If the sheet is ever unreachable, the website safely falls back to its built-in menu.

---

## 3. Before Going Live Checklist
- [ ] Replace `FSSAI Reg. #236XXXXXXXXXXX` in `src/data/bakeryData.js` with your real 14-digit FSSAI number.
- [ ] Test one sample order on your phone to confirm WhatsApp opens `+91 96666 69169` cleanly.
- [ ] Print a counter QR code pointing to your live Vercel domain!
