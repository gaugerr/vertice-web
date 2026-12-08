-- Exclusão de uma competência de conta fixa (sem apagar a conta nem os outros meses).
-- Coluna simples em finance_entries; o cliente grava e lê este campo pelo mapeamento de workspace.
alter table public.finance_entries add column if not exists fixed_skipped boolean not null default false;
