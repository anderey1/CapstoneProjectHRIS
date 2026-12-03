"""Canonical RPMS / IPCRF rating and promotion eligibility calculations."""
from django.db.models import F

QUALITY_WEIGHT = 0.4
BEHAVIOR_WEIGHT = 0.3
PUNCTUALITY_WEIGHT = 0.3
PROMOTION_THRESHOLD = 4.0


def compute_rpms_score(punctuality, quality, behavior):
    """Return weighted RPMS score (0.4 quality, 0.3 behavior, 0.3 punctuality) or None."""
    if any(v is None for v in (punctuality, quality, behavior)):
        return None
    try:
        weighted = (
            float(quality) * QUALITY_WEIGHT
            + float(behavior) * BEHAVIOR_WEIGHT
            + float(punctuality) * PUNCTUALITY_WEIGHT
        )
    except (TypeError, ValueError):
        return None
    return round(weighted, 2)


def is_promotion_eligible(punctuality, quality, behavior):
    score = compute_rpms_score(punctuality, quality, behavior)
    return score is not None and score >= PROMOTION_THRESHOLD


def rpms_score_annotation():
    """ORM expression matching compute_rpms_score for queryset filtering and summaries."""
    return (
        F('quality_score') * QUALITY_WEIGHT
        + F('behavior_score') * BEHAVIOR_WEIGHT
        + F('punctuality_score') * PUNCTUALITY_WEIGHT
    )
