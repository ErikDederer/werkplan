-- Cancelled appointments must stop blocking mechanics and bays. Added in
-- its own migration because a new enum value can't be referenced (e.g.
-- in the exclusion constraints' WHERE clause) in the transaction that
-- creates it.
alter type public.job_status add value if not exists 'storniert';
