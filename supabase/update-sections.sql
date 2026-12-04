-- Lala Boutique: switch to the shop's six sections
--   Crop Tops, Anarkali Suits, Sarees, Short Kurtis, Kurti Sets, Pants
-- Run once in Supabase → SQL Editor → New query → paste → Run. Safe to run again.

-- 1. drop the old list of allowed sections (whatever its name)
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.products'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) ilike '%category%'
  loop
    execute format('alter table public.products drop constraint %I', c.conname);
  end loop;
end $$;

-- 2. move products from the old sections to the new ones
update public.products set category = 'anarkali'    where category = 'lehengas';
update public.products set category = 'croptops'    where category = 'halfsarees';
update public.products set category = 'shortkurtis' where category = 'kurtis';
update public.products set category = 'anarkali'    where category = 'sarees' and name ilike '%anarkali%';
update public.products set category = 'croptops'    where category = 'sarees' and name ilike '%crop%';

-- 3. allow only the new sections from now on
alter table public.products add constraint products_category_check
  check (category in ('croptops', 'anarkali', 'sarees', 'shortkurtis', 'kurtisets', 'pants'));

-- 4. check: every product and its section
select name, category from public.products order by category, name;
