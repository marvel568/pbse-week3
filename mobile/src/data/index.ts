// The composition root: the only place that chooses implementations.
import * as Network from 'expo-network';
import { openKantinDb } from './db';
import { recoverInflight } from './queue';
import { FaultyTransport, HttpTransport } from './transport';
import { RoomRepository } from './rooms';
import { ReservationRepository } from './reservations';

export async function createApp(getToken: () => Promise<string | null>) {
  const db = await openKantinDb();
  await recoverInflight(db);

  const http = new HttpTransport(getToken);
  const transport = __DEV__ ? new FaultyTransport(http) : http;
  const rooms = new RoomRepository(transport);
  const reservations = new ReservationRepository(db, transport);

  void reservations.sync();

  Network.addNetworkStateListener(state => {
    if (state.isConnected && state.isInternetReachable !== false) {
      void reservations.sync();
    }
  });

  return { transport, rooms, reservations };
}