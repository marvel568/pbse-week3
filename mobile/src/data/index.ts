// The composition root (Meeting 9): the only place that chooses implementations.
import { openKantinDb } from './db';
import { DeliveryRepository } from './deliveries';
import { recoverInflight } from './queue';
import { FaultyTransport, HttpTransport } from './transport';
import { RoomRepository } from './rooms';
import { ReservationRepository } from './reservations';
import * as Network from 'expo-network';


export async function createApp(getToken: () => Promise<string | null>) {
  const db = await openKantinDb();
  await recoverInflight(db);                              // a kill mid-request: retry it

  const http = new HttpTransport(getToken);
  const transport = __DEV__ ? new FaultyTransport(http) : http;  // debug menu: dev only
  const rooms = new RoomRepository(transport);

  const reservations = new ReservationRepository(db, transport);
  void reservations.sync();
  return { transport, rooms, reservations };

  Network.addNetworkStateListener(state => {
  if (state.isConnected && state.isInternetReachable !== false) {
    void reservations.sync();
  }
});

}
