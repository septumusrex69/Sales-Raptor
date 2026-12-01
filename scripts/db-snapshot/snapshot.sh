#!/bin/bash
# Raptor -- the live database functions, one file each (finance review, Handover 22).
#
#   scripts/db-snapshot/snapshot.sh [project-ref]        default: staging (kvkajxpremantdkhmjvb)
#
# WHY: supabase/schema.sql is a log. Every migration is appended and nothing is removed, so a function that has
# been changed fifteen times is in it fifteen times and only the last copy is live. A session that reads an earlier
# copy -- or mirrors one back -- is working on code that is not running (S23's mirror bug: allocate_payment lost the
# settlement split in the file while staging still had it). supabase/current/ is what IS running: taken from the
# database with pg_get_functiondef, never typed. schema.sql stays the record of how it got there.
#
# READS ONLY. One select through the Management API (the same door as scripts/production-rebuild/q.sh); it writes
# files in this repository and nothing in any database. Run it after applying a migration, and commit the result
# with the mirror: check-function-snapshot then holds schema.sql's last definition of every function against it.
set -euo pipefail
ref="${1:-kvkajxpremantdkhmjvb}"
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
tmp="$(mktemp)"
trap 'rm -f "$tmp" "$tmp.sql"' EXIT
cat > "$tmp.sql" <<'SQL'
select p.proname as name, pg_get_function_identity_arguments(p.oid) as args, md5(p.prosrc) as md5,
       pg_get_functiondef(p.oid) as def, p.prosrc as src,
       (select kind from public.deployment limit 1) as deployment
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
left join pg_depend d on d.objid = p.oid and d.deptype = 'e'
where n.nspname = 'public' and p.prokind in ('f','p') and d.objid is null
order by p.proname, 2;
SQL
bash "$root/scripts/production-rebuild/q.sh" "$ref" "$tmp.sql" > "$tmp"
python3 "$here/write.py" "$tmp" "$root/supabase/current" "$ref"
