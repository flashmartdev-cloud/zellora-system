-- Zellora System - Supabase database setup
-- Run this complete file in Supabase Dashboard -> SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.designs (
    id uuid primary key default gen_random_uuid(),
    name text not null check (length(trim(name)) > 0),
    front_print text not null default '',
    back_print text not null default '',
    unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0),
    packaging_cost numeric(12,2) not null default 0 check (packaging_cost >= 0),
    retail_price numeric(12,2) not null default 0 check (retail_price >= 0),
    sizes jsonb not null default '{"S":0,"M":0,"L":0,"XL":0,"XXL":0}'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint designs_sizes_object check (jsonb_typeof(sizes) = 'object'),
    constraint designs_sizes_nonnegative check (
        coalesce((sizes->>'S')::integer, 0) >= 0 and
        coalesce((sizes->>'M')::integer, 0) >= 0 and
        coalesce((sizes->>'L')::integer, 0) >= 0 and
        coalesce((sizes->>'XL')::integer, 0) >= 0 and
        coalesce((sizes->>'XXL')::integer, 0) >= 0
    )
);

create table if not exists public.sales (
    id uuid primary key default gen_random_uuid(),
    design_id uuid not null references public.designs(id) on delete restrict,
    design_name text not null,
    back_print text not null default '',
    size text not null check (size in ('S','M','L','XL','XXL')),
    qty integer not null check (qty > 0),
    unit_price numeric(12,2) not null check (unit_price >= 0),
    discount numeric(12,2) not null default 0 check (discount >= 0),
    total numeric(12,2) not null check (total >= 0),
    unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0),
    packaging_cost numeric(12,2) not null default 0 check (packaging_cost >= 0),
    sale_date date not null default current_date,
    created_at timestamptz not null default now()
);

create table if not exists public.transactions (
    id uuid primary key default gen_random_uuid(),
    type text not null check (type in ('expense','fund')),
    description text not null check (length(trim(description)) > 0),
    category text not null check (length(trim(category)) > 0),
    transaction_date date not null default current_date,
    amount numeric(12,2) not null check (amount > 0),
    created_at timestamptz not null default now()
);

create index if not exists sales_sale_date_idx on public.sales (sale_date desc);
create index if not exists sales_created_at_idx on public.sales (created_at desc);
create index if not exists transactions_date_idx on public.transactions (transaction_date desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

drop trigger if exists designs_set_updated_at on public.designs;
create trigger designs_set_updated_at
before update on public.designs
for each row execute function public.set_updated_at();

-- Atomically reduce stock and create the sale so two users cannot oversell the same size.
create or replace function public.record_sale(
    p_design_id uuid,
    p_size text,
    p_qty integer,
    p_unit_price numeric,
    p_discount numeric default 0,
    p_sale_date date default current_date
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_design public.designs%rowtype;
    v_size text := upper(trim(p_size));
    v_available integer;
    v_total numeric(12,2);
    v_sale_id uuid;
begin
    if auth.uid() is null then
        raise exception 'Authentication required';
    end if;

    if v_size not in ('S','M','L','XL','XXL') then
        raise exception 'Invalid size';
    end if;

    if p_qty is null or p_qty <= 0 then
        raise exception 'Quantity must be greater than zero';
    end if;

    if p_unit_price is null or p_unit_price < 0 then
        raise exception 'Unit price cannot be negative';
    end if;

    if coalesce(p_discount, 0) < 0 then
        raise exception 'Discount cannot be negative';
    end if;

    select * into v_design
    from public.designs
    where id = p_design_id
    for update;

    if not found then
        raise exception 'Design not found';
    end if;

    v_available := coalesce((v_design.sizes ->> v_size)::integer, 0);
    if v_available < p_qty then
        raise exception 'Insufficient stock. Only % item(s) available for size %', v_available, v_size;
    end if;

    v_total := (p_qty * p_unit_price) - coalesce(p_discount, 0);
    if v_total < 0 then
        raise exception 'Discount cannot exceed the gross sale value';
    end if;

    update public.designs
    set sizes = jsonb_set(
        sizes,
        array[v_size],
        to_jsonb(v_available - p_qty),
        false
    )
    where id = p_design_id;

    insert into public.sales (
        design_id,
        design_name,
        back_print,
        size,
        qty,
        unit_price,
        discount,
        total,
        unit_cost,
        packaging_cost,
        sale_date
    ) values (
        v_design.id,
        v_design.name,
        v_design.back_print,
        v_size,
        p_qty,
        p_unit_price,
        coalesce(p_discount, 0),
        v_total,
        v_design.unit_cost,
        v_design.packaging_cost,
        coalesce(p_sale_date, current_date)
    )
    returning id into v_sale_id;

    return v_sale_id;
end;
$$;

-- Atomically restore stock and remove a sale record.
create or replace function public.refund_sale(p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_sale public.sales%rowtype;
    v_design public.designs%rowtype;
    v_available integer;
begin
    if auth.uid() is null then
        raise exception 'Authentication required';
    end if;

    select * into v_sale
    from public.sales
    where id = p_sale_id
    for update;

    if not found then
        raise exception 'Sale not found';
    end if;

    select * into v_design
    from public.designs
    where id = v_sale.design_id
    for update;

    if not found then
        raise exception 'Original design no longer exists';
    end if;

    v_available := coalesce((v_design.sizes ->> v_sale.size)::integer, 0);

    update public.designs
    set sizes = jsonb_set(
        sizes,
        array[v_sale.size],
        to_jsonb(v_available + v_sale.qty),
        false
    )
    where id = v_sale.design_id;

    delete from public.sales where id = p_sale_id;
end;
$$;

alter table public.designs enable row level security;
alter table public.sales enable row level security;
alter table public.transactions enable row level security;

drop policy if exists "Authenticated users manage designs" on public.designs;
create policy "Authenticated users manage designs"
on public.designs for all
to authenticated
using (true)
with check (true);

drop policy if exists "Authenticated users read sales" on public.sales;
create policy "Authenticated users read sales"
on public.sales for select
to authenticated
using (true);

drop policy if exists "Authenticated users manage transactions" on public.transactions;
create policy "Authenticated users manage transactions"
on public.transactions for all
to authenticated
using (true)
with check (true);

-- Direct sales writes are blocked; use record_sale() and refund_sale().
revoke insert, update, delete on public.sales from anon, authenticated;
grant select on public.designs, public.sales, public.transactions to authenticated;
grant insert, update, delete on public.designs, public.transactions to authenticated;
revoke all on function public.record_sale(uuid, text, integer, numeric, numeric, date) from public, anon;
revoke all on function public.refund_sale(uuid) from public, anon;
grant execute on function public.record_sale(uuid, text, integer, numeric, numeric, date) to authenticated;
grant execute on function public.refund_sale(uuid) to authenticated;

-- Enable Postgres Changes for real-time browser updates. This block is safe to rerun.
do $$
declare
    table_name text;
begin
    foreach table_name in array array['designs', 'sales', 'transactions']
    loop
        if not exists (
            select 1
            from pg_publication_tables
            where pubname = 'supabase_realtime'
              and schemaname = 'public'
              and tablename = table_name
        ) then
            execute format('alter publication supabase_realtime add table public.%I', table_name);
        end if;
    end loop;
end $$;

-- Optional starter data. Remove the comment markers and run once if required.
/*
insert into public.designs (name, front_print, back_print, unit_cost, packaging_cost, retail_price, sizes)
values
('Ronin Cyberpunk Tee', 'Mini Kanji Chest Logo', 'Cyber Samurai Hologram Art', 1100, 150, 2500, '{"S":15,"M":25,"L":18,"XL":10,"XXL":5}'),
('Infinite Pastel Wave Series', 'Embossed Wave Design', 'Blank Premium Finish', 900, 100, 1850, '{"S":8,"M":20,"L":12,"XL":5,"XXL":0}');
*/
