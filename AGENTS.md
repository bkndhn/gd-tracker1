# Operational architecture
- Protected user_roles is the server authority; profiles.role is a compatibility mirror synchronized only after validated provisioning or tenant-admin changes, so existing screens remain compatible without granting clients direct role writes.
- The admin permission inspector is read-only and evaluates staff assignments on the server; it never changes authentication or authorizes actions as another user.
- Warehouse requirement access combines tenant, shop assignment and explicit category routes; receiving stock queues candidate matches, never sends customer messages automatically.
- Submission reviews run validation before opening and before confirmation; assignment defaults fill only empty category/size fields and never preselect customer type.
- Customer messaging stores business-owned drafts and conversations; no personal WhatsApp links or claims of delivery may replace an unconnected official account.

- Auth state is provided once by AuthProvider around the application; useAuth consumes it, so panels never create independent auth subscriptions.
- Warehouses own stock and fulfilment routes by physical location/floor, membership, category and shop; keep legacy unassigned stock admin-only and never allocate historical closed requests automatically.
