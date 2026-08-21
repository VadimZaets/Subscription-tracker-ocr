const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// service_role обходить RLS — це єдине місце в системі, яке пише в таблицю
// merchants (апка читає той самий стіл лише anon-ключем, тільки select).
const supabase =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
    : null;

const normalizeMerchantName = (name) => name.trim().toLowerCase();

module.exports = { supabase, normalizeMerchantName };
