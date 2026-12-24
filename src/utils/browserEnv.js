export function detectInAppBrowserName(userAgent = '') {
  const ua = String(
    userAgent || (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  );
  if (!ua) return '';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/WhatsApp/i.test(ua)) return 'WhatsApp';
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'Facebook';
  if (/BytedanceWebview|TikTok|Line\//i.test(ua)) return 'In-App Browser';
  if (/;\s*wv\)/i.test(ua)) return 'In-App Browser';
  return '';
}

export function isInAppBrowser(userAgent = '') {
  return Boolean(detectInAppBrowserName(userAgent));
}
