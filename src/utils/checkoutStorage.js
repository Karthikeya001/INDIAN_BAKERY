const DRAFT_PREFIX = 'indian-bakery-checkout-draft-v1:';
const PENDING_PREFIX = 'indian-bakery-pending-order-v1:';
const MAX_PENDING_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours

export function saveCheckoutDraft(scope, draft) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      `${DRAFT_PREFIX}${scope}`,
      JSON.stringify({ ...(draft || {}), savedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota / private mode issues
  }
}

export function loadCheckoutDraft(scope) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${DRAFT_PREFIX}${scope}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.savedAt && Date.now() - parsed.savedAt > MAX_PENDING_AGE_MS) {
      localStorage.removeItem(`${DRAFT_PREFIX}${scope}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearCheckoutDraft(scope) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(`${DRAFT_PREFIX}${scope}`);
  } catch {
    // Ignore storage errors
  }
}

export function savePendingOrderAttempt(scope, pendingPayload) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!pendingPayload?.order?.id) return;
    localStorage.setItem(
      `${PENDING_PREFIX}${scope}`,
      JSON.stringify({ ...pendingPayload, savedAt: Date.now() })
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadPendingOrderAttempt(scope) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${PENDING_PREFIX}${scope}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.order?.id) return null;
    if (parsed.savedAt && Date.now() - parsed.savedAt > MAX_PENDING_AGE_MS) {
      localStorage.removeItem(`${PENDING_PREFIX}${scope}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingOrderAttempt(scope) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(`${PENDING_PREFIX}${scope}`);
  } catch {
    // Ignore storage errors
  }
}
