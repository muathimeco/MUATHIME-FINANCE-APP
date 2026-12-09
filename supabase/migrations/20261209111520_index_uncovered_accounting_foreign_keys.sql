-- Cover the remaining foreign keys reported by the Supabase performance linter.
CREATE INDEX IF NOT EXISTS accounting_accounts_parent_id_idx ON public.accounting_accounts(parent_id);
CREATE INDEX IF NOT EXISTS accounting_cash_accounts_account_id_idx ON public.accounting_cash_accounts(account_id);
CREATE INDEX IF NOT EXISTS accounting_periods_closed_by_idx ON public.accounting_periods(closed_by);
CREATE INDEX IF NOT EXISTS accounting_source_mappings_credit_account_org_idx ON public.accounting_source_mappings(credit_account_id,organisation_id);
CREATE INDEX IF NOT EXISTS accounting_source_mappings_debit_account_org_idx ON public.accounting_source_mappings(debit_account_id,organisation_id);
CREATE INDEX IF NOT EXISTS accounting_statement_imports_org_cash_account_idx ON public.accounting_statement_imports(organisation_id,cash_account_id);
CREATE INDEX IF NOT EXISTS accounting_statement_lines_import_id_idx ON public.accounting_statement_lines(import_id);
CREATE INDEX IF NOT EXISTS accounting_statement_lines_matched_journal_entry_id_idx ON public.accounting_statement_lines(matched_journal_entry_id);
CREATE INDEX IF NOT EXISTS journal_entries_created_by_idx ON public.journal_entries(created_by);
CREATE INDEX IF NOT EXISTS journal_entries_reversal_of_idx ON public.journal_entries(reversal_of);
CREATE INDEX IF NOT EXISTS journal_lines_account_org_idx ON public.journal_lines(account_id,organisation_id);
CREATE INDEX IF NOT EXISTS journal_lines_journal_entry_org_idx ON public.journal_lines(journal_entry_id,organisation_id);
