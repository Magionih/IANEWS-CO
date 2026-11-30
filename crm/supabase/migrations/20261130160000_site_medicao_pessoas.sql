-- Medição do site (aplicada em 30/11): leitura real por visita, cliques e painéis só com pessoas.

alter table public.site_visits
  add column if not exists utm_content text,
  add column if not exists utm_term text,
  add column if not exists humano boolean not null default false,
  add column if not exists scroll_max smallint,
  add column if not exists segundos integer,
  add column if not exists lcp_ms integer,
  add column if not exists inp_ms integer,
  add column if not exists cls numeric(6,3);
create index if not exists site_visits_humano_created_idx on public.site_visits (created_at) where humano;

-- Chamada pelo /api/public/visita (servidor), com o id assinado devolvido pelo /api/public/track.
create or replace function public.site_visita_leitura(
  p_id uuid, p_scroll integer, p_segundos integer, p_humano boolean,
  p_lcp numeric, p_inp numeric, p_cls numeric)
returns void language sql security definer set search_path to 'public' as $$
  update site_visits set
    scroll_max = greatest(coalesce(scroll_max, 0), coalesce(p_scroll, 0))::smallint,
    segundos = greatest(coalesce(segundos, 0), coalesce(p_segundos, 0)),
    humano = humano or coalesce(p_humano, false),
    lcp_ms = coalesce(round(p_lcp)::int, lcp_ms),
    inp_ms = greatest(coalesce(inp_ms, 0), coalesce(round(p_inp)::int, 0)),
    cls = greatest(coalesce(cls, 0), coalesce(p_cls, 0))
  where id = p_id and created_at > now() - interval '6 hours';
$$;
revoke all on function public.site_visita_leitura(uuid, integer, integer, boolean, numeric, numeric, numeric) from public, anon, authenticated;

-- Painéis só com pessoas. A partir de 30/11 (18h): visita conta quando rola 25% ou fica 10 s.
-- Antes: visitas do Brasil e, de fora, só celular e tablet (os robôs eram computadores no exterior).
create or replace view public.site_visitas_pessoas with (security_invoker = true) as
  select * from public.site_visits v
  where v.humano
     or (v.created_at < timestamptz '2026-11-30 21:00:00+00'
         and (v.country = 'BR' or v.country is null or v.device <> 'desktop'));
revoke all on public.site_visitas_pessoas from anon, authenticated;

-- crm_audiencia, crm_pulso_audiencia, home_destaques e home_em_alta passam a ler a view.
do $$
declare r record; def text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('crm_audiencia','crm_pulso_audiencia','home_destaques','home_em_alta')
  loop
    def := pg_get_functiondef(r.oid);
    if def !~ 'site_visitas_pessoas' then
      def := regexp_replace(def, '(public\.)?site_visits\M', 'public.site_visitas_pessoas', 'g');
      execute def;
    end if;
  end loop;
end $$;
