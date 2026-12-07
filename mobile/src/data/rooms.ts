import type { Transport } from './transport';

export type Room = {
  id: string;
  roomNumber: string;
  capacity: number;
  location: string;
  isAvailable: boolean;
};

export class RoomRepository {
  constructor(private transport: Transport) {}

  async listRooms(): Promise<Room[]> {
    const reply = await this.transport.call('listRooms', undefined, {});

    if (!reply.ok) {
      throw new Error(`Room request failed: ${reply.status}`);
    }

    const body = reply.body;

    if (
      typeof body !== 'object' ||
      body === null ||
      !('items' in body) ||
      !Array.isArray(body.items)
    ) {
      throw new Error('The server response did not contain a room list.');
    }

    return body.items as Room[];
  }
}