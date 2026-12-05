-- Receipt verification codes must be globally unique because the public checker resolves a code without a login.
-- Existing codes were checked for duplicates before this index was added.
CREATE UNIQUE INDEX IF NOT EXISTS sales_receipt_verification_code_global_uq
ON public.sales(receipt_verification_code)
WHERE receipt_verification_code IS NOT NULL;
