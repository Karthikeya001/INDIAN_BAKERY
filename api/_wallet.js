import crypto from 'node:crypto';

function getWalletConfig() {
  const issuerId = (process.env.GOOGLE_WALLET_ISSUER_ID || '').trim();
  const saEmail = (process.env.GOOGLE_WALLET_SA_EMAIL || '').trim();
  const rawKey = (process.env.GOOGLE_WALLET_SA_PRIVATE_KEY || '').trim();
  const privateKey = rawKey.includes('\\n') ? rawKey.replace(/\\n/g, '\n') : rawKey;
  return { issuerId, saEmail, privateKey };
}

export function isGoogleWalletConfigured() {
  const { issuerId, saEmail, privateKey } = getWalletConfig();
  return Boolean(
    issuerId &&
      saEmail &&
      privateKey &&
      privateKey.includes('BEGIN') &&
      privateKey.includes('PRIVATE KEY')
  );
}

/**
 * Generates an official signed Google Wallet Save-to-Google-Wallet URL
 * embedding both the Indian Bakery LoyaltyClass (with shop GPS location for nearby prompts)
 * and the customer's LoyaltyObject (live verified visits count).
 */
export function buildGoogleWalletSaveUrl({
  customerSub,
  customerName = 'Valued Guest',
  completedVisits = 0,
  targetVisits = 5,
  rewardText = 'Free Pastry of your choice at the Counter',
  shopName = 'INDIAN BAKERY',
  shopLat = 16.753488,
  shopLng = 78.022172,
  origin = 'https://indianbakery-eta.vercel.app',
} = {}) {
  if (!isGoogleWalletConfigured() || !customerSub) return '';
  const { issuerId, saEmail, privateKey } = getWalletConfig();

  const cleanSub = String(customerSub).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 48);
  const classId = `${issuerId}.indian_bakery_loyalty_v1`;
  const objectId = `${issuerId}.ib_cust_${cleanSub}`;
  const cleanOrigin = /^https?:\/\//i.test(origin) ? origin.replace(/\/+$/, '') : 'https://indianbakery-eta.vercel.app';

  const progress =
    completedVisits === 0 ? 0 : completedVisits % targetVisits || targetVisits;

  const claims = {
    iss: saEmail,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    origins: [cleanOrigin],
    payload: {
      loyaltyClasses: [
        {
          id: classId,
          issuerName: shopName,
          programName: `${shopName} Rewards`,
          programLogo: {
            sourceUri: { uri: `${cleanOrigin}/icons/counter-512.png` },
            contentDescription: {
              defaultValue: { language: 'en-US', value: `${shopName} Logo` },
            },
          },
          hexBackgroundColor: '#17120F',
          reviewStatus: 'UNDER_REVIEW',
          locations: [
            {
              latitude: Number(shopLat) || 16.753488,
              longitude: Number(shopLng) || 78.022172,
            },
          ],
        },
      ],
      loyaltyObjects: [
        {
          id: objectId,
          classId,
          state: 'ACTIVE',
          accountId: cleanSub,
          accountName: String(customerName || 'Guest').slice(0, 40),
          loyaltyPoints: {
            label: 'Counter Stamps',
            balance: { string: `${progress} / ${targetVisits}` },
          },
          textModulesData: [
            {
              header: 'COUNTER REWARD',
              body: String(rewardText || 'Free Pastry at the Counter').slice(0, 120),
              id: 'reward_info',
            },
            {
              header: 'TOTAL VERIFIED VISITS',
              body: `${completedVisits} paid counter visit(s)`,
              id: 'total_visits',
            },
          ],
          barcode: {
            type: 'QR_CODE',
            value: `IB-MEMBER:${cleanSub}`,
            alternateText: cleanSub.slice(0, 14),
          },
          locations: [
            {
              latitude: Number(shopLat) || 16.753488,
              longitude: Number(shopLng) || 78.022172,
            },
          ],
        },
      ],
    },
  };

  try {
    const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const payloadB64 = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const unsigned = `${headerB64}.${payloadB64}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const sigB64 = signer.sign(privateKey).toString('base64url');
    return `https://pay.google.com/gp/v/save/${unsigned}.${sigB64}`;
  } catch {
    return '';
  }
}
