import { useEffect, useState } from 'react';
import type { Room, RoomRepository } from '../data/rooms';

export type RoomListState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'empty' }
  | { kind: 'content'; rooms: Room[] };

export type RoomListEvent = { type: 'RefreshTapped' };

export function useRoomListScreen(repository: RoomRepository) {
  const [state, setState] = useState<RoomListState>({ kind: 'loading' });
  const [reloadNumber, setReloadNumber] = useState(0);

  useEffect(() => {
    let stillMounted = true;

    async function loadRooms() {
      setState({ kind: 'loading' });

      try {
        const rooms = await repository.listRooms();

        if (stillMounted) {
          setState(
            rooms.length === 0
              ? { kind: 'empty' }
              : { kind: 'content', rooms },
          );
        }
      } catch {
        if (stillMounted) {
          setState({ kind: 'error' });
        }
      }
    }

    void loadRooms();

    return () => {
      stillMounted = false;
    };
  }, [repository, reloadNumber]);

  function onEvent(event: RoomListEvent) {
    if (event.type === 'RefreshTapped') {
      setReloadNumber(number => number + 1);
    }
  }

  return { state, onEvent };
}