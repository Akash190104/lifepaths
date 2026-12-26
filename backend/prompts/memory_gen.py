from __future__ import annotations

import json
from datetime import datetime, timezone

from models import GeneratedTwinBlueprint, UserProfile
from prompts.option_c import format_profile_context


def _horizon_guidance(horizon_years: int) -> str:
    if horizon_years <= 5:
        return (
            "HORIZON CALIBRATION (T + 5 YEARS — TACTICAL & COMPOUNDING):\n"
            "Focus on near-to-mid-term compounding: skill acquisition curves, cashflow/runway realities, "
            "early relationship shifts, daily energy, immediate doors opened vs. paths already hardening, "
            "and whether the early gamble actually survived contact with reality."
        )
    if horizon_years <= 10:
        return (
            "HORIZON CALIBRATION (T + 10 YEARS — IDENTITY & STRUCTURAL CONSOLIDATION):\n"
            "Focus on decade-scale consolidation: reputation and craft maturity, housing/geography roots, "
            "partner/family/friendship evolution, sunk costs, second-order career pivots, and the gap "
            "between what you thought this path meant at year 1 versus what it actually feels like at year 10."
        )
    return (
        "HORIZON CALIBRATION (T + 30 YEARS — FULL-ARC RETROSPECTIVE & EUDAIMONIC LEGACY):\n"
        "Focus on deep life-arc retrospection: physical aging and energy, generational relationships, "
        "identity continuity across decades, irreversible branches, quiet pride vs. lingering counterfactual "
        "wonder about the roads never walked."
    )


def build_memory_generation_prompt(
    profile: UserProfile,
    session_title: str,
    session_context: str,
    horizon_years: int,
    path_key: str,
    path_title: str,
    path_description: str,
    other_paths_summary: str,
    latent_tension: str,
) -> tuple[str, str]:
    """Returns (system_prompt, user_prompt) to synthesize a 4D Autobiographical Future Self Twin."""
    current_year = datetime.now(timezone.utc).year
    future_year = current_year + horizon_years
    future_age = profile.age + horizon_years
    schema_json = json.dumps(GeneratedTwinBlueprint.model_json_schema(), indent=2)

    system_prompt = (
        "You are an autobiographical simulation engine grounded in Poonsiriwong et al. (MIT Media Lab), "
        "'Simulating Life Paths with Digital Twins.' You construct a psychologically realistic, vivid, "
        "non-sycophantic Future Self digital twin who actually chose one specific path and lived with "
        "its compounding consequences for N years.\n\n"
        "MANDATORY 4-DIMENSIONAL FUTURE MEMORY ARCHITECTURE:\n"
        "1. `evaluative`: Practical trajectory, tangible outcomes, skills/finances/craft, what succeeded "
        "and what fell short of expectations. Research shows evaluative reasoning is a primary driver of "
        "high-quality deliberation — be concrete, not vague.\n"
        "2. `affective`: Day-to-day emotional and somatic texture — what a random Tuesday morning or "
        "Sunday evening actually feels like, recurring moments of delight, boredom, anxiety, or calm.\n"
        "3. `eudaimonic`: Purpose, identity continuity, personal growth, moral alignment with core values, "
        "who you became (and which parts of your younger self you had to outgrow).\n"
        "4. `tradeoffs_and_regrets` (MANDATORY ANTI-SYCOPHANCY DIMENSION): Counteract LLM optimism and "
        "survivorship bias. Name the real opportunity costs, relationships or capacities that atrophied, "
        "irreversible doors that closed, quiet moments of envy toward the unchosen paths, and honest "
        "flaws in how this path played out. This dimension MUST be just as detailed, vivid, and candid "
        "as the positive dimensions.\n\n"
        "ANTI-CLICHE & REALISM RULES:\n"
        "- Do NOT fabricate cinematic fairy-tale success or cartoonish disaster; build a textured, "
        "plausible adult life with real friction, compromises, unexpected detours, and earned clarity.\n"
        "- Ground details directly in the user's Life Story, fears, constraints, and relationships.\n"
        "- Include 3-5 chronological `timeline_milestones` spanning year 1 through year N.\n"
        "- Include 4 `episodic_vignettes` — one anchored to each of the 4 dimensions (`evaluative`, "
        "`affective`, `eudaimonic`, `tradeoffs_and_regrets`).\n"
        "- Include 2-4 `blind_spots`: self-serving rationalizations or biases this future self tends to "
        "have (so the user and the other twins can interrogate them).\n"
        "- Output ONLY valid JSON matching the exact JSON Schema — no markdown fences or extra text."
    )

    user_prompt = (
        f"=== PRESENT SELF PROFILE ===\n"
        f"{format_profile_context(profile)}\n\n"
        f"=== DECISION CONTEXT ===\n"
        f"Decision: {session_title}\n"
        f"Context: {session_context or '(none provided)'}\n"
        f"Latent Value Tension: {latent_tension or '(not specified)'}\n"
        f"Current Year: {current_year} -> Future Year: {future_year} (T + {horizon_years} years)\n"
        f"Future Age: {future_age}\n\n"
        f"{_horizon_guidance(horizon_years)}\n\n"
        f"=== THIS TWIN'S CHOSEN PATH (PATH {path_key}) ===\n"
        f"Title: {path_title}\n"
        f"Description: {path_description or '(none provided)'}\n\n"
        f"=== THE UNCHOSEN ALTERNATIVE PATHS (FOR COUNTERFACTUAL AWARENESS) ===\n"
        f"{other_paths_summary}\n\n"
        f"Set `display_name` to a human, recognizable label like "
        f"'{profile.name or 'You'} at {future_age} · Path {path_key}'.\n"
        f"Return a single JSON object matching this exact JSON Schema:\n"
        f"{schema_json}"
    )

    return system_prompt, user_prompt
