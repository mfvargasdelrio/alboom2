import React from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as MediaLibrary from 'expo-media-library';
import { supabase } from '../../supabase';
import { AUTO_UPLOAD_ENABLED_KEY } from './autoUpload';
import { registerGeofences } from './geofencing';
import { getDeviceId } from './uploadQueue';

// Lo que necesita la línea de estado de la subida (src/utils/uploadStatus.js).
// Solo lee: nunca pide permisos ni toca la cola.

const WAIT_MS = 10000; // con señal muy débil no se deja la línea vacía
const inTime = (query) => Promise.race([
  Promise.resolve(query).catch((error) => ({ data: null, error })),
  new Promise((done) => { setTimeout(() => done({ data: null, error: { message: 'timeout' } }), WAIT_MS); }),
]);
// Los errores de la base traen código; sin código, la consulta no llegó.
const didNotArrive = ({ error }) => !!error && !error.code;

export const readUploadFacts = async (albumId) => {
  const [profile, media, background, album, queue] = await Promise.all([
    AsyncStorage.getItem(AUTO_UPLOAD_ENABLED_KEY).catch(() => null),
    MediaLibrary.getPermissionsAsync().catch(() => ({})),
    Location.getBackgroundPermissionsAsync().catch(() => ({})),
    inTime(supabase.from('albums').select('auto_upload').eq('id', albumId).maybeSingle()),
    getDeviceId().then((device) => inTime(supabase.from('pending_uploads').select('id')
      .eq('album_id', albumId).eq('device_id', device).in('status', ['queued', 'processing', 'retrying']).limit(1)))
      .catch((error) => ({ data: null, error })),
  ]);
  return {
    profileOn: profile !== 'false',
    // Con "solo algunas fotos" el teléfono también responde "granted"
    allPhotos: media.status === 'granted' && media.accessPrivileges !== 'limited',
    always: background.status === 'granted',
    ownerOn: album.data ? album.data.auto_upload !== false : null,
    pending: (queue.data || []).length > 0,
    offline: didNotArrive(album) || didNotArrive(queue),
  };
};

// Se lee al entrar, al volver a la pantalla y al volver de los ajustes del teléfono.
export const useUploadFacts = (albumId, navigation) => {
  const [facts, setFacts] = React.useState(null);
  const last = React.useRef({ turn: 0, always: null });
  const refresh = React.useCallback(async () => {
    const turn = ++last.current.turn;
    const next = await readUploadFacts(albumId);
    if (turn !== last.current.turn) return;
    // Recién permitió la ubicación todo el tiempo: sin esto, las zonas quedarían sin
    // vigilar hasta el próximo arranque y la línea diría algo que no es cierto.
    if (last.current.always === false && next.always) await registerGeofences().catch(() => {});
    last.current.always = next.always;
    setFacts(next);
  }, [albumId]);
  React.useEffect(() => {
    refresh();
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(); });
    const stopFocus = navigation.addListener('focus', refresh);
    return () => { last.current.turn = -1e9; app.remove(); stopFocus(); };
  }, [refresh, navigation]);
  // "Quedan fotos por subir" se va sola cuando terminan, sin tener que salir y volver
  React.useEffect(() => {
    if (!facts?.pending) return undefined;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && navigation.isFocused()) refresh();
    }, 15000);
    return () => clearInterval(timer);
  }, [facts?.pending, refresh, navigation]);
  return { facts, refresh };
};
