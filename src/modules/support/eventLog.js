function nowIso() { return new Date().toISOString(); }

function logEvent(db, { entityType, entityId, eventType, actor = 'gateway', fromStatus = null, toStatus = null, summary, metadata = null }) {
  db.prepare(`INSERT INTO event_log (entity_type, entity_id, event_type, actor, from_status, to_status, summary, metadata, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(entityType, entityId, eventType, actor, fromStatus, toStatus, summary, metadata ? JSON.stringify(metadata) : null, nowIso());
}

function getEvents(db, entityType, entityId) {
  return db.prepare('SELECT * FROM event_log WHERE entity_type = ? AND entity_id = ? ORDER BY id ASC').all(entityType, entityId)
    .map((r) => ({ ...r, metadata: r.metadata ? JSON.parse(r.metadata) : null }));
}

module.exports = { logEvent, getEvents };
