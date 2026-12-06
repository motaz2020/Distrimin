"""Keyword routing: a request that matches a deterministic agent must not also run the LLM agent.

Managers and sales reps get only the deterministic agents. Retailer users are
unchanged for now (routing, inventory and pricing refuse them; tracked separately).
"""

from __future__ import annotations

import pytest

from app.auth.enums import RoleName
from app.chat.enums import AgentSlug, ChatMode
from app.orchestration.graph import _state_intent

FORECASTING = AgentSlug.FORECASTING.value
INVENTORY = AgentSlug.INVENTORY.value
ROUTING = AgentSlug.ROUTING.value
PRICING = AgentSlug.PRICING.value
RETAILER = AgentSlug.RETAILER.value


def _state(message: str, role: RoleName, **extra: object) -> dict:
    return {
        "mode": ChatMode.AUTOMATIC.value,
        "user_message": message,
        "principal": {"principal_user_id": "00000000-0000-0000-0000-000000000001", "role": role.value},
        **extra,
    }


@pytest.mark.parametrize("role", [RoleName.MANAGER, RoleName.SALES_REP])
@pytest.mark.parametrize(
    ("message", "expected"),
    [
        ("Plan delivery routes for today's orders.", [ROUTING]),
        ("Review pricing for all products.", [PRICING]),
        ("Check stock for my products", [FORECASTING, INVENTORY]),
        ("Forecast demand for product orders next month", [FORECASTING]),
    ],
)
def test_deterministic_match_does_not_start_the_retailer_agent(
    role: RoleName, message: str, expected: list[str]
) -> None:
    assert _state_intent(_state(message, role)) == expected  # type: ignore[arg-type]


@pytest.mark.parametrize("role", [RoleName.MANAGER, RoleName.SALES_REP, RoleName.RETAILER])
def test_retailer_only_questions_still_go_to_the_retailer(role: RoleName) -> None:
    assert _state_intent(_state("What is the returns policy?", role)) == [RETAILER]  # type: ignore[arg-type]
    assert _state_intent(_state("What is the small-order fee?", role)) == [RETAILER]  # type: ignore[arg-type]


def test_retailer_users_are_unchanged_for_now() -> None:
    state = _state("Review pricing for all products.", RoleName.RETAILER)
    assert _state_intent(state) == [PRICING, RETAILER]  # type: ignore[arg-type]


def test_remember_command_and_direct_mode_are_unchanged() -> None:
    remember = _state("remember that I prefer pricing reports on Monday", RoleName.MANAGER)
    assert _state_intent(remember) == [RETAILER]  # type: ignore[arg-type]
    direct = _state(
        "Review pricing for all products.",
        RoleName.MANAGER,
        mode=ChatMode.DIRECT.value,
        selected_agent=RETAILER,
    )
    assert _state_intent(direct) == [RETAILER]  # type: ignore[arg-type]
