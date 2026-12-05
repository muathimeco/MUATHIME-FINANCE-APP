# Muathime offline-first behaviour

The web app shell is cached by the service worker and the last authenticated dashboard snapshot is retained on the device. Offline cash sales use the existing pending-sale queue. Additional offline actions use an IndexedDB outbox with a localStorage recovery mirror and are synchronized in creation order when connectivity returns.

Supported queued actions in this build:
- Cash-only sales (existing pending receipt workflow).
- Cash expenses without external payment references.
- New product creation. Editing existing stock while offline is blocked to avoid overwriting sales or stock movements made on another device.
- New customer credit accounts.
- Cash repayments against already-synchronized credit accounts.

The app does not claim offline verification for M-Pesa/card payments, online authentication, user/team/security changes, payment-setting changes, supplier/purchase-order workflows, paired-device updates, or live multi-device/branch synchronization. Those require a server connection. Cached financial figures are last-synced snapshots, not live balances. Offline changes are clearly pending until the server confirms them.

Pending actions are stored on the current browser/device. Keep the device and its browser data intact until the queue is synchronized. Sign in online at least once and enable Remember Me before relying on offline access.
