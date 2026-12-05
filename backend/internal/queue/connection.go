package queue

import (
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

type subscriber struct {
	conn    *websocket.Conn
	writeMu sync.Mutex
}

type ConnectionManager struct {
	subscribers map[string][]*subscriber
	mutex       sync.RWMutex
}

func NewConnectionManager() *ConnectionManager {
	return &ConnectionManager{
		subscribers: make(map[string][]*subscriber),
	}
}

func (cm *ConnectionManager) AddSubscriber(routeKey string, conn *websocket.Conn) {
	if conn == nil {
		return
	}
	cm.mutex.Lock()
	defer cm.mutex.Unlock()
	for _, existing := range cm.subscribers[routeKey] {
		if existing.conn == conn {
			return
		}
	}
	cm.subscribers[routeKey] = append(cm.subscribers[routeKey], &subscriber{conn: conn})
}

func (cm *ConnectionManager) RemoveSubscribers(routeKey string, conn *websocket.Conn) {
	if conn == nil {
		return
	}
	cm.mutex.Lock()
	defer cm.mutex.Unlock()
	cm.removeSubscriberLocked(routeKey, conn)
}

// removeSubscriberLocked removes a single connection from routeKey while cm.mutex is held.
func (cm *ConnectionManager) removeSubscriberLocked(routeKey string, conn *websocket.Conn) {
	subs, exists := cm.subscribers[routeKey]
	if !exists {
		return
	}
	for i, sub := range subs {
		if sub.conn == conn {
			subs[i] = nil
			updated := append(subs[:i], subs[i+1:]...)
			if len(updated) == 0 {
				delete(cm.subscribers, routeKey)
			} else {
				cm.subscribers[routeKey] = updated
			}
			return
		}
	}
}

func (cm *ConnectionManager) BroadcastToRoute(routeKey string, message interface{}) {
	// Snapshot subscribers under RLock so network I/O runs without holding the map mutex.
	cm.mutex.RLock()
	subs := append([]*subscriber(nil), cm.subscribers[routeKey]...)
	cm.mutex.RUnlock()

	if len(subs) == 0 {
		return
	}

	var failed []*websocket.Conn
	for _, sub := range subs {
		sub.writeMu.Lock()
		err := sub.conn.WriteJSON(message)
		sub.writeMu.Unlock()
		if err != nil {
			failed = append(failed, sub.conn)
		}
	}

	if len(failed) > 0 {
		cm.mutex.Lock()
		for _, conn := range failed {
			cm.removeSubscriberLocked(routeKey, conn)
		}
		cm.mutex.Unlock()
	}
}

func (cm *ConnectionManager) GetSubscriberCount(routeKey string) int {
	cm.mutex.RLock()
	defer cm.mutex.RUnlock()

	return len(cm.subscribers[routeKey])
}

// SimpleQueueNotifier is a basic implementation that forwards notifications to the connection manager
type SimpleQueueNotifier struct {
	ConnMgr *ConnectionManager
}

// NotifyQueueUpdate forwards the queue update notification to the connection manager
func (n *SimpleQueueNotifier) NotifyQueueUpdate(fromID, toID uuid.UUID) {
	routeKey := fromID.String() + ":" + toID.String()

	// Create a lightweight notification message
	updateMsg := map[string]interface{}{
		"type":          "queue_update",
		"from_terminal": fromID.String(),
		"to_terminal":   toID.String(),
		"timestamp":     time.Now().Unix(),
	}

	// Broadcast to all subscribers of this route
	n.ConnMgr.BroadcastToRoute(routeKey, updateMsg)
}
