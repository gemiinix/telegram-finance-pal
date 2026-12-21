DROP TRIGGER IF EXISTS invoice_payment_transfer_requires_ledger_record ON public.transactions;
CREATE CONSTRAINT TRIGGER invoice_payment_transfer_requires_ledger_record
AFTER INSERT OR UPDATE ON public.transactions
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.assert_invoice_payment_transfer_has_record();
