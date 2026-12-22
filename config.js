// Site settings. Fill in the two Supabase values from Supabase > Project Settings:
// the Project URL, and the "publishable" key (sb_publishable_...) or the legacy "anon" key.
// The anon key is designed to be public: the database rules in
// supabase/schema.sql only let guests ADD a reply, never read one.
window.WEDDING_CONFIG = {
  supabaseUrl: "https://libyuulvtkcduydcyxnp.supabase.co",
  supabaseAnonKey: "sb_publishable_op3VmzBWI73LZcAYBnvV0Q__8km4Xbx",   // publishable key (safe to be public)
  table: "rsvps",
  maxGuests: 6           // largest party size a guest can choose
};
