"""Forecasting Agent: deterministic demand predictions with explanations."""

from __future__ import annotations

import uuid

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.base import AgentRequest, AgentResult, BaseAgent, Citation
from app.agents.forecasting.schemas import ForecastResult
from app.agents.forecasting.service import ForecastingService
from app.chat.enums import AgentSlug
from app.core.errors import ValidationError
from app.db.session import get_session


class ForecastingAgent(BaseAgent):
    slug = AgentSlug.FORECASTING

    def __init__(self, service: ForecastingService) -> None:
        self.service = service

    async def run(self, request: AgentRequest) -> AgentResult:
        params = request.metadata
        product_id = _optional_uuid(params.get("product_id"), "product_id")
        retailer_id = _optional_uuid(params.get("retailer_id"), "retailer_id")
        horizon = _optional_int(params.get("horizon_days"), "horizon_days")
        result = await self.service.forecast(
            request.principal,
            product_id=product_id,
            retailer_id=retailer_id,
            horizon_days=horizon,
        )
        return self._to_agent_result(request, result)

    @staticmethod
    def _to_agent_result(request: AgentRequest, result: ForecastResult) -> AgentResult:
        ranked = sorted(
            result.products,
            key=lambda item: sum(point.predicted_units for point in item.points),
            reverse=True,
        )
        top_lines = "\n".join(
            f"- {item.sku} ({item.name}): {sum(point.predicted_units for point in item.points):.0f} units "
            f"over {result.horizon_days} days via {item.method}"
            for item in ranked[:5]
        )
        answer = (
            f"Demand forecast for {result.horizon_days} days ({result.scope}): "
            f"{result.total_predicted_units:.0f} units across {len(result.products)} products.\n"
            f"Top products:\n{top_lines or '- No sales observations in scope.'}"
        )
        if result.warnings:
            answer += "\nData limitations: " + " ".join(result.warnings)
        citations = [
            Citation(
                source_id=str(item.product_id),
                title=f"{item.sku} — {item.name}",
                excerpt=(
                    f"{item.history_days} daily sales observations; {item.method}; "
                    f"average {item.avg_daily_units:.2f} units/day"
                ),
                source="sales_transactions",
            )
            for item in ranked[:10]
        ]
        return AgentResult(
            agent=AgentSlug.FORECASTING,
            answer=answer,
            citations=citations,
            data=result.model_dump(mode="json"),
            metadata={
                "conversation_id": str(request.conversation_id or ""),
                "horizon_days": str(result.horizon_days),
                "scope": result.scope,
            },
        )


def _optional_uuid(value: str | None, field: str) -> uuid.UUID | None:
    if value is None or not value.strip():
        return None
    try:
        return uuid.UUID(value)
    except ValueError as exc:
        raise ValidationError(f"{field} must be a UUID") from exc


def _optional_int(value: str | None, field: str) -> int | None:
    if value is None or not value.strip():
        return None
    try:
        return int(value)
    except ValueError as exc:
        raise ValidationError(f"{field} must be an integer") from exc


def get_forecasting_agent(
    session: AsyncSession = Depends(get_session),
) -> ForecastingAgent:
    return ForecastingAgent(ForecastingService(session))

