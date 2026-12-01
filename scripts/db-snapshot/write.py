"""Write the live functions out, one file per name, and a manifest. See snapshot.sh."""
import datetime
import json
import os
import shutil
import sys

source, out, ref = sys.argv[1], sys.argv[2], sys.argv[3]
rows = json.load(open(source, encoding='utf-8'))
if not isinstance(rows, list) or len(rows) < 100:
    sys.exit(f'That is not a list of functions: {str(rows)[:300]}')

fdir = os.path.join(out, 'functions')
shutil.rmtree(fdir, ignore_errors=True)
os.makedirs(fdir)

by_name = {}
for r in rows:
    by_name.setdefault(r['name'], []).append(r)

taken = datetime.date.today().isoformat()
for name, group in by_name.items():
    parts = [f'-- LIVE on {group[0]["deployment"]} ({ref}), taken {taken} with pg_get_functiondef. GENERATED: do not edit.\n'
             f'-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run\n'
             f'-- scripts/db-snapshot/snapshot.sh again.\n']
    for r in group:
        parts.append(f'\n-- {name}({r["args"]})\n{r["def"].rstrip()};\n')
    open(os.path.join(fdir, name + '.sql'), 'w', encoding='utf-8').write(''.join(parts))

manifest = {
    'deployment': rows[0]['deployment'], 'project': ref, 'taken': taken,
    'functions': [{'name': r['name'], 'args': r['args'], 'md5': r['md5']} for r in rows],
}
json.dump(manifest, open(os.path.join(out, 'manifest.json'), 'w', encoding='utf-8'), indent=1)
open(os.path.join(out, 'manifest.json'), 'a').write('\n')
print(f'{len(rows)} functions, {len(by_name)} files, in {fdir}')
