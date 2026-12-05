"""Narrow, schema-bound SQL tools for the Retailer Agent.

These tools never accept SQL, file paths or URLs. Every query goes through
BusinessService, which derives a retailer allow-list from the authenticated
Principal before touching the database. Each tool is a closure over one agent
run, so there is no cross-request state.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Sequence
from datetime import date, timedelta
from decimal import Decimal

from langchain_core.tools import BaseTool, StructuredTool
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import Principal
from app.business.enums import OrderStatus
from app.business.models import Product, SalesTransaction
from app.business.service import BusinessService
from app.core.errors import ValidationError
from app.core.logging import get_logger

logger = get_logger(__name__)

MAX_TOOL_ROWS = 25


def _payload(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, default=str)


def _parse_retailer_id(principal: Principal, value: str | None) -> uuid.UUID | None:
    if value is None or not value.strip():
        return None
    try:
        retailer_id = uuid.UUID(value)
    except ValueError as exc:
        raise ValidationError("retailer_id must be a UUID") from exc
    principal.require_retailer_access(retailer_id)
    return retailer_id


def _product_dict(product: Product) -> dict[str, object]:
    return {
        "id": str(product.id),
        "sku": product.sku,
        "name": product.name,
        "price": str(product.base_price),
        "unit": product.unit,
        "active": product.is_active,
        "description": product.description or "",
    }


def _sale_dict(sale: SalesTransaction) -> dict[str, object]:
    return {
        "id": str(sale.id),
        "product_id": str(sale.product_id),
        "retailer_id": str(sale.retailer_id),
        "quantity": int(sale.quantity),
        "amount": str(sale.amount),
        "sold_on": str(sale.sold_on),
        "channel": sale.channel,
    }


def _find_products(products: Sequence[Product], name: str | None, sku: str | None) -> list[Product]:
    return [
        product
        for product in products
        if (sku and product.sku.lower() == sku.lower())
        or (name and name.lower() in product.name.lower())
    ][:MAX_TOOL_ROWS]


def build_retailer_tools(session: AsyncSession, principal: Principal) -> list[BaseTool]:
    """Create the only tools the retailer agent is allowed to call."""
    service = BusinessService(session)

    async def lookup_product(sku: str | None = None, name: str | None = None) -> str:
        """Look up product details by exact SKU or partial product name."""
        if not sku and not name:
            raise ValidationError("Provide sku or name")
        products = await service.products(limit=500)
        matches = _find_products(products, name, sku)
        if not matches:
            return _payload({"count": 0, "products": [], "message": "No matching product found"})
        return _payload(
            {"count": len(matches), "products": [_product_dict(product) for product in matches]}
        )

    async def lookup_purchase_history(
        product_name: str | None = None,
        days: int = 90,
        retailer_id: str | None = None,
    ) -> str:
        """Summarize scoped purchase history for the authenticated retailer."""
        if days < 1 or days > 3_650:
            raise ValidationError("days must be between 1 and 3650")
        scoped_id = _parse_retailer_id(principal, retailer_id)
        product_ids: set[uuid.UUID] | None = None
        if product_name:
            matches = _find_products(await service.products(limit=500), product_name, None)
            product_ids = {product.id for product in matches}
            if not product_ids:
                return _payload({"count": 0, "sales": [], "message": "No matching product found"})
        sales = list(
            await service.sales(
                principal,
                retailer_id=scoped_id,
                from_date=date.today() - timedelta(days=days),
                limit=5_000,
            )
        )
        if product_ids is not None:
            sales = [sale for sale in sales if sale.product_id in product_ids]
        rows = [_sale_dict(sale) for sale in sales[-MAX_TOOL_ROWS:]]
        return _payload(
            {
                "count": len(sales),
                "returned": len(rows),
                "window_days": days,
                "total_units": sum(int(sale.quantity) for sale in sales),
                "total_value": str(sum(Decimal(str(sale.amount)) for sale in sales)),
                "sales": rows,
            }
        )

    async def lookup_orders(
        status: str | None = None,
        retailer_id: str | None = None,
        limit: int = 10,
    ) -> str:
        """List orders visible to the authenticated user, newest first."""
        if limit < 1 or limit > MAX_TOOL_ROWS:
            raise ValidationError(f"limit must be between 1 and {MAX_TOOL_ROWS}")
        order_status: OrderStatus | None = None
        if status:
            try:
                order_status = OrderStatus(status.strip().upper())
            except ValueError as exc:
                raise ValidationError(f"Unknown order status: {status}") from exc
        scoped_id = _parse_retailer_id(principal, retailer_id)
        orders = await service.orders(
            principal, retailer_id=scoped_id, status=order_status, limit=limit
        )
        rows = [
            {
                "id": str(order.id),
                "status": order.status.value if hasattr(order.status, "value") else str(order.status),
                "total_amount": str(order.total_amount),
                "ordered_at": str(order.ordered_at),
            }
            for order in orders
        ]
        return _payload({"count": len(rows), "orders": rows})

    tools: list[BaseTool] = [
        StructuredTool.from_function(
            coroutine=lookup_product,
            name="lookup_product",
            description="Look up product details by SKU or name. Returns only catalog data.",
        ),
        StructuredTool.from_function(
            coroutine=lookup_purchase_history,
            name="lookup_purchase_history",
            description="Summarize purchase history for the authenticated retailer or assigned retailers.",
        ),
        StructuredTool.from_function(
            coroutine=lookup_orders,
            name="lookup_orders",
            description="List orders visible to the authenticated user. Never accepts raw SQL.",
        ),
    ]
    logger.debug(
        "retailer_tools_built", extra={"count": len(tools), "user_id": str(principal.user_id)}
    )
    return tools
