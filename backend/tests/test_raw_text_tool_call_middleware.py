from langchain_core.messages import AIMessage

from deerflow.agents.middlewares.raw_text_tool_call_middleware import (
    RawTextToolCallMiddleware,
    parse_raw_text_tool_calls,
)


def test_parse_raw_text_tool_call_with_multiline_parameters():
    content = """Skill已加载，开始执行检索。
<tool_call> <function=bash>
<parameter=description>执行需求分析检索脚本</parameter>
<parameter=command>
cd /mnt/user-data/workspace && python /mnt/skills/custom/requirement-analysis/scripts/analyze_requirement.py --query "天河区五一客流"
</parameter>
</function>
"""

    cleaned, tool_calls = parse_raw_text_tool_calls(content)

    assert cleaned == "Skill已加载，开始执行检索。"
    assert len(tool_calls) == 1
    assert tool_calls[0]["name"] == "bash"
    assert tool_calls[0]["args"]["description"] == "执行需求分析检索脚本"
    assert tool_calls[0]["args"]["command"].startswith("cd /mnt/user-data/workspace")
    assert tool_calls[0]["id"].startswith("call_text_")


def test_parse_raw_text_tool_call_tolerates_closing_tool_call_tag():
    content = '<tool_call><function=ask_clarification><parameter=options>["a","b"]</parameter></function></tool_call>'

    cleaned, tool_calls = parse_raw_text_tool_calls(content)

    assert cleaned == ""
    assert tool_calls == [
        {
            "id": tool_calls[0]["id"],
            "name": "ask_clarification",
            "args": {"options": ["a", "b"]},
            "type": "tool_call",
        }
    ]


def test_middleware_repairs_latest_ai_message():
    message = AIMessage(
        id="ai-1",
        content="<tool_call> <function=bash><parameter=command>pwd</parameter></function>",
    )

    result = RawTextToolCallMiddleware().after_model({"messages": [message]}, None)  # type: ignore[arg-type]

    assert result is not None
    repaired = result["messages"][0]
    assert repaired.id == "ai-1"
    assert repaired.content == ""
    assert repaired.tool_calls[0]["name"] == "bash"
    assert repaired.tool_calls[0]["args"] == {"command": "pwd"}
    assert repaired.additional_kwargs["raw_text_tool_call_repair"]["tool_call_count"] == 1
    assert repaired.response_metadata["finish_reason"] == "tool_calls"


def test_middleware_ignores_normal_assistant_text():
    message = AIMessage(id="ai-1", content="Use `<function=bash>` only in examples.")

    result = RawTextToolCallMiddleware().after_model({"messages": [message]}, None)  # type: ignore[arg-type]

    assert result is None
