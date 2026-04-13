import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://feidfiaszoingytrjkbz.supabase.co';
const SUPABASE_KEY = 'sb_publishable_919dTgBZaRZ6SZcqNvoF4g_LRqiSET_';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);