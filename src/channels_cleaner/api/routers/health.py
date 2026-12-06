from fastapi import APIRouter

from channels_cleaner import __version__
from channels_cleaner.api import errors, models
from channels_cleaner.api.dependencies import ContextDep

router = APIRouter(tags=["health"])


@router.get("/health", responses=errors.error_responses())
async def get_health(ctx: ContextDep) -> models.HealthResponse:
    settings = ctx.settings
    return models.HealthResponse(
        version=__version__,
        mock=settings.mock,
        apply_delay_min=settings.apply_delay_min,
        apply_delay_max=settings.apply_delay_max,
    )
