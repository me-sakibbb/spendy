-- Seed popular Bangladesh bank presets under bank in asset_templates (F4, F7).
-- Additive and idempotent: existing user accounts and templates are untouched.

insert into public.asset_templates (name, type, icon, color, default_asset, sort_order)
select v.name, 'bank', 'landmark', v.color, 'BDT', v.sort_order
from (values
  ('City Bank', '#EF4444', 51),
  ('BRAC Bank', '#3B82F6', 52),
  ('Eastern Bank (EBL)', '#0EA5E9', 53),
  ('Dutch-Bangla Bank', '#14B8A6', 54),
  ('Islami Bank', '#3DDC97', 55),
  ('Mutual Trust Bank', '#8C3494', 56),
  ('UCB', '#F6921E', 57),
  ('Prime Bank', '#A855F7', 58),
  ('Standard Chartered', '#0EA5E9', 59)
) as v(name, color, sort_order)
where not exists (
  select 1 from public.asset_templates t where lower(t.name) = lower(v.name)
);
