# Ditto Artwork Studio — MacBook Air pilot

**Ready for a synthetic local test, not a customer release.** This setup creates an isolated Ditto checkout, its own Python environment, an ephemeral local PostgreSQL test database, and two loopback-only browser windows: the Artwork Studio dashboard and the Mac worker control center. It does not change Put It On A Tee, Ditto production, artwork watch folders, installed apps, launch agents, or subscription billing.

## 1. On the MacBook Air

Use Terminal or ask local Codex to run this in a **new** folder (not the existing PIOT or Ditto checkout):

```sh
git clone --branch ditto/artwork-studio-local-pilot --single-branch https://github.com/codybeckerr-ui/varahqapp.git ~/Ditto-Artwork-Pilot
cd ~/Ditto-Artwork-Pilot
bash artwork_studio/setup_mac.sh
```

Prerequisites: Git, Python 3.11+ with a compatible pinned PyMuPDF wheel (Python 3.11/3.12 recommended if the installed version cannot install it), Node 20+, npm, and access to the package registries. The setup script checks requirements, installs into its own environment, runs synthetic tests, and launches the pilot. It does not install Homebrew, global packages, background login items or a shared worker. If the folder already exists, inspect it first; do not overwrite an unrelated checkout.

## 2. Test using the two windows

1. In the Artwork Studio test dashboard, download the synthetic business card, open Artwork Studio, choose **Add bleed**, upload that exact PDF, and confirm 3.5 × 2 in trim. Keep the default 0.125 in bleed.
2. Click **Resume queue** in the test dashboard, then **Start processing** on the Mac worker control center. The worker starts locally paused; the cloud-style queue independently starts paused.
3. Wait for **Needs review**. Refresh the job queue, view the proof, review the report, and approve the exact revision. Download the result; overall size is 3.75 × 2.25 in and trim remains 3.5 × 2 in. Preflight is free and bleed shows a proposed one-credit estimate but actually charges nothing.
4. Pause the local worker (after the current job); submit another synthetic job and verify it stays waiting. Resume to check recovery. Press Ctrl+C in Terminal after testing to stop both services.

The test dashboard shows **Mac online / locally paused / queue paused** separately. The local sandbox accepts only its generated fixture. It uses a real PostgreSQL-compatible WASM engine, not the live Supabase project. Test records and local tokens disappear when it stops. Real customer files are rejected by this sandbox. If ports 8790 or 8766 are busy, do not terminate another app; choose separate ports or ask Codex to inspect.

## 3. Inspect existing local automation without changing it

```sh
artwork_studio/.pilot-venv/bin/python -m artwork_studio.mac_inventory
```

This reports exact-name app bundles and CLI candidates, if present. It never launches either app or searches PIOT artwork folders. Next, on the Mac, inspect the existing VectorCraft and PhotoCraft automation's documented entry points, installed versions, file contracts, native outputs, rendering checks, timeout behavior, and any shared resource restrictions. Only reuse verified recipes through a separate adapter and isolated Ditto working directory. Do not edit PIOT scripts or automation schedules.

## 4. Hosted connection decision

The free Supabase project creation was attempted with authorization and refused because the account is at its active free-project limit. Database branching is also unavailable at the current plan. No existing project was paused/deleted, no upgrade was made and no production SQL was run. We can test the actual Mac workflow locally without paying. To run it from the hosted Ditto dashboard, we still need a separately approved sandbox (a free slot if one becomes available, or a paid option with approval) or explicit approval of a tightly bounded production pilot after security and release review.

The hosted SQL remains a review-only draft; the worker rejects the known live Ditto project URL. Never put a service-role key on the Mac. Hosted pairing uses a dedicated revocable worker identity. Once the cloud queue is available, changing computers only requires revoking the old worker identity and pairing the new worker; cloud job history and customer assets remain in place.
