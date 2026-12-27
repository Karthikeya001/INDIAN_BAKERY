function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Opens a clean 58mm thermal-formatted slip window and calls window.print().
 */
export function printThermalOrderSlip(ord, storeSettings = {}) {
  if (typeof window === 'undefined' || !ord) return false;
  const shopName = storeSettings.shop_name || storeSettings.shopName || 'INDIAN BAKERY';
  const fssai = storeSettings.fssai_number || storeSettings.fssaiNumber || '';
  const phone = storeSettings.phone_display || storeSettings.phoneDisplay || '096666 69169';
  const timeStr = new Date(ord.created_at || Date.now()).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'short',
    timeStyle: 'short',
  });

  const itemRows = (ord.items || [])
    .map(
      (it) => `
      <tr>
        <td style="padding:2px 0;vertical-align:top;">
          <strong>${Number(it.qty || 1)}x</strong> ${esc(it.name)}
          ${it.selectedSize ? `<div style="font-size:10px;">${esc(it.selectedSize)}${it.selectedVariant ? ` · ${esc(it.selectedVariant)}` : ''}</div>` : ''}
        </td>
        <td style="padding:2px 0;text-align:right;vertical-align:top;white-space:nowrap;">
          ₹${Number(it.lineTotal ?? Number(it.unitPrice || 0) * Number(it.qty || 1))}
        </td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Slip ${esc(ord.id)}</title>
  <style>
    @page { size: 58mm auto; margin: 2mm; }
    body {
      font-family: monospace;
      width: 54mm;
      margin: 0 auto;
      padding: 4px;
      color: #000;
      font-size: 11px;
      line-height: 1.3;
    }
    .center { text-align: center; }
    .line { border-top: 1px dashed #000; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; }
  </style>
</head>
<body>
  <div class="center">
    <strong style="font-size:14px;">${esc(shopName)}</strong><br/>
    Padmavathi Colony · Mahbubnagar<br/>
    Ph: ${esc(phone)}
    ${fssai ? `<br/>FSSAI: ${esc(fssai)}` : ''}
  </div>
  <div class="line"></div>
  <div>
    <strong>ORDER:</strong> ${esc(ord.id)}<br/>
    <strong>TIME:</strong> ${esc(timeStr)}<br/>
    <strong>MODE:</strong> ${esc(ord.order_mode)}${ord.table_number ? ` · ${esc(ord.table_number)}` : ''}<br/>
    <strong>SERVICE:</strong> ${esc(ord.dining_preference || 'Eat at Table')} (${Number(ord.guest_count || 1)} People)<br/>
    <strong>GUEST:</strong> ${esc(ord.customer_name)} (${esc(ord.customer_phone)})
    ${ord.notes ? `<br/><strong>NOTE:</strong> ${esc(ord.notes)}` : ''}
  </div>
  <div class="line"></div>
  <table>${itemRows}</table>
  <div class="line"></div>
  <table>
    <tr>
      <td><strong>TOTAL</strong></td>
      <td style="text-align:right;"><strong style="font-size:14px;">₹${Number(ord.subtotal || 0)}</strong></td>
    </tr>
    <tr>
      <td>PAY STATUS</td>
      <td style="text-align:right;">${esc(String(ord.payment_status || '').toUpperCase())}</td>
    </tr>
  </table>
  <div class="line"></div>
  <div class="center" style="font-size:10px;">Thank you! Visit Again</div>
</body>
</html>`;

  const w = window.open('', '_blank', 'width=320,height=600');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  w.print();
  return true;
}
