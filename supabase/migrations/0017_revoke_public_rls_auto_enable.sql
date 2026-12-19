-- 0017_revoke_public_rls_auto_enable.sql
-- Advisor hardening: this SECURITY DEFINER helper must not be callable via the public API.
-- Guarded because local/CI databases do not include the hosted-only helper.

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public;
    revoke execute on function public.rls_auto_enable() from anon;
    revoke execute on function public.rls_auto_enable() from authenticated;
  end if;
end $$;
