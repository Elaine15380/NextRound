"""面试复盘功能的数据结构。"""

from pydantic import BaseModel, Field, field_validator


class InterviewReviewCreate(BaseModel):
    """用户提交的一条面试回答及其背景。"""

    job_description: str = Field(
        min_length=1,
        max_length=20_000,
        description="目标岗位及岗位要求",
    )
    personal_experience: str = Field(
        min_length=1,
        max_length=20_000,
        description="与回答相关的个人真实经历",
    )
    interview_question: str = Field(
        min_length=1,
        max_length=2_000,
        description="面试官提出的问题",
    )
    original_answer: str = Field(
        min_length=1,
        max_length=20_000,
        description="用户在面试中的原始回答",
    )

    @field_validator(
        "job_description",
        "personal_experience",
        "interview_question",
        "original_answer",
        mode="before",
    )
    @classmethod
    def strip_text(cls, value: object) -> object:
        """去掉输入两端的空白，防止只输入空格。"""
        return value.strip() if isinstance(value, str) else value


class ReviewSuggestion(BaseModel):
    """一条有依据的复盘建议。"""

    evidence: str = Field(description="来自原始回答的依据")
    explanation: str = Field(description="对问题或可改进之处的解释")
    suggested_action: str = Field(description="建议用户采取的具体行动")


class InterviewReviewResponse(BaseModel):
    """面试复盘结果的基本结构。"""

    strengths: list[str] = Field(description="回答中值得保留的部分")
    suggestions: list[ReviewSuggestion] = Field(description="具体改进建议")
    missing_information: list[str] = Field(description="需要用户确认或补充的信息")

class InterviewAnswerRevisionCreate(BaseModel):
    """用户提交的回答改写材料。"""

    job_description: str = Field(
        min_length=1,
        max_length=20_000,
        description="目标岗位及岗位要求",
    )
    interview_question: str = Field(
        min_length=1,
        max_length=2_000,
        description="面试官提出的问题",
    )
    original_answer: str = Field(
        min_length=1,
        max_length=20_000,
        description="面试时的原始回答",
    )
    review_feedback: str = Field(
        min_length=1,
        max_length=20_000,
        description="用户希望参考的复盘建议",
    )
    user_notes: str = Field(
        min_length=1,
        max_length=20_000,
        description="用户补充的真实事实和修改想法",
    )

    @field_validator(
        "job_description",
        "interview_question",
        "original_answer",
        "review_feedback",
        "user_notes",
        mode="before",
    )
    @classmethod
    def strip_text(cls, value: object) -> object:
        """去掉两端空白，防止只输入空格。"""
        return value.strip() if isinstance(value, str) else value


class InterviewAnswerRevisionResponse(BaseModel):
    """AI 辅助改写后的回答。"""

    revised_answer: str = Field(
        description="结合用户真实补充信息生成的回答修改稿",
    )
    revision_notes: list[str] = Field(
        description="对主要修改的简要说明",
    )
    facts_to_confirm: list[str] = Field(
        description="仍需用户确认的事实；没有时返回空列表",
    )

class ProjectAnswerRevisionCreate(BaseModel):
    interview_question: str = Field(min_length=1, max_length=2000)
    original_answer: str = Field(min_length=1, max_length=20000)
    review_feedback: str = Field(min_length=1, max_length=20000)
    user_notes: str = Field(min_length=1, max_length=20000)
