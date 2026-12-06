-- Numbers for the website's stats page (web/stats.html).
--
-- The prediction table is insert-only for the website, on purpose: it holds
-- label text, photo embeddings and phone details. This function hands out
-- only TOTALS (counts per model version, per garment type, per fibre...),
-- never a single row, so the public stats page can show them without being
-- able to read the data itself.
--
-- Run it once in the Supabase SQL Editor. Running it again is safe: it
-- replaces the function. It changes no data.

-- The project used to be called Smart Tag; remove the old function's name.
drop function if exists public.smarttag_stats();

create or replace function public.looplabel_stats()
returns jsonb
language sql
stable
security definer           -- reads the tables as their owner, returns only totals
set search_path = public
as $$
with p as (
  select model, model_version, predicted, final, correct, created_at,
         coalesce(details ? 'restored', false) as details_restored,
         case when details ? 'error' then 'crashed'
              when correct then 'correct'
              else 'wrong' end as outcome,
         details -> 'error' as err,
         -- Before the fix of 5 Dec 2026 (commit 75159f9) the label reader's
         -- library hid its own errors and returned no text, so a crash looked
         -- like an empty label. Such rows are listed as probable crashes; the
         -- accuracy numbers still count them as wrong.
         (model = 'fibres' and not coalesce(details ? 'error', false)
          and coalesce(details ->> 'ocr_text', '') = ''
          and created_at < '2026-12-05 23:05+00') as probable_crash
  from prediction
)
select jsonb_build_object(
  'generated_at', now(),

  'garments', (
    select jsonb_build_object(
      'total',   count(*),
      'written', count(*) filter (where tag_status = 'written'),
      'pending', count(*) filter (where tag_status = 'pending'),
      'fibres_unknown', count(*) filter (where fibre_unknown))
    from clothing),

  -- correct / wrong / crashed for every version of every model
  'versions', coalesce((
    select jsonb_agg(v order by v.model, v.first_seen)
    from (
      select model, model_version,
             count(*) filter (where outcome = 'correct') as correct,
             count(*) filter (where outcome = 'wrong')   as wrong,
             count(*) filter (where outcome = 'crashed') as crashed,
             count(*)                                    as total,
             min(created_at) as first_seen,
             max(created_at) as last_seen
      from p group by model, model_version) v), '[]'),

  -- garment type: what the model guessed vs what it really was
  'confusion', coalesce((
    select jsonb_agg(c)
    from (
      select model_version, predicted, final, count(*) as n
      from p
      where model = 'garment_type' and outcome <> 'crashed'
      group by model_version, predicted, final) c), '[]'),

  -- colour: what was detected vs what was saved
  'colour_confusion', coalesce((
    select jsonb_agg(c)
    from (
      select model_version, predicted, final, count(*) as n
      from p
      where model = 'colour' and outcome <> 'crashed'
      group by model_version, predicted, final) c), '[]'),

  -- why models crashed: a short cause, never the raw error or phone details.
  -- "probable": no error was recorded, but the label reader returned no text.
  'crashes', coalesce((
    select jsonb_agg(c order by c.probable, c.n desc)
    from (
      select model, model_version,
             case when probable_crash then 'Returned no text'
                  when err ->> 'message' ilike '%out of memory%' then 'Ran out of memory'
                  when err ->> 'stage' is not null then 'Failed while ' || (err ->> 'stage')
                  else 'Other error' end as cause,
             probable_crash as probable,
             count(*) as n,
             min(created_at) as first_seen
      from p where outcome = 'crashed' or probable_crash
      group by 1, 2, 3, 4) c), '[]'),

  -- crash records put back from exports after their garments were deleted
  'crashes_restored', (select count(*) from p where outcome = 'crashed' and details_restored),

  -- per day, for a trend once there are a few days of data
  'daily', coalesce((
    select jsonb_agg(d order by d.day, d.model)
    from (
      select (created_at at time zone 'utc')::date as day, model,
             count(*) as total,
             count(*) filter (where outcome = 'correct') as correct
      from p group by 1, 2) d), '[]'),

  -- what has been tagged
  'categories', coalesce((
    select jsonb_agg(c order by c.n desc)
    from (
      select gc.name, count(*) as n
      from clothing cl join garment_category gc using (category_id)
      group by gc.name) c), '[]'),

  -- fibre totals: "garments" = how many contain it; "share" = garment
  -- equivalents (a 60/40 cotton-polyester shirt adds 0.6 and 0.4)
  'fibres', coalesce((
    select jsonb_agg(f order by f.share desc)
    from (
      select fi.code, fi.name,
             count(distinct gf.clothing_id) as garments,
             round(sum(gf.percentage) / 100.0, 2) as share
      from garment_fibre gf join fibre fi using (fibre_id)
      group by fi.code, fi.name) f), '[]')
);
$$;

-- Only this function is opened up, not the tables behind it.
revoke all on function public.looplabel_stats() from public;
grant execute on function public.looplabel_stats() to anon, authenticated;
