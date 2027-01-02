"""Reference resolver for local Artwork Studio pilot.

Inputs are trusted, pre-authorized profile snapshots, not client-asserted
organization roles. Cloud access checking, persistence and actual renderer
integration are intentionally separate and not yet implemented.
"""
from copy import deepcopy
import math
from .queue import QueueError, canonical, checksum

EDGES = ("top", "right", "bottom", "left")
RULE_VERSION = "production-presets-v1"
SCOPES = ("stock", "agency", "company", "vendor", "job")
ALLOWED = {"bleed", "safe", "ppi", "color", "format", "crop_marks", "output_profile", "unit"}


def _number(v, label, lo, hi):
    if type(v) not in (int, float) or not math.isfinite(v) or not lo <= v <= hi:
        raise QueueError(f"Invalid {label}.")
    return float(v)


def _edge_patch(value, unit, label):
    """Scalar means all four edges. A mapping overrides only named edges."""
    factor = 1 if unit == "in" else 1 / 25.4
    if not isinstance(value, dict):
        value = {edge: value for edge in EDGES}
    if not value or set(value) - set(EDGES):
        raise QueueError(f"Invalid {label} edges.")
    return {edge: round(_number(v, label, 0, 24 / factor) * factor, 10)
            for edge, v in value.items()}


def _validated(patch):
    if not isinstance(patch, dict) or set(patch) - ALLOWED:
        raise QueueError("Invalid production preset settings.")
    unit = patch.get("unit", "in")
    if unit not in ("in", "mm"):
        raise QueueError("Use inches or millimeters.")
    fields = {}
    for key, value in patch.items():
        if key == "unit":
            continue
        if key in ("safe", "bleed"):
            fields[key] = _edge_patch(value, unit, key)
        elif key == "ppi":
            fields[key] = _number(value, "PPI", 36, 1200)
        elif key == "color":
            if value not in ("CMYK", "RGB", "Preserve", "Embedded"):
                raise QueueError("Invalid color mode.")
            fields[key] = value
        elif key == "format":
            if value != "pdf":
                raise QueueError("Pilot print preset supports PDF only.")
            fields[key] = value
        elif key == "crop_marks":
            if type(value) is not bool:
                raise QueueError("Crop marks must be on or off.")
            fields[key] = value
        elif key == "output_profile":
            if not isinstance(value, str) or not value.strip() or len(value)>160:
                raise QueueError("Invalid output profile reference.")
            fields[key] = value.strip()
    return fields


def resolve(kind, width, height, *, stock=None, agency=None, company=None, vendor=None, job=None):
    """Resolve settings and provenance without mutating any saved preset.

    Width/height are confirmed trim inches, separate from preference overrides.
    The selected vendor profile consists of verified applicable constraints.
    Vendor exact values (bleed, color/format, marks, profile) and minimum
    values (safe zone, effective PPI) govern output. A conflicting one-time
    override is returned for explicit review but may never auto-release.
    """
    if kind not in ("print", "large"):
        raise QueueError("Choose small print or large format.")
    width = _number(width, "trim width", .25, 196)
    height = _number(height, "trim height", .25, 196)
    defaults = {"bleed": .125, "safe": .5 if kind == "large" else .125,
                "ppi": 150 if kind == "large" else 300, "color": "CMYK",
                "format": "pdf", "crop_marks": False}
    result, provenance = {}, {}
    snapshots = {}
    vendor_fields = {}

    def apply(fields, scope):
        for key, value in fields.items():
            if key in ("bleed", "safe"):
                initial = result.setdefault(key, {})
                sources = provenance.setdefault(key, {})
                for edge, amount in value.items():
                    initial[edge] = amount
                    sources[edge] = scope
            else:
                result[key] = value
                provenance[key] = scope

    apply(_validated(defaults), "truth_default")
    for scope, patch in zip(SCOPES, (stock, agency, company, vendor, job)):
        if patch is None:
            continue
        raw = deepcopy(patch)
        validated = _validated(raw)
        snapshots[scope] = raw
        if scope == "vendor":
            vendor_fields = validated
            # A confirmed minimum must not lower an already stricter safe
            # margin/resolution preference. Exact requirements supersede
            # generic/internal settings until a job-level exception is proposed.
            for key in ("safe", "ppi"):
                if key not in validated:
                    continue
                if key == "ppi":
                    if result[key] > validated[key]:
                        validated = {k:v for k,v in validated.items() if k != key}
                else:
                    validated = {**validated, key:{edge:amount for edge,amount in validated[key].items()
                                                   if amount >= result[key][edge]}}
        apply(validated, scope)

    eps = 1e-8
    conflicts = []
    for key, expected in vendor_fields.items():
        if key == "safe":
            for edge, value in expected.items():
                if result[key][edge]+eps < value:
                    conflicts.append(f"Safe zone {edge} is below the verified printer minimum.")
        elif key == "bleed":
            for edge, value in expected.items():
                if abs(result[key][edge]-value)>eps:
                    conflicts.append(f"Bleed {edge} differs from the verified printer requirement.")
        elif key == "ppi":
            if result[key]+eps < expected:
                conflicts.append("Target PPI is below the verified printer minimum.")
        elif result.get(key) != expected:
            conflicts.append(f"{key} differs from the verified printer requirement.")
    safe = result["safe"]
    if safe["left"]+safe["right"]>=width or safe["top"]+safe["bottom"]>=height:
        raise QueueError("Safe zones leave no usable content area.")
    bleed = result["bleed"]
    result.update({"trim_inches":{"width":width,"height":height},
                   "overall_inches":{"width":round(width+bleed["left"]+bleed["right"],10),
                                     "height":round(height+bleed["top"]+bleed["bottom"],10)},
                   "safe_content_inches":{"width":round(width-safe["left"]-safe["right"],10),
                                          "height":round(height-safe["top"]-safe["bottom"],10)}})
    profile = {"rule_version":RULE_VERSION,"kind":kind,"values":result,"field_sources":provenance,
               "input_snapshots":snapshots,"vendor_conflicts":conflicts,
               "status":"needs_review" if conflicts else "settings_resolved"}
    profile["snapshot_hash"] = checksum(canonical(profile).encode())
    return profile
