// Where the app lives and which sites may open inside it. Everything else opens in the user's browser.
const BASE = process.env.INVESTAX_URL || 'https://accounts.investaxindia.com';
const HOME = BASE + '/dashboard?source=desktop';

// Our own sites, and the payment / sign-in pages our checkout and OTP use.
const INSIDE = [
  'accounts.investaxindia.com',
  'firm.investaxindia.com',
  'checkout.razorpay.com', 'api.razorpay.com', 'razorpay.com',
  'verify.msg91.com', 'control.msg91.com',
];

function isInside(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'about:' || u.protocol === 'data:' || u.protocol === 'blob:') return true;
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(127\.0\.0\.1|localhost)$/.test(u.hostname))) return false;
    if (u.origin === new URL(BASE).origin) return true;
    return INSIDE.some((h) => u.hostname === h || u.hostname.endsWith('.' + h));
  } catch {
    return false;
  }
}

module.exports = { BASE, HOME, isInside };
