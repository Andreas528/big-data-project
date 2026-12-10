import json
from datetime import date, datetime, timezone

def camelCase(key: str) -> str:
    first, *rest = key.split("_")
    return first + "".join(part.capitalize() for part in rest)

def iso(datetime: datetime) -> str:
    if datetime.tzinfo is None:
        datetime = datetime.replace(tzinfo=timezone.utc)
    return datetime.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def convert_value(key: str, value):
    if isinstance(value, datetime):
        return iso(value)
    if isinstance(value, date):
        return value.strftime("%Y-%m-%d")
    if isinstance(value, dict):
        return {camelCase(k): convert_value(k, v) for k, v in value.items()}
    if isinstance(value, list):
        return [convert_value(key, v) for v in value]
    if isinstance(value, float):
        return round(value, 4)
    if key == "borough":
        return value.replace("_", " ")
    return value


def convert(data: dict) -> dict:
    result = convert_value("", data)
    json.dumps(result, allow_nan=False)
    return result