import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { createApp } from './src/data';
import type { RoomRepository } from './src/data/rooms';
import RoomListScreen from './src/screens/RoomListScreen';
import { getAccessToken } from './PATH_TO_YOUR_EXISTING_AUTH_MODULE'; -- //NEED TO DO THIS


export default function App() {
  const [repository, setRepository] = useState<RoomRepository | null>(null);
  const [startupFailed, setStartupFailed] = useState(false);

  useEffect(() => {
    let stillMounted = true;

    void createApp(getAccessToken).then(setServices); //THIS ASWELL

    void createApp(async () => null)
      .then(app => {
        if (stillMounted) setRepository(app.rooms);
      })
      .catch(() => {
        if (stillMounted) setStartupFailed(true);
      });

    return () => {
      stillMounted = false;
    };
  }, []);

  return (
    <>
      {repository ? (
        <RoomListScreen repository={repository} />
      ) : startupFailed ? (
        <View>
          <Text>The app could not start. Close and reopen it.</Text>
        </View>
      ) : (
        <ActivityIndicator style={{ flex: 1 }} />
      )}
      <StatusBar style="auto" />
    </>
  );
}