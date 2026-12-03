-- Ensure PostgREST refreshes the RPC catalog after the private CPU-session
-- functions have been created or replaced.
notify pgrst, 'reload schema';
