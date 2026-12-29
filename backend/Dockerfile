# Taxi Connect backend — production image.
# Build context is the backend/ directory:
#   docker build -t taxi-connect-backend ./backend
# Migrations run at boot from ./migrations relative to the working
# directory, so the final image keeps binary + migrations side by side.

FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" \
      -o /out/taxi-connect-server ./cmd/server

FROM alpine:3.21
RUN apk add --no-cache ca-certificates \
 && addgroup -S app && adduser -S app -G app
WORKDIR /app
COPY --from=build /out/taxi-connect-server ./taxi-connect-server
COPY migrations ./migrations
USER app
EXPOSE 8080
CMD ["./taxi-connect-server"]
