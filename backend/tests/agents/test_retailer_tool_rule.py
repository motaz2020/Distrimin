"""Product questions must go through lookup_product; tool calls are logged safely.

No real LLM: the ScriptedProvider only records what is sent. These tests check the
prompt and the log line, not that a real model obeys the rule.
"""

from __future__ import annotations

import logging

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.base import AgentRequest
from app.agents.retailer.agent import (
    TOOL_LOG_VALUE_MAX,
    RetailerAgent,
    loggable_tool_args,
)
from app.auth.dependencies import Principal
from app.auth.enums import RoleName
from app.core.config import Settings
from app.llm import LLMResponse, LLMToolCall

from tests.agents.test_retailer_agent import FakeStore, ScriptedProvider
from tests.conftest import make_user

LOOKUP_RULE = (
    "For any question about a product's price, unit, stock or availability, always "
    "call lookup_product first. Never say a product was not found unless "
    "lookup_product was called and returned nothing."
)


async def _manager(session: AsyncSession, seeded, email: str) -> Principal:  # type: ignore[no-untyped-def]
    user = await make_user(session, seeded, RoleName.MANAGER, email)
    return Principal(user_id=user.id, email=user.email, role=RoleName.MANAGER)


@pytest.mark.asyncio
async def test_system_prompt_sent_to_the_model_has_the_lookup_rule(
    session: AsyncSession, seeded
) -> None:
    principal = await _manager(session, seeded, "rule@agent.test")
    provider = ScriptedProvider([LLMResponse(content="BAK-002 costs 3.47 per kg.")])
    agent = RetailerAgent(session, provider, FakeStore(), Settings(_env_file=None))  # type: ignore[arg-type]
    await agent.run(AgentRequest(question="What is the price of BAK-002?", principal=principal))

    system_message = provider.calls[0][0][0]
    assert system_message.role == "system"
    assert LOOKUP_RULE in system_message.content
    # lookup_product is offered to the model on that call.
    assert "lookup_product" in provider.calls[0][1]


def test_loggable_tool_args_keeps_only_known_keys() -> None:
    args = {
        "sku": "BAK-002",
        "name": "Croissant",
        "status": "DELIVERED",
        "days": 30,
        "limit": 5,
        "product_name": "Bread",
        "retailer_id": "6f1c2a8e-0000-4000-8000-000000000001",  # customer id: never logged
        "query": "free text the model invented",
        "password": "x",
        "sku_extra": None,
    }
    assert loggable_tool_args(args) == {
        "sku": "BAK-002",
        "name": "Croissant",
        "product_name": "Bread",
        "status": "DELIVERED",
        "days": 30,
        "limit": 5,
    }


def test_loggable_tool_args_cuts_long_values_and_drops_none() -> None:
    long_name = "x" * 500
    logged = loggable_tool_args({"name": long_name, "sku": None, "limit": 10})
    assert logged == {"name": "x" * TOOL_LOG_VALUE_MAX, "limit": 10}
    assert TOOL_LOG_VALUE_MAX == 60
    assert loggable_tool_args({}) == {}


@pytest.mark.asyncio
async def test_tool_call_log_line_shows_tool_and_args_without_customer_id(
    session: AsyncSession, seeded, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO)
    principal = await _manager(session, seeded, "log@agent.test")
    provider = ScriptedProvider(
        [
            LLMResponse(
                content="",
                tool_calls=(
                    LLMToolCall(
                        id="call-1",
                        name="lookup_orders",
                        args={"status": "DELIVERED", "limit": 3, "retailer_id": "cust-123"},
                    ),
                ),
            ),
            LLMResponse(content="You have no delivered orders."),
        ]
    )
    agent = RetailerAgent(session, provider, FakeStore(), Settings(_env_file=None))  # type: ignore[arg-type]
    await agent.run(AgentRequest(question="Show my delivered orders", principal=principal))

    logged = [r for r in caplog.records if str(r.msg).startswith("retailer_tool_called")]
    assert len(logged) == 1
    assert logged[0].getMessage() == (
        'retailer_tool_called tool=lookup_orders args={"status": "DELIVERED", "limit": 3}'
    )
    assert "cust-123" not in str(logged[0].__dict__)
    assert "Show my delivered orders" not in str(logged[0].__dict__)
