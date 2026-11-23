create type public.app_role as enum ('admin', 'user');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  created_at timestamptz not null default now()
);
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;

create policy "read own or admin reads all profiles" on public.profiles for select to authenticated
  using (id = auth.uid() or public.has_role(auth.uid(), 'admin'));
create policy "update own profile" on public.profiles for update to authenticated using (id = auth.uid());
create policy "read own roles or admin" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''));
  insert into public.user_roles (user_id, role) values (new.id, 'user');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  owner text not null default '',
  supplier text not null,
  supplier_ref text not null default '',
  description text not null default '',
  invoice_date date not null default current_date,
  amount numeric(12,2) not null default 0,
  gst numeric(12,2) not null default 0,
  approval text not null default 'Pending' check (approval in ('Pending','Approved','Rejected')),
  payment text not null default 'Scheduled' check (payment in ('Scheduled','Processing','Paid','On hold')),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.invoices to authenticated;
grant all on public.invoices to service_role;
alter table public.invoices enable row level security;

create policy "signed-in read invoices" on public.invoices for select to authenticated using (true);
create policy "signed-in add invoices" on public.invoices for insert to authenticated with check (created_by = auth.uid());
create policy "owner edits pending or admin edits" on public.invoices for update to authenticated
  using (public.has_role(auth.uid(), 'admin') or (created_by = auth.uid() and approval = 'Pending'));
create policy "owner deletes pending or admin deletes" on public.invoices for delete to authenticated
  using (public.has_role(auth.uid(), 'admin') or (created_by = auth.uid() and approval = 'Pending'));

create or replace function public.guard_invoice_status()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if public.has_role(auth.uid(), 'admin') then return new; end if;
  if tg_op = 'INSERT' then
    new.approval := 'Pending'; new.payment := 'Scheduled';
  elsif new.approval is distinct from old.approval or new.payment is distinct from old.payment then
    raise exception 'Only admins can change approval or payment status';
  end if;
  return new;
end $$;
create trigger invoices_guard before insert or update on public.invoices
  for each row execute function public.guard_invoice_status();