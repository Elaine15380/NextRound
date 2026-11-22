package main

import (
    "time"

    "github.com/gin-gonic/gin"
    "github.com/sinmentis/xiaohongshu-mcp-readonly/xiaohongshu"
)

// nextRoundLoginSessionHandler keeps the existing local-only login route and
// optionally discards only the transient QR session; stored cookies are untouched.
func (s *AppServer) nextRoundLoginSessionHandler(c *gin.Context) {
    var request struct { Refresh bool `json:"refresh"` }
    if c.Request.ContentLength != 0 {
        if err := c.ShouldBindJSON(&request); err != nil {
            respondError(c, 400, "INVALID_REQUEST", "Invalid request", "")
            return
        }
    }
    if request.Refresh {
        sessions := &s.xiaohongshuService.logins
        sessions.stopCurrent()
        sessions.mu.Lock()
        sessions.recent = xiaohongshu.LoginState{}
        sessions.recentAt = time.Time{}
        sessions.mu.Unlock()
    }
    s.startLoginSessionHandler(c)
}
