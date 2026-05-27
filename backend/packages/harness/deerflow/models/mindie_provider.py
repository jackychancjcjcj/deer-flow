import ast
import html
import json
import re
import uuid
from collections.abc import Iterator

import httpx
from langchain_core.messages import AIMessage, AIMessageChunk, HumanMessage, ToolMessage
from langchain_core.outputs import ChatGenerationChunk, ChatResult
from langchain_openai import ChatOpenAI

TOOL_CALL_TOKEN_RE = re.compile(r"<\s*(/)?\s*tool_call\s*>", re.IGNORECASE)
TOOL_CALL_OPEN_RE = re.compile(r"<\s*tool_call\s*>", re.IGNORECASE)
FUNCTION_TAG_RE = re.compile(r"<\s*function\b(?P<attrs>[^>]*)>", re.IGNORECASE)
FUNCTION_CLOSE_RE = re.compile(r"<\s*/\s*function\s*>", re.IGNORECASE)
INVOKE_CLOSE_RE = re.compile(r"<\s*/\s*invoke\s*>", re.IGNORECASE)
PARAMETER_OPEN_RE = re.compile(r"<\s*parameter\b(?P<attrs>[^>]*)>", re.IGNORECASE)
PARAMETER_CLOSE_RE = re.compile(r"<\s*/\s*parameter\s*>", re.IGNORECASE)
TAG_NAME_ATTR_RE = re.compile(
    r"""\bname\s*=\s*(?:"(?P<double>[^"]*)"|'(?P<single>[^']*)'|(?P<bare>[^\s>]+))""",
    re.IGNORECASE,
)
TAG_EQUALS_NAME_RE = re.compile(r"^\s*=\s*(?P<value>[^\s>]+)", re.DOTALL)


def _tool_content_allows_final_text_stream(content: str) -> bool:
    if "final_response_streamable" not in content:
        return False
    try:
        parsed = json.loads(content)
    except json.JSONDecodeError:
        return False
    return isinstance(parsed, dict) and parsed.get("final_response_streamable") is True


def _fix_messages(messages: list) -> list:
    """Sanitize incoming messages for MindIE compatibility.

    MindIE's chat template may fail to parse LangChain's native tool_calls
    or ToolMessage roles, resulting in 0-token generation errors. This function
    flattens multi-modal list contents into strings and converts tool-related
    messages into raw text with XML tags expected by the underlying model.
    """
    fixed = []
    for msg in messages:
        # Flatten content if it's a list of blocks
        if isinstance(msg.content, list):
            parts = []
            for block in msg.content:
                if isinstance(block, str):
                    parts.append(block)
                elif isinstance(block, dict) and block.get("type") == "text":
                    parts.append(block.get("text", ""))
            text = "".join(parts)
        else:
            text = msg.content or ""

        # Convert AIMessage with tool_calls to raw XML text format
        if isinstance(msg, AIMessage) and getattr(msg, "tool_calls", []):
            xml_parts = []
            for tool in msg.tool_calls:
                args_xml = " ".join(f"<parameter={html.escape(str(k), quote=False)}>{html.escape(v if isinstance(v, str) else json.dumps(v, ensure_ascii=False), quote=False)}</parameter>" for k, v in tool.get("args", {}).items())
                xml_parts.append(f"<tool_call> <function={html.escape(str(tool['name']), quote=False)}> {args_xml} </function> </tool_call>")
            full_text = f"{text}\n" + "\n".join(xml_parts) if text else "\n".join(xml_parts)
            fixed.append(AIMessage(content=full_text.strip() or " "))
            continue

        # Wrap tool execution results in XML tags and convert to HumanMessage
        if isinstance(msg, ToolMessage):
            tool_result_text = f"<tool_response>\n{text}\n</tool_response>"
            if _tool_content_allows_final_text_stream(text):
                tool_result_text = f"{tool_result_text}\n\n/no_think\nWrite the final user-facing answer directly from the tool response. Do not emit another tool call."
            fixed.append(HumanMessage(content=tool_result_text))
            continue

        # Fallback to prevent completely empty message content
        if not text.strip():
            text = " "

        fixed.append(msg.model_copy(update={"content": text}))

    return fixed


def _parse_xml_tool_call_to_dict(content: str) -> tuple[str, list[dict]]:
    """Parse XML-style tool calls from model output into LangChain dicts.

    Args:
        content: The raw text output from the model.

    Returns:
        A tuple containing the cleaned text (with XML blocks removed) and
        a list of tool call dictionaries formatted for LangChain.
    """
    if not isinstance(content, str) or not TOOL_CALL_OPEN_RE.search(content):
        return content, []

    tool_calls = []
    clean_parts: list[str] = []
    cursor = 0
    for start, end, inner_content in _iter_tool_call_blocks(content):
        clean_parts.append(content[cursor:start])
        cursor = end

        function_calls = _parse_function_calls(inner_content)
        if not function_calls:
            continue
        tool_calls.extend(function_calls)
    clean_parts.append(content[cursor:])

    return "".join(clean_parts).strip(), tool_calls


def _parse_function_calls(inner_content: str) -> list[dict]:
    """Parse one or more function blocks from a tool-call body."""
    inner_content = _strip_nested_tool_call_blocks(inner_content)
    calls: list[dict] = []
    function_matches = list(FUNCTION_TAG_RE.finditer(inner_content))
    for index, func_match in enumerate(function_matches):
        function_name = _tag_identifier(func_match)
        if not function_name:
            continue
        source_start = func_match.end()
        source_end = function_matches[index + 1].start() if index + 1 < len(function_matches) else len(inner_content)
        function_source = inner_content[source_start:source_end]
        close_match = FUNCTION_CLOSE_RE.search(function_source)
        if close_match:
            function_source = function_source[: close_match.start()]

        # Ignore nested tool blocks when extracting parameters for this call.
        # Nested `<tool_call>` sections represent separate invocations and
        # their `<parameter>` tags must not leak into the current call args.
        param_source_parts: list[str] = []
        nested_cursor = 0
        for nested_start, nested_end, _ in _iter_tool_call_blocks(function_source):
            param_source_parts.append(function_source[nested_cursor:nested_start])
            nested_cursor = nested_end
        param_source_parts.append(function_source[nested_cursor:])
        param_source = "".join(param_source_parts)

        calls.append(
            {
                "name": function_name,
                "args": _parse_parameter_args(param_source),
                "id": f"call_{uuid.uuid4().hex[:10]}",
            }
        )
    return calls


def _tag_identifier(match: re.Match) -> str:
    """Read either `<tag=name>` or `<tag name="name">` identifiers."""
    attrs = match.group("attrs") or ""
    equals_match = TAG_EQUALS_NAME_RE.search(attrs)
    if equals_match:
        return html.unescape(equals_match.group("value").strip())

    name_match = TAG_NAME_ATTR_RE.search(attrs)
    if not name_match:
        return ""
    value = name_match.group("double") or name_match.group("single") or name_match.group("bare") or ""
    return html.unescape(value.strip())


def _strip_nested_tool_call_blocks(content: str) -> str:
    """Remove nested tool-call blocks before parsing function tags."""
    parts: list[str] = []
    cursor = 0
    for nested_start, nested_end, _ in _iter_tool_call_blocks(content):
        parts.append(content[cursor:nested_start])
        cursor = nested_end
    parts.append(content[cursor:])
    return "".join(parts)


def _parse_parameter_args(param_source: str) -> dict:
    """Parse XML-style parameters, including malformed unclosed values."""
    args = {}
    param_opens = list(PARAMETER_OPEN_RE.finditer(param_source))
    for index, param_match in enumerate(param_opens):
        key = _tag_identifier(param_match)
        if not key:
            continue
        value_start = param_match.end()
        next_open = param_opens[index + 1].start() if index + 1 < len(param_opens) else len(param_source)
        close_match = PARAMETER_CLOSE_RE.search(param_source, value_start)
        if close_match and close_match.start() < next_open:
            value_end = close_match.start()
        else:
            value_end = next_open
        raw_value = html.unescape(param_source[value_start:value_end].strip())
        raw_value = FUNCTION_CLOSE_RE.sub("", raw_value).strip()
        raw_value = INVOKE_CLOSE_RE.sub("", raw_value).strip()
        args[key] = _parse_parameter_value(raw_value)
    return args


def _parse_parameter_value(raw_value: str):
    # Attempt to deserialize string values into native Python types
    # to satisfy downstream Pydantic validation.
    if raw_value.startswith(("[", "{")) or raw_value in ("true", "false", "null") or raw_value.isdigit():
        try:
            return json.loads(raw_value)
        except json.JSONDecodeError:
            try:
                return ast.literal_eval(raw_value)
            except (ValueError, SyntaxError):
                pass
    return raw_value


def _starts_new_malformed_tool_call(prefix: str) -> bool:
    """Detect adjacent unclosed tool calls emitted as `<tool_call>...<tool_call>...`."""
    return bool(FUNCTION_CLOSE_RE.search(prefix) or INVOKE_CLOSE_RE.search(prefix))


def _iter_tool_call_blocks(content: str) -> Iterator[tuple[int, int, str]]:
    """Iterate `<tool_call>...</tool_call>` blocks and tolerate nesting."""
    depth = 0
    block_start = -1
    inner_start = -1

    for match in TOOL_CALL_TOKEN_RE.finditer(content):
        is_close = match.group(1) is not None
        if not is_close:
            if depth == 0:
                block_start = match.start()
                inner_start = match.end()
            elif depth == 1 and block_start != -1 and inner_start != -1:
                prefix = content[inner_start : match.start()]
                if _starts_new_malformed_tool_call(prefix):
                    yield block_start, match.start(), prefix
                    block_start = match.start()
                    inner_start = match.end()
                    depth = 1
                    continue
            depth += 1
            continue

        if depth == 0:
            continue

        depth -= 1
        if depth == 0 and block_start != -1:
            block_end = match.end()
            open_match = TOOL_CALL_OPEN_RE.search(content, block_start, block_end)
            if not open_match:
                block_start = -1
                continue
            inner_start = open_match.end()
            inner_end = match.start()
            yield block_start, block_end, content[inner_start:inner_end]
            block_start = -1
            inner_start = -1

    if depth > 0 and block_start != -1 and inner_start != -1:
        yield block_start, len(content), content[inner_start:]


def _decode_escaped_newlines_outside_fences(content: str) -> str:
    """Decode literal `\\n` outside fenced code blocks."""
    if "\\n" not in content:
        return content

    parts = re.split(r"(```[\s\S]*?```)", content)
    for idx, part in enumerate(parts):
        if part.startswith("```"):
            continue
        parts[idx] = part.replace("\\n", "\n")
    return "".join(parts)


def _strip_leaked_internal_tags(content: str) -> str:
    """Remove internal prompt delimiter tags if a model leaks them to the user."""
    if "<context" not in content and "</context" not in content:
        return content
    return re.sub(r"</?\s*context\s*>", "", content, flags=re.IGNORECASE).strip()


def _tool_result_allows_final_text_stream(messages: list) -> bool:
    """Return True when the last tool result explicitly asks for final text streaming.

    MindIE can fail native streaming while OpenAI tool schemas are attached. A
    tool may mark its result with ``final_response_streamable=true`` when no
    further tool call is needed and the next model turn should write user-facing
    prose. In that case we remove tool schemas for the next turn and let native
    token streaming work instead of waiting for a full non-streaming response.
    """
    if not messages:
        return False

    last = messages[-1]
    if not isinstance(last, ToolMessage):
        return False

    content = last.content
    if isinstance(content, list):
        content = "".join(part.get("text", "") if isinstance(part, dict) else str(part) for part in content)
    if not isinstance(content, str):
        return False
    return _tool_content_allows_final_text_stream(content)


def _force_visible_final_response_kwargs(kwargs: dict) -> dict:
    """Disable Qwen thinking for final text after a terminal tool result.

    DashScope-compatible Qwen models can emit nearly all output as
    ``reasoning_content`` when thinking is left implicit. DeerFlow does not show
    reasoning as the final answer, so terminal tool results need the next model
    turn to write ordinary assistant content.
    """
    final_kwargs = dict(kwargs)
    extra_body = final_kwargs.get("extra_body")
    if extra_body is None:
        extra_body = {}
    elif isinstance(extra_body, dict):
        extra_body = dict(extra_body)
    else:
        return final_kwargs

    extra_body.setdefault("enable_thinking", False)

    chat_template_kwargs = extra_body.get("chat_template_kwargs")
    if isinstance(chat_template_kwargs, dict):
        chat_template_kwargs = dict(chat_template_kwargs)
        chat_template_kwargs.setdefault("enable_thinking", False)
        extra_body["chat_template_kwargs"] = chat_template_kwargs

    final_kwargs["extra_body"] = extra_body
    return final_kwargs


class MindIEChatModel(ChatOpenAI):
    """Chat model adapter for MindIE engine.

    Addresses compatibility issues including:
    - Flattening multimodal list contents to strings.
    - Intercepting and parsing hardcoded XML tool calls into LangChain standard.
    - Handling stream=True dropping choices when tools are present by falling back
      to non-streaming generation and yielding simulated chunks.
    - Fixing over-escaped newline characters from gateway responses.
    """

    def __init__(self, **kwargs):
        """Normalize timeout kwargs without creating long-lived clients."""
        connect_timeout = kwargs.pop("connect_timeout", 30.0)
        read_timeout = kwargs.pop("read_timeout", 900.0)
        write_timeout = kwargs.pop("write_timeout", 60.0)
        pool_timeout = kwargs.pop("pool_timeout", 30.0)

        kwargs.setdefault(
            "timeout",
            httpx.Timeout(
                connect=connect_timeout,
                read=read_timeout,
                write=write_timeout,
                pool=pool_timeout,
            ),
        )
        super().__init__(**kwargs)

    def _patch_result_with_tools(self, result: ChatResult) -> ChatResult:
        """Apply post-generation fixes to the model result."""
        for gen in result.generations:
            msg = gen.message

            if isinstance(msg.content, str):
                # Keep escaped newlines inside fenced code blocks untouched.
                msg.content = _decode_escaped_newlines_outside_fences(msg.content)
                msg.content = _strip_leaked_internal_tags(msg.content)

                if TOOL_CALL_OPEN_RE.search(msg.content):
                    clean_content, extracted_tools = _parse_xml_tool_call_to_dict(msg.content)

                    if extracted_tools:
                        msg.content = clean_content
                        if getattr(msg, "tool_calls", None) is None:
                            msg.tool_calls = []
                        msg.tool_calls.extend(extracted_tools)
        return result

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        result = super()._generate(_fix_messages(messages), stop=stop, run_manager=run_manager, **kwargs)
        return self._patch_result_with_tools(result)

    async def _agenerate(self, messages, stop=None, run_manager=None, **kwargs):
        result = await super()._agenerate(_fix_messages(messages), stop=stop, run_manager=run_manager, **kwargs)
        return self._patch_result_with_tools(result)

    async def _astream(self, messages, stop=None, run_manager=None, **kwargs):
        # Route standard queries to native streaming for lower TTFB
        if not kwargs.get("tools"):
            async for chunk in super()._astream(_fix_messages(messages), stop=stop, run_manager=run_manager, **kwargs):
                if isinstance(chunk.message.content, str):
                    chunk.message.content = _decode_escaped_newlines_outside_fences(chunk.message.content)
                    chunk.message.content = _strip_leaked_internal_tags(chunk.message.content)
                yield chunk
            return

        if _tool_result_allows_final_text_stream(messages):
            stream_kwargs = _force_visible_final_response_kwargs(kwargs)
            stream_kwargs.pop("tools", None)
            stream_kwargs.pop("tool_choice", None)
            stream_kwargs.pop("parallel_tool_calls", None)
            async for chunk in super()._astream(_fix_messages(messages), stop=stop, run_manager=run_manager, **stream_kwargs):
                if isinstance(chunk.message.content, str):
                    chunk.message.content = _decode_escaped_newlines_outside_fences(chunk.message.content)
                    chunk.message.content = _strip_leaked_internal_tags(chunk.message.content)
                yield chunk
            return

        # Fallback for tool-enabled requests:
        # MindIE currently drops choices when stream=True and tools are present.
        # We await the full generation and yield chunks to simulate streaming.
        result = await self._agenerate(messages, stop=stop, run_manager=run_manager, **kwargs)

        for gen in result.generations:
            msg = gen.message
            content = msg.content
            standard_tool_calls = getattr(msg, "tool_calls", [])

            # Yield text in chunks to allow downstream UI/Markdown parsers to render smoothly
            if isinstance(content, str) and content:
                chunk_size = 15
                for i in range(0, len(content), chunk_size):
                    chunk_text = content[i : i + chunk_size]
                    chunk_msg = AIMessageChunk(content=chunk_text, id=msg.id, response_metadata=msg.response_metadata if i == 0 else {})
                    yield ChatGenerationChunk(message=chunk_msg, generation_info=gen.generation_info if i == 0 else None)

                if standard_tool_calls:
                    yield ChatGenerationChunk(message=AIMessageChunk(content="", id=msg.id, tool_calls=standard_tool_calls, invalid_tool_calls=getattr(msg, "invalid_tool_calls", [])))
            else:
                chunk_msg = AIMessageChunk(content=content, id=msg.id, tool_calls=standard_tool_calls, invalid_tool_calls=getattr(msg, "invalid_tool_calls", []))
                yield ChatGenerationChunk(message=chunk_msg, generation_info=gen.generation_info)
