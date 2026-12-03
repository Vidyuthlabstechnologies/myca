# Changes in the law waiting for CA approval

Each `*.json` file here is a drafted change: the official documents it was read from, the new
rule records, the note people see on affected screens, and the questions the CA has to
answer. Nothing in this folder changes a figure.

```
node scripts/rules-approve.mjs list
node scripts/rules-approve.mjs show <id>
node scripts/rules-approve.mjs approve <id> --by "CA name" --on YYYY-MM-DD [--firm FIRM-ID]
```

`approve` moves the records to `../data/` with the CA's attestation. Run the suites, commit
and merge; the merge to main deploys the API, and the note goes away on its own. Only run it
when the CA has actually approved.
