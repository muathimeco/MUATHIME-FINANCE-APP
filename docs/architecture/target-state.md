# Muathime hybrid, provider-portable architecture

Status: target design and implementation plan. This document does not claim that standby hosting, cross-provider replication, or off-site backups are already configured.

## Requirements

- Cloud-hosted and customer-hosted deployment modes.
- A supported database-provider choice, initially PostgreSQL-compatible providers.
- Automatic application failover and database recovery with explicit consistency controls.
- Encrypted, independent backups and tested restores.
- Preserve existing organisations, members, access-code hashes, sales, stock, expenses, credits, audit and accounting records.

## Current verified baseline (2026-12-08)

- Frontend: static site in `public/`, deployed through GitHub Pages.
- Primary API: Supabase Edge Function `muathime-api`.
- Database: Supabase PostgreSQL project `vdzxrywggbnyuhjejlvt`.
- Other deployed functions: `muathime-auth` (retired compatibility endpoint) and `muathime-app` (legacy HTML endpoint).
- The API currently uses Supabase-specific Edge Function runtime APIs and Supabase REST/RPC access. It is not yet a portable, containerised backend.
- The database contains existing business and accounting records. Production schema or data must not be reset or replaced as part of portability work.

## Target topology

1. Static frontend: independently deployable to GitHub Pages or a customer's static host.
2. Stable API hostname: TLS gateway with health checks, rate limits, request IDs and routing to the active backend.
3. Portable backend: extract business services from the current Edge Function into a separately deployable service. Keep the current API as the production system until parity tests pass.
4. Database adapter: define a narrow PostgreSQL contract and use provider-specific connection/configuration only in infrastructure. The first supported providers are Supabase PostgreSQL and customer-managed PostgreSQL. Other PostgreSQL-compatible managed providers are added only after compatibility tests.
5. Deployment profiles: cloud-managed, customer-managed and hybrid disaster-recovery profiles. Customer-hosted mode requires the customer's server, firewall, DNS, TLS and operator credentials.
6. Backups: encrypted off-site database dumps plus WAL/PITR where the selected provider supports it. Backup storage credentials and administrative access must be separate from production database credentials.

## Database deployment modes

- Shared multi-tenant: one database, organisation-scoped rows, strict RLS and server-side tenant checks.
- Dedicated tenant database: one database per enterprise customer, provisioned from versioned migrations.
- Both modes use the same schema version and migration process. Tenant placement is configuration, never a client-controlled SQL connection string.

## Failover safety

Do not simply point two writable backends at two independently writable databases. That creates split-brain and can duplicate or lose financial transactions.

- Use a single authoritative writer at a time.
- Promote a standby database only after fencing the former primary (or proving it cannot accept writes).
- Replicate transaction logs and monitor replication lag.
- Keep transaction IDs/idempotency keys stable across retries.
- Reconcile queued offline transactions after failover; never replay blindly.
- Define and test RPO/RTO per customer contract. Five-minute RPO and thirty-minute RTO are proposed objectives, not guarantees.
- If the standby is stale or primary fencing is uncertain, prefer read-only/degraded mode over accepting conflicting writes.

## Security requirements

- Never expose database passwords, Supabase secret/service-role keys, backup keys or encryption recipients' private keys to the browser.
- Keep RLS enabled on exposed schemas and verify tenant predicates in policies and server-side authorization.
- Keep privileged functions out of exposed schemas; audit any SECURITY DEFINER function.
- Separate production, standby and backup credentials.
- Use TLS for all database and service connections.
- Log administrative configuration changes without logging secrets or personal access codes.

## Migration sequence

1. Inventory routes, RPCs, tables, triggers, RLS policies, storage, secrets and current offline outbox behaviour.
2. Produce and verify a full recoverable backup before schema or deployment changes.
3. Establish migration history and automated schema-drift checks.
4. Build a provider-neutral PostgreSQL access interface and integration tests against a clean PostgreSQL instance.
5. Extract one low-risk read-only API module, then progressively migrate write modules with transaction parity and idempotency tests.
6. Build customer deployment images and a documented installation process.
7. Provision a separately billed standby only after the customer approves the provider, region and budget.
8. Configure replication, health checks, primary fencing and controlled failover.
9. Configure encrypted off-site backups, retention/Object Lock where supported, and scheduled restore drills.
10. Run game days: API outage, database outage, region outage, expired credentials, corrupted backup, stale replica and network partition.

## Release gates

No production cutover until all of these pass:
- A test tenant migrates to another PostgreSQL provider and reconciles row counts, checksums and financial balances.
- Existing access-code login and server-side role checks pass.
- Cross-tenant access tests fail closed.
- Sale, refund, expense, stock and accounting workflows remain atomic and idempotent.
- A backup is restored into an isolated environment and validated.
- Failover proves single-writer behaviour and no duplicate financial postings.
- Offline queues safely reconcile after reconnect.
