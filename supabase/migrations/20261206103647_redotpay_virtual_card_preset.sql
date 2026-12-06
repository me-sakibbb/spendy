-- Seed RedotPay under virtual_card in asset_templates and its USD fee presets (F4, F7, F16).
-- Follows docs/system-design.md sections 4.2, 4.4 and 11.

insert into public.asset_templates (name, type, icon, color, default_asset, sort_order)
select 'RedotPay', 'virtual_card', 'credit-card', '#EF4444', 'USD', 82
where not exists (
  select 1 from public.asset_templates where lower(name) = 'redotpay'
);

insert into public.fee_presets (template_id, name, kind, params, asset, sort_order)
select t.id, p.name, 'percent', jsonb_build_object('percent', p.percent), 'USD', p.sort_order
from (values
  ('Non-USD spend (FX + conversion)', '2.2', 10),
  ('FX fee (non-USD)', '1.2', 20),
  ('Crypto conversion', '1', 30)
) as p (name, percent, sort_order)
cross join public.asset_templates t
where lower(t.name) = 'redotpay'
  and not exists (
    select 1 from public.fee_presets fp
    where fp.template_id = t.id and fp.name = p.name
  );
