// Public client configuration. The publishable key is safe to ship: every table is
// locked and every API function checks the caller's role on the server.
export const SUPABASE_URL = 'https://kyomldtpnvzphmhmuqeo.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_t37BhBNAVZal5xulJ_BRSg_VSJpRXXG';

// Pinned third-party modules (loaded from jsDelivr; allowed by the CSP in netlify.toml)
export const LIB = {
  supabase: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm',
  qrcode: 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm',
  xlsx: 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm',
};

export const TIMEZONE = 'Europe/Istanbul';
