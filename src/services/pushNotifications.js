import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { supabase } from '../../supabase';
import { COLORS_LIGHT } from '../theme';

export const setupPushNotificationHandler = () => {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
};

// Registra el dispositivo, pide permisos y devuelve el Expo Push Token
export const registerForPushNotifications = async () => {
  if (!Device.isDevice) {
    console.log('Push notifications solo funcionan en dispositivo físico');
    return null;
  }
  // Las push notifications remotas no funcionan en Expo Go SDK 53+
  // Solo se registran en development build o producción
  try {
    const { default: Constants } = await import('expo-constants');
    if (Constants.appOwnership === 'expo') return null; // corriendo en Expo Go
  } catch (_) {}


  // Canal de Android (obligatorio en Android 8+)
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'alboom',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: COLORS_LIGHT.brand,
      sound: 'default',
    });
  }

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== 'granted') {
    console.log('Permisos de notificación denegados');
    return null;
  }

  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({
      projectId: '44353b6b-68c5-4521-8e82-5f0a760ceaa5',
    });
    return token;
  } catch (e) {
    console.log('Error obteniendo push token:', e.message);
    return null;
  }
};

// Guarda el token en la tabla push_tokens de Supabase (upsert por user_id)
export const savePushToken = async (token) => {
  if (!token) return;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  await supabase.from('push_tokens').upsert({
    user_id: user.id,
    token,
    platform: Platform.OS,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id' });
};

// Envia push a una lista de userIds en un solo batch (1 query de tokens + 1 request a Expo)
// Push helpers: todas las notificaciones pasan por la Edge Function.
// Esto evita que cualquier cliente pueda spamear exp.host directamente.
// La Edge Function verifica el JWT, lee los tokens con service-role
// y hace el fan-out a Expo de forma segura en el servidor.

/**
 * Envia la misma notificacion a varios usuarios.
 * @param {string[]} userIds
 * @param {string} title
 * @param {string} body
 * @param {object} [data]
 */
export const getPushAlbumId = (data = {}) => data.album_id || data.albumId || null;
export const normalizePushData = (albumId, data = {}) => ({ ...data, album_id: albumId });

export const sendPushToUsers = async (userIds, title, body, data = {}) => {
  if (!userIds?.length) return;
  const albumId = getPushAlbumId(data);
  if (!albumId) {
    console.log('sendPushToUsers omitido: falta album_id');
    return;
  }
  try {
    await supabase.functions.invoke('send-push', {
      body: { albumId, recipientUserIds: userIds, title, body, data: normalizePushData(albumId, data) },
    });
  } catch (e) {
    console.log('sendPushToUsers error:', e.message);
  }
};

// Mantener sendPushToUser para compatibilidad con sitios de llamada individuales
export const sendPushToUser = (userId, title, body, data = {}) =>
  sendPushToUsers([userId], title, body, data);

/**
 * Envia notificaciones distintas a distintos usuarios (ej. reacciones, comentarios).
 * @param {Array<{userId: string, title: string, body: string, data?: object}>} messages
 */
export const sendPushBatch = async (messages) => {
  if (!messages?.length) return;
  const validMessages = messages
    .map(m => {
      const albumId = getPushAlbumId(m.data || m);
      if (!albumId) return null;
      return { ...m, albumId, data: normalizePushData(albumId, m.data || {}) };
    })
    .filter(Boolean);
  if (validMessages.length === 0) {
    console.log('sendPushBatch omitido: faltan album_id');
    return;
  }
  try {
    await supabase.functions.invoke('send-push', {
      body: { messages: validMessages },
    });
  } catch (e) {
    console.log('sendPushBatch error:', e.message);
  }
};

// Envia push a todos los colaboradores de un album en una sola pasada
export const notifyAlbumCollaborators = async (albumId, senderId, title, body, data = {}) => {
  if (!albumId) return;
  try {
    await supabase.functions.invoke('send-push', {
      body: { albumId, title, body, data: normalizePushData(albumId, data) },
    });
  } catch (e) {
    console.log('notifyAlbumCollaborators error:', e.message);
  }
};
