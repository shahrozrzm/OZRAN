| ID | Area | Action | Expected | Actual | Status |
|---|---|---|---|---|---|
| ADM-001 | admin | Super Admin: GET /api/admin/overview | 200 | 200 | PASS |
| ADM-002 | admin | Super Admin: GET /api/admin/users | 200 | 200 | PASS |
| ADM-003 | admin | Super Admin: GET /api/admin/projects | 200 | 200 | PASS |
| ADM-004 | admin | Super Admin: GET /api/admin/fees | 200 | 200 | PASS |
| ADM-005 | admin | Super Admin: GET /api/admin/fees/history | 200 | 200 | PASS |
| ADM-006 | admin | Super Admin: GET /api/admin/revenue | 200 | 200 | PASS |
| ADM-007 | admin | Super Admin: GET /api/admin/reports?kind=trades | 200 | 200 | PASS |
| ADM-008 | admin | Super Admin: GET /api/admin/audit | 200 | 200 | PASS |
| ADM-009 | admin | Super Admin: GET /api/admin/errors | 200 | 200 | PASS |
| ADM-010 | admin | Super Admin: GET /api/admin/roles | 200 | 200 | PASS |
| ADM-011 | admin | Moderator: GET /api/admin/overview | 200 | 200 | PASS |
| ADM-012 | admin | Moderator: GET /api/admin/users | 200 | 200 | PASS |
| ADM-013 | admin | Moderator: GET /api/admin/projects | 200 | 200 | PASS |
| ADM-014 | admin | Moderator: GET /api/admin/fees | 403 | 403 | PASS |
| ADM-015 | admin | Moderator: GET /api/admin/fees/history | 403 | 403 | PASS |
| ADM-016 | admin | Moderator: GET /api/admin/revenue | 403 | 403 | PASS |
| ADM-017 | admin | Moderator: GET /api/admin/reports?kind=trades | 403 | 403 | PASS |
| ADM-018 | admin | Moderator: GET /api/admin/audit | 200 | 200 | PASS |
| ADM-019 | admin | Moderator: GET /api/admin/errors | 200 | 200 | PASS |
| ADM-020 | admin | Moderator: GET /api/admin/roles | 200 | 200 | PASS |
| ADM-021 | admin | Finance: GET /api/admin/overview | 200 | 200 | PASS |
| ADM-022 | admin | Finance: GET /api/admin/users | 403 | 403 | PASS |
| ADM-023 | admin | Finance: GET /api/admin/projects | 403 | 403 | PASS |
| ADM-024 | admin | Finance: GET /api/admin/fees | 200 | 200 | PASS |
| ADM-025 | admin | Finance: GET /api/admin/fees/history | 200 | 200 | PASS |
| ADM-026 | admin | Finance: GET /api/admin/revenue | 200 | 200 | PASS |
| ADM-027 | admin | Finance: GET /api/admin/reports?kind=trades | 200 | 200 | PASS |
| ADM-028 | admin | Finance: GET /api/admin/audit | 403 | 403 | PASS |
| ADM-029 | admin | Finance: GET /api/admin/errors | 403 | 403 | PASS |
| ADM-030 | admin | Finance: GET /api/admin/roles | 403 | 403 | PASS |
| ADM-031 | admin | User: GET /api/admin/overview | 403 | 403 | PASS |
| ADM-032 | admin | User: GET /api/admin/users | 403 | 403 | PASS |
| ADM-033 | admin | User: GET /api/admin/projects | 403 | 403 | PASS |
| ADM-034 | admin | User: GET /api/admin/fees | 403 | 403 | PASS |
| ADM-035 | admin | User: GET /api/admin/fees/history | 403 | 403 | PASS |
| ADM-036 | admin | User: GET /api/admin/revenue | 403 | 403 | PASS |
| ADM-037 | admin | User: GET /api/admin/reports?kind=trades | 403 | 403 | PASS |
| ADM-038 | admin | User: GET /api/admin/audit | 403 | 403 | PASS |
| ADM-039 | admin | User: GET /api/admin/errors | 403 | 403 | PASS |
| ADM-040 | admin | User: GET /api/admin/roles | 403 | 403 | PASS |
| ADM-W01 | admin | Moderator suspends a user (needs admin.users.manage) | 403 | 403 | PASS |
| ADM-W02 | admin | Super Admin restricts a user | 200 | 200 | PASS |
| ADM-W03 | admin | Restricted user edits own profile | 403 | 403 | PASS |
| ADM-W04 | admin | Suspended user's existing session | 401/403 (session no longer usable) | 401 | PASS |
| ADM-W05 | admin | Moderator changes a fee | 403 | 403 | PASS |
| ADM-W06 | admin | Finance grants itself Super Admin | 403 | 403 | PASS |
| ADM-W07 | admin | Super Admin user-status changes are audited | >= 2 AuditLog rows | 2 | PASS |
| ADM-W08 | admin | Denied admin attempts are audited | >= 1 admin.permission_denied rows | 22 | PASS |
