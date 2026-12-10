-- Yojis'u Hub — schéma Supabase
-- À coller une seule fois dans Supabase > SQL Editor > New query > Run.
--
-- Tout le hub tient dans une table clé → valeur, ce qui permet d'ajouter
-- des modules plus tard sans migration :
--   layout:<utilisateur>:<page>   disposition des blocs d'une page
--   notes:calendar                notes partagées du calendrier
--   contracts                     contrats et échéances
--   recipes                       carnet de recettes
--   inventory:<date>              inventaires enregistrés
--   studio:presets                fonds et retouches créés par la conversation
--   chef:ideas                    créations du Chef IA et notes

create table if not exists public.kv (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- Seul le serveur (clé service_role) lit et écrit : on ferme l'accès public.
alter table public.kv enable row level security;

-- Droits du serveur sur la table (nécessaire sur les projets Supabase récents).
grant select, insert, update, delete on public.kv to service_role;
