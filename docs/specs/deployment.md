# Deployment

How youknow runs on the server and which rules the code must follow to run there. Commands are in
[`deploy/README.md`](../../deploy/README.md); this file says what must be true and why.

**Status: draft.** Alex decided on Docker Compose, separate containers for `web` and `worker`, and one shared SQLite
file. Items marked _(proposed)_ wait for an answer from Alex; the rest are details that follow from those decisions.
"Not built" marks behaviour that has no code yet.

Out of scope: contract deployment, round logic, API design.

## Overview

```mermaid
flowchart LR
  user["Browsers and agents"] -->|HTTPS| nginx
  subgraph server["One server"]
    nginx["nginx + certbot (host)"] -->|"127.0.0.1:3100"| web
    subgraph compose["Docker Compose"]
      web["web: Next.js"]
      worker["worker: rounds"]
      db[("SQLite file in a volume")]
    end
    web <--> db
    worker <--> db
  end
  web -->|reads| chain["Base Sepolia"]
  worker <-->|reads, transactions| chain
  pyth["Pyth"] -->|prices| worker
```

| Part | Job | Keys |
| --- | --- | --- |
| `web` | Pages, API, MCP. Accepts forecasts and signed payments and stores them in the database. Never sends a transaction. | None |
| `worker` | Reads contract events, creates and settles rounds, reveals forecasts, sends payments and payouts. | All server keys |
| nginx, certbot | HTTPS for the public domain. They stay on the host because it also serves other sites. | TLS only |

## Requirements

### Containers

1. `web` and `worker` run from one image and differ only in the command. They share code and database types, so they
   must not drift apart.
2. Exactly one `worker` runs at any time. Two would compete for transaction numbers. Never scale it, and never run a
   second one elsewhere with the same keys.
3. The worker is a separate process, never started inside Next.js. A site update must not stop settlement.
4. Processes run as a non-root user, without extra Linux capabilities.
5. A crashed process restarts by itself, also after a server reboot, unless someone stopped it on purpose.
6. Memory and log size are limited, so that one container cannot starve the other or fill the disk.
7. The worker starts only when its entry file exists and its env file is present.

### Network

1. `web` is published on `127.0.0.1:3100` only. Docker's published ports bypass the host firewall, so a port without
   an address would be open to the internet.
2. The worker publishes no port.
3. Existing services and sites on the server must keep working. Check the nginx configuration before every reload.

### Database

1. One SQLite file in a named volume, in WAL mode. Both containers must be on the same host: WAL does not work over a
   network file system.
2. A write that meets a lock waits up to 5 seconds. Keep write transactions short, and never hold one open during a
   network request.
3. Rebuilding or replacing containers keeps the data. Deleting the volume deletes it.
4. Schema changes only add tables or columns. During an update, old and new code use the same file.
5. Contract events can be read again from the chain. Submitted forecasts that are not revealed yet exist only in this
   file, together with their salts. Without them the server cannot reveal, and a seller who has no copy loses the stake.

### Configuration and keys

1. Real values live in env files on the server, outside the repository, readable only by their owner. The repository
   has examples with variable names only.
2. `web` gets no private key and no paid API key. It faces the internet.
3. Keys never enter the image, the build arguments, the logs or a chat.
4. Never commit the server address, user names or unrevealed forecasts: this repository is public.
5. _(proposed)_ Alex and Ivan have server access. They type the keys into the file on the server themselves.

Access to the Docker socket equals root on the host, so everyone in the `docker` group can read the keys.

### Updates

1. _(proposed)_ Deployment is manual: one command on the server after a merge into `main`. A merge alone changes
   nothing on the server.
2. _(proposed)_ `web` and `worker` are updated separately. A change to the pages does not restart the worker.
3. _(proposed)_ A pause of a few seconds on the site is acceptable. There is no zero-downtime deployment.
4. The worker gets 30 seconds to finish the transaction in flight. After a start it looks at the contract and does
   whatever is missing, so a stop at any moment is safe. Not built.
5. Rollback means building the previous commit. The database is not rolled back; the add-only schema rule makes that
   possible.
6. _(proposed)_ From Sunday, 27 December, 06:00 (Chiang Mai) only urgent fixes are deployed. Submission closes at 08:00.

### Backups _(proposed)_

Not built.

1. A copy every 10 minutes, kept for 24 hours, on the same server.
2. Copies are made with SQLite's backup function. Copying the file of a running database can lose the latest writes,
   which are in the `-wal` file.
3. Copies contain unrevealed forecasts. They have the same access rules as the keys and never leave the server.
4. This protects from a bad update or a deleted file, not from losing the server.
5. A restore is tried once before the night series of rounds.

### Health and alerts

1. `GET /api/health` returns 200 when `web` answers. Compose uses it to decide whether the container is healthy.
2. The worker writes the time of its last completed step to the database. `/api/health` reports it as a separate field.
   A stale worker does not turn the response into an error, otherwise it would block a site update. Not built.
3. Docker restarts a process that exits, but not one that hangs. _(proposed)_ A check on the host sends a message to the
   team's chat when `web` or the worker has been silent for 3 minutes. Not built.

### Environments _(proposed)_

Only one deployment runs on the server. Changes are checked locally with `pnpm dev`, without Docker. A local worker uses
its own test keys, never the server's.

## Rejected

| Option | Why not |
| --- | --- |
| systemd services | Needed Node 24 on a host that runs other services. Docker keeps it in the image. |
| Vercel | The SQLite file does not persist there, and the worker would need another host. |
| A database container | SQLite is a file. One server does not need a database server. |
| nginx in a container | The host's nginx already owns ports 80 and 443 for other sites. |

## Done when

- [ ] The public address opens over HTTPS, and port 3100 does not answer from outside.
- [ ] Data survives a rebuild of both containers.
- [ ] Updating `web` leaves the worker's start time unchanged.
- [ ] `docker compose exec web env` shows no keys.
- [ ] The worker, stopped in the middle of a round, settles it after a restart.
- [ ] A copy of the database has been restored once.
- [ ] A stopped worker causes a message within 5 minutes.
