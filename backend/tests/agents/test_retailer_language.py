"""Retailer answers follow the language of the latest message, not the history.

These tests check what is SENT to the model (prompt and reminder). They cannot
check that a real model obeys it.
"""

from __future__ import annotations

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.base import AgentRequest, HistoryMessage
from app.agents.retailer.agent import RetailerAgent, answer_language
from app.auth.dependencies import Principal
from app.auth.enums import RoleName
from app.core.config import Settings
from app.llm import LLMResponse

from tests.agents.test_retailer_agent import FakeStore, ScriptedProvider
from tests.conftest import make_user

LANGUAGE_RULE = (
    "Answer in the language of the user's last message. If the last message is "
    "English, answer in English even if earlier messages were Arabic."
)
UNIT_RULE = (
    "When you state a price, give it per the product's unit from the tool result "
    "(for example 'per kg'). Never invent a unit that is not in the tool result."
)

ARABIC_HISTORY = (
    HistoryMessage(role="user", content="ما هي سياسة الإرجاع؟"),
    HistoryMessage(role="assistant", content="يمكن إرجاع المنتجات خلال ١٤ يومًا [S1]"),
)
ENGLISH_HISTORY = (
    HistoryMessage(role="user", content="What is the returns policy?"),
    HistoryMessage(role="assistant", content="Returns are accepted within fourteen days. [S1]"),
)


async def _run(session: AsyncSession, seeded, email: str, question: str, history):
    user = await make_user(session, seeded, RoleName.MANAGER, email)
    principal = Principal(user_id=user.id, email=user.email, role=RoleName.MANAGER)
    # First response: the standalone-question rewrite (only when there is history).
    provider = ScriptedProvider(
        [LLMResponse(content="rewritten question"), LLMResponse(content="answer [S1]")]
    )
    agent = RetailerAgent(session, provider, FakeStore(), Settings(_env_file=None))  # type: ignore[arg-type]
    await agent.run(AgentRequest(question=question, principal=principal, history=history))
    return provider.calls[-1][0]  # messages of the answer call


def test_system_prompt_has_the_language_and_unit_rules() -> None:
    from app.agents.retailer.agent import SYSTEM_PROMPT

    assert LANGUAGE_RULE in SYSTEM_PROMPT
    assert UNIT_RULE in SYSTEM_PROMPT
    # The old, ambiguous rule ("the question") is gone.
    assert "same language as the question" not in SYSTEM_PROMPT


@pytest.mark.asyncio
async def test_english_question_after_arabic_history_asks_for_english(
    session: AsyncSession, seeded
) -> None:
    messages = await _run(
        session, seeded, "lang-en@agent.test", "What is the price of BAK-002?", ARABIC_HISTORY
    )
    assert messages[0].role == "system"
    assert LANGUAGE_RULE in messages[0].content
    # The Arabic history is still sent, for meaning only.
    assert [m.content for m in messages[1:3]] == [item.content for item in ARABIC_HISTORY]
    last = messages[-1]
    assert last.role == "user"
    assert "Question: What is the price of BAK-002?" in last.content
    assert last.content.endswith("Answer in English.")


@pytest.mark.asyncio
async def test_arabic_question_after_english_history_asks_for_arabic(
    session: AsyncSession, seeded
) -> None:
    messages = await _run(
        session, seeded, "lang-ar@agent.test", "ما سعر BAK-002؟", ENGLISH_HISTORY
    )
    assert messages[-1].content.endswith("Answer in Arabic.")


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        ("What is the price of BAK-002?", "English"),
        ("ما سعر BAK-002؟", "Arabic"),  # the SKU's Latin letters do not count
        ("كم سعر الكرواسون؟", "Arabic"),
        ("Is the croissant sold per kg?", "English"),
        ("BAK-002?", None),
        ("123 ?", None),
        ("", None),
    ],
)
def test_answer_language_reads_the_latest_question(question: str, expected: str | None) -> None:
    assert answer_language(question) == expected


def test_no_reminder_when_the_language_is_unknown() -> None:
    prompt = RetailerAgent._user_prompt("123 ?", [])
    assert "Answer in" not in prompt
