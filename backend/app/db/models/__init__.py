"""Database models."""

# ruff: noqa: I001, RUF022 - Imports structured for Jinja2 template conditionals
from app.db.models.user import User
from app.db.models.conversation import Conversation, Message, ToolCall
from app.db.models.chat_file import ChatFile
from app.db.models.message_rating import MessageRating
from app.db.models.conversation_share import ConversationShare
from app.db.models.user_slash_command import UserSlashCommand
from app.db.models.interview_vector import InterviewVector
from app.db.models.interview import InterviewAnswerVersion, InterviewFact, InterviewProject, InterviewQuestion, InterviewTagOrder, InterviewSession, InterviewSearchRun, InterviewQuestionSource, InterviewSessionHistory, InterviewResume, InterviewResumeProject, InterviewProjectImage, InterviewMaterial, InterviewExperience, InterviewResumeExperience, InterviewMaterialExperience

__all__ = [
    "User",
    "Conversation",
    "Message",
    "ToolCall",
    "ChatFile",
    "MessageRating",
    "ConversationShare",
    "UserSlashCommand",
    "InterviewProject",
    "InterviewQuestion",
    "InterviewTagOrder",
    "InterviewAnswerVersion",
    "InterviewFact",
    "InterviewSession",
    "InterviewSearchRun",
    "InterviewQuestionSource",
    "InterviewSessionHistory",
    "InterviewResume",
    "InterviewResumeProject",
    "InterviewProjectImage",
    "InterviewMaterial",
    "InterviewExperience",
    "InterviewResumeExperience",
    "InterviewMaterialExperience",
    "InterviewVector",
]
