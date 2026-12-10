// Seed's Supabase project. The anon key is public by design; the database
// rules in supabase/migrations decide what it can reach.
//
// map is the fridge map's public read key, the same one its own page ships.
// Seed reads the fridge list with it and never writes.

window.SEED_CONFIG = {
  url: "",
  anonKey: "",
  map: {
    url: "https://lexipigqogcakazyrahy.supabase.co",
    anonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxleGlwaWdxb2djYWthenlyYWh5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE0MTM2MDAsImV4cCI6MjA5Njk4OTYwMH0.FzTU9CY2czClakjZ68lwz6Ybv9qMuYdxFiwl0ACHx_Q",
  },
};
