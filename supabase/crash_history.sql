-- Keeps the model-crash history complete.
--
-- 1. Deleting a garment no longer deletes its predictions (and with them its
--    crash records): the prediction stays, only its link to the garment is
--    cleared.
-- 2. A prediction may exist without a garment, so the website can record a
--    crash the moment it happens, even if the garment is never saved
--    (see logCrashNow in web/app.js).
--
-- Run once in the Supabase SQL Editor. Safe to run again. Changes no rows.

alter table public.prediction alter column clothing_id drop not null;

alter table public.prediction drop constraint if exists prediction_clothing_id_fkey;
alter table public.prediction
  add constraint prediction_clothing_id_fkey
  foreign key (clothing_id) references public.clothing (clothing_id) on delete set null;
