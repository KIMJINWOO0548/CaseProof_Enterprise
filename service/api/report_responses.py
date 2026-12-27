"""Response shapes for saved-run reports in the standalone workspace."""

from typing import Annotated, Literal

from pydantic import Field

from service.api.schemas_v1 import SHA256, JSONModel, RegisteredId, Revision, UUIDv4

_Days = Annotated[int, Field(ge=0, le=9999)]


class _MeasuredCase(JSONModel):
    case_id: RegisteredId
    status: Literal["AVAILABLE"]
    actual_days: _Days
    expected_days: _Days
    delta_days: Annotated[int, Field(ge=-9999, le=9999)]


class _UnmeasuredCase(JSONModel):
    case_id: RegisteredId
    status: Literal["NOT_RECORDED", "INCONCLUSIVE"]
    actual_days: None
    expected_days: None
    delta_days: None


class _DayComparison(JSONModel):
    schema_name: Literal["evaluation_day_comparison_v1"] = Field(alias="schema")
    run_id: UUIDv4
    recorded_revision: Revision
    run_input_sha256: SHA256
    cases: list[_MeasuredCase | _UnmeasuredCase] = Field(min_length=1)


class DayComparisonResponse(JSONModel):
    data: _DayComparison


class _ReadError(JSONModel):
    code: str
    message: str
    retryable: bool
    request_id: UUIDv4
    details: dict[str, int | list[str]]


class ReadErrorResponse(JSONModel):
    error: _ReadError
