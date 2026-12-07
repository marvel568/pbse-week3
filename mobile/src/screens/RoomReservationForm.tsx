import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ReservationRepository } from '../data/reservations';
import { useRoomReservation } from './useRoomReservation';

type Props = {
  roomId: string;
  repository: ReservationRepository;
};

export default function RoomReservationForm({ roomId, repository }: Props) {
  const form = useRoomReservation(roomId, repository);

  return (
    <View style={styles.form}>
      <TextInput
        accessibilityLabel="Reservation start time"
        placeholder="Start, e.g. 2026-12-08T10:00:00+07:00"
        value={form.startTime}
        onChangeText={form.setStartTime}
        autoCapitalize="none"
      />
      <TextInput
        accessibilityLabel="Reservation end time"
        placeholder="End, e.g. 2026-12-08T11:00:00+07:00"
        value={form.endTime}
        onChangeText={form.setEndTime}
        autoCapitalize="none"
      />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Reserve room ${roomId}`}
        style={styles.button}
        onPress={() => void form.reserve()}
      >
        <Text>Reserve</Text>
      </Pressable>

      {form.error ? <Text>{form.error}</Text> : null}
      {form.result.kind === 'pending' ? <Text>Pending sync</Text> : null}
      {form.result.kind === 'confirmed' ? <Text>Reservation confirmed</Text> : null}
      {form.result.kind === 'rejected' ? <Text>{form.result.message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 8, paddingTop: 12 },
  button: { minHeight: 48, justifyContent: 'center', padding: 12, backgroundColor: '#e8e8e8' },
});