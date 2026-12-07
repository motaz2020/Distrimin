"""lookup_product finds a product when the model puts its SKU in the name argument.

The worker log showed lookup_product called with args={"name": "BAK-002"} and no sku.
No product is named "BAK-002", so the model answered "not found". No real LLM here:
the tool is called directly.
"""

from __future__ import annotations

import json
import uuid
from decimal import Decimal

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.retailer.tools import build_retailer_tools
from app.auth.dependencies import Principal
from app.auth.enums import RoleName
from app.business.models import Product, ProductCategory
from tests.conftest import make_user

SKU_HINT = "Put product codes like BAK-002 in the sku argument."


@pytest.fixture
async def tools(session: AsyncSession, seeded):  # type: ignore[no-untyped-def]
    category = ProductCategory(name=f"Bakery-{uuid.uuid4().hex[:6]}", description="test")
    croissant = Product(sku="BAK-002", name="Croissant", category=category, unit="kg",
                        base_price=Decimal("3.47"), cost=Decimal("1.50"))
    bread = Product(sku="BAK-001", name="Bread", category=category, unit="piece",
                    base_price=Decimal("2.00"), cost=Decimal("1.00"))
    session.add_all([category, croissant, bread])
    await session.flush()
    user = await make_user(session, seeded, RoleName.MANAGER, "skuname@agent.test")
    principal = Principal(user_id=user.id, email=user.email, role=RoleName.MANAGER)
    return {tool.name: tool for tool in build_retailer_tools(session, principal)}


async def _lookup(tools, **args: str) -> list[dict]:  # type: ignore[no-untyped-def]
    result = json.loads(await tools["lookup_product"].ainvoke(args))
    return result["products"]


@pytest.mark.asyncio
@pytest.mark.parametrize("written", ["BAK-002", "BAK\u2011002", "bak 002"])
async def test_sku_written_in_name_finds_the_same_product(tools, written: str) -> None:  # type: ignore[no-untyped-def]
    expected = await _lookup(tools, sku="BAK-002")
    assert [p["sku"] for p in expected] == ["BAK-002"]

    found = await _lookup(tools, name=written)
    assert found == expected


@pytest.mark.asyncio
async def test_normal_name_search_still_works(tools) -> None:  # type: ignore[no-untyped-def]
    found = await _lookup(tools, name="Croissant")
    assert [p["sku"] for p in found] == ["BAK-002"]


@pytest.mark.asyncio
@pytest.mark.parametrize("written", ["BAK", "002", "BAK-002 please", "Croissant 002"])
async def test_a_name_that_is_not_a_sku_does_not_match_by_sku(tools, written: str) -> None:  # type: ignore[no-untyped-def]
    assert await _lookup(tools, name=written) == []


def test_only_sku_shaped_names_are_read_as_a_sku() -> None:
    from app.agents.retailer.tools import sku_in_name

    assert sku_in_name("BAK-002") == "BAK-002"
    assert sku_in_name("BAK\u2011002") == "BAK-002"
    assert sku_in_name("bak 002") == "BAK-002"
    assert sku_in_name("Croissant") is None
    assert sku_in_name("BAK") is None
    assert sku_in_name("BAK-002 please") is None
    assert sku_in_name("Croissant 002") is None  # 9 letters: not a SKU prefix


def test_model_is_told_to_put_codes_in_sku(tools) -> None:  # type: ignore[no-untyped-def]
    from app.agents.retailer.agent import SYSTEM_PROMPT

    assert SKU_HINT in tools["lookup_product"].description
    assert SKU_HINT in SYSTEM_PROMPT
