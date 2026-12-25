// The Supabase project the game talks to. Both values are public by design.
// The game uses Realtime channels, plus three database functions for anonymous statistics
// (supabase/analytics.sql). Every table has Row Level Security on with no policies, so this
// key cannot read or write a table directly. Keep it that way for any table you add.
export const backend = {
  url: 'https://btmvrfyxfvwbbklakhbw.supabase.co',
  key: 'sb_publishable_u2_Wtz0F8K17TCAR5jGl6A_03OaZse4',
};
