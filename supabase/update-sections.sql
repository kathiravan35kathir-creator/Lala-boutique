-- Lala Boutique: switch to the shop's six sections
--   Crop Tops, Anarkali Suits, Sarees, Short Kurtis, Kurti Sets, Pants
-- Run once in Supabase → SQL Editor → New query → paste → Run. Safe to run again.

-- 1. drop the old list of allowed sections
alter table products drop constraint if exists products_category_check;

-- 2. move products from the old sections to the new ones
update products set category = 'anarkali'    where category = 'lehengas';
update products set category = 'croptops'    where category = 'halfsarees';
update products set category = 'shortkurtis' where category = 'kurtis';
update products set category = 'anarkali'    where category = 'sarees' and name ilike '%anarkali%';
update products set category = 'croptops'    where category = 'sarees' and name ilike '%crop%';

-- 3. allow only the new sections from now on
alter table products add constraint products_category_check
  check (category in ('croptops', 'anarkali', 'sarees', 'shortkurtis', 'kurtisets', 'pants'));

-- 4. check: every product and its section
select name, category from products order by category, name;
