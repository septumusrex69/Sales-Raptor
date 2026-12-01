# What is running

`functions/` holds every function in the staging database, one file per name, exactly as
`pg_get_functiondef` gives it. `manifest.json` lists them with the md5 of each body.

**Generated. Do not edit.** `supabase/schema.sql` is the log of how the database got here: append-only,
so a function changed fifteen times is in it fifteen times and only the last copy is live. Read a
function HERE; change it with a migration, mirrored into `schema.sql`.

After applying a migration to staging:

```
scripts/db-snapshot/snapshot.sh        # reads staging, rewrites this folder
```

and commit the result with the mirror. `scripts/qa/check-function-snapshot.mjs` holds the last
definition of every function in `schema.sql` against this folder, comments and white space aside.
