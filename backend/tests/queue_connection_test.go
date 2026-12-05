package tests

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"taxi-connect/backend/internal/queue"
)

func TestConnectionManager_AddSubscriber(t *testing.T) {
	cm := queue.NewConnectionManager()
	conn := &websocket.Conn{}

	routeKey := "test-route"
	cm.AddSubscriber(routeKey, conn)

	count := cm.GetSubscriberCount(routeKey)
	if count != 1 {
		t.Errorf("Expected 1 subscriber, got %d", count)
	}
}

func TestConnectionManager_RemoveSubscribers(t *testing.T) {
	cm := queue.NewConnectionManager()
	conn := &websocket.Conn{}

	routeKey := "test-route"
	cm.AddSubscriber(routeKey, conn)
	cm.RemoveSubscribers(routeKey, conn)

	count := cm.GetSubscriberCount(routeKey)
	if count != 0 {
		t.Errorf("Expected 0 subscribers, got %d", count)
	}
}

func TestConnectionManager_BroadcastToRoute(t *testing.T) {
	cm := queue.NewConnectionManager()

	// Test broadcasting to a route with no subscribers (should not panic)
	message := map[string]interface{}{
		"type": "test",
	}
	cm.BroadcastToRoute("nonexistent-route", message)

	// Test that we can add and remove subscribers without panicking
	conn := &websocket.Conn{}
	cm.AddSubscriber("test-route", conn)
	if cm.GetSubscriberCount("test-route") != 1 {
		t.Errorf("Expected 1 subscriber after adding, got %d", cm.GetSubscriberCount("test-route"))
	}

	cm.RemoveSubscribers("test-route", conn)
	if cm.GetSubscriberCount("test-route") != 0 {
		t.Errorf("Expected 0 subscribers after removing, got %d", cm.GetSubscriberCount("test-route"))
	}

	// Test broadcasting again to a route with no subscribers (should not panic)
	cm.BroadcastToRoute("test-route", message)
}

func TestSimpleQueueNotifier_NotifyQueueUpdate(t *testing.T) {
	cm := queue.NewConnectionManager()
	notifier := &queue.SimpleQueueNotifier{ConnMgr: cm}

	fromID := uuid.MustParse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")
	toID := uuid.MustParse("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb")

	// This test mainly ensures the function doesn't panic
	// In a real test, we would mock the WebSocket connections to verify WriteJSON was called
	notifier.NotifyQueueUpdate(fromID, toID)

	// Verify that a subscriber entry was created for the route
	routeKey := fromID.String() + ":" + toID.String()
	count := cm.GetSubscriberCount(routeKey)
	if count != 0 {
		t.Errorf("Expected 0 subscribers (no actual connections added), got %d", count)
	}
}

func newTestWSPair(t *testing.T) (*websocket.Conn, *websocket.Conn, func()) {
	t.Helper()
	upgrader := websocket.Upgrader{
		CheckOrigin: func(r *http.Request) bool { return true },
	}
	serverConnCh := make(chan *websocket.Conn, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		serverConnCh <- c
	}))

	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http")
	clientConn, _, err := websocket.DefaultDialer.Dial(wsURL, nil)
	require.NoError(t, err)

	serverConn := <-serverConnCh
	cleanup := func() {
		_ = clientConn.Close()
		_ = serverConn.Close()
		srv.Close()
	}
	return serverConn, clientConn, cleanup
}

func TestConnectionManager_BroadcastToRoute_RemovesFailedWithoutDeadlockAndPreservesHealthy(t *testing.T) {
	cm := queue.NewConnectionManager()
	routeKey := "origin:dest"

	healthyServer, healthyClient, cleanupHealthy := newTestWSPair(t)
	defer cleanupHealthy()

	failingServer, failingClient, cleanupFailing := newTestWSPair(t)
	defer cleanupFailing()

	cm.AddSubscriber(routeKey, failingServer)
	cm.AddSubscriber(routeKey, healthyServer)
	require.Equal(t, 2, cm.GetSubscriberCount(routeKey))

	// Close the failing connection so WriteJSON deterministically fails.
	require.NoError(t, failingServer.Close())
	_ = failingClient.Close()

	done := make(chan struct{})
	go func() {
		cm.BroadcastToRoute(routeKey, map[string]interface{}{
			"type":  "queue_update",
			"value": 42,
		})
		close(done)
	}()

	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("BroadcastToRoute deadlocked while cleaning up failed subscriber")
	}

	assert.Equal(t, 1, cm.GetSubscriberCount(routeKey))

	var received map[string]interface{}
	require.NoError(t, healthyClient.SetReadDeadline(time.Now().Add(2*time.Second)))
	require.NoError(t, healthyClient.ReadJSON(&received))
	assert.Equal(t, "queue_update", received["type"])
	assert.Equal(t, float64(42), received["value"])
}

func TestConnectionManager_BroadcastToRoute_ConcurrentSafe(t *testing.T) {
	cm := queue.NewConnectionManager()
	routeKey := "concurrent-route"

	s1, c1, cleanup1 := newTestWSPair(t)
	defer cleanup1()
	s2, c2, cleanup2 := newTestWSPair(t)
	defer cleanup2()

	cm.AddSubscriber(routeKey, s1)
	cm.AddSubscriber(routeKey, s2)
	require.NoError(t, s2.Close())
	_ = c2.Close()

	// Drain messages sent to healthy client in background.
	readDone := make(chan struct{})
	go func() {
		defer close(readDone)
		for {
			_ = c1.SetReadDeadline(time.Now().Add(500 * time.Millisecond))
			var msg map[string]interface{}
			if err := c1.ReadJSON(&msg); err != nil {
				return
			}
		}
	}()

	var wg sync.WaitGroup
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			cm.BroadcastToRoute(routeKey, map[string]int{"seq": idx})
			_ = cm.GetSubscriberCount(routeKey)
		}(i)
	}
	wg.Wait()
	_ = c1.Close()
	<-readDone

	assert.Equal(t, 1, cm.GetSubscriberCount(routeKey))
}
