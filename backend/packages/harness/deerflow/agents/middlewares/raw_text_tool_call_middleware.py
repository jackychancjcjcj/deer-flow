"""Repair XML-style tool calls emitted as plain assistant text.

Some OpenAI-compatible providers can be prompted into the MindIE-style XML
format even when LangChain expects structured ``AIMessage.tool_calls``. When
that happens the UI renders the raw ``<tool_call>`` text and the agent never
executes the requested tool. This middleware converts those text blocks back
to LangChain tool calls immediately after the model returns.
"""

from __future__ import annotations

import ast
import hashlib
import html
import json
import logging
import re
from typing import Any, override

from langchain.agents import AgentState
from langchain.agents.middleware import AgentMiddleware
from langchain_core.messages import AIMessage
from langgraph.runtime import Runtime

from deerflow.agents.middlewares.tool_call_metadata import clone_ai_message_with_tool_calls

logger = logging.getLogger(__name__)

_FUNCTION_BLOCK_RE = re.compile(r"<function=([^>]+)>([\s\S]*?)</function>", re.DOTALL)
_PARAMETER_RE = re.compile(r"<parameter=([^>]+)>([\s\S]*?)</parameter>", re.DOTALL)
_TOOL_WRAPPED_FUNCTION_RE = re.compile(
    r"<tool_call>\s*(<function=[^>]+>[\s\S]*?</function>)\s*(?:</tool_call>)?",
    re.DOTALL,
)


def _parse_parameter_value(raw_value: str) -> Any:
    value = html.unescape(raw_value.strip())
    if not value:
        return ""

    if value.startswith(("{", "[")) or value in {"true", "false", "null"}:
        try:
            return json.loads(value)
        except json.JSONDecodeError:
            try:
                return ast.literal_eval(value)
            except (ValueError, SyntaxError):
                return value

    return value


def _build_tool_call(function_block: str, index: int) -> dict[str, Any] | None:
    function_match = _FUNCTION_BLOCK_RE.fullmatch(function_block.strip())
    if not function_match:
        return None

    name = html.unescape(function_match.group(1).strip())
    if not name:
        return None

    args: dict[str, Any] = {}
    body = function_match.group(2)
    for parameter_match in _PARAMETER_RE.finditer(body):
        key = html.unescape(parameter_match.group(1).strip())
        if not key:
            continue
        args[key] = _parse_parameter_value(parameter_match.group(2))

    digest = hashlib.sha256(f"{index}:{function_block}".encode()).hexdigest()[:16]
    return {
        "id": f"call_text_{digest}",
        "name": name,
        "args": args,
        "type": "tool_call",
    }


def parse_raw_text_tool_calls(content: str) -> tuple[str, list[dict[str, Any]]]:
    """Return ``content`` with XML tool calls removed plus parsed tool calls."""
    if not isinstance(content, str) or "<function=" not in content:
        return content, []

    matches = list(_TOOL_WRAPPED_FUNCTION_RE.finditer(content))
    if not matches:
        return content, []

    clean_parts: list[str] = []
    tool_calls: list[dict[str, Any]] = []
    cursor = 0

    for match in matches:
        clean_parts.append(content[cursor : match.start()])
        cursor = match.end()

        function_block = match.group(1)
        tool_call = _build_tool_call(function_block, len(tool_calls))
        if tool_call is not None:
            tool_calls.append(tool_call)

    clean_parts.append(content[cursor:])

    if not tool_calls:
        return content, []

    cleaned = "".join(clean_parts).strip()
    return cleaned, tool_calls


class RawTextToolCallMiddleware(AgentMiddleware[AgentState]):
    """Convert raw XML tool-call text in the latest AIMessage to tool calls."""

    def _repair_latest_message(self, state: AgentState) -> dict | None:
        messages = state.get("messages", [])
        if not messages:
            return None

        last_msg = messages[-1]
        if not isinstance(last_msg, AIMessage):
            return None

        if getattr(last_msg, "tool_calls", None):
            return None

        if not isinstance(last_msg.content, str):
            return None

        cleaned_content, tool_calls = parse_raw_text_tool_calls(last_msg.content)
        if not tool_calls:
            return None

        updated_msg = clone_ai_message_with_tool_calls(last_msg, tool_calls, content=cleaned_content)
        kwargs = dict(getattr(updated_msg, "additional_kwargs", None) or {})
        kwargs["raw_text_tool_call_repair"] = {
            "tool_call_count": len(tool_calls),
            "tool_call_names": [tc.get("name") for tc in tool_calls],
        }

        response_metadata = dict(getattr(updated_msg, "response_metadata", None) or {})
        if response_metadata.get("finish_reason") in {None, "stop"}:
            response_metadata["finish_reason"] = "tool_calls"

        logger.info(
            "Repaired %d raw text tool call(s): %s",
            len(tool_calls),
            ", ".join(str(tc.get("name")) for tc in tool_calls),
        )
        return {
            "messages": [
                updated_msg.model_copy(
                    update={
                        "additional_kwargs": kwargs,
                        "response_metadata": response_metadata,
                    },
                )
            ]
        }

    @override
    def after_model(self, state: AgentState, runtime: Runtime) -> dict | None:
        return self._repair_latest_message(state)

    @override
    async def aafter_model(self, state: AgentState, runtime: Runtime) -> dict | None:
        return self._repair_latest_message(state)
