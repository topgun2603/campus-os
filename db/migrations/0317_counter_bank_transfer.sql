-- A bank transfer recorded at the counter needs no aggregator (S3-API-60).
--
-- payment_gateway_names_provider let cash and cheque stand without a provider
-- and required one for everything else. A family that sends NEFT or IMPS
-- straight to the school's own account, and brings the UTR to the office,
-- paid by bank transfer with no aggregator in between: the office records it
-- with the UTR as its reference, exactly as it records a cheque.
--
-- An online payment through the aggregator is still never 'bank_transfer'
-- without a provider: those are opened by the payments service, which always
-- names one.

ALTER TABLE payment DROP CONSTRAINT payment_gateway_names_provider;
ALTER TABLE payment ADD CONSTRAINT payment_gateway_names_provider
  CHECK (method IN ('cash', 'cheque', 'bank_transfer') OR provider IS NOT NULL);
