"""Inventory Agent: business-rule-driven replenishment recommendations."""

from __future__ import annotations

import uuid

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.base import AgentRequest, AgentResult, BaseAgent, Citation
from app.agents.inventory.schemas import InventoryResult
from app.agents.inventory.service import InventoryService
from app.chat.enums import AgentSlug
from app.core.errors import ValidationError
from app.db.session import get_session


class InventoryAgent(BaseAgent):
    slug = AgentSlug.INVENTORY

    def __init__(self, service: InventoryService) -> None:
        self.service = service

    async def run(self, request: AgentRequest) -> AgentResult:
        product_value = request.metadata.get("product_id")
        product_id: uuid.UUID | None = None
        if product_value:
            try:
                product_id = uuid.UUID(product_value)
            except ValueError as exc:
                raise ValidationError("product_id must be a UUID") from exc
        result = await self.service.replenish(request.principal, product_id=product_id)
        return self._to_agent_result(request, result)

    @staticmethod
    def _to_agent_result(request: AgentRequest, result: InventoryResult) -> AgentResult:
        low_stock = [item for item in result.recommendations if item.low_stock]
        lines = "\n".join(
            f"- {item.sku}: {item.available_units} available, reorder point "
            f"{item.reorder_point_units}, proposed +{item.reorder_quantity} units "
            f"(estimated cost {item.estimated_cost})"
            for item in low_stock[:10]
        )
        answer = (
            f"Inventory review over a {result.horizon_days}-day horizon "
            f"({result.scope}, {result.lead_time_days}-day lead time): "
            f"{result.low_stock_count} low-stock products, "
            f"{result.total_reorder_units} units proposed for replenishment, "
            f"estimated cost {result.total_estimated_cost}.\n"
            f"Replenishment proposals:\n{lines or '- No replenishment required.'}"
        )
        if result.warnings:
            answer += "\nData limitations: " + " ".join(result.warnings)
        citations = [
            Citation(
                source_id=str(item.product_id),
                title=f"{item.sku} — {item.name}",
                excerpt=(
                    f"Available {item.available_units}; forecast {item.forecast_units:.0f}; "
                    f"reorder point {item.reorder_point_units}"
                ),
                source="inventory_and_sales_transactions",
            )
            for item in low_stock[:10]
        ]
        return AgentResult(
            agent=AgentSlug.INVENTORY,
            answer=answer,
            citations=citations,
            data=result.model_dump(mode="json"),
            metadata={
                "conversation_id": str(request.conversation_id or ""),
                "scope": result.scope,
                "approval_required": "true" if result.total_reorder_units > 0 else "false",
            },
        )


def get_inventory_agent(
    session: AsyncSession = Depends(get_session),
) -> InventoryAgent:
    return InventoryAgent(InventoryService(session))
