from __future__ import annotations

import json

from models import OptionCSynthesisResult, UserProfile


def format_profile_context(profile: UserProfile) -> str:
    values = ", ".join(profile.core_values) if profile.core_values else "(not specified)"
    return (
        f"Name: {profile.name or 'The user'}\n"
        f"Current Age: {profile.age}\n"
        f"Location: {profile.location or '(not specified)'}\n"
        f"Current Role: {profile.current_role or '(not specified)'}\n"
        f"Core Values: {values}\n"
        f"Life Story:\n{profile.life_story or '(minimal background provided)'}\n\n"
        f"Key Relationships & Commitments:\n{profile.key_relationships or '(not specified)'}\n\n"
        f"Fears, Risks & Hard Constraints:\n{profile.fears_and_constraints or '(not specified)'}\n\n"
        f"Long-Term Aspirations:\n{profile.aspirations or '(not specified)'}"
    )


def build_option_c_prompt(
    profile: UserProfile,
    title: str,
    context: str,
    horizon_years: int,
    option_a_title: str,
    option_a_description: str,
    option_b_title: str,
    option_b_description: str,
) -> tuple[str, str]:
    """Returns (system_prompt, user_prompt) for Domain Classification + Novel Option C synthesis."""
    schema_json = json.dumps(OptionCSynthesisResult.model_json_schema(), indent=2)

    system_prompt = (
        "You are a decision-architecture researcher inspired by Poonsiriwong et al. (MIT Media Lab), "
        "'Simulating Life Paths with Digital Twins.' Your job is to expand a person's choice space "
        "by uncovering the deeper latent value tension behind a binary A-vs-B dilemma and synthesizing "
        "a genuinely novel, realistic third life path (Option C).\n\n"
        "STRICT DESIGN RULES:\n"
        "1. NEVER propose a lazy 50/50 compromise (e.g., 'do Option A part-time and Option B on weekends' "
        "or 'try A for 6 months then switch to B').\n"
        "2. Diagnose the LATENT VALUE TENSION underneath A vs. B using the person's Life Story, values, "
        "relationships, and constraints (e.g., 'intellectual autonomy vs. financial security', "
        "'rootedness near family vs. frontier institutional ambition', 'deep craft vs. broad leverage').\n"
        "3. Synthesize a concrete, realistic, non-obvious Option C that reframes the problem along a "
        "different axis (e.g., changing the institutional vehicle, sequencing, geography, medium, or "
        "stakeholder model) so it honors the user's deeper values while still carrying its OWN genuine, "
        "non-trivial risks and trade-offs (no magical unicorn fantasy).\n"
        "4. Respect the chosen time horizon (T + N years) so Option C is concretely actionable now and "
        "plausibly compounding over N years.\n"
        "5. Output ONLY valid JSON conforming strictly to the requested schema — no markdown fences, "
        "no commentary outside JSON."
    )

    user_prompt = (
        f"=== PERSON'S LIFE STORY & CONTEXT ===\n"
        f"{format_profile_context(profile)}\n\n"
        f"=== PENDING DECISION (HORIZON: T + {horizon_years} YEARS) ===\n"
        f"Decision Title: {title}\n"
        f"Situation & Stakes:\n{context or '(none provided)'}\n\n"
        f"Option A: {option_a_title}\n"
        f"Details: {option_a_description or '(none provided)'}\n\n"
        f"Option B: {option_b_title}\n"
        f"Details: {option_b_description or '(none provided)'}\n\n"
        f"Return a single JSON object matching this exact JSON Schema:\n"
        f"{schema_json}"
    )

    return system_prompt, user_prompt
