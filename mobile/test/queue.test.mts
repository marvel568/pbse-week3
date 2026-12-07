// Run with: npm run test:queue (Node 22.15+; uses Node's built-in SQLite)
// Reservation-focused tests for the durable mutation queue.
import { registerHooks } from 'node:module';

const here = new URL('./', import.meta.url);
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'expo-sqlite') {
      return { url: new URL('sqlite-stub.mjs', here).href, shortCircuit: true };
    }
    if (spec === 'expo-crypto') {
      return { url: new URL('crypto-stub.mjs', here).href, shortCircuit: true };
    }
    return next(spec, ctx);
  },
});

import assert from 'node:assert/strict';

const { openKantinDb } = await import('../src/data/db.ts');
const { ReservationRepository } = await import('../src/data/reservations.ts');
const { enqueue, drainOnce, recoverInflight, nextDelayMs } = await import('../src/data/queue.ts');
const { FaultyTransport } = await import('../src/data/transport.ts');

type ReservationBody = {
  roomId: string;
  startTime: string;
  endTime: string;
  order?: number;
};

const reservation = (roomId: string): ReservationBody => ({
  roomId,
  startTime: '2026-12-08T10:00:00+07:00',
  endTime: '2026-12-08T11:00:00+07:00',
});

// Mimics server idempotency: repeating a key replays its first response and
// does not create another reservation.
function fakeServer(options: {
  stuckRooms?: Set<string>;
  refusedRooms?: Set<string>;
  conflictingRooms?: Set<string>;
} = {}) {
  const responses = new Map<string, { ok: boolean; status: number; body: unknown }>();
  const created: Array<{ key: string; body: ReservationBody }> = [];
  let nextId = 1;

  const transport = {
    async call(_operation: string, body: ReservationBody, headers: Record<string, string>) {
      const key = headers['Idempotency-Key'];
      assert.ok(key, 'reservation requests must carry an idempotency key');

      const previous = responses.get(key);
      if (previous) return previous;

      if (options.stuckRooms?.has(body.roomId)) {
        return { ok: false, status: 503, body: null };
      }

      if (options.refusedRooms?.has(body.roomId)) {
        const reply = {
          ok: false,
          status: 422,
          body: {
            type: 'https://api.example.com/problems/validation-failed',
            title: 'One or more fields are invalid',
            status: 422,
          },
        };
        responses.set(key, reply);
        return reply;
      }

      if (options.conflictingRooms?.has(body.roomId)) {
        const reply = {
          ok: false,
          status: 409,
          body: {
            type: 'https://api.example.com/problems/reservation-conflict',
            title: 'Room is already reserved',
            status: 409,
          },
        };
        responses.set(key, reply);
        return reply;
      }

      const reply = {
        ok: true,
        status: 201,
        body: { id: `res_test${nextId++}` },
      };
      responses.set(key, reply);
      created.push({ key, body });
      return reply;
    },
  };

  return { transport, created };
}

async function makeReady(db: any) {
  await db.runAsync(`UPDATE mutation_queue SET next_attempt_at = 0`);
}

async function idle(repo: any) {
  await repo.sync();
}

// 1. Reserving offline saves the local record and its queue entry without throwing.
{
  const db = await openKantinDb();
  const server = fakeServer();
  const faulty = new FaultyTransport(server.transport);
  faulty.mode = 'offline';
  const repo = new ReservationRepository(db, faulty);

  const localId = await repo.reserve(reservation('room_7Kq'));
  await idle(repo);

  const saved = (await repo.listLocal()).find((item: any) => item.local_id === localId);
  const queued = await db.getAllAsync<any>(`SELECT * FROM mutation_queue`);
  assert.equal(saved?.status, 'pending');
  assert.equal(saved?.pending, 1);
  assert.equal(queued.length, 1);
  assert.equal(queued[0].operation, 'createReservation');
  assert.equal(server.created.length, 0);
  console.log('PASS offline reservation is stored locally and queued');
}

// 2. If the server acts but its reply is lost, retrying the same key creates once.
{
  const db = await openKantinDb();
  const server = fakeServer();
  const faulty = new FaultyTransport(server.transport);
  const repo = new ReservationRepository(db, faulty);

  faulty.mode = 'offline';
  const localId = await repo.reserve(reservation('room_7Kq'));
  await idle(repo);
  const [before] = await db.getAllAsync<any>(`SELECT idempotency_key FROM mutation_queue`);

  faulty.mode = 'lostReply';
  await makeReady(db);
  await repo.sync();

  faulty.mode = 'ok';
  await makeReady(db);
  await repo.sync();

  const [after] = await db.getAllAsync<any>(`SELECT idempotency_key FROM mutation_queue`);
  const saved = (await repo.listLocal()).find((item: any) => item.local_id === localId);
  assert.equal(before.idempotency_key, after.idempotency_key);
  assert.equal(server.created.length, 1);
  assert.equal(saved?.status, 'confirmed');
  assert.equal(saved?.pending, 0);
  console.log('PASS lost reply retries with the same key and creates once');
}

// 3. A row left inflight by app termination is recovered and retried after restart.
{
  const db = await openKantinDb();
  const server = fakeServer();
  const faulty = new FaultyTransport(server.transport);
  faulty.mode = 'offline';
  const repo = new ReservationRepository(db, faulty);

  const localId = await repo.reserve(reservation('room_3Rb'));
  await idle(repo);
  await db.runAsync(`UPDATE mutation_queue SET state = 'inflight'`);
  await recoverInflight(db);

  faulty.mode = 'ok';
  await makeReady(db);
  await repo.sync();

  const saved = (await repo.listLocal()).find((item: any) => item.local_id === localId);
  assert.equal(server.created.length, 1);
  assert.equal(saved?.status, 'confirmed');
  console.log('PASS inflight reservation is recovered after restart');
}

// 4. A documented 422 refusal stops retrying, clears pending, and leaves a message.
{
  const db = await openKantinDb();
  const server = fakeServer({ refusedRooms: new Set(['room_bad']) });
  const repo = new ReservationRepository(db, server.transport);

  const localId = await repo.reserve(reservation('room_bad'));
  await repo.sync();

  const saved = (await repo.listLocal()).find((item: any) => item.local_id === localId);
  const [queued] = await db.getAllAsync<any>(`SELECT state FROM mutation_queue`);
  assert.equal(saved?.status, 'rejected');
  assert.equal(saved?.pending, 0);
  assert.ok(saved?.message);
  assert.equal(queued.state, 'done');
  console.log('PASS permanent refusal stops and marks the local reservation rejected');
}

// 5. A room/time conflict is surfaced to the user instead of retried forever.
{
  const db = await openKantinDb();
  const server = fakeServer({ conflictingRooms: new Set(['room_busy']) });
  const repo = new ReservationRepository(db, server.transport);

  const localId = await repo.reserve(reservation('room_busy'));
  await repo.sync();

  const saved = (await repo.listLocal()).find((item: any) => item.local_id === localId);
  assert.equal(saved?.status, 'rejected');
  assert.match(saved?.message ?? '', /no longer available/i);
  console.log('PASS room conflict is reflected in local reservation state');
}

// 6. Full jitter grows its ceiling and never exceeds the five-minute cap.
{
  const originalRandom = Math.random;
  Math.random = () => 0.5;
  try {
    assert.equal(nextDelayMs(0), 500);
    assert.equal(nextDelayMs(1), 1000);
    assert.equal(nextDelayMs(10), 150_000);
  } finally {
    Math.random = originalRandom;
  }
  console.log('PASS retry delay uses exponential full jitter with a cap');
}

// 7. Queue lanes preserve same-entity order: one pass sends only the oldest row.
{
  const db = await openKantinDb();
  const sent: number[] = [];
  const laneTransport = {
    async call(_operation: string, body: ReservationBody) {
      sent.push(body.order!);
      return { ok: true, status: 201, body: {} };
    },
  };

  await db.withExclusiveTransactionAsync(async (txn: any) => {
    await enqueue(txn, 'room', 'room_7Kq', 'createReservation', { ...reservation('room_7Kq'), order: 1 });
    await enqueue(txn, 'room', 'room_7Kq', 'createReservation', { ...reservation('room_7Kq'), order: 2 });
  });

  await drainOnce(db, laneTransport, async () => {});
  assert.deepEqual(sent, [1]);
  await drainOnce(db, laneTransport, async () => {});
  assert.deepEqual(sent, [1, 2]);
  console.log('PASS same-entity queue rows are sent in order');
}

// 8. A stuck room lane does not block a different room lane.
{
  const db = await openKantinDb();
  const sent: string[] = [];
  const laneTransport = {
    async call(_operation: string, body: ReservationBody) {
      sent.push(body.roomId);
      if (body.roomId === 'room_stuck') return { ok: false, status: 503, body: null };
      return { ok: true, status: 201, body: {} };
    },
  };

  await db.withExclusiveTransactionAsync(async (txn: any) => {
    await enqueue(txn, 'room', 'room_stuck', 'createReservation', reservation('room_stuck'));
    await enqueue(txn, 'room', 'room_free', 'createReservation', reservation('room_free'));
  });

  await drainOnce(db, laneTransport, async () => {});
  const rows = await db.getAllAsync<any>(`SELECT entity_id, state FROM mutation_queue ORDER BY id`);
  assert.deepEqual(sent, ['room_stuck', 'room_free']);
  assert.deepEqual(rows.map((row: any) => `${row.entity_id}:${row.state}`), [
    'room_stuck:failed',
    'room_free:done',
  ]);
  console.log('PASS one stuck room lane does not block another');
}

// Expired-cursor/full-resync coverage still requires a delta-sync endpoint in the API.
