// Site settings. Fill in the two Supabase values from
// Supabase > Project Settings > API ("Project URL" and the "anon public" key).
// The anon key is designed to be public: the database rules in
// supabase/schema.sql only let guests ADD a reply, never read one.
window.WEDDING_CONFIG = {
  supabaseUrl: "",       // e.g. "https://abcdefghijkl.supabase.co"
  supabaseAnonKey: "",   // the long "anon public" key
  table: "rsvps",
  maxGuests: 6           // largest party size a guest can choose
};
