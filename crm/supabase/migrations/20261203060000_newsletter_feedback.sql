-- Avaliação de 1 clique das edições da newsletter ("Esta edição foi útil?").
create table if not exists public.newsletter_feedback (
  id uuid primary key default gen_random_uuid(),
  edition_date date not null,
  formato text not null check (formato in ('7h','decide')),
  voto smallint not null check (voto between 1 and 3),
  lead_id uuid references public.leads(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists newsletter_feedback_lead_edicao
  on public.newsletter_feedback (edition_date, lead_id);
create index if not exists newsletter_feedback_data on public.newsletter_feedback (edition_date);
alter table public.newsletter_feedback enable row level security;
-- Sem políticas: só o servidor (service role) grava e lê.
