import { useState } from 'react';
import { ActivityIndicator, Button, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Auth0Provider, useAuth0 } from 'react-native-auth0';

import { createApp } from './src/data';
import type { RoomRepository } from './src/data/rooms';
import type { ReservationRepository } from './src/data/reservations';
import RoomListScreen from './src/screens/RoomListScreen';

const AUTH0_DOMAIN = 'roomreservation-pbse.au.auth0.com';
const AUTH0_CLIENT_ID = 'qh0AtoEHcEjZUaSZrBqiha9stGak7ROv';
const API_AUDIENCE = 'https://studyroom-api';
const APP_SCHEME = 'com.kantin.mobile';

// Ask Auth0 for the room permission and permission to create reservations.
const AUTH0_SCOPE =
  'openid profile email offline_access rooms:read reservations:write';

function MobileApp() {
  const { authorize, getCredentials } = useAuth0();

  const [repositories, setRepositories] = useState<{
    rooms: RoomRepository;
    reservations: ReservationRepository;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setBusy(true);
    setError(null);

    try {
      await authorize(
        {
          audience: API_AUDIENCE,
          scope: AUTH0_SCOPE,
        },
        {
          customScheme: APP_SCHEME,
        },
      );

      // Auth0 securely stores credentials. Retrieve the latest access token
      // whenever the transport needs one, including after token renewal.
      const getAccessToken = async () => {
        const credentials = await getCredentials();
        return credentials.accessToken;
      };

      const app = await createApp(getAccessToken);

      setRepositories({
        rooms: app.rooms,
        reservations: app.reservations,
      });
    } catch {
      setError('Sign-in failed. Check the Auth0 app settings and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (repositories) {
    return (
      <RoomListScreen
        repository={repositories.rooms}
        reservations={repositories.reservations}
      />
    );
  }

  return (
    <View style={{ flex: 1, justifyContent: 'center', gap: 16, padding: 24 }}>
      {busy ? (
        <ActivityIndicator />
      ) : (
        <Button title="Sign in" onPress={() => void signIn()} />
      )}
      {error ? <Text>{error}</Text> : null}
    </View>
  );
}

export default function App() {
  return (
    <Auth0Provider domain={AUTH0_DOMAIN} clientId={AUTH0_CLIENT_ID}>
      <MobileApp />
      <StatusBar style="auto" />
    </Auth0Provider>
  );
}