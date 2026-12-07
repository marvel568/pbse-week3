import * as Crypto from 'expo-crypto';
import type { Db } from './db';
import { enqueue, drainOnce, type Outcome } from './queue';
import type { Transport } from './transport';

export type NewReservation = {
  roomId: string;
  startTime: string;
  endTime: string;
};

export type LocalReservation = {
  local_id: string;
  room_id: string;
  start_time: string;
  end_time: string;
  status: 'pending' | 'confirmed' | 'rejected';
  pending: number;
  message: string | null;
};

export class ReservationRepository {
  private running: Promise<void> | null = null;

  constructor(private db: Db, private transport: Transport) {}

  listLocal(): Promise<LocalReservation[]> {
    return this.db.getAllAsync<LocalReservation>(
      `SELECT * FROM local_reservations ORDER BY rowid DESC`,
    );
  }

  async reserve(input: NewReservation): Promise<string> {
    const localId = Crypto.randomUUID();

    await this.db.withExclusiveTransactionAsync(async txn => {
      await txn.runAsync(
        `INSERT INTO local_reservations
          (local_id, room_id, start_time, end_time, status, pending, message)
         VALUES (?, ?, ?, ?, 'pending', 1, NULL)`,
        localId,
        input.roomId,
        input.startTime,
        input.endTime,
      );

      await enqueue(
        txn,
        'reservation',
        localId,
        'createReservation',
        input,
      );
    });

    void this.sync();
    return localId;
  }

  sync(): Promise<void> {
    this.running ??= drainOnce(
      this.db,
      this.transport,
      (row, outcome) => this.settle(row.entity_id, outcome),
    ).finally(() => {
      this.running = null;
    });

    return this.running;
  }

  private async settle(localId: string, outcome: Outcome): Promise<void> {
    if (outcome === 'accepted') {
      await this.db.runAsync(
        `UPDATE local_reservations
         SET status = 'confirmed', pending = 0, message = NULL
         WHERE local_id = ?`,
        localId,
      );
      return;
    }

    if (outcome === 'conflicting') {
      await this.db.runAsync(
        `UPDATE local_reservations
         SET status = 'rejected', pending = 0,
             message = 'That room or time is no longer available. Choose another time.'
         WHERE local_id = ?`,
        localId,
      );
      return;
    }

    if (outcome === 'permanent') {
      await this.db.runAsync(
        `UPDATE local_reservations
         SET status = 'rejected', pending = 0,
             message = 'The reservation was refused. Review the details and try again.'
         WHERE local_id = ?`,
        localId,
      );
    }
  }
}