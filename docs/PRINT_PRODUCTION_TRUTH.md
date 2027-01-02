# Ditto Production Standards — Artwork Studio truth document

**Version 1.1 • January 1, 2027 • Proposed policy for review**
This is a technical policy reference for Artwork Studio, the template compiler and local operator review. It documents existing Ditto generic catalog defaults and proposes production safeguards; it does not change live templates, current presets or PIOT. Vendor/product/job-specific specifications always supersede generic defaults. Do not advertise universal print readiness based on this document.

## 1. Rule priority and evidence

1. Exact printer/decorator, product/SKU, material, finished size, production method, finish, current vendor artwork template and revision.
2. Explicit confirmed job instructions that do not conflict with the vendor requirements.
3. Company-approved product preset (versioned, product-specific).
4. Authorized managing agency product preset (versioned, product-specific).
5. Ditto generic fallback for preview/preflight only. Human confirmation is required for unverified specialty products or conflicting specifications.

Store vendor name, SKU, specification URL or attached template hash, date checked, units, scale, trim dimensions, per-edge bleed, per-edge safe area, required PDF/profile, raster target, page count, orientation, finishing restrictions and approver. Unknown is not zero. Missing/conflicting critical specs -> Needs review, not passed. Never infer a vendor name or change an existing published template.

### Hierarchical preset customization (Artwork Studio)

Use the stock truth document defaults automatically, so ordinary users never need print production expertise. Resolve values field by field, with the following inheritance order from lowest to highest: Ditto truth defaults → exact stock product defaults → authorized agency preset → company preset → applicable verified printer/SKU constraints → one-time job values. A compatible one-time change wins over saved preferences; a proposed change that conflicts with a known printer requirement must be shown as Needs review and cannot auto-release. A strict vendor minimum does not reduce a more conservative agency/company safe margin or PPI target; an exact bleed requirement replaces an incompatible preference. Missing/unknown authority is not a confirmed specification.

- **Ditto defaults:** Maintain the baseline in a versioned ruleset. The customer can reset all overrides or individual fields to inherited defaults. Initial defaults are the existing product catalog values, including product-specific zero bleed.
- **Agency level:** Agency admins with permission can define named production profiles scoped to product families, sizes, vendor/SKU and finishing method. Authorized client workspaces inherit them without copying settings into every client or affecting unrelated companies. No existing PIOT preset or published template is changed.
- **Company level:** Company admins or authorized delegated brand/template admins may select or override the inherited agency profile for their own workspace. Changing a company default never changes the agency's other clients. The server checks both direct membership and exact delegated permission.
- **One-time job:** An authorized submitter starts with the resolved profile, can choose another eligible profile, and edit permitted fields for this job only. Show inherited field-level source and explicit custom values. Nothing is saved to company or agency preferences unless an authorized admin deliberately chooses the corresponding save action.
- **Vendor rule:** Store confirmed vendor/SKU requirements and source separately from generic preferences. Exact format, bleed, trim and marks must comply; minimum safe offsets and effective PPI can be exceeded. Conflicts are visible, held and resolved by correcting the spec/job or obtaining documented printer confirmation. A generic fallback or a user preference is never represented as a vendor-specific guarantee.
- **Controls:** Default simple form shows Product, finished size, bleed, safe zone, output and PPI; physical units toggle inches/mm, with a symmetric edge value by default and optional independent top/right/bottom/left. Advanced settings include page count/orientation, color mode/profile, crop marks, finishing allowances and vendor-specific constraints (only supported fields enabled). Show a live trim/bleed/safe-area diagram and the resulting finished vs overall dimensions, with per-edge origin indicators. Make “Use default”, “Change for this job”, “Save as company preset” and “Save as agency preset” unambiguous. Only permissioned users see persistent save options; changing settings does not modify approved originals.
- **Existing Ditto primitives:** The current repository already defines production_presets, save_ditto_preset and ditto_inherited, scoped by organization and template-management permissions. Reuse those contracts or an additive adapter after verifying exact access needs for Artwork Studio job submission. Do not add a conflicting second global preset store; do not grant template-edit permissions simply to allow artwork jobs. Vendor profiles and rule versioning need a scoped extension. Add history/version metadata instead of overwriting historical specifications.
- **Freeze on submission:** Resolve once on a trusted server, keep canonical units/inches internally and explicit zero per edge. Validate numeric values, usable safe area, profile applicability, role and client scope. Store immutable resolved values, field sources, preset/version IDs, vendor spec source and rule version/hash with the job and proof revision. An updated preset affects new jobs only; a queued or approved revision retains its frozen settings. A deliberate job correction creates a new revision and preview, and existing linked templates remain untouched.
- **Local operator:** See the exact approved resolved settings and sources along with the artwork. No silent local override; record any correction, reason, reviewer and new revision. If a setting exceeds the installed recipe capability (e.g. asymmetric bleed, special finish, color profile), hold for review rather than silently dropping a field.
- **Implementation status:** An isolated reference resolver is tested for field-level inheritance, explicit zero, inches/mm, asymmetric edges, vendor conflicts and immutable snapshots. It is not yet connected to cloud preset selection, job submission, the Mac worker or production renderer. Current pilot renderer still only handles uniform bleed candidates.

### Existing catalog defaults (verified code, not proposed vendor standards)
Source: `assets/product-catalog.js` and `assets/production.js` (`stockProduct`) in Ditto's production baseline commit `aa520c50386f212d5aec3226972cf97905efb7f5`.

| Kind | Default per edge bleed | Default safe zone from trim | Raster target at final size | Output | Color setting |
| --- | ---: | ---: | ---: | --- | --- |
| Small print | 0.125 in | 0.125 in | 300 PPI | PDF | CMYK |
| Large format | 0.125 in | 0.5 in | 150 PPI | PDF | CMYK |
| Social/digital | 0 | Template-specific pixel inset; otherwise 0 | Exact pixel dimensions, not PPI | PNG (JPG optional) | sRGB |

Physical stock presets have marks off, auto-bleed enabled and one page by default. Folded presets may specify two sides and simple fold guides. Catalog overrides: letterhead, shipping label, and address label specify zero bleed; these do not imply every letterhead or label vendor prohibits bleed. These values are current stock settings and remain unchanged. CMYK is a current catalog setting; Artwork Studio must not silently convert unknown profiles or brand spot colors. Preview may preserve source pending vendor confirmation.

## 2. Geometry: definitions that must never be conflated

- **Trim:** Finished cut dimensions, width × height. This is the job size, never the enlarged artboard size.
- **Bleed:** Artwork beyond trim. Express each edge explicitly as top/right/bottom/left. Symmetric bleed b makes overall size (W+2b) × (H+2b). Asymmetric overall size is (W+left+right) × (H+top+bottom).
- **Safe zone:** Keep critical text, logos, QR codes, contact details and required marks **inside** trim by per-edge margins. Safe content area is (W−left−right) × (H−top−bottom), where margins are safe offsets, not bleed offsets. Background/edge-to-edge art may intentionally extend outside safe zone.
- **PDF TrimBox:** Finished size. **BleedBox:** Extends to include required bleed. **MediaBox:** Physical PDF page; may include extra printer mark/slug space. CropBox can alter what viewers display. Keep boxes coherent. Do not infer that matching MediaBox width alone establishes bleed. Detect rotated/custom/mismatched boxes; review rather than flattening blindly.
- **Finishing allowance:** Hems, seams, folds, mounting holes, pole pockets, pull-up cassette take-up, wraps, binding gutter, die cuts and overlap are separate from simple trim bleed. Do not reuse bleed numbers for these.
- 1 inch = 72 PDF points = 25.4 mm. 0.125 in = 9 pt = 3.175 mm; 0.0625 in = 4.5 pt = 1.5875 mm; 0.5 in = 36 pt = 12.7 mm. Convert once, preserve units, round display only. Do not assume 3 mm equals exactly 1/8 in.
- Auto-bleed must never enlarge the contents to cover extra space. Preserve trim coordinates/proportions, text and required safe zone; extend backgrounds/edge artwork only if fidelity can be maintained. Mirrored/photo extension is a candidate requiring review, not guaranteed production art. Do not stack bleed atop an existing bleed file.
- Marks: off by default. Add only if explicitly required; keep them outside BleedBox. Never include guides, dieline reference overlays, or non-printing instructions in final ink artwork unless the vendor specifically requires those as separate production separations.

### Geometry examples (generic defaults, dimensions in inches)
| Product | Trim | Per-edge bleed | Overall without marks | Safe area |
| --- | --- | ---: | --- | --- |
| Business card | 3.5 × 2 | 0.125 | 3.75 × 2.25 | 3.25 × 1.75 |
| Postcard | 4 × 6 | 0.125 | 4.25 × 6.25 | 3.75 × 5.75 |
| Flyer | 8.5 × 11 | 0.125 | 8.75 × 11.25 | 8.25 × 10.75 |
| Rack card | 4 × 9 | 0.125 | 4.25 × 9.25 | 3.75 × 8.75 |
| Yard sign | 24 × 18 | 0.125 | 24.25 × 18.25 | 23 × 17 |
| Sign rider | 24 × 6 | 0.125 | 24.25 × 6.25 | 23 × 5 |
| Poster | 24 × 36 | 0.125 | 24.25 × 36.25 | 23 × 35 |

Actual vendor example: 4over Rectangle Business Cards lists **0.125 in total additional dimension, 0.0625 in on each edge**, not 0.125 per edge. For 3.5 × 2 trim, this yields 3.625 × 2.125 overall. Use current exact SKU template and safe guide, not Ditto's generic fallback. Do not infer its safe margin from its bleed figure. Source: [4over Rectangle Business Cards](https://4over.com/rectangle-business-cards), checked Jan 1, 2027.

## 3. Product-specific decision matrix

The first three numbers in each row are provisional Ditto generic checks (per-edge bleed / per-edge safe / final PPI). A vendor template can override all three. For special finishes or unknown product restrictions, the automation must ask for the template and hold the job for review.

| Family / examples | Baseline bleed | Baseline safe | Raster target | Special production checks |
| --- | ---: | ---: | ---: | --- |
| Business, appointment, loyalty and standard rectangle cards | 0.125 in | 0.125 in | 300 PPI | Front/back orientation, corner radius, small type, QR readability, card stock/finish. Match exact printer template. |
| Flyers, sell sheets, rack cards, bookmarks, flat menus, posters 11 × 17 | 0.125 in | 0.125 in | 300 PPI | Flat trim, sides, legibility and rich black/ink/profile requirements. |
| Postcards, invitations, thank-you cards | 0.125 in | 0.125 in | 300 PPI | Mailing address, indicia, barcode and postal clear zones if mailed; direct mail must be independently checked. |
| Letterhead, shipping and address labels without full bleed | 0 in existing preset | 0.125 in | 300 PPI | Confirm whether full bleed, printer non-printable margins, stock, label machine specs and barcode requirements apply. |
| Envelopes | Confirm vendor (generic current 0.125) | Confirm vendor | 300 PPI | Flap, windows, seams, address/indicia, press limits. Do not apply bleed automatically. |
| Brochures / bi-, tri-, Z-fold / folded cards | 0.125 in on outside trim | 0.125 in near trim/folds as generic | 300 PPI | Flat size and side orientation, exact fold positions, panel widths, roll-fold compensation, inside/outside artwork. Equal thirds are guidance only, not a guaranteed fold template. |
| Booklets, catalogs, magazines | 0.125 in outside trim | 0.125 in generic; confirm gutter | 300 PPI | Page count/order, binding, creep, spine, cover stock, single pages vs spreads, different inner/outer bleed. Vendor template required for imposition/gutter/spine. |
| Door hangers, presentation folders, table tents, packaging | Vendor template required | Vendor dieline/safe area required | 300 PPI generic | Cutouts, slits, scores, glue/flap panels; never invent dieline or change fold/cut registration. |
| Stickers/labels: rectangle, circle, custom contour | 0.125 in generic starting point; vendor template required | 0.125 in generic starting point; vendor cut inset required | 300 PPI | Exact cut path: named spot layer/line/offset per vendor. Keep die cut separate, no accidental print, hole or corner cutout restrictions. |
| Yard signs, real estate riders, A-frame inserts, rigid boards | 0.125 in generic | 0.5 in generic | 150 PPI | Exact sign/rider dimensions, finishing holes/frames, corners and two-sided orientation. Use printer spec if no bleed or different amount. |
| Flat large posters, foam board, mounted graphics | 0.125 in generic | 0.5 in generic | 150 PPI | Trim vs visible area, mounting/cutting; close viewing may require higher resolution. |
| Vinyl banners and flags | Vendor required (generic preview 0.125) | Vendor required (generic preview 0.5) | 150 PPI generic | Hem, seam, grommets, pockets, double-sided orientation, visible vs cut size; do not assume generic safe margin accommodates finishing. |
| Retractable banners | Vendor-specific | Vendor-specific | 150 PPI generic | Hardware/cassette nonvisible top/bottom area and actual graphic dimensions; choose exact model/template. |
| Trade-show fabric/display/backdrops | Vendor-specific | Vendor-specific | 150 PPI generic | Tension, wrap, seams, pole pockets, visible area, stretch compensation; exact template required. |
| Window, wall, floor graphics; wraps | Vendor-specific | Vendor-specific | 150 PPI generic | Panel overlaps, installation allowance, contour cuts, surface contours, white ink, transparency, reversal/adhesive side. |
| Vehicle magnets | 0.125 in generic | 0.5 in generic | 150 PPI | Exact rounded corner, mount dimensions and material constraints; confirm printer. |
| Apparel: DTF/DTG | No general page bleed | Decoration area, not trim safe zone | Vendor-specific print-size PPI | Transparent backgrounds where requested, intentional white ink, actual imprint dimensions, fine detail/alpha halo; do not upscale and claim detail restored. |
| Screen print | No general page bleed | Vendor-specific imprint area | Prefer suitable vector | Confirm spot inks, separations, underbase, halftones, stroke/gap, trapping, registration; no generic thresholds without specs. |
| Embroidery | Not applicable | Vendor hoop/imprint area | Vector/reference only; stitch file is separate | Confirm decoration dimensions, thread colors, actual stitch-file support and sew-out. Vector conversion is not digitizing. |
| Promotional imprint, pad print, engraving, vinyl cut | Usually no page bleed; confirm | Exact imprint/cut area | Vendor-specific | Material/ink constraints, closed paths, one-color vs multi-color, minimum line/gap, reversals. |
| Social/digital artwork | 0 | Pixel template / platform-specific | Exact px, not PPI | sRGB, actual pixel dimensions, aspect ratio, no print marks; check device/platform cropping and overlays. |

### Important vendor examples
- Adobe's general print guidance describes 0.125 in (approximately 3 mm) bleed as a typical value and tells designers to confirm with the print provider: [Adobe print bleed and slug areas](https://helpx.adobe.com/indesign/desktop/print/page-set-up-and-printer-marks/print-bleed-and-slug-areas.html).
- Signs.com's retractable banner specification illustrates model-specific visible area: e.g. its 33 × 81 in standard graphic has a 33 × 77 in visible area; the additional hardware-related material is specified by that vendor. This is not a generic 4 in allowance for all retractables. [Signs.com retractable banners](https://www.signs.com/retractable-banners/).
- Signs.com's banner printing guide describes 150–300 DPI depending on viewing distance and size; use this only as context, not a SKU requirement. [Signs.com banner file preparation](https://www.signs.com/blog/how-to-prepare-files-for-banner-printing-a-quick-guide/).
- USPS provides EDDM size validation, addressing and indicia requirements. The printing safe zone alone cannot establish mailing eligibility. Use current USPS guidance and the mail provider's template. [USPS EDDM](https://www.usps.com/business/every-door-direct-mail.htm).

## 4. Resolution and artwork fidelity

- Measure **effective PPI at final intended output size**. For a raster covering WxH inches, PPI is pixels divided by inches on each axis; use the lower relevant value. For placed/rotated/resized raster objects, derive effective size from the actual transformation. E.g. 900 px / 3 in = 300 PPI; 900 px / 6 in = 150 PPI. A raster that covers only part of a page must be measured at that placed size, not the entire page.
- Large-format artwork submitted at an agreed fraction of final scale requires scale-aware preflight: a 1:10 file at 1,000 PPI becomes 100 PPI at final size. Never guess scale from unusually small PDF dimensions.
- 300 PPI small print and 150 PPI large-format are internal targets. Flag lower values; determine severity from printer-specific limit, viewing distance and artifact type. Vector paths do not have a raster PPI. Very fine strokes, raster text, photos and transparency need visual testing. Increasing DPI metadata alone changes no pixel detail.
- A genuine vector must contain usable visible vector paths/text outlines, not a flat raster embedded in SVG/PDF. Check output rendering and fidelity to the original, especially tiny type, fine lines and negative space. Preserve deliberate white shapes, brand marks and color relationships.
- When artwork is unsuitable to repair faithfully, block automatic release and request artwork or operator correction.

## 5. Color, fonts, export and special production layers

- Preserve immutable input and a separate editable master. Use printer-provided ICC/spot requirements and specified PDF standard; never silently substitute a profile. CMYK is often a process-print requirement but not every printer accepts the same CMYK values, RGB policies or PDF/X variant. A PDF with an output intent is not automatically a color conversion. [Adobe Output intents](https://helpx.adobe.com/acrobat/desktop/print-documents/manage-color-and-print-quality/output-intents-pdfs-acrobat-pro.html).
- Verify declared PDF/X compliance independently if required; ordinary PDF output is not claimed to be PDF/X. Check all page boxes; use accepted formats, proper compression and named output intent. [Adobe PDF settings](https://helpx.adobe.com/acrobat/desktop/create-documents/explore-advanced-conversion-settings/pdf-settings-overview.html).
- Check embedded licensed fonts; if exact font is missing, do not substitute silently. Outline on a derivative production file where the vendor demands outlines and licensing/rights permit, while preserving editable native source. Check text spelling, legibility and final glyphs visually.
- Rich black, total ink coverage, overprint, knockout, trapping, transparency flattening, spot colors, dieline/white-ink/foil/UV masks and separation names depend on the vendor; do not apply blanket CMYK recipes. Ensure mask/cut files match source dimensions, alignment and layer naming.
- Export vector SVG/PDF only if verified and supported; transparent PNG for raster decoration requirements when validated. EPS/AI and embroidery formats must be verified as real compatible outputs, not renamed placeholders.

## 6. Automated QA and operator decision

**Stop / hard fail:** unopenable, encrypted or damaged file; unsupported/unsafe markup; invalid final size/page count/boxes; missing required font for editable production; wrong required format; lost text or shifted/scaled trim artwork; missing required finishing template; confirmed noncompliant vendor spec; wrong tenant or stale approval.

**Needs review:** no vendor spec for specialized item, ambiguous trim/bleed, borderline resolution, white edge (may be intentional), mirrored extension, color/profile mismatch or unknowns, font embedding warnings, QR/barcode proximity, possible visual fidelity issue, finish requiring manual examination. Show actual findings, not a blanket pass. Operator records evidence and corrected revision.

**Ready for customer proof:** all applicable technical requirements met, original/candidate comparison inspected when required. A proof is not a warranty of vendor acceptance. Approve exact manifest hash and rule version. Corrections invalidate previous approval. Save approved result as a separate version in Brand Library; never replace original or linked templates automatically.

**Artwork Studio controls:** show selected preset, spec source and units, original/processed previews, actual vs target geometry and effective PPI, review requests, pause/resume, retry/cancel, and worker state. Store job-level recipe/profile version, timestamps, result hash and review decision. Separate live Ditto operator control from PIOT automation.

## 7. Versioning and rollout

- A production-rule update is a new reviewed version, not a mutation of old job specifications or published template settings.
- Add machine-readable profiles only after review of authoritative vendor-specific source materials. Reuse existing catalog values as defaults; keep vendor fields and approval provenance explicit. Never auto-fill unknown specialty restrictions with zero.
- Pilot tests must cover inch/mm/point conversion, symmetric/asymmetric bleed, exact 3.5 × 2 card and 4over example, pre-bled sources, marks, trim-preserving extension, 1:10 scaled print, portrait/landscape, embedded raster and DPI/PPI, missing font, white ink, spot color/cut path, holes/fold/gutter, banner hardware, mail clear zones and output reopening.
- The current local pilot implements limited PDF preflight and uniform bleed candidates using the existing renderer. It is not wired to the cloud, and does not yet enforce this entire truth document. VectorCraft/PhotoCraft, asymmetric bleed, special finishes and output standards require separate implementation and verification. Do not enable customer-facing options until their tests pass.
