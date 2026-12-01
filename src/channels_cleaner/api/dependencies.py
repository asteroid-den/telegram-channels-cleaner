from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Request

from channels_cleaner.api.errors import ComputerOnly
from channels_cleaner.context import AppContext
from channels_cleaner.database import DAO
from channels_cleaner.services import LAN_SCOPE


def get_context(request: Request) -> AppContext:
    context: AppContext = request.app.state.ctx
    return context


ContextDep = Annotated[AppContext, Depends(get_context)]


def get_account_id(ctx: ContextDep) -> int:
    return ctx.auth.account_id  # raises NotAuthorizedError -> 401


AccountIdDep = Annotated[int, Depends(get_account_id)]


async def get_dao(ctx: ContextDep) -> AsyncIterator[DAO]:
    async with ctx.database.session() as session:
        yield DAO(session)


DAODep = Annotated[DAO, Depends(get_dao)]


def from_network(request: Request) -> bool:
    """The request came in through the network listener: from a phone, over plain http."""
    return LAN_SCOPE in request.scope


def computer_only(request: Request) -> None:
    """Done on the computer the app runs on, never from a phone: pairing and the devices, and whatever sends Telegram
    secrets (login codes, the 2FA password) or can't be taken back. The network listener is plain http: anyone on the
    same Wi-Fi could read them, or replay a phone's cookie."""
    if from_network(request):
        raise ComputerOnly


ComputerOnlyDep = Depends(computer_only)
