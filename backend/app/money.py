from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from fastapi import HTTPException, status


def price_to_minor_units(value: float) -> int:
    try:
        price = Decimal(str(value))
        rounded = price.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Track has an invalid price",
        ) from exc
    if not price.is_finite() or price <= 0 or price != rounded:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Track price must be positive and have at most two decimal places",
        )
    return int(rounded * 100)
