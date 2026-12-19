"""Conservative project-context budget, without changing model output parameters."""
import json
import math
import os

from app.core.exceptions import BadRequestError


def estimated_tokens(value):
    """Upper-bound estimate based on JSON escaped bytes, not a model tokenizer."""
    return len(json.dumps(value, ensure_ascii=True, separators=(',', ':')).encode('utf-8'))


def project_context_budget(*, model, system_prompt, history, prompt, tools):
    if model != 'deepseek-flash':
        if not os.getenv('NEXTROUND_CONTEXT_WINDOW') or not os.getenv('NEXTROUND_OUTPUT_RESERVE'):
            raise BadRequestError(message='该模型的上下文预算尚未配置，请先选择 DeepSeek 或配置模型上下文及输出预留。')
    window = int(os.getenv('NEXTROUND_CONTEXT_WINDOW', '1000000'))
    # Reserve the provider's full published maximum output without imposing a max_tokens limit.
    output_reserve = int(os.getenv('NEXTROUND_OUTPUT_RESERVE', '384000'))
    margin = math.ceil(window * 0.02)
    used = estimated_tokens({'system': system_prompt, 'history': history or [], 'user': prompt, 'tools': tools})
    remaining = window - output_reserve - margin - used
    if remaining < 0:
        raise BadRequestError(message='当前问题、回答和对话历史过长，无法安全留出模型回复空间，请缩短输入或开启新对话。')
    return {'model': model, 'window': window, 'estimated_input': used, 'output_reserve': output_reserve,
            'safety_margin': margin, 'evidence_budget': remaining, 'count_method': 'estimated_json_ascii_bytes'}
