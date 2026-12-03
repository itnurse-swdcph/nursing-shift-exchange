import { createClient } from '@supabase/supabase-js'

// Publishable key is designed for browser use; database access remains protected by RLS and RPC checks.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://bzxshjpxjbliliipvctm.supabase.co'
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ScNZK_ULrkvWaFnVsp5T1g_ObHNQTJ5'

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null
