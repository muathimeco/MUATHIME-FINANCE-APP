-- Trigger-only validation functions must not be callable through the public PostgREST RPC surface.
revoke all on function public.mf_validate_accounting_cash_account() from public, anon, authenticated;
revoke all on function public.mf_validate_accounting_event_template() from public, anon, authenticated;
revoke all on function public.mf_validate_accounting_statement_line() from public, anon, authenticated;
grant execute on function public.mf_validate_accounting_cash_account() to service_role;
grant execute on function public.mf_validate_accounting_event_template() to service_role;
grant execute on function public.mf_validate_accounting_statement_line() to service_role;