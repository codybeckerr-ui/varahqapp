# Ditto Artwork Studio — vector artwork truth document

**Version 1.0 • January 1, 2027 • Proposed policy for review**

Applies to VectorCraft, PhotoCraft cleanup before trace, logo repair, vector inspection and artwork exports. It extends the existing PIOT VectorCraft artwork truth document and the December 22 File Vectorizor workflow audit. It does not change PIOT automation, existing Ditto published templates, or native masters. The current installed Mac app versions, CLI recipes and commercial processing permissions have not yet been reverified for Ditto.

## 1. What "vectorized" and "print-ready" mean

- True vector artwork is editable, scalable geometry (paths, shapes, strokes, authorized outlined glyphs or live text where appropriate). An SVG/PDF/EPS container containing a raster image is not a vectorized version of that raster. A document can intentionally combine vector and raster elements; label it mixed, not fully vector.
- An automatically traced file is a candidate. Production readiness requires technical checks, comparison to the source, intended output specifications and human review where required. Never infer that a real vector guarantees acceptable screen printing, vinyl cutting, engraving, or embroidery.
- Preserve immutable original file, native editable master, working raster (if cleanup used), proof candidate and final exports separately. Never overwrite the original, approved Brand Library asset or published template. Source must be customer-authorized; don't reconstruct altered brand details without authorization.
- The job records intended output size and method, input hash, source asset/version, recipe/app version, colors/background intent, target format, check findings and result hashes. Revision-specific approval binds the exact final exported artifact. A redo cannot silently replace an approved revision.

## 2. Classify before processing

| Input class | Rule | Default routing |
| --- | --- | --- |
| Clean native/vector PDF or static SVG with genuine visible paths | Preserve existing geometry, avoid unnecessary tracing/rebuild; validate and re-export safely for requested format | Automated structural preflight and preview |
| Simple flat-color raster logo, sharp geometry, adequate source | Trace using an appropriate tested preset; compare output to the source | Candidate, QA; eligible for auto-preview only if hard checks pass |
| Blurry/jagged, low-resolution text logo | Cleanup may aid recognition but cannot recreate real missing detail; manual geometric/text reconstruction if trace deforms shape | Needs review |
| Photograph, gradient, shading, metallic texture or complex artwork | Do not force flat-color vectorization or represent a raster embedded in vector container as fully vector; retain raster if suitable or quote authorized manual recreation | Needs review |
| Logo on a shirt, sign, product mockup, image with shadows/background/perspective | Never trace the entire mockup; isolate or request clean artwork. Perspective/occlusion may make faithful reconstruction impossible | Needs review |
| Existing SVG/PDF with embedded raster | Determine actual visible object types, preserve any native paths; if required, process the embedded raster separately as authorized | Needs review unless valid intended mixed output |
| Damaged, malicious, encrypted, empty or unsafe file | No output release; quarantine or ask for clean source | Blocked |

Use file signatures and decoded content, not filename or extension. PNG/JPG may provide reference pixels. SVG/PDF import is subject to strict safe parsing, embedded-image/font checks and actual renderer compatibility. AI/EPS/DXF are not enabled until validated. Do not treat a white artboard as printed white ink.

## 3. Native geometry and fidelity rules

From the existing PIOT truth document: use precise native shapes and transforms for straight edges, alignment, symmetry, proportional circles and rounded rectangles. Use Pen paths only for appropriate custom curves. Rebuild lettering with the exact font and outline where appropriate; avoid tracing blurry letter edges. Image Trace + Simplify previously created waviness, fringes and rounded corners where straight lettering was intended. Higher PNG resolution did not repair flawed geometry.

For every logo:
- Preserve the brand mark's proportions, composition, internal spacing, line weights, angular corners, symmetry where intended, curves, aligned baselines and the meaning of negative space.
- Avoid blanket simplify, smoothing, rounding, rescaling, or stretching. Remove stray specks only when clearly accidental. Fine line and gap thickness are evaluated against the actual intended size and vendor limits, not arbitrary universal point values.
- For type, keep spelling, punctuation, number glyphs, capitalization, weight, alignment, kerning and spacing. Exact licensed font where available; do not silently substitute. If exact font is unknown, request source, retain genuine vector outline, or route for human reconstruction/approval. Outlines generated from the exact authorized type can be used in print production derivatives; preserve editable source whenever possible.
- Closed paths and correct fill rules for cut vinyl/engraving/laser are checked according to vendor. Overlapping paths, compounded holes, open curves and strokes must comply with the specific process. Don't blindly union paths or remove overlaps needed for genuine color/knockout structure.
- Use transforms for exact dimensions, not eyeballed alignment. No odd clipping, hidden duplicates, empty paths, accidental print background, or off-artboard objects. Artboard fits actual artwork when output requirements don't specify page geometry or bleed.
- Compare at high zoom AND intended imprint size against reference; independently rasterize original and candidate at matching aspect ratio. Visual differences, perceptual checks and AI hints may flag fidelity issues but do not establish accuracy. Critical text, mark and color changes require a human to confirm or correct.

## 4. Color and transparency

- Preserve source/approved brand colors and color count; any reduction, single-color transformation or reversal must be an explicit job option, not a side effect of vectorization.
- Distinguish transparent background, actual printed white, intentional white ink/underbase, knockout/negative space, non-printing artboard, and opaque white fills. Never globally remove white or background elements; check both dark and light backgrounds and alpha channels. If intent is ambiguous, ask for approval.
- Do not invent Pantone values from approximate RGB/CMYK. For a specified PMS/spot color, obtain the actual approved reference and printer color requirements. Avoid color fringe and alias-derived traces; maintain flat intended color geometry.
- Keep master profile/spot information where possible. Conversion to RGB/CMYK or spot separations is a distinct service after the printer specifies process and profile. Exact color matching is not guaranteed by a screen preview.
- An intentional background, white underbase, semi-transparent elements, gradients, and raster-only effects should be clearly identified so the downstream process can make a correct decision.

## 5. Existing automation — reuse, not replacement

The December 22 prior audit observed the following in archived PIOT v24/v25 automation. Current installed Mac commands and any additional AI quality controller must be inventoried read-only before enabling Ditto. The existing pipeline remains authoritative for PIOT.
- PIOT has a downloaded job envelope with IDs/revisions and pairing; local watcher isolates native working files and fingerprints jobs. Ditto will use its own scoped queue, identity, staging paths, versioning and lease/checksum contract; never use PIOT's watcher, job folder, account or local return ticket.
- Archived PhotoCraft cleanup called an unsharp-mask filter for some inputs. Exact recipe settings remain in the private operational reference. Preserve the tested recipe as a baseline, not blanket settings. If cleanup changes logos/text or creates artifacts, revert to original and route review. Upscaling sharpness is not reconstructed detail.
- Archived VectorCraft CLI used safe-mode tracing and expansion, preflight, native .vectorcraft and vector PDF/SVG output. Exact recipe settings remain in the private operational reference. These settings must be verified for the installed app and selected per source type; do not assume six colors for all artwork. Preserve existing valid vectors rather than trace again.
- Complex cases were reviewed/rebuilt using native geometry; staff opened native files, inspected, exported proof, and published through PIOT's existing approval/return path. Preserve those review concepts but keep Ditto-specific jobs, proofs and output storage independently scoped.
- Historical return checks addressed image tags, stale files and aspect ratio but were not comprehensive vector/visual fidelity validation. Add stricter visible geometry, safe parse, embedded raster detection, exact native reopening and color/shape checks before release. Do not remove existing checks or label historical heuristic classification as a verified AI approval.

No Ditto command should start if a verified read-only resource check indicates PIOT is using the app or a shared resource. If noninteractive/exclusive execution cannot be proven, use supervised processing or separate Mac/service identity. No inbound public Mac port. Worker starts with concurrency one and separate pause controls. Block submissions from automatic processing when unsupported rather than creating fake success files.

## 6. Technical QA after export

| Check | Required evidence / action |
| --- | --- |
| Safe import | Reject hostile/active/external markup, suspicious fonts/attachments, broken files, excessive decoded sizes and unsafe paths. XML/PDF parsing and rendering in restricted scratch; limits and scanning required for public intake. |
| Genuine geometry | Valid independently parsed visible vector paths or primitives; nonempty rendered result, opacity/clip checks and object type inspection. Literal path tags alone do not establish visible vector. Embedded rasters flagged when pure vector is requested; inspect PDF image objects too. |
| Visual fidelity | Compare scaled and aligned source/result; inspect spelling, typography, ratios, straight edges, curve smoothness, fine details, intended fill count/colors and negative space. Check at target physical size. |
| Transparency/white | Confirm background and deliberate white shapes by dark/light comparison. Check edge halos, hidden fills, stray specks and opacity. |
| Print dimensions | Confirm final physical imprint dimensions and bleed/safe area only where applicable. Refer to print truth doc; use decoration-specific line/gap limits. |
| Cut/separation | Vendor-supplied cut path/layer, spot names, separations, underbase and registration checks where requested. Not generalized by vectorization. |
| Native master | Reopen final .vectorcraft where produced; geometry editable, not flattened raster. If native PhotoCraft output is offered, verify native save/reopen separately. |
| Export integrity | Verify actual format and file signatures, reopen with compatible independent parser/viewer, render comparison, save manifest-hash-bound proof. Do not rename a file to claim AI/EPS/PDF/DST compatibility. |
| Revision | Original immutable with checksum; export checksum, recipe/app version, selected product/print spec, operator decision and customer approval retained together. |

### Routing states
- **Blocked:** unsafe or unreadable source, missing artifact, fake/empty vector, serious mismatch, wrong format, wrong tenant, stale lease, missing required vendor spec for specialty process. No released production files.
- **Needs review:** uncertain input, visual/color mismatch, gradients/photos, blurry lettering, white/background ambiguity, suggested manual repair, potentially poor line quality, mixed art requiring clarification, or any manual/AI disagreement. Show the reason and source/result.
- **Candidate ready:** automated hard checks passed for the intended simple artwork. Offer preview without claiming human-reviewed print-ready.
- **Approved:** require actual checks and exact-version customer approval; separate human operator signoff for reviewed production jobs. Store immutable result/checksums. Clear wording must differentiate a structural pass from operator-verified output.

## 7. Outputs by use case

- General brand vectors: validated SVG and vector PDF, native editable .vectorcraft where available. PNG with alpha where useful.
- Print: vendor-approved PDF or other verified format, correct dimensions/bleed/safe zone when required, color and font requirements; see docs/PRINT_PRODUCTION_TRUTH.md.
- Apparel decoration: exact imprint dimensions, intended colors/white ink, transparent raster output where required; screen-print separations and embroidery digitizing are distinct specialty services.
- Cut vinyl/engraving: path closure, cut contour, fill/stroke and independent vendor tests required. Never assume all vector files are ready to cut.
- Embroidery: use vector as reference only; actual stitch files need dedicated digitizing, equipment format and sew-out validation. Never claim a vector is DST/PES.

## 8. Regression and release tests

At minimum: clean existing vector; flat two-color raster logo; black mark on transparent background; intended white ink; subtle negative holes; straight block lettering; thin strokes; curved symmetrical badge; low-res text; ornate gradients/photo; mockup; SVG containing raster; PDF containing raster; malicious markup; hidden/invisible paths; malformed/empty file; aspect ratio mismatch; oversized input; multi-color palette; transparent PNG fringe; profile/spot color detection; true vector reopening; native master reopening; exact result approval and original preservation. Fixture corpus must be synthetic or customer-authorized. Compare with verified baseline and human review for ambiguous source, measure throughput and false-pass rates before enabling.

Sources (private workspace references, not published here): PIOT VectorCraft Artwork Truth Doc (Dec 18, 2026); File Vectorizor Phase 1 Blueprint (Dec 22, 2026), prior archived worker audit. No PIOT code or files copied to this public Git repository. This document is a proposed versioned policy; current pilot vectorization is deliberately disabled until the actual local adapter/QA passes the tests above.
