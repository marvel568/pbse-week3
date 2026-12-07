import { useEffect, useState } from 'react';
import type { ReservationRepository } from '../data/reservations';

type Result =
  | { kind: 'none' }
  | { kind: 'pending'; id: string }
  | { kind: 'confirmed' }
  | { kind: 'rejected'; message: string };

export function useRoomReservation(
  roomId: string,
  repository: ReservationRepository,
) {
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [result, setResult] = useState<Result>({ kind: 'none' });
  const [error, setError] = useState('');

  useEffect(() => {
    if (result.kind !== 'pending') return;

    const timer = setInterval(async () => {
      const reservations = await repository.listLocal();
      const saved = reservations.find(item => item.local_id === result.id);

      if (saved?.status === 'confirmed') setResult({ kind: 'confirmed' });
      if (saved?.status === 'rejected') {
        setResult({
          kind: 'rejected',
          message: saved.message ?? 'The reservation was refused.',
        });
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [repository, result]);

  async function reserve() {
    setError('');

    if (!startTime || !endTime || Date.parse(endTime) <= Date.parse(startTime)) {
      setError('Enter valid start and end times. The end must be later.');
      return;
    }

    try {
      const id = await repository.reserve({ roomId, startTime, endTime });
      setResult({ kind: 'pending', id });
    } catch {
      setError('Could not save the reservation on this phone.');
    }
  }

  return { startTime, setStartTime, endTime, setEndTime, result, error, reserve };
}