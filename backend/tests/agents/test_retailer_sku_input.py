"""lookup_product finds a SKU even when it is written with a Unicode hyphen.

The model sometimes writes "BAK\u2011002" with U+2011 (non-breaking hyphen), mostly in
Arabic answers, and the exact SKU match then found nothing. No real LLM here: the
tool is called directly.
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


@pytest.fixture
async def lookup_product(session: AsyncSession, seeded):  # type: ignore[no-untyped-def]
    category = ProductCategory(name=f"Bakery-{uuid.uuid4().hex[:6]}", description="test")
    croissant = Product(sku="BAK-002", name="Croissant", category=category, unit="kg",
                        base_price=Decimal("3.47"), cost=Decimal("1.50"))
    bread = Product(sku="BAK-001", name="Bread", category=category, unit="piece",
                    base_price=Decimal("2.00"), cost=Decimal("1.00"))
    session.add_all([category, croissant, bread])
    await session.flush()
    user = await make_user(session, seeded, RoleName.MANAGER, "sku@agent.test")
    principal = Principal(user_id=user.id, email=user.email, role=RoleName.MANAGER)
    tools = {tool.name: tool for tool in build_retailer_tools(session, principal)}

    async def call(sku: str) -> list[dict]:
        result = json.loads(await tools["lookup_product"].ainvoke({"sku": sku}))
        return result["products"]

    return call


@pytest.mark.asyncio
async def test_non_breaking_hyphen_finds_the_same_product(lookup_product) -> None:  # type: ignore[no-untyped-def]
    expected = await lookup_product("BAK-002")
    assert [p["sku"] for p in expected] == ["BAK-002"]
    assert expected[0]["unit"] == "kg"

    found = await lookup_product("BAK\u2011002")
    assert found == expected


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "written",
    [
        "BAK\u2010002",  # hyphen
        "BAK\u2012002",  # figure dash
        "BAK\u2013002",  # en dash
        "BAK\u2014002",  # em dash
        "BAK\u2212002",  # minus sign
        "bak-002",
        "  BAK-002  ",
        "BAK - 002",
        "BAK\u00a0-\u00a0002",  # non-breaking spaces
    ],
)
async def test_other_ways_of_writing_the_sku(lookup_product, written: str) -> None:  # type: ignore[no-untyped-def]
    found = await lookup_product(written)
    assert [p["sku"] for p in found] == ["BAK-002"]


@pytest.mark.asyncio
async def test_a_different_sku_still_does_not_match(lookup_product) -> None:  # type: ignore[no-untyped-def]
    assert [p["sku"] for p in await lookup_product("BAK\u2011001")] == ["BAK-001"]
    assert await lookup_product("BAK\u2011999") == []


def test_normalize_sku() -> None:
    from app.agents.retailer.tools import normalize_sku

    assert normalize_sku("bak\u2011002") == "BAK-002"
    assert normalize_sku(" BAK \u2212 002 ") == "BAK-002"
    assert normalize_sku("") == ""
