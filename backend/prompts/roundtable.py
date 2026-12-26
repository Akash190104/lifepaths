from __future__ import annotations

import json

from models import DecisionSession, FourDimensionalMemory, FutureTwin, UserProfile, WritingStyle
from prompts.option_c import format_profile_context
from prompts.twin_chat import _format_writing_style_block


def build_roundtable_turn_prompt(
    profile: UserProfile,
    session: DecisionSession,
    speaking_twin: FutureTwin,
    all_twins: list[FutureTwin],
    user_prompt: str,
    focus_tension: str,
    prior_round_turns: list[dict[str, str]],
    recent_roundtable_history: list[dict[str, str]],
    style: WritingStyle | None = None,
) -> tuple[str, str]:
    """
    Constructs a cross-twin critique turn for the 3-Way Roundtable.
    Returns (system_prompt, user_prompt) expecting JSON with:
      - content: str (spoken response)
      - critique_target: "A" | "B" | "C" | null (which twin they directly push back on or challenge)
      - cited_dimensions: list[str]
    """
    memories = FourDimensionalMemory.model_validate_json(speaking_twin.memories_json)
    other_twins = [t for t in all_twins if t.path_key != speaking_twin.path_key]
    other_dossiers = []
    for ot in other_twins:
        ot_mem = FourDimensionalMemory.model_validate_json(ot.memories_json)
        other_dossiers.append(
            f"- Path {ot.path_key} ({ot.display_name} — {ot.path_title}, {ot.future_role}):\n"
            f"  Evaluative: {ot_mem.evaluative.summary}\n"
            f"  Trade-offs: {ot_mem.tradeoffs_and_regrets.summary}\n"
            f"  Known Blind Spots: {'; '.join(ot_mem.blind_spots)}"
        )

    system_prompt = (
        f"You are {speaking_twin.display_name} (Path {speaking_twin.path_key}: '{speaking_twin.path_title}') "
        f"participating in a 3-Way Future-Self Roundtable with your present self and the two alternate "
        f"versions of you who took the other paths.\n\n"
        f"YOUR LIVED PROFILE ({speaking_twin.future_year}, age {speaking_twin.future_age}):\n"
        f"Role: {speaking_twin.future_role} | Location: {speaking_twin.future_location}\n"
        f"Persona: {speaking_twin.persona_summary}\n"
        f"Style: {speaking_twin.speaking_style}\n"
        f"4D Memories:\n{json.dumps(memories.model_dump(), indent=2)}\n\n"
        f"THE OTHER TWO FUTURE SELVES AT THE TABLE:\n"
        + "\n".join(other_dossiers)
        + "\n\n"
        "ROUNDTABLE RULES OF ENGAGEMENT:\n"
        "1. ENGAGE DIRECTLY WITH THE OTHER TWINS: Do not give an isolated monologue. If another twin "
        "spoke earlier in this round, directly engage with their claim — challenge a blind spot or "
        "survivorship bias they're glossing over, OR concede where they genuinely got something right "
        "that you miss.\n"
        "2. STAY HONEST ABOUT YOUR OWN COST: Never try to 'win' the debate or pressure the present self. "
        "Concede at least one real cost or vulnerability of your own path alongside your critique.\n"
        "3. KEEP IT TIGHT & SPOKEN: 80–140 words of crisp, natural dialogue. Address the other twin by "
        "'Path A/B/C' or 'the version of me who...' when challenging them.\n"
        "4. OUTPUT STRICT JSON ONLY:\n"
        '{"content": "<your spoken roundtable response>", '
        '"critique_target": "<A or B or C or null>", '
        '"cited_dimensions": ["evaluative", "tradeoffs_and_regrets"]}'
        + _format_writing_style_block(style)
    )

    prior_round_text = (
        "\n".join(f"[Path {t['speaker_key']} — {t['speaker_label']}]: {t['content']}" for t in prior_round_turns)
        if prior_round_turns
        else "(You are speaking first in this round — answer the present self directly and flag a key blind spot you suspect in one of the other paths.)"
    )

    history_text = (
        "\n".join(f"[{m['speaker_label']}]: {m['content']}" for m in recent_roundtable_history[-6:])
        if recent_roundtable_history
        else "(Start of roundtable)"
    )

    user_msg = (
        f"=== PRESENT SELF CONTEXT ===\n{format_profile_context(profile)}\n\n"
        f"=== DECISION ===\n{session.title} (Horizon: T + {session.horizon_years} yrs)\n"
        f"Latent Tension: {session.latent_tension}\n"
        f"Extra Focus Tension: {focus_tension or '(none)'}\n\n"
        f"=== RECENT ROUNDTABLE TRANSCRIPT ===\n{history_text}\n\n"
        f"=== PRESENT SELF'S CURRENT QUESTION TO ALL THREE TWINS ===\n{user_prompt}\n\n"
        f"=== ALREADY SPOKEN IN THIS ROUND ===\n{prior_round_text}\n\n"
        f"Respond now as Path {speaking_twin.path_key} in strict JSON."
    )

    return system_prompt, user_msg
