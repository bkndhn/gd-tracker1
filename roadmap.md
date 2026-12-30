# Operational foundation
- [x] Enforce tenant/shop and warehouse-category access on the server.
- [x] Apply assigned category/size defaults and review both forms before saving.
- [x] Add admin role/action checker and warehouse routing configuration.
- [x] Prepare official WhatsApp customer inbox and product arrival notification queue.
- [x] Permission tests pass; signed-out phone layout checked.
- [ ] Signed-in role and phone checks — waits on the owner (no sign-in available from the builder).
- [ ] Live WhatsApp sending and replies — waits on the official WhatsApp Business account being connected and templates approved.

# Stock flow and replies
- [x] Install banner at the top: hides on scroll, hidden when installed, returns after uninstall.
- [x] Warehouse marks requested stock available / not available with a note.
- [x] Requester adds a note with time after receiving stock.
- [x] Purchase help report (requested but not available) with AI summary.
- [x] Full who-did-what trail in the requirements report and per-request history.
- [x] Stronger warehouse stock page (category filter, sorting, edit, export, shops-waiting warning).
- [x] Admin private reply to the person who logged a visit.
- [ ] Signed-in check of the above — waits on the owner (no sign-in available from the builder).

# Purchase help, warehouse setup and arrival follow-ups
- [x] Purchase help uses real lost visits and warehouse stock, in the list, the exports and the AI advice.
- [x] Warehouse staff can be given categories while being created, or all categories at once in Admin.
- [x] Waiting customers surface with a drafted message when stock is received (inbox, chat button count, shortcut after receiving).
- [ ] Create the first warehouse staff member — waits on the owner (needs their admin sign-in and a password they choose).

# Password lock, warehouse setup and win-back insights
- [x] Accounts given a temporary password cannot read or change any data until they set their own.
- [x] "Add Warehouse Staff" button in Admin → Users with categories and a generated password.
- [x] Win-back funnel on the dashboard (left → contacted → replied → bought, time to first message, by shop).
- [x] Copy a ready supplier order from Purchase Help.
- [ ] Create the first warehouse staff member — waits on the owner (needs their admin sign-in).

# Password reset, scoped buying reports and warehouse limits
- [ ] Finish password reset with a verified success and no endless updating state (also temporary passwords).
- [ ] Remove the brand emblem from all search inputs.
- [ ] Custom From/To dates in AI Demand and Purchase Help, including exports.
- [ ] Correlate lost visits, no/low availability, short supply and purchase quantities.
- [ ] Shop-to-custom-option mapping in Admin and both forms.
- [ ] Warehouse staff quota display and server enforcement on creation/role-change/restore.
- [ ] Faster page switching without remounting or rerendering inactive panels.
- [ ] Explain actual role permissions and category warehouses in the app.
- [ ] Warehouses with shared buildings/different floors or separate locations; separate stock, staff, categories and permitted shops.
