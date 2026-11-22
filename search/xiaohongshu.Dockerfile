# The source checkout is pinned separately in search/xiaohongshu-source.txt.
FROM golang:1.26.11-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
# Dynamic pages can keep changing indefinitely. Bound the stability wait; the
# existing access checks and detail extraction still decide whether a note is usable.
RUN sed -i 's/api.POST("\/login\/session", appServer.startLoginSessionHandler)/api.POST("\/login\/session", appServer.nextRoundLoginSessionHandler)/' routes.go \
    && sed -i 's/page.MustWaitDOMStable()/_ = page.Timeout(8 * time.Second).WaitDOMStable(time.Second, 0.05)/' xiaohongshu/feed_detail.go \
    && grep -Fq 'page.Timeout(8 * time.Second).WaitDOMStable' xiaohongshu/feed_detail.go \
    && gofmt -w nextround_login_refresh.go routes.go xiaohongshu/feed_detail.go \
    && CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /out/xiaohongshu-mcp .

FROM alpine:3.22
RUN apk add --no-cache chromium font-noto-cjk ca-certificates tzdata
ENV XHS_BROWSER_BIN=/usr/bin/chromium-browser \
    COOKIES_PATH=/data/cookies.json \
    TZ=Asia/Shanghai
WORKDIR /data
COPY --from=build /out/xiaohongshu-mcp /usr/local/bin/xiaohongshu-mcp
ENTRYPOINT ["/usr/local/bin/xiaohongshu-mcp"]
CMD ["-site", "xiaohongshu", "-port", "127.0.0.1:18060", "-max-concurrency", "1"]
