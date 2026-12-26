# Product-delivery swarm data

`product-delivery-swarm.sql` is an optional, operator-run **SQLite data** script, not a Drizzle schema migration. It creates four dedicated bots, seven prefixed skills, their mappings and two manager-and-above context documents, and it staffs the three specialist managers on the CTO-led projects it was seeded to serve (see below). It does not modify the existing CTO or managers. SQL comments explain each row and relationship. Review and back up the target database before applying it.

Apply all migrations and, if wanted, the normal demo seed **first**: the seed skips initial roster creation when any agent already exists. Stop application writers, take a consistent SQLite backup, then run against the intended local database with a SQLite client that stops on errors, for example:

```sh
sqlite3 -bail /path/to/rimora.db < scripts/sql/product-delivery-swarm.sql
python3 tests/product-delivery-swarm-sql.test.py
```

Run on a scratch copy first. The transaction is committed only at the end; on error the client must stop and roll back (or close the connection). Do not use a runner that continues after errors or wraps the script in another transaction. The preflight aborts for duplicate reserved agent names or document titles, non-managed rows at those names, and owner or retired agents. Resolve collisions manually rather than deleting rows. `RIMORA Delivery —` skill names are reserved: a matching existing skill is deliberately updated, so review any collisions before applying. Reapplication updates managed definitions, personas and documents, inserts missing links, and preserves model assignments, appearance, other links and unrelated rows. It does not remove obsolete links. Set model assignments in the console if model-backed behavior is required.

### Project membership

The script also inserts `project_members` rows so a freshly seeded swarm is actually reviewable. Before this was added, the four bots existed but no project listed them, and phase-review fan-out — which resolves reviewers from `project_members` and fails closed when it finds none — refused every request on a project whose lead was the seeded CTO.

The statement is narrow on purpose:

- it touches only **non-archived projects whose lead is `RIMORA Delivery CTO`**;
- it adds only the three specialist managers, never the CTO (it is the lead, not a member, so it can never review its own work);
- it provisions at most **five** CTO-led projects per specialist, matching `DEFAULT_MAX_PROJECTS_PER_STAFF`; any projects beyond that stay unstaffed for IT Management to fill in from the dashboard, where the `n/5` load is shown;
- it never removes a membership, never staffs a retired bot, and re-running adds nothing that already exists.

Staffing is data, not authority: it makes reviewers resolvable, it does not grant them a gate decision. Verify with `tests/product-delivery-swarm-membership.test.mjs` (the cap and the reviewer property) alongside the Python schema test.

Manager-scoped documents are visible to **all** managers and more senior ranks, not just these bots. Context assembly has a character budget and may truncate documents, especially with other workspace context; review the effective prompt in your deployment. Persona, skills and documents provide guidance only: this script does not implement automatic multi-agent dispatch, state transitions, gate enforcement, new tools or approval rights. Human authorization, code-owned tools and the existing harness remain authoritative; verify actual evidence rather than assuming instructions were followed.
