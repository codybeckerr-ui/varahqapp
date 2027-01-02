# Artwork Studio — isolated local pilot

**Not deployed or connected to live Ditto or PIOT.** This branch is additive and based on the last verified production commit aa520c50386f212d5aec3226972cf97905efb7f5. All files under artwork_studio and the two new test files are independent of the live routes; no existing script, storage policy, template, asset or application route is changed.

## Run the Mac-style control center locally

From the repo root with the existing Python dependencies installed:

```sh
python -m artwork_studio.preview --db /tmp/ditto-artwork-dev/queue.sqlite --port 8787
```

Open http://127.0.0.1:8787. This development-only loopback server generates a synthetic business card, accepts no customer uploads, uses an ephemeral local request token and has no phone/Internet/production access. The local queue is persisted across restarts. Choose a test service, submit it, and process next. Review the original and candidate, inspect the report and simulate review/approval to download the PDF. Pause stops **new** claims while letting an already claimed job finish; resume re-enables dispatch. Vectorization intentionally stays blocked (not falsely successful) until the actual local automation is inspected. Do not deploy this preview server or its simulated approval flow as a production API.

CLI for controlled synthetic/authorized test fixtures, e.g.:
```sh
python -m artwork_studio.pilot --db /tmp/ditto-artwork-dev/queue.sqlite submit bleed sample.pdf --width 3.5 --height 2 --bleed .125
python -m artwork_studio.pilot --db /tmp/ditto-artwork-dev/queue.sqlite run
```

The local pilot provides queue logic, bounded lease recovery, deduplication, original checksums, tenant-bound fixture records, separate candidate artifacts, exact result hash/revision checks and pause/resume. The local approval switch simulates operator review and is NOT a cloud authorization model.

## Production operator console design
Keep the eventual Mac dashboard small and simple. Status strip: worker connected / offline / paused / active, last heartbeat, active job and any reason dispatch is paused. One primary Pause/Resume control affects only Ditto. Four counters: queued, processing, needs review, failed. Default view is needs-review + active queue, filters by company, service and status, newest-first completed history; detailed logs accessible behind one diagnostics action. Show before/after artwork, QA findings, spec source, approval/reject/retry/download and optional operator correction; distinguish automatic completion and required review. No PIOT order editing, no PIOT credential access; pause never kills an active job and never stops PIOT. Show PIOT busy state only if a verified read-only resource check is available. Offline Mac should leave durable cloud jobs queued, report heartbeat timeout, and recover without duplicating output. The real UI must not claim "online" merely because the browser opens.

## Current pilot proof
Tested synthetic PDF preflight and existing renderer's mirrored bleed candidate. A 3.5 × 2 inch source plus 0.125 inch per-edge bleed reopens as 3.75 × 2.25 inch PDF with 3.5 × 2 inch TrimBox, correct BleedBox and preserved text; original bytes remain unchanged. Mismatched/custom boxes or uncertain output cannot auto-pass. Unsupported source blocks; vectorize remains blocked. Worker pause lets in-flight jobs finish while queued jobs remain pending, and the flag persists. 34 targeted tests passed (13 new pilot tests + 21 existing print production/print check tests). The HTTP round trip was tested, including pause, review and download, and the JS passed syntax check. Browser visual validation remains outstanding: this executor did not have a working Chromium binary. Full Ditto production user acceptance and Mac/PIOT regression have not been run. Developer environment had Python 3.12/PyMuPDF 1.26.6; actual repo pin is 1.26.4 and needs test in exact locked environment before release.

## Next: controlled cloud + Mac integration
1. Audit actual Mac filesystem/app CLI/recipes, licenses and launch agents read-only. Verify PIOT resource occupancy without modifying the existing watcher or return flow. Archive existing checksums, identify safe noninteractive adapter and native outputs; do not assume archived CLI flags remain current. Add low-priority worker with dedicated account or directory and secret, separate logs, concurrency 1, outbound network only. If actual app GUIs cannot safely share resources, run supervised/isolated or on a dedicated Mac.
2. Use a new authorized Supabase development environment (no existing development branches were found; do not migrate production or create billable resources without approval). Add versioned isolated tables/RLS and private object namespace, exact admin/direct or delegated brand permissions. Current org access model states active relation + grant + managing org membership; verify every worker/customer operation independently. Deny anonymous/foreign tenants, use short signed URLs from server and immutable job revisions. No local worker service-role key; authenticate to scoped worker server interface with revocable credentials. Protect source/preview/original, validate uploads/sanitize/render in restricted scratch and resource limits. Never trust local pilot tenant selection or simulated operator flag as production auth.
3. Cloud contract: authenticated submit/list/get/revise/cancel; worker claim/heartbeat/complete with atomic lease/revision/attempt and checksum manifest; operator review endpoint requires separate permission and audit event, customer approval/download tied to exact approved revision. Status queued/processing/review/ready/approved/blocked/failed/cancelled with worker heartbeat. Pause controls worker claim, not customer submission, and is persistent. Completion from stale lease must be rejected. Leave immutable input private; clean up canceled or stale candidate storage. Worker only consumes Ditto queue. Keep per-service feature gates and workspace allowance off by default.
4. Add authenticated customer Artwork Studio tab and Brand Library file action as additive routes; do not edit template compiler, existing template or PIOT workflows. Use existing authorized asset creation path to save a new derived asset, not replace published templates. Keep sandbox data synthetic. Review docs/PRINT_PRODUCTION_TRUTH.md for policy defaults and vendor overrides; don't enable any unsupported tool. Add real Mac operator dashboard after identity and heartbeat are established.
5. Release gates: complete full existing regression including Smart Import/template generation/approval and PIOT artwork proof/return, local app compatibility + throughput, Cloud tenant scope and RLS tests, file validation, failure/recovery, browser desktop/mobile visual checks, operator review + customer approval separation. Rollback by disabling feature and pausing Ditto; no credential sharing or changes to PIOT. Only enable pilot customers after explicit release approval.

## Operator truth documents
- docs/PRINT_PRODUCTION_TRUTH.md — size, bleed, safe zone, raster resolution, color and vendor/finish-specific requirements.
- docs/VECTOR_ARTWORK_TRUTH.md — source classification, path and typography fidelity, transparent/white art, vector validation, native outputs and manual escalation. These proposed policies are references for implementation; they do not silently modify existing PIOT or Ditto presets.
