-- =====================================================================
-- GST connector — persist the taxpayer's auth-time IP.
--
-- GSTN/WhiteBooks require a non-empty `ip_address` header on every authenticated
-- call, declaring the END USER's (taxpayer's) source IP. Interactive auth calls
-- (otprequest/authtoken) capture it from the inbound request, but BACKGROUND calls
-- (the 6h refresh sweep, 2B fetch) have no request to read it from. So we store the
-- IP the taxpayer authorised with and re-declare it on those background calls — the
-- audit-truest value (it's the taxpayer's own IP, consistent across the session).
--
-- Low-sensitivity audit field; kept plaintext (used directly as a header, like
-- gstin/state_cd). Falls back to the resolved static/dyno egress IP when null.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

alter table public.gst_credentials
  add column if not exists auth_ip text;

comment on column public.gst_credentials.auth_ip is
  'Taxpayer''s public IP captured at OTP auth time, re-declared as the ip_address header on background refresh/2B calls (GSTN audit field). Falls back to resolved egress IP when null.';
