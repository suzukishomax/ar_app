// メッセージの保存とリアルタイム同期
//
// - Firebase Realtime Database（VITE_FIREBASE_DATABASE_URL が設定されているとき）
//     rooms/{room}/messages/{pushId} = {uid, name, text, font, ts}
// - 未設定ならローカルモード（同じブラウザのタブ間だけで同期。動作確認用）

const env = import.meta.env
const DB_URL = env.VITE_FIREBASE_DATABASE_URL
const HISTORY = 80

/**
 * @param {string} room
 * @param {{onMessage(msg), onStatus(status: 'connecting'|'online'|'offline'|'local')}} handlers
 * @returns {Promise<{mode: 'firebase'|'local', send(msg): Promise}>}
 */
export async function connectRoom(room, handlers) {
  handlers.onStatus('connecting')
  if (DB_URL) {
    try {
      return await connectFirebase(room, handlers)
    } catch (e) {
      console.error('[chat] Firebase に接続できないのでローカルモードで動かします', e)
    }
  }
  return connectLocal(room, handlers)
}

async function connectFirebase(room, {onMessage, onStatus}) {
  const [{initializeApp}, db] = await Promise.all([import('firebase/app'), import('firebase/database')])
  const config = {
    databaseURL: DB_URL,
    apiKey: env.VITE_FIREBASE_API_KEY,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
  }
  Object.keys(config).forEach((k) => config[k] || delete config[k])

  const database = db.getDatabase(initializeApp(config))
  const list = db.ref(database, `rooms/${room}/messages`)

  db.onChildAdded(db.query(list, db.limitToLast(HISTORY)), (snap) => {
    onMessage({id: snap.key, ...snap.val()})
  })
  db.onValue(db.ref(database, '.info/connected'), (snap) => onStatus(snap.val() ? 'online' : 'offline'))

  return {
    mode: 'firebase',
    send: (msg) => db.push(list, {...msg, ts: db.serverTimestamp()}),
  }
}

function connectLocal(room, {onMessage, onStatus}) {
  const key = `archat:local:${room}`
  const read = () => {
    try {
      return JSON.parse(localStorage.getItem(key)) || []
    } catch {
      return []
    }
  }
  read().forEach(onMessage)
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel(key) : null
  if (channel) channel.onmessage = (e) => onMessage(e.data)
  onStatus('local')

  return {
    mode: 'local',
    async send(msg) {
      const m = {...msg, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, ts: Date.now()}
      localStorage.setItem(key, JSON.stringify([...read(), m].slice(-HISTORY)))
      onMessage(m)
      channel?.postMessage(m)
    },
  }
}
