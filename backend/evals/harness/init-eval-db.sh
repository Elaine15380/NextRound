#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v eval_password="$EVAL_APP_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE eval_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION', :'eval_password') \gexec
REVOKE ALL ON DATABASE nextround_eval FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE nextround_eval TO eval_app;
GRANT USAGE, CREATE ON SCHEMA public TO eval_app;
CREATE TABLE public.evaluation_safety_marker (id TEXT PRIMARY KEY CHECK (id = 'nextround-evaluation-only'));
INSERT INTO public.evaluation_safety_marker (id) VALUES ('nextround-evaluation-only');
REVOKE ALL ON public.evaluation_safety_marker FROM PUBLIC;
GRANT SELECT ON public.evaluation_safety_marker TO eval_app;
SQL
