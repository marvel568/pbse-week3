import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { RoomRepository } from '../data/rooms';
import { useRoomListScreen } from './useRoomListScreen';
import type { ReservationRepository } from '../data/reservations';
import RoomReservationForm from './RoomReservationForm';

type Props = {
  repository: RoomRepository;
  reservations: ReservationRepository;
};

export default function RoomListScreen({ repository, reservations }: Props) {
    const { state, onEvent } = useRoomListScreen(repository);

  if (state.kind === 'loading') {
    return (
      <View style={styles.message}>
        <ActivityIndicator accessibilityLabel="Loading rooms" />
        <Text>Loading rooms…</Text>
      </View>
    );
  }

  if (state.kind === 'error') {
    return (
      <View style={styles.message}>
        <Text>Could not load rooms. Check your connection and try again.</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Try loading rooms again"
          hitSlop={8}
          onPress={() => onEvent({ type: 'RefreshTapped' })}
          style={styles.button}
        >
          <Text>Try again</Text>
        </Pressable>
      </View>
    );
  }

  if (state.kind === 'empty') {
    return (
      <View style={styles.message}>
        <Text>No rooms were found.</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh the room list"
          hitSlop={8}
          onPress={() => onEvent({ type: 'RefreshTapped' })}
          style={styles.button}
        >
          <Text>Refresh</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <FlatList
      contentContainerStyle={styles.list}
      data={state.rooms}
      keyExtractor={room => room.id}
      renderItem={({ item }) => (
        <View style={styles.room}>
          <Text style={styles.title}>Room {item.roomNumber}</Text>
          <Text>Location: {item.location}</Text>
          <Text>Capacity: {item.capacity}</Text>
          <Text>
            Availability: {item.isAvailable ? 'Available' : 'Not available'}
          </Text>
          <RoomReservationForm roomId={item.id} repository={reservations} />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, paddingTop: 48 },
  room: { padding: 16, borderBottomWidth: 1, borderColor: '#ccc', gap: 4 },
  title: { fontSize: 20, fontWeight: 'bold' },
  message: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: 24,
  },
  button: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 16,
    backgroundColor: '#e8e8e8',
  },
});