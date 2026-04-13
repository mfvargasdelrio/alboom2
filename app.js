// alubum v1.2.0
import { supabase } from './supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as MediaLibrary from 'expo-media-library';
import * as ImageManipulator from 'expo-image-manipulator';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import * as TaskManager from 'expo-task-manager';
// expo-background-fetch desactivado temporalmente
import * as Contacts from 'expo-contacts'; // npx expo install expo-contacts
import DateTimePicker from '@react-native-community/datetimepicker';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { registerRootComponent } from 'expo';
import React from 'react';
import { StyleSheet, Text, View, ScrollView, FlatList, TouchableOpacity, Animated, Easing, RefreshControl, TextInput, Platform, Share, Linking, Modal, Image, ImageBackground, StatusBar, AppState, Alert } from 'react-native';
import { NavigationContainer, useFocusEffect } from '@react-navigation/native';
import { useColorScheme } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useFonts, DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import MapView, { Polygon, Marker, Circle } from 'react-native-maps';

// ─── Design System ────────────────────────────────────────────────────────────
const C = {
  // Colores base
  bg:         '#F7F5F2',
  surface:    '#FFFFFF',
  surface2:   '#F0EDE8',
  brand:      '#C94B75',
  brandLight: '#FBEAF0',
  brandDark:  '#A33A5E',
  text:       '#1C1917',
  textSoft:   '#78716C',
  textFaint:  '#A8A29E',
  border:     '#E8E3DC',
  success:    '#16A34A',
  successBg:  '#DCFCE7',
  warn:       '#92400E',
  warnBg:     '#FEF3C7',
  // Sombra universal
  shadow: {
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 3,
  },
  shadowSm: {
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
};

// Fuentes DM Sans — se usan vía fontFamily en los estilos
const F = {
  regular:   'DMSans_400Regular',
  medium:    'DMSans_500Medium',
  semibold:  'DMSans_600SemiBold',
  bold:      'DMSans_700Bold',
};
// ─────────────────────────────────────────────────────────────────────────────

const LOCATION_TASK = 'background-location-task';

TaskManager.defineTask(LOCATION_TASK, async ({ data, error }) => {
  if (error) return;
  if (data) {
    const { locations } = data;
    console.log('Ubicacion en background:', locations);
  }
});

// ─── Push Notifications ───────────────────────────────────────────────────────

// Comportamiento cuando llega una notificación con la app ABIERTA
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

// Registra el dispositivo, pide permisos y devuelve el Expo Push Token
const registerForPushNotifications = async () => {
  if (!Device.isDevice) {
    console.log('Push notifications solo funcionan en dispositivo físico');
    return null;
  }

  // Canal de Android (obligatorio en Android 8+)
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'alubum',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#d4537e',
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
const savePushToken = async (token) => {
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

// Envía una push notification a un usuario específico (por su user_id)
// Busca su token en push_tokens y llama a la API de Expo
const sendPushToUser = async (userId, title, body, data = {}) => {
  if (!userId) return;
  try {
    const { data: row } = await supabase
      .from('push_tokens')
      .select('token')
      .eq('user_id', userId)
      .single();
    if (!row?.token) return;

    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: row.token,
        title,
        body,
        data,
        sound: 'default',
        channelId: 'default',
        priority: 'high',
      }),
    });
  } catch (e) {
    console.log('sendPushToUser error:', e.message);
  }
};

// Envía push a todos los colaboradores de un álbum (excepto el usuario actual)
const notifyAlbumCollaborators = async (albumId, senderId, title, body, data = {}) => {
  if (!albumId) return;
  const { data: collabs } = await supabase
    .from('album_collaborators')
    .select('user_id')
    .eq('album_id', albumId)
    .neq('user_id', senderId);
  if (!collabs || collabs.length === 0) return;
  for (const c of collabs) {
    await sendPushToUser(c.user_id, title, body, data);
  }
};

// ─────────────────────────────────────────────────────────────────────────────

const ThemeContext = React.createContext({dark: false, toggle: () => {}});

function useTheme() {
  return React.useContext(ThemeContext);
}

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const HomeStackNav = createNativeStackNavigator();

// Convierte una fila de Supabase al formato interno del app
const dbToAlbum = (row) => {
  let polygonPoints = null;
  if (row.polygon) {
    try { polygonPoints = JSON.parse(row.polygon); } catch { polygonPoints = null; }
  }
  return {
    id: row.id,
    name: row.name || 'Sin nombre',
    emoji: row.emoji || '📸',
    photos: row.photo_count ?? 0,
    plan: row.plan || 'Free',
    collaborators: row.collaborators || [],
    lat: row.lat ?? null,
    lon: row.lon ?? null,
    radiusKm: row.radius_km ?? 10,
    zone_type: row.zone_type || 'circle',   // 'circle' | 'polygon'
    polygonPoints,                           // [{latitude, longitude}] | null
    startDate: row.start_date ? new Date(row.start_date) : null,
    endDate: row.end_date ? new Date(row.end_date) : null,
    dateFilter: row.date_filter !== false,
    autoUpload: row.auto_upload !== false,
    privacy: row.privacy || 'privado',
    invite_link: row.invite_link || '',
    created_at: row.created_at,
  };
};

// ─── Funciones de geolocalización (módulo global) ────────────────────────────

// Distancia en km entre dos coordenadas GPS (fórmula de Haversine)
const getDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

// Pre-filtro rápido: ¿está el punto dentro del bounding box del polígono?
const pointInBoundingBox = (lat, lon, pts) => {
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  for (const p of pts) {
    if (p.latitude < minLat) minLat = p.latitude;
    if (p.latitude > maxLat) maxLat = p.latitude;
    if (p.longitude < minLon) minLon = p.longitude;
    if (p.longitude > maxLon) maxLon = p.longitude;
  }
  return lat >= minLat && lat <= maxLat && lon >= minLon && lon <= maxLon;
};

// Ray Casting: ¿está el punto (lat, lon) dentro del polígono?
// Se lanza un rayo horizontal hacia la derecha y se cuentan los cruces con los lados.
// Impar = dentro, Par = fuera.
const isPointInPolygon = (lat, lon, pts) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const yi = pts[i].latitude,  xi = pts[i].longitude;
    const yj = pts[j].latitude,  xj = pts[j].longitude;
    // El rayo cruza este lado del polígono?
    const crosses = (yi > lat) !== (yj > lat) &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
};

// Función unificada: decide si usar Haversine (círculo) o Ray Casting (polígono)
const isInZone = (coords, album) => {
  if (!coords || coords.latitude == null || coords.longitude == null) return false;

  if (album.zone_type === 'polygon' &&
      Array.isArray(album.polygonPoints) &&
      album.polygonPoints.length >= 3) {
    // 1. Pre-filtro barato con bounding box
    if (!pointInBoundingBox(coords.latitude, coords.longitude, album.polygonPoints)) return false;
    // 2. Ray Casting completo sólo si pasó el bounding box
    return isPointInPolygon(coords.latitude, coords.longitude, album.polygonPoints);
  }

  // Zona circular: Haversine
  if (album.lat == null || album.lon == null) return false;
  return getDistance(coords.latitude, coords.longitude, album.lat, album.lon) <= (album.radiusKm ?? 10);
};

// ─── Compresión de imágenes antes de subir ────────────────────────────────────
// Presets: alta (mejor calidad), media (balance), baja (mínimo peso)
const COMPRESS_PRESETS = {
  alta:  { compress: 0.85, maxWidth: 1920 },
  media: { compress: 0.72, maxWidth: 1280 },
  baja:  { compress: 0.50, maxWidth:  800 },
};

// Devuelve la URI comprimida. Si falla, devuelve la original sin romper el flujo.
const compressImage = async (uri, originalWidth, preset = 'media') => {
  const { compress, maxWidth } = COMPRESS_PRESETS[preset] || COMPRESS_PRESETS.media;
  const actions = [];
  // Solo redimensionar si la imagen es más ancha que el límite del preset
  if (originalWidth && originalWidth > maxWidth) {
    actions.push({ resize: { width: maxWidth } });
  }
  try {
    const result = await ImageManipulator.manipulateAsync(
      uri,
      actions,
      { compress, format: ImageManipulator.SaveFormat.JPEG }
    );
    return result.uri;
  } catch (e) {
    console.log('compressImage error:', e.message);
    return uri; // fallback: sube el original
  }
};

// Formatea bytes a string legible (KB / MB)
const formatBytes = (bytes) => {
  if (!bytes || bytes === 0) return '0 KB';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
};

// ─── Auto-upload en background ────────────────────────────────────────────────
const AUTO_UPLOAD_TASK       = 'alubum-auto-upload';
const LAST_CHECK_KEY         = 'lastAutoUploadCheck';
const AUTO_UPLOAD_ENABLED_KEY = 'autoUploadEnabled'; // global on/off

// Núcleo del auto-upload: busca fotos nuevas y las sube a los álbumes que correspondan
const autoUploadCheck = async () => {
  try {
    // 0. Comprobar si la función está activada globalmente
    const enabled = await AsyncStorage.getItem(AUTO_UPLOAD_ENABLED_KEY);
    if (enabled === 'false') return 0;

    // 1. Usuario logueado
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return 0;

    // 2. Permiso de galería
    const { status: mediaStatus } = await MediaLibrary.getPermissionsAsync();
    if (mediaStatus !== 'granted') return 0;

    // 3. Fotos creadas desde la última revisión
    const lastCheckStr = await AsyncStorage.getItem(LAST_CHECK_KEY);
    const lastCheck = lastCheckStr ? parseInt(lastCheckStr) : Date.now() - 10 * 60 * 1000;
    const { assets } = await MediaLibrary.getAssetsAsync({
      mediaType: MediaLibrary.MediaType.photo,
      createdAfter: lastCheck,
      sortBy: MediaLibrary.SortBy.creationTime,
      first: 20,
    });
    // Actualizar timestamp antes de subir (evita duplicados si hay error)
    await AsyncStorage.setItem(LAST_CHECK_KEY, Date.now().toString());
    if (!assets || assets.length === 0) return 0;

    // 4. Ubicación actual
    const { status: locStatus } = await Location.getForegroundPermissionsAsync();
    if (locStatus !== 'granted') return 0;
    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const coords = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };

    // 5. Álbumes activos ahora (propios + colaborador)
    const now = new Date().toISOString();
    const { data: ownAlbums } = await supabase
      .from('albums')
      .select('*')
      .eq('owner_id', user.id)
      .neq('auto_upload', false);

    const { data: collabRows } = await supabase
      .from('album_collaborators')
      .select('album_id')
      .eq('user_id', user.id);

    let collabAlbums = [];
    if (collabRows && collabRows.length > 0) {
      const ids = collabRows.map(r => r.album_id);
      const { data } = await supabase
        .from('albums')
        .select('*')
        .in('id', ids)
        .neq('auto_upload', false);
      collabAlbums = data || [];
    }

    // Filtrar: zona + fecha (solo si date_filter está activado)
    const nowDate = new Date();
    const allAlbums = [...(ownAlbums || []), ...collabAlbums].map(dbToAlbum);
    const matchingAlbums = allAlbums.filter(album => {
      if (!isInZone(coords, album)) return false;
      if (!album.dateFilter) return true; // sin límite de tiempo
      if (!album.startDate || !album.endDate) return true;
      return nowDate >= album.startDate && nowDate <= album.endDate;
    });
    if (matchingAlbums.length === 0) return 0;

    // 6. Subir cada foto a cada álbum que coincide
    let uploadedCount = 0;
    for (const asset of assets) {
      try {
        const info = await MediaLibrary.getAssetInfoAsync(asset);
        const uri = info.localUri || asset.uri;
        if (!uri) continue;

        const compressedUri = await compressImage(uri, asset.width, 'media');
        const response = await fetch(compressedUri);
        const blob = await response.blob();

        for (const album of matchingAlbums) {
          const filename = `${user.id}/${album.id}/${Date.now()}_${asset.id}.jpg`;
          const { error: upErr } = await supabase.storage
            .from('photos')
            .upload(filename, blob, { contentType: 'image/jpeg', upsert: false });

          if (!upErr) {
            const { data: { publicUrl } } = supabase.storage.from('photos').getPublicUrl(filename);
            await supabase.from('photos').insert({
              album_id: album.id,
              url: publicUrl,
              uploaded_by: user.id,
              created_at: new Date(asset.creationTime).toISOString(),
            });
            uploadedCount++;
          }
        }
      } catch (photoErr) {
        console.log('auto-upload foto error:', photoErr.message);
      }
    }

    // 7. Notificar al usuario cuántas fotos se subieron
    if (uploadedCount > 0) {
      const albumNames = matchingAlbums.map(a => a.name).join(', ');
      await Notifications.scheduleNotificationAsync({
        content: {
          title: '📸 Subida automática',
          body: `${uploadedCount} foto${uploadedCount !== 1 ? 's' : ''} añadida${uploadedCount !== 1 ? 's' : ''} a: ${albumNames}`,
          data: {},
        },
        trigger: null,
      });
    }

    return uploadedCount;
  } catch (e) {
    console.log('autoUploadCheck error:', e.message);
    return 0;
  }
};

// Tarea de background (desactivada hasta resolver compatibilidad nativa)
// TaskManager.defineTask(AUTO_UPLOAD_TASK, async () => { ... });

// ─────────────────────────────────────────────────────────────────────────────

function NewAlbumScreen({ navigation }) {
  const [step, setStep] = React.useState(1);
  const [name, setName] = React.useState('');
  const [preset, setPreset] = React.useState('');
  const [privacy, setPrivacy] = React.useState('privado');
  const [polygon, setPolygon] = React.useState([]);
  const [drawing, setDrawing] = React.useState(false);
  const [startDate, setStartDate] = React.useState(new Date());
  const [endDate, setEndDate] = React.useState(new Date(Date.now() + 5 * 24 * 60 * 60 * 1000));
  const [showStartDate, setShowStartDate] = React.useState(false);
  const [showStartTime, setShowStartTime] = React.useState(false);
  const [showEndDate, setShowEndDate] = React.useState(false);
  const [showEndTime, setShowEndTime] = React.useState(false);
  const [showShareModal, setShowShareModal] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  // Zona geográfica
  const [dateFilter, setDateFilter] = React.useState(true); // false = sin límite de tiempo
  const [zoneType, setZoneType] = React.useState('circle'); // 'circle' | 'polygon'
  const [radiusKm, setRadiusKm] = React.useState(0.5);
  const [circleCenter, setCircleCenter] = React.useState(null);
  const [userLocation, setUserLocation] = React.useState(null);
  const [mapRegion, setMapRegion] = React.useState({
    latitude: -33.4489, longitude: -70.6693,
    latitudeDelta: 0.05, longitudeDelta: 0.05,
  });

  const inviteLink = 'alubum.app/join/' + (name.toLowerCase().replace(/ /g, '-') || 'mi-album') + '-x7k2';
  const albumLink = 'https://alubum.app/join/' + (name.toLowerCase().replace(/ /g, '-') || 'mi-album') + '-x7k2';

  // Al llegar al paso 3, centrar el mapa en la ubicación real del usuario
  React.useEffect(() => {
    if (step !== 3) return;
    Location.requestForegroundPermissionsAsync().then(({ status }) => {
      if (status !== 'granted') return;
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).then(loc => {
        const coords = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
        setUserLocation(coords);
        setCircleCenter(coords);
        setMapRegion({ ...coords, latitudeDelta: 0.02, longitudeDelta: 0.02 });
      }).catch(() => {
        setCircleCenter({ latitude: -33.4489, longitude: -70.6693 });
      });
    });
  }, [step]);

  const presets = [
    {id: 'cumple', emoji: '🎂', label: 'Cumpleanos'},
    {id: 'boda', emoji: '💍', label: 'Boda'},
    {id: 'empresa', emoji: '🏢', label: 'Empresa'},
    {id: 'viaje', emoji: '✈️', label: 'Viaje'},
    {id: 'festival', emoji: '🎪', label: 'Festival'},
    {id: 'custom', emoji: '✏️', label: 'Personalizado'},
  ];

  const formatDate = (date) => date.toLocaleDateString('es-CL', {day: 'numeric', month: 'short', year: 'numeric'});
  const formatTime = (date) => date.toLocaleTimeString('es-CL', {hour: '2-digit', minute: '2-digit'});

  // Calcula el centroide de un polígono (para guardar lat/lon del álbum)
  const polygonCentroid = (points) => ({
    latitude:  points.reduce((s, p) => s + p.latitude,  0) / points.length,
    longitude: points.reduce((s, p) => s + p.longitude, 0) / points.length,
  });

  const saveAlbumToSupabase = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;

      // Determinar lat/lon y radio según tipo de zona
      let lat, lon, radius_km, polygonData;
      if (zoneType === 'circle') {
        const center = circleCenter || { latitude: -33.4489, longitude: -70.6693 };
        lat = center.latitude;
        lon = center.longitude;
        radius_km = radiusKm;
        polygonData = null;
      } else {
        const center = polygonCentroid(polygon);
        lat = center.latitude;
        lon = center.longitude;
        radius_km = null;
        polygonData = JSON.stringify(polygon);
      }

      // Link de invitación único — usa el ID real del álbum (se obtiene después del insert)
      // El link provisional usa slug+code; se actualiza con el ID real tras crear
      const slug = name.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').slice(0, 30);
      const code = Math.random().toString(36).substring(2, 6);
      const link = `alubum://join/${slug}-${code}`;

      const { data, error } = await supabase.from('albums').insert([{
        name,
        emoji: presets.find(p => p.id === preset)?.emoji || '📸',
        owner_id: user.id,
        lat,
        lon,
        radius_km,
        polygon: polygonData,
        zone_type: zoneType,
        start_date: dateFilter ? startDate.toISOString() : null,
        end_date: dateFilter ? endDate.toISOString() : null,
        date_filter: dateFilter,
        privacy,
        invite_link: link,
        plan: 'Free',
      }]).select().single();

      if (error) {
        Alert.alert('Error al crear álbum', error.message || 'Revisa tu conexión e intenta de nuevo.');
        return null;
      }
      // Actualizar invite_link con el ID real del álbum
      const realLink = `alubum://join/${data.id}`;
      await supabase.from('albums').update({ invite_link: realLink }).eq('id', data.id);
      return { ...data, invite_link: realLink };
    } catch (e) {
      Alert.alert('Error', e.message || 'No se pudo crear el álbum.');
      return null;
    }
  };

  const handleCreateAlbum = async () => {
    setSaving(true);
    const data = await saveAlbumToSupabase();
    setSaving(false);
    if (data) setShowShareModal(true);
  };

  const shareWhatsApp = () => {
    const msg = encodeURIComponent('Te invito a ' + name + '! Sube tus fotos aqui: ' + albumLink);
    Linking.openURL('whatsapp://send?text=' + msg);
  };

  const shareEmail = () => {
    const subject = encodeURIComponent('Invitacion al album ' + name);
    const body = encodeURIComponent('Hola! Te invito a participar en el album ' + name + '.\n\nSube tus fotos aqui: ' + albumLink);
    Linking.openURL('mailto:?subject=' + subject + '&body=' + body);
  };

  const shareSMS = () => {
    const msg = encodeURIComponent('Te invito al album ' + name + ': ' + albumLink);
    Linking.openURL('sms:?body=' + msg);
  };

  const shareNative = () => {
    Share.share({message: 'Te invito al album ' + name + ': ' + albumLink});
  };

  const canCreate = zoneType === 'circle' ? !!circleCenter : polygon.length >= 3;

  const radiusLabel = radiusKm >= 1
    ? radiusKm.toFixed(1) + ' km'
    : (radiusKm * 1000).toFixed(0) + ' m';

  if (step === 3) {
    return (
      <View style={{flex: 1, backgroundColor: C.bg}}>

        {/* Header */}
        <View style={{paddingTop: 56, paddingHorizontal: 20, paddingBottom: 10}}>
          <TouchableOpacity onPress={() => setStep(2)} style={styles.backBtn}>
            <Text style={styles.backText}>← Atrás</Text>
          </TouchableOpacity>
          <Text style={styles.detailTitle}>Zona geografica</Text>
          <Text style={styles.detailMeta}>Paso 3 de 3 — Define dónde se capturan las fotos</Text>
        </View>

        {/* Selector de tipo de zona */}
        <View style={{flexDirection: 'row', marginHorizontal: 20, marginBottom: 8, gap: 8}}>
          <TouchableOpacity
            style={[styles.mapControlBtn, {flex: 1, justifyContent: 'center'}, zoneType === 'circle' && styles.mapControlBtnOn]}
            onPress={() => { setZoneType('circle'); setDrawing(false); }}>
            <Text style={[styles.mapControlBtnText, {textAlign: 'center'}, zoneType === 'circle' && {color: 'white'}]}>
              📍 Radio circular
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.mapControlBtn, {flex: 1, justifyContent: 'center'}, zoneType === 'polygon' && styles.mapControlBtnOn]}
            onPress={() => setZoneType('polygon')}>
            <Text style={[styles.mapControlBtnText, {textAlign: 'center'}, zoneType === 'polygon' && {color: 'white'}]}>
              ✏️ Polígono libre
            </Text>
          </TouchableOpacity>
        </View>

        {/* Controles modo círculo */}
        {zoneType === 'circle' && (
          <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginHorizontal: 20, marginBottom: 6, gap: 10}}>
            <TouchableOpacity
              style={[styles.mapControlBtn, {paddingHorizontal: 16}]}
              onPress={() => setRadiusKm(r => +Math.max(0.1, r - 0.5).toFixed(1))}>
              <Text style={styles.mapControlBtnText}>− 500 m</Text>
            </TouchableOpacity>
            <View style={{minWidth: 80, alignItems: 'center', backgroundColor: C.surface2, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12}}>
              <Text style={{fontSize: 15, fontFamily: F.semibold, color: C.brand}}>{radiusLabel}</Text>
            </View>
            <TouchableOpacity
              style={[styles.mapControlBtn, {paddingHorizontal: 16}]}
              onPress={() => setRadiusKm(r => +(r + 0.5).toFixed(1))}>
              <Text style={styles.mapControlBtnText}>+ 500 m</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Controles modo polígono */}
        {zoneType === 'polygon' && (
          <View style={styles.mapControls}>
            <TouchableOpacity
              style={[styles.mapControlBtn, drawing && styles.mapControlBtnOn]}
              onPress={() => setDrawing(!drawing)}>
              <Text style={[styles.mapControlBtnText, drawing && {color: 'white'}]}>
                {drawing ? '✏️ Tocando mapa...' : '✏️ Dibujar zona'}
              </Text>
            </TouchableOpacity>
            {polygon.length > 1 && (
              <TouchableOpacity
                style={styles.mapControlBtn}
                onPress={() => setPolygon(prev => prev.slice(0, -1))}>
                <Text style={styles.mapControlBtnText}>↩ Deshacer</Text>
              </TouchableOpacity>
            )}
            {polygon.length > 0 && (
              <TouchableOpacity style={styles.mapControlBtnClear} onPress={() => setPolygon([])}>
                <Text style={styles.mapControlBtnClearText}>✕</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Hint */}
        <Text style={{fontSize: 12, color: 'rgba(0,0,0,0.35)', textAlign: 'center', marginBottom: 4, paddingHorizontal: 20}}>
          {zoneType === 'circle'
            ? 'Toca el mapa para mover el centro · Ajusta el radio con los botones'
            : drawing
              ? `Toca el mapa para agregar puntos (${polygon.length} punto${polygon.length !== 1 ? 's' : ''})`
              : 'Activa "Dibujar zona" y toca el mapa para trazar el área'}
        </Text>

        {/* Mapa */}
        <MapView
          style={{flex: 1}}
          region={mapRegion}
          onRegionChangeComplete={setMapRegion}
          onPress={(e) => {
            const coord = e.nativeEvent.coordinate;
            if (zoneType === 'circle') {
              setCircleCenter(coord);
            } else if (zoneType === 'polygon' && drawing) {
              setPolygon(prev => [...prev, coord]);
            }
          }}>

          {/* Modo círculo: overlay + marcador de centro */}
          {zoneType === 'circle' && circleCenter && (
            <>
              <Circle
                center={circleCenter}
                radius={radiusKm * 1000}
                strokeColor="rgba(212,83,126,0.9)"
                fillColor="rgba(212,83,126,0.15)"
                strokeWidth={2}
              />
              <Marker coordinate={circleCenter} pinColor="#d4537e" />
            </>
          )}

          {/* Modo polígono: overlay + marcadores de vértices */}
          {zoneType === 'polygon' && polygon.length >= 3 && (
            <Polygon
              coordinates={polygon}
              strokeColor="rgba(212,83,126,0.9)"
              fillColor="rgba(212,83,126,0.15)"
              strokeWidth={2}
            />
          )}
          {zoneType === 'polygon' && polygon.map((pt, i) => (
            <Marker key={i} coordinate={pt} anchor={{x: 0.5, y: 0.5}}>
              <View style={{
                width: i === 0 ? 14 : 10,
                height: i === 0 ? 14 : 10,
                borderRadius: i === 0 ? 7 : 5,
                backgroundColor: i === 0 ? '#d4537e' : '#e8829f',
                borderWidth: 2, borderColor: 'white'
              }} />
            </Marker>
          ))}

          {/* Punto azul = ubicación actual del usuario */}
          {userLocation && (
            <Marker coordinate={userLocation} anchor={{x: 0.5, y: 0.5}}>
              <View style={{width: 14, height: 14, borderRadius: 7, backgroundColor: '#4285F4', borderWidth: 3, borderColor: 'white'}} />
            </Marker>
          )}
        </MapView>

        {/* Barra inferior */}
        <View style={{padding: 16, backgroundColor: C.bg}}>
          {zoneType === 'polygon' && polygon.length > 0 && polygon.length < 3 && (
            <Text style={{fontSize: 12, color: C.brand, textAlign: 'center', marginBottom: 8}}>
              {polygon.length}/3 puntos — necesitas al menos 3 para cerrar la zona
            </Text>
          )}
          <View style={styles.actionRow}>
            <TouchableOpacity
              style={[styles.btnGhost, {flex: 1, marginHorizontal: 0, marginRight: 8, marginTop: 0}]}
              onPress={() => setStep(2)}>
              <Text style={styles.btnGhostText}>← Atrás</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btnPrimary, {flex: 1, marginHorizontal: 0, marginTop: 0, marginBottom: 0,
                opacity: (!canCreate || saving) ? 0.5 : 1}]}
              disabled={!canCreate || saving}
              onPress={handleCreateAlbum}>
              <Text style={styles.btnText}>{saving ? 'Creando...' : 'Crear album ✓'}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Modal de compartir (igual que antes) */}
        <Modal visible={showShareModal} transparent animationType="slide">
          <View style={{flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end'}}>
            <View style={{backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 28, paddingBottom: 48}}>
              <Text style={{fontSize: 20, fontFamily: F.medium, color: C.text, marginBottom: 6}}>Album creado 🎉</Text>
              <Text style={{fontSize: 14, color: 'rgba(0,0,0,0.4)', marginBottom: 24}}>Comparte el link con tus colaboradores</Text>
              <View style={{backgroundColor: C.surface2, borderRadius: 12, padding: 14, marginBottom: 20}}>
                <Text style={{fontSize: 12, color: 'rgba(0,0,0,0.5)'}}>{albumLink}</Text>
              </View>
              <TouchableOpacity onPress={shareWhatsApp} style={{flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#25D366', borderRadius: 14, padding: 16, marginBottom: 10}}>
                <Text style={{fontSize: 22}}>💬</Text>
                <Text style={{fontSize: 15, fontFamily: F.medium, color: 'white'}}>Compartir por WhatsApp</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={shareEmail} style={{flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.surface, borderRadius: 14, padding: 16, marginBottom: 10, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.1)'}}>
                <Text style={{fontSize: 22}}>📧</Text>
                <Text style={{fontSize: 15, fontFamily: F.medium, color: C.text}}>Enviar por Email</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={shareSMS} style={{flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.surface, borderRadius: 14, padding: 16, marginBottom: 10, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.1)'}}>
                <Text style={{fontSize: 22}}>📱</Text>
                <Text style={{fontSize: 15, fontFamily: F.medium, color: C.text}}>Enviar por SMS</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={shareNative} style={{flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.surface, borderRadius: 14, padding: 16, marginBottom: 20, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.1)'}}>
                <Text style={{fontSize: 22}}>↗️</Text>
                <Text style={{fontSize: 15, fontFamily: F.medium, color: C.text}}>Mas opciones</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => { setShowShareModal(false); navigation.goBack(); }} style={{alignItems: 'center', padding: 14}}>
                <Text style={{fontSize: 14, color: 'rgba(0,0,0,0.4)'}}>Saltar por ahora</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Nuevo album</Text>
        <Text style={styles.detailMeta}>Paso {step} de 3</Text>
      </View>
      <View style={styles.stepIndicator}>
        {[1,2,3].map(s => (
          <View key={s} style={[styles.stepDot, s === step && styles.stepDotActive, s < step && styles.stepDotDone]} />
        ))}
      </View>

      {step === 1 && (
        <View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Nombre del album</Text>
            <TextInput
              style={styles.textInput}
              placeholder="Ej: Cumpleanos de Sofia"
              placeholderTextColor="rgba(0,0,0,0.3)"
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
            />
          </View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Tipo de evento</Text>
            <View style={styles.presetGrid}>
              {presets.map(p => (
                <TouchableOpacity key={p.id} onPress={() => setPreset(p.id)} style={[styles.presetCard, preset === p.id && styles.presetCardOn]}>
                  <Text style={styles.presetEmoji}>{p.emoji}</Text>
                  <Text style={[styles.presetLabel, preset === p.id && styles.presetLabelOn]}>{p.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Privacidad</Text>
            <View style={styles.privacyRow}>
              <TouchableOpacity onPress={() => setPrivacy('privado')} style={[styles.privacyBtn, privacy === 'privado' && styles.privacyBtnOn]}>
                <Text style={[styles.privacyBtnText, privacy === 'privado' && styles.privacyBtnTextOn]}>Solo invitados</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setPrivacy('publico')} style={[styles.privacyBtn, privacy === 'publico' && styles.privacyBtnOn]}>
                <Text style={[styles.privacyBtnText, privacy === 'publico' && styles.privacyBtnTextOn]}>Publico</Text>
              </TouchableOpacity>
            </View>
          </View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Link de invitacion</Text>
            <View style={styles.inviteLinkBox}>
              <Text style={styles.inviteLinkText}>{inviteLink}</Text>
              <TouchableOpacity style={styles.inviteLinkCopy}>
                <Text style={styles.inviteLinkCopyText}>Copiar</Text>
              </TouchableOpacity>
            </View>
          </View>
          <TouchableOpacity
            style={[styles.btnPrimary, {marginBottom: 20, opacity: name.length < 2 ? 0.5 : 1}]}
            onPress={() => name.length >= 2 && setStep(2)}>
            <Text style={styles.btnText}>Siguiente: Fechas →</Text>
          </TouchableOpacity>
        </View>
      )}

      {step === 2 && (
        <View>
          {/* Toggle filtro de fecha */}
          <View style={styles.newAlbumSection}>
            <View style={styles.configBlock}>
              <View style={[styles.configRow, {borderBottomWidth: 0}]}>
                <View style={{flex: 1}}>
                  <Text style={styles.configLabel}>Limitar por fecha y hora</Text>
                  <Text style={{fontSize: 11, color: C.textFaint, fontFamily: F.regular, marginTop: 2}}>
                    {dateFilter ? 'Las fotos solo se suben durante el período definido' : 'Sin límite de tiempo — solo filtra por lugar'}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setDateFilter(v => !v)} style={[styles.toggle, dateFilter && styles.toggleOn]}>
                  <View style={[styles.toggleThumb, dateFilter && styles.toggleThumbOn]} />
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Pickers de fecha — solo si filtro está activado */}
          {dateFilter && (
            <>
              <View style={styles.newAlbumSection}>
                <Text style={styles.newAlbumLabel}>Inicio del evento</Text>
                <View style={styles.configBlock}>
                  <TouchableOpacity style={styles.configRow} onPress={() => setShowStartDate(true)}>
                    <Text style={styles.configLabel}>Fecha inicio</Text>
                    <Text style={styles.configVal}>{formatDate(startDate)}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.configRow, {borderBottomWidth: 0}]} onPress={() => setShowStartTime(true)}>
                    <Text style={styles.configLabel}>Hora inicio</Text>
                    <Text style={styles.configVal}>{formatTime(startDate)}</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <View style={styles.newAlbumSection}>
                <Text style={styles.newAlbumLabel}>Cierre del evento</Text>
                <View style={styles.configBlock}>
                  <TouchableOpacity style={styles.configRow} onPress={() => setShowEndDate(true)}>
                    <Text style={styles.configLabel}>Fecha cierre</Text>
                    <Text style={styles.configVal}>{formatDate(endDate)}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.configRow, {borderBottomWidth: 0}]} onPress={() => setShowEndTime(true)}>
                    <Text style={styles.configLabel}>Hora cierre</Text>
                    <Text style={styles.configVal}>{formatTime(endDate)}</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <View style={styles.newAlbumSection}>
                <View style={styles.durationBadge}>
                  <Text style={styles.durationText}>📅 Del {formatDate(startDate)} {formatTime(startDate)} al {formatDate(endDate)} {formatTime(endDate)}</Text>
                </View>
              </View>
            </>
          )}
          {showStartDate && (
            <DateTimePicker value={startDate} mode="date" display="default"
              onChange={(e, d) => { setShowStartDate(false); if (d) setStartDate(d); }} />
          )}
          {showStartTime && (
            <DateTimePicker value={startDate} mode="time" display="default"
              onChange={(e, d) => { setShowStartTime(false); if (d) setStartDate(d); }} />
          )}
          {showEndDate && (
            <DateTimePicker value={endDate} mode="date" display="default"
              onChange={(e, d) => { setShowEndDate(false); if (d) setEndDate(d); }} />
          )}
          {showEndTime && (
            <DateTimePicker value={endDate} mode="time" display="default"
              onChange={(e, d) => { setShowEndTime(false); if (d) setEndDate(d); }} />
          )}
          <View style={styles.actionRow}>
            <TouchableOpacity style={[styles.btnGhost, {flex: 1, marginHorizontal: 0, marginRight: 8, marginTop: 0}]} onPress={() => setStep(1)}>
              <Text style={styles.btnGhostText}>← Atras</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btnPrimary, {flex: 1, marginHorizontal: 0, marginTop: 0, marginBottom: 0}]} onPress={() => setStep(3)}>
              <Text style={styles.btnText}>Siguiente: Zona →</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

function SkeletonPulse({ style }) {
  const anim = React.useRef(new Animated.Value(0.3)).current;
  React.useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(anim, {toValue: 1, duration: 800, easing: Easing.ease, useNativeDriver: true}),
        Animated.timing(anim, {toValue: 0.3, duration: 800, easing: Easing.ease, useNativeDriver: true}),
      ])
    ).start();
  }, []);
  return <Animated.View style={[style, {opacity: anim, backgroundColor: '#e8e4de', borderRadius: 8}]} />;
}

function HomeScreenSkeleton() {
  return (
    <ScrollView style={styles.container}>
      <View style={styles.header}>
        <SkeletonPulse style={{width: 120, height: 44, borderRadius: 8, marginBottom: 8}} />
        <SkeletonPulse style={{width: 200, height: 16, borderRadius: 6}} />
      </View>
      <View style={styles.statsRow}>
        <View style={[styles.statCard, {gap: 8}]}>
          <SkeletonPulse style={{width: 80, height: 12, borderRadius: 4}} />
          <SkeletonPulse style={{width: 50, height: 28, borderRadius: 6}} />
        </View>
        <View style={[styles.statCard, {gap: 8}]}>
          <SkeletonPulse style={{width: 80, height: 12, borderRadius: 4}} />
          <SkeletonPulse style={{width: 50, height: 28, borderRadius: 6}} />
        </View>
      </View>
      <View style={{paddingHorizontal: 20, marginBottom: 12}}>
        <SkeletonPulse style={{width: 140, height: 16, borderRadius: 4}} />
      </View>
      {[1, 2, 3].map(i => (
        <View key={i} style={[styles.albumCard, {gap: 14}]}>
          <SkeletonPulse style={{width: 48, height: 48, borderRadius: 24}} />
          <View style={{flex: 1, gap: 8}}>
            <SkeletonPulse style={{width: '70%', height: 14, borderRadius: 4}} />
            <SkeletonPulse style={{width: '40%', height: 11, borderRadius: 4}} />
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

function AlbumCardAnimated({ album, navigation }) {
  const scaleAnim = React.useRef(new Animated.Value(1)).current;

  const onPressIn = () => {
    Animated.spring(scaleAnim, {toValue: 0.97, useNativeDriver: true}).start();
  };
  const onPressOut = () => {
    Animated.spring(scaleAnim, {toValue: 1, useNativeDriver: true}).start();
  };

  return (
    <TouchableOpacity
      activeOpacity={1}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      onPress={() => navigation.navigate('AlbumDetail', {album})}>
      <Animated.View style={[styles.albumCard, {transform: [{scale: scaleAnim}]}]}>
        <Text style={styles.albumEmoji}>{album.emoji}</Text>
        <View style={{flex: 1}}>
          <Text style={styles.albumName}>{album.name}</Text>
          <Text style={styles.albumMeta}>{album.photos} fotos - {album.plan}</Text>
        </View>
        <Text style={{color: C.brand, fontSize: 18}}>›</Text>
      </Animated.View>
    </TouchableOpacity>
  );
}

function HomeScreen({ navigation }) {
  const [albums, setAlbums] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [totalPhotos, setTotalPhotos] = React.useState(0);
  const fadeAnim = React.useRef(new Animated.Value(0)).current;
  const slideAnim = React.useRef(new Animated.Value(30)).current;

  const animateIn = () => {
    fadeAnim.setValue(0);
    slideAnim.setValue(30);
    Animated.parallel([
      Animated.timing(fadeAnim, {toValue: 1, duration: 500, useNativeDriver: true}),
      Animated.timing(slideAnim, {toValue: 0, duration: 500, useNativeDriver: true}),
    ]).start();
  };

  const loadAlbums = React.useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data, error } = await supabase
        .from('albums')
        .select('*')
        .eq('owner_id', user.id)
        .order('created_at', { ascending: false });
      if (!error && data) {
        const normalized = data.map(dbToAlbum);
        setAlbums(normalized);
        setTotalPhotos(normalized.reduce((sum, a) => sum + (a.photos || 0), 0));
      }
    } catch (e) {
      console.log('Error cargando albumes:', e);
    }
  }, []);

  // Carga inicial
  React.useEffect(() => {
    loadAlbums().finally(() => {
      setLoading(false);
      animateIn();
    });
  }, []);

  // Recargar cada vez que la pantalla recibe el foco (ej: al volver de NewAlbum)
  useFocusEffect(
    React.useCallback(() => {
      if (!loading) loadAlbums();
    }, [loading])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadAlbums();
    setRefreshing(false);
    animateIn();
  };

  if (loading) return <HomeScreenSkeleton />;

  return (
    <ScrollView
      style={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor="#d4537e"
          colors={['#d4537e']}
        />
      }>
      <Animated.View style={[styles.header, {opacity: fadeAnim, transform: [{translateY: slideAnim}]}]}>
        <Text style={styles.logo}>alubum</Text>
        <Text style={styles.tagline}>Albums compartidos inteligentes</Text>
      </Animated.View>
      <Animated.View style={[styles.statsRow, {opacity: fadeAnim}]}>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Mis albumes</Text>
          <Text style={styles.statVal}>{albums.length}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Fotos subidas</Text>
          <Text style={styles.statVal}>{totalPhotos}</Text>
        </View>
      </Animated.View>
      <Animated.View style={{opacity: fadeAnim, transform: [{translateY: slideAnim}]}}>
        <Text style={styles.sectionTitle}>Albumes recientes</Text>
        {albums.length === 0 ? (
          <View style={{marginHorizontal: 20, backgroundColor: C.surface2, borderRadius: 14, padding: 32, alignItems: 'center'}}>
            <Text style={{fontSize: 32, marginBottom: 10}}>📸</Text>
            <Text style={{fontSize: 15, fontFamily: F.medium, color: C.text, marginBottom: 6}}>Aun no tienes albums</Text>
            <Text style={{fontSize: 13, color: 'rgba(0,0,0,0.4)', textAlign: 'center'}}>Crea tu primer album y empieza a capturar momentos automaticamente</Text>
          </View>
        ) : (
          albums.map(album => (
            <AlbumCardAnimated key={album.id} album={album} navigation={navigation} />
          ))
        )}
      </Animated.View>
      <TouchableOpacity style={styles.btnPrimary} onPress={() => navigation.navigate('NewAlbum')}>
        <Text style={styles.btnText}>+ Crear nuevo album</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function AlbumDetailScreen({ route, navigation }) {
  const { album } = route.params;
  const collaborators = album.collaborators || [];
  const [photos, setPhotos] = React.useState([]);
  const [loadingPhotos, setLoadingPhotos] = React.useState(true);
  const [photoCount, setPhotoCount] = React.useState(album.photos ?? 0);
  const [autoUpload, setAutoUpload] = React.useState(album.auto_upload !== false);

  const toggleAutoUpload = async (val) => {
    setAutoUpload(val);
    await supabase.from('albums').update({ auto_upload: val }).eq('id', album.id);
  };

  React.useEffect(() => {
    loadPhotos();
  }, []);

  const loadPhotos = async () => {
    setLoadingPhotos(true);
    try {
      const { data, error, count } = await supabase
        .from('photos')
        .select('*', { count: 'exact' })
        .eq('album_id', album.id)
        .order('taken_at', { ascending: false })
        .limit(60);
      if (!error && data) {
        setPhotos(data);
        setPhotoCount(count ?? data.length);
      }
    } catch (e) {
      console.log('Error cargando fotos del album:', e);
    }
    setLoadingPhotos(false);
  };

  const formatDateRange = () => {
    if (!album.startDate || !album.endDate) return '';
    const opts = { day: 'numeric', month: 'short' };
    const from = album.startDate.toLocaleDateString('es-CL', opts);
    const to = album.endDate.toLocaleDateString('es-CL', opts);
    return from === to ? from : `${from} — ${to}`;
  };

  const isActive = () => {
    const now = new Date();
    return album.startDate && album.endDate && now >= album.startDate && now <= album.endDate;
  };

  const formatPhotoDate = (iso) => {
    if (!iso) return '';
    return new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  return (
    <ScrollView style={styles.container}>
      {/* Header */}
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <View style={{flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap'}}>
          <Text style={styles.detailTitle}>{album.emoji} {album.name}</Text>
          {isActive() && (
            <View style={{backgroundColor: C.successBg, borderRadius: 20, paddingHorizontal: 8, paddingVertical: 3}}>
              <Text style={{fontSize: 11, color: C.success, fontFamily: F.medium}}>Activo</Text>
            </View>
          )}
        </View>
        <Text style={styles.detailMeta}>
          {photoCount} foto{photoCount !== 1 ? 's' : ''} · {collaborators.length} colaborador{collaborators.length !== 1 ? 'es' : ''}
          {formatDateRange() ? ` · ${formatDateRange()}` : ''}
        </Text>
        <TouchableOpacity onPress={() => navigation.navigate('AlbumStats', {album})} style={styles.statsLink}>
          <Text style={styles.statsLinkText}>Ver estadisticas →</Text>
        </TouchableOpacity>
      </View>

      {/* Grilla de fotos */}
      {loadingPhotos ? (
        <View style={[styles.photoGrid, {paddingHorizontal: 20}]}>
          {[...Array(9)].map((_, i) => (
            <SkeletonPulse key={i} style={{width: '31%', aspectRatio: 1, borderRadius: 8}} />
          ))}
        </View>
      ) : photos.length === 0 ? (
        <View style={{marginHorizontal: 20, backgroundColor: C.surface2, borderRadius: 14, padding: 32, alignItems: 'center', marginBottom: 20}}>
          <Text style={{fontSize: 32, marginBottom: 10}}>📷</Text>
          <Text style={{fontSize: 15, fontFamily: F.medium, color: C.text, marginBottom: 6}}>Sin fotos aun</Text>
          <Text style={{fontSize: 13, color: 'rgba(0,0,0,0.4)', textAlign: 'center'}}>
            Las fotos se suben automaticamente cuando estes dentro de la zona del album
          </Text>
        </View>
      ) : (
        <View style={styles.photoGrid}>
          {photos.map((photo) => (
            <TouchableOpacity
              key={photo.id}
              style={styles.photoCell}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('PhotoDetail', { photo })}>
              <Image
                source={{ uri: photo.public_url }}
                style={{ width: '100%', height: '100%', borderRadius: 8 }}
                resizeMode="cover"
              />
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Colaboradores */}
      <Text style={styles.sectionTitle}>Colaboradores</Text>
      <View style={styles.collaboratorsRow}>
        {collaborators.map((initials, i) => (
          <View key={i} style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
        ))}
        <TouchableOpacity style={[styles.avatar, styles.avatarAdd]} onPress={() => navigation.navigate('Invite', { album })}>
          <Text style={styles.avatarAddText}>+</Text>
        </TouchableOpacity>
      </View>

      {/* Toggle subida automática */}
      <View style={[styles.configBlock, {marginHorizontal: 20, marginBottom: 12}]}>
        <View style={[styles.configRow, {borderBottomWidth: 0}]}>
          <View style={{flex:1}}>
            <Text style={[styles.configLabel, {fontSize: 14}]}>Subida automática</Text>
            <Text style={{fontSize:11, color:C.textFaint, fontFamily:F.regular, marginTop:2}}>
              {autoUpload ? 'Las fotos se suben solas al estar en la zona' : 'Desactivado para este álbum'}
            </Text>
          </View>
          <TouchableOpacity onPress={() => toggleAutoUpload(!autoUpload)} style={[styles.toggle, autoUpload && styles.toggleOn]}>
            <View style={[styles.toggleThumb, autoUpload && styles.toggleThumbOn]} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Acciones */}
      <View style={styles.actionRow}>
        <TouchableOpacity style={styles.btnGhost} onPress={() => navigation.navigate('ShareAlbum', {album})}>
          <Text style={styles.btnGhostText}>Compartir link</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.btnPrimary, {flex: 1, marginHorizontal: 0, marginLeft: 8}]}
          onPress={() => navigation.navigate('Subir')}>
          <Text style={styles.btnText}>⬆ Subir fotos</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function HomeStack() {
  return (
    <HomeStackNav.Navigator screenOptions={{headerShown: false, animation: 'slide_from_right'}}>
      <HomeStackNav.Screen name="HomeMain" component={HomeScreen} />
      <HomeStackNav.Screen name="AlbumDetail" component={AlbumDetailScreen} />
      <HomeStackNav.Screen name="NewAlbum" component={NewAlbumScreen} />
      <HomeStackNav.Screen name="PhotoDetail" component={PhotoDetailScreen} />
      <HomeStackNav.Screen name="NotifSettings" component={NotifSettingsScreen} />
      <HomeStackNav.Screen name="Invite" component={InviteScreen} />
      <HomeStackNav.Screen name="EditProfile" component={EditProfileScreen} />
      <HomeStackNav.Screen name="ShareAlbum" component={ShareAlbumScreen} />
      <HomeStackNav.Screen name="AlbumStats" component={AlbumStatsScreen} />
    </HomeStackNav.Navigator>
  );
}

function MapScreen() {
  const [activeFilter, setActiveFilter] = React.useState('Radio 5 km');
  const filters = ['Radio 5 km', 'Poligono', '30 dias'];
  return (
    <ScrollView style={styles.container}>
      <View style={styles.uploadHeader}>
        <Text style={styles.uploadTitle}>Mapa geo</Text>
      </View>
      <View style={styles.mapArea}>
        <View style={styles.mapGrid} />
        <View style={[styles.mapPin, {left: '25%', top: '20%'}]}>
          <View style={styles.pinBubble}><Text style={styles.pinText}>Cartagena 128</Text></View>
          <View style={styles.pinDot} />
        </View>
        <View style={[styles.mapPin, {left: '55%', top: '45%'}]}>
          <View style={styles.pinBubble}><Text style={styles.pinText}>Evento Corp 245</Text></View>
          <View style={styles.pinDot} />
        </View>
        <View style={[styles.mapPin, {left: '70%', top: '65%'}]}>
          <View style={styles.pinBubble}><Text style={styles.pinText}>Ski 64</Text></View>
          <View style={[styles.pinDot, {backgroundColor: '#c9893a'}]} />
        </View>
      </View>
      <View style={styles.filterRow}>
        {filters.map(f => (
          <TouchableOpacity key={f} onPress={() => setActiveFilter(f)} style={[styles.filterChip, activeFilter === f && styles.filterChipOn]}>
            <Text style={[styles.filterChipText, activeFilter === f && styles.filterChipTextOn]}>{f}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.statsRow}>
        <View style={styles.statCard}><Text style={styles.statLabel}>Fotos geo</Text><Text style={styles.statVal}>437</Text></View>
        <View style={styles.statCard}><Text style={styles.statLabel}>Lugares</Text><Text style={styles.statVal}>8</Text></View>
      </View>
    </ScrollView>
  );
}

function UploadScreen() {
  const [useTime, setUseTime] = React.useState(true);
  const [useGeo, setUseGeo] = React.useState(true);
  const [uploading, setUploading] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [location, setLocation] = React.useState(null);
  const [geoStatus, setGeoStatus] = React.useState('Sin ubicacion');
  const [locationPermission, setLocationPermission] = React.useState(null);
  const [mediaPermission, setMediaPermission] = React.useState(null);
  const [recentPhotos, setRecentPhotos] = React.useState([]);
  const [autoUploadActive, setAutoUploadActive] = React.useState(false);
  const [activeAlbum, setActiveAlbum] = React.useState(null);
  const [uploadStatus, setUploadStatus] = React.useState('');
  const [albums, setAlbums] = React.useState([]);
  const [compressionQuality, setCompressionQuality] = React.useState('media');
  const [savedBytes, setSavedBytes] = React.useState(null); // bytes ahorrados en la última subida

  const findActiveAlbum = (coords, albumList) => {
    const now = new Date();
    const list = albumList || albums;
    for (const album of list) {
      const inZone = isInZone(coords, album);
      const inTime = now >= album.startDate && now <= album.endDate;
      if (inZone && inTime) return { album, inZone, inTime };
      if (inZone) return { album, inZone, inTime: false };
    }
    return null;
  };

  const getCurrentLocation = async (albumList) => {
    setGeoStatus('Obteniendo ubicacion...');
    try {
      const loc = await Location.getCurrentPositionAsync({accuracy: Location.Accuracy.High});
      setLocation(loc.coords);
      const match = findActiveAlbum(loc.coords, albumList);
      if (match) {
        setActiveAlbum(match.album);
        const zoneLabel = match.album.zone_type === 'polygon' ? 'polígono' : 'radio';
        if (match.inZone && match.inTime) {
          setGeoStatus('Dentro del ' + zoneLabel + ' de "' + match.album.name + '" ✓');
        } else if (match.inZone && !match.inTime) {
          setGeoStatus('"' + match.album.name + '" (' + zoneLabel + ') — fuera de horario');
        }
      } else {
        setActiveAlbum(null);
        setGeoStatus('No estás en la zona de ningún album');
      }
    } catch (e) {
      setGeoStatus('Error al obtener ubicacion');
    }
  };

  const loadRecentPhotos = async () => {
    try {
      const assets = await MediaLibrary.getAssetsAsync({
        mediaType: 'photo',
        sortBy: 'creationTime',
        first: 20,
      });
      setRecentPhotos(assets.assets);
    } catch (e) {
      console.log('Error cargando fotos:', e);
    }
  };

  const loadUserAlbums = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [];
      const { data, error } = await supabase
        .from('albums')
        .select('*')
        .eq('owner_id', user.id)
        .order('created_at', { ascending: false });
      if (!error && data) {
        const normalized = data.map(dbToAlbum);
        setAlbums(normalized);
        return normalized;
      }
    } catch (e) {
      console.log('Error cargando albumes en Upload:', e);
    }
    return [];
  };

  const requestPermissions = async (albumList) => {
    const locPerm = await Location.requestForegroundPermissionsAsync();
    setLocationPermission(locPerm.status);
    const mediaPerm = await MediaLibrary.requestPermissionsAsync();
    setMediaPermission(mediaPerm.status);
    if (locPerm.status === 'granted') getCurrentLocation(albumList);
    if (mediaPerm.status === 'granted') loadRecentPhotos();
  };

  // Filtra fotos por rango de fechas del album (sync, no necesita EXIF)
  const passesDateFilter = (asset, album) => {
    if (!useTime) return true;
    const takenAt = new Date(asset.creationTime); // creationTime en ms
    return takenAt >= album.startDate && takenAt <= album.endDate;
  };

  const startAutoUpload = async () => {
    if (locationPermission !== 'granted' || mediaPermission !== 'granted') {
      await requestPermissions(albums);
      return;
    }
    if (!activeAlbum) {
      setUploadStatus('No hay ningun album activo en tu zona y horario actual.');
      return;
    }
    const now = new Date();
    const inTime = now >= activeAlbum.startDate && now <= activeAlbum.endDate;
    if (useTime && !inTime) {
      setUploadStatus('El album "' + activeAlbum.name + '" esta fuera de su horario.');
      return;
    }

    // Filtrar fotos que cumplen el rango de fechas
    const candidates = recentPhotos.filter(a => passesDateFilter(a, activeAlbum));
    if (candidates.length === 0) {
      setUploadStatus('No hay fotos en el rango de fechas del album "' + activeAlbum.name + '".');
      return;
    }

    setAutoUploadActive(true);
    setUploading(true);
    setProgress(0);
    setUploadStatus('Preparando ' + candidates.length + ' foto' + (candidates.length !== 1 ? 's' : '') + '...');

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setUploading(false); setAutoUploadActive(false); return; }

    let uploaded = 0;
    let skipped = 0;
    let failed = 0;
    let totalOriginalBytes = 0;
    let totalCompressedBytes = 0;

    for (let i = 0; i < candidates.length; i++) {
      const asset = candidates[i];
      setUploadStatus('Procesando ' + (i + 1) + ' de ' + candidates.length + '...');
      try {
        // Obtener URI local y datos EXIF (incluyendo GPS si existe)
        const info = await MediaLibrary.getAssetInfoAsync(asset);
        const uri = info.localUri || info.uri;

        // Filtro geo sobre coordenadas EXIF del asset
        if (useGeo && info.location) {
          if (!isInZone(info.location, activeAlbum)) { skipped++; continue; }
        }

        // ── Comprimir imagen ──────────────────────────────────────────────────
        setUploadStatus('Comprimiendo ' + (i + 1) + ' de ' + candidates.length + '...');
        const compressedUri = await compressImage(uri, asset.width, compressionQuality);

        // Medir tamaño original vs comprimido para mostrar ahorro
        if (asset.fileSize) totalOriginalBytes += asset.fileSize;
        const compressedResp = await fetch(compressedUri);
        const blob = await compressedResp.blob();
        totalCompressedBytes += blob.size;

        setUploadStatus('Subiendo ' + (i + 1) + ' de ' + candidates.length + '...');

        // Ruta en Storage — siempre .jpg tras comprimir
        const fileName = Date.now() + '_' + (asset.filename?.replace(/\.[^.]+$/, '') || 'photo') + '.jpg';
        const storagePath = activeAlbum.id + '/' + user.id + '/' + fileName;

        const { error: storageErr } = await supabase.storage
          .from('alubum-photos')
          .upload(storagePath, blob, { contentType: 'image/jpeg', upsert: false });

        if (storageErr) {
          console.log('Storage error:', storageErr.message);
          failed++;
          continue;
        }

        // URL pública
        const { data: urlData } = supabase.storage
          .from('alubum-photos')
          .getPublicUrl(storagePath);

        // Guardar registro en tabla photos
        const { error: dbErr } = await supabase.from('photos').insert({
          album_id: activeAlbum.id,
          uploaded_by: user.id,
          storage_path: storagePath,
          public_url: urlData.publicUrl,
          taken_at: new Date(asset.creationTime).toISOString(),
          lat: info.location?.latitude ?? location?.latitude ?? null,
          lon: info.location?.longitude ?? location?.longitude ?? null,
          file_name: fileName,
          width: asset.width ?? null,
          height: asset.height ?? null,
          file_size: blob.size,
        });

        if (dbErr) console.log('DB error:', dbErr.message);
        else uploaded++;

      } catch (e) {
        console.log('Error subiendo foto ' + i + ':', e);
        failed++;
      }

      setProgress(Math.round(((i + 1) / candidates.length) * 100));
    }

    // Calcular y guardar bytes ahorrados para mostrar en UI
    if (totalOriginalBytes > 0 && totalCompressedBytes > 0) {
      setSavedBytes(totalOriginalBytes - totalCompressedBytes);
    }

    // Actualizar photo_count en el album
    if (uploaded > 0) {
      const { count } = await supabase
        .from('photos')
        .select('*', { count: 'exact', head: true })
        .eq('album_id', activeAlbum.id);
      await supabase.from('albums').update({ photo_count: count }).eq('id', activeAlbum.id);

      // Insertar notificación de subida exitosa para el propio usuario
      await supabase.from('notifications').insert({
        user_id: user.id,
        type: 'upload_success',
        title: uploaded + ' foto' + (uploaded !== 1 ? 's' : '') + ' subida' + (uploaded !== 1 ? 's' : '') + ' correctamente',
        body: activeAlbum.name,
        album_id: activeAlbum.id,
        read: false,
      });

      // Notificar a colaboradores del álbum sobre las nuevas fotos
      const uploaderName = user.user_metadata?.full_name || user.email?.split('@')[0] || 'Alguien';
      const pushTitle = uploaderName + ' subió ' + uploaded + ' foto' + (uploaded !== 1 ? 's' : '');
      const pushBody = 'Album: ' + activeAlbum.name;
      const pushData = { album_id: activeAlbum.id, album_name: activeAlbum.name, album_emoji: activeAlbum.emoji || '📸' };

      // Insertar notificación en DB para cada colaborador + enviar push
      const { data: collabs } = await supabase
        .from('album_collaborators')
        .select('user_id')
        .eq('album_id', activeAlbum.id)
        .neq('user_id', user.id);

      if (collabs && collabs.length > 0) {
        const notifRows = collabs.map(c => ({
          user_id: c.user_id,
          type: 'new_photo',
          title: pushTitle,
          body: pushBody,
          album_id: activeAlbum.id,
          read: false,
        }));
        await supabase.from('notifications').insert(notifRows);
        for (const c of collabs) {
          await sendPushToUser(c.user_id, pushTitle, pushBody, pushData);
        }
      }
    }

    setUploading(false);
    setAutoUploadActive(false);

    const savingsStr = (totalOriginalBytes > 0 && totalCompressedBytes > 0 && totalOriginalBytes > totalCompressedBytes)
      ? ' · ahorrado ' + formatBytes(totalOriginalBytes - totalCompressedBytes)
      : '';

    if (uploaded > 0 && failed === 0 && skipped === 0) {
      setUploadStatus('✓ ' + uploaded + ' foto' + (uploaded !== 1 ? 's' : '') + ' subida' + (uploaded !== 1 ? 's' : '') + ' a "' + activeAlbum.name + '"' + savingsStr);
    } else if (uploaded > 0) {
      setUploadStatus('✓ ' + uploaded + ' subidas' + savingsStr + (skipped > 0 ? ' · ' + skipped + ' fuera de zona' : '') + (failed > 0 ? ' · ' + failed + ' fallaron' : ''));
    } else if (skipped === candidates.length) {
      setUploadStatus('Ninguna foto cumple los filtros de zona del album.');
    } else {
      setUploadStatus('Error al subir las fotos. Verifica tu conexion.');
    }
  };

  React.useEffect(() => {
    loadUserAlbums().then(list => requestPermissions(list));
  }, []);

  return (
    <ScrollView style={styles.container}>
      <View style={styles.uploadHeader}>
        <Text style={styles.uploadTitle}>Subida automatica</Text>
      </View>

      {activeAlbum && (
        <View style={{marginHorizontal: 20, backgroundColor: C.successBg, borderRadius: 14, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: '#3B6D11'}}>
          <Text style={{fontSize: 11, color: C.success, fontFamily: F.medium, marginBottom: 4}}>ALBUM ACTIVO DETECTADO</Text>
          <Text style={{fontSize: 18, fontFamily: F.medium, color: C.text}}>{activeAlbum.emoji} {activeAlbum.name}</Text>
          <Text style={{fontSize: 12, color: 'rgba(0,0,0,0.4)', marginTop: 4}}>
            {new Date() >= activeAlbum.startDate && new Date() <= activeAlbum.endDate ? '✓ Dentro de fecha y horario' : '⚠ Fuera del horario programado'}
          </Text>
        </View>
      )}

      {!activeAlbum && location && (
        <View style={{marginHorizontal: 20, backgroundColor: C.brandLight, borderRadius: 14, padding: 16, marginBottom: 16}}>
          <Text style={{fontSize: 13, color: C.brand, textAlign: 'center'}}>No hay albumes activos en tu ubicacion actual</Text>
        </View>
      )}

      <View style={styles.configBlock}>
        <View style={styles.configRow}>
          <Text style={styles.configLabel}>Albumes activos</Text>
          <Text style={styles.configVal}>{albums.length}</Text>
        </View>
        <View style={[styles.configRow, {opacity: useTime ? 1 : 0.4}]}>
          <Text style={styles.configLabel}>Validar horario</Text>
          <TouchableOpacity onPress={() => setUseTime(!useTime)} style={[styles.toggle, useTime && styles.toggleOn]}>
            <View style={[styles.toggleThumb, useTime && styles.toggleThumbOn]} />
          </TouchableOpacity>
        </View>
        <View style={[styles.configRow, {opacity: useGeo ? 1 : 0.4}]}>
          <Text style={styles.configLabel}>Validar zona</Text>
          <TouchableOpacity onPress={() => setUseGeo(!useGeo)} style={[styles.toggle, useGeo && styles.toggleOn]}>
            <View style={[styles.toggleThumb, useGeo && styles.toggleThumbOn]} />
          </TouchableOpacity>
        </View>
        {/* Selector de calidad de compresión */}
        <View style={[styles.configRow, {borderBottomWidth: 0, flexDirection: 'column', alignItems: 'flex-start', gap: 10}]}>
          <View style={{flexDirection: 'row', justifyContent: 'space-between', width: '100%', alignItems: 'center'}}>
            <Text style={styles.configLabel}>Calidad de subida</Text>
            {savedBytes !== null && savedBytes > 0 && (
              <Text style={{fontSize: 11, color: C.success, fontFamily: F.medium}}>
                ↓ {formatBytes(savedBytes)} ahorrados
              </Text>
            )}
          </View>
          <View style={{flexDirection: 'row', gap: 8}}>
            {[
              { key: 'alta',  label: 'Alta',  desc: '1920px · 85%' },
              { key: 'media', label: 'Media', desc: '1280px · 72%' },
              { key: 'baja',  label: 'Baja',  desc: '800px · 50%'  },
            ].map(opt => (
              <TouchableOpacity
                key={opt.key}
                onPress={() => setCompressionQuality(opt.key)}
                style={{
                  flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10,
                  backgroundColor: compressionQuality === opt.key ? '#d4537e' : '#f2efe9',
                  borderWidth: 1,
                  borderColor: compressionQuality === opt.key ? '#d4537e' : 'transparent',
                }}>
                <Text style={{
                  fontSize: 13, fontFamily: F.semibold,
                  color: compressionQuality === opt.key ? '#fff' : '#1a1917',
                }}>{opt.label}</Text>
                <Text style={{
                  fontSize: 10, marginTop: 2,
                  color: compressionQuality === opt.key ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.35)',
                }}>{opt.desc}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>

      <View style={styles.geoCard}>
        <View style={styles.geoCardHeader}>
          <Text style={styles.geoCardTitle}>Mi ubicacion actual</Text>
          <TouchableOpacity style={styles.geoCardBtn} onPress={getCurrentLocation}>
            <Text style={styles.geoCardBtnText}>Actualizar GPS</Text>
          </TouchableOpacity>
        </View>
        <View style={[styles.geoStatusBadge, {backgroundColor: activeAlbum ? '#eaf3de' : '#f2efe9'}]}>
          <Text style={[styles.geoStatusText, {color: activeAlbum ? '#3B6D11' : 'rgba(0,0,0,0.4)'}]}>
            {geoStatus}
          </Text>
        </View>
        {location && (
          <View style={styles.geoCoords}>
            <Text style={styles.geoCoordsText}>Lat: {location.latitude.toFixed(5)}</Text>
            <Text style={styles.geoCoordsText}>Lon: {location.longitude.toFixed(5)}</Text>
          </View>
        )}
      </View>

      {uploadStatus !== '' && (
        <View style={{marginHorizontal: 20, backgroundColor: C.surface2, borderRadius: 10, padding: 12, marginBottom: 12}}>
          <Text style={{fontSize: 13, color: C.text, textAlign: 'center'}}>{uploadStatus}</Text>
        </View>
      )}

      {uploading && (
        <View style={styles.progressWrap}>
          <View style={styles.progressBg}>
            <Animated.View style={[styles.progressFill, {width: progress + '%'}]} />
          </View>
          <Text style={styles.progressLabel}>{uploadStatus || (progress < 100 ? progress + '%' : '¡Completado! ✓')}</Text>
        </View>
      )}

      <TouchableOpacity
        style={[styles.btnPrimary, {opacity: autoUploadActive ? 0.6 : 1}]}
        onPress={startAutoUpload}
        disabled={autoUploadActive}>
        <Text style={styles.btnText}>
          {autoUploadActive ? '⏳ Subiendo...' : '⬆ Iniciar subida automatica'}
        </Text>
      </TouchableOpacity>

      {recentPhotos.length > 0 && (
        <>
          <Text style={styles.recentTitle}>
            Fotos en tu telefono ({recentPhotos.length})
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{paddingHorizontal: 20, marginBottom: 4}}>
            {recentPhotos.slice(0, 15).map((photo, i) => {
              const passes = activeAlbum ? passesDateFilter(photo, activeAlbum) : true;
              return (
                <View key={i} style={{marginRight: 6, position: 'relative'}}>
                  <Image
                    source={{ uri: photo.uri }}
                    style={{
                      width: 72, height: 72, borderRadius: 10,
                      backgroundColor: C.surface2,
                      opacity: activeAlbum && !passes ? 0.35 : 1,
                    }}
                  />
                  {activeAlbum && passes && (
                    <View style={{position: 'absolute', top: 4, right: 4, backgroundColor: '#3B6D11', borderRadius: 8, width: 16, height: 16, alignItems: 'center', justifyContent: 'center'}}>
                      <Text style={{fontSize: 9, color: 'white'}}>✓</Text>
                    </View>
                  )}
                </View>
              );
            })}
          </ScrollView>
          {activeAlbum && (
            <Text style={{fontSize: 11, color: 'rgba(0,0,0,0.4)', textAlign: 'center', marginBottom: 20}}>
              {recentPhotos.filter(a => passesDateFilter(a, activeAlbum)).length} fotos cumplen el filtro de fechas
            </Text>
          )}
        </>
      )}
    </ScrollView>
  );
}

function PlansScreen() {
  return (
    <ScrollView style={styles.container}>
      <Text style={styles.plansTitle}>Planes</Text>
      <View style={styles.planCard}>
        <Text style={styles.planTier}>Free</Text>
        <Text style={styles.planPrice}>$0</Text>
        <Text style={styles.planDesc}>5 GB 3 albumes Radio basico</Text>
        <TouchableOpacity style={styles.btnGhost}><Text style={styles.btnGhostText}>Plan actual</Text></TouchableOpacity>
      </View>
      <View style={[styles.planCard, styles.planFeatured]}>
        <Text style={styles.planPopular}>Mas popular</Text>
        <Text style={styles.planTier}>Personal</Text>
        <Text style={styles.planPrice}>$4.990</Text>
        <Text style={styles.planDesc}>50 GB Ilimitados Poligono Offline</Text>
        <TouchableOpacity style={styles.btnPrimary}><Text style={styles.btnText}>Comenzar ahora</Text></TouchableOpacity>
      </View>
      <View style={styles.planCard}>
        <Text style={styles.planTier}>Business</Text>
        <Text style={styles.planPrice}>$19.990</Text>
        <Text style={styles.planDesc}>500 GB Backoffice Branding propio</Text>
        <TouchableOpacity style={styles.btnGhost}><Text style={styles.btnGhostText}>Contactar ventas</Text></TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function PhotoDetailScreen({ route, navigation }) {
  const { photo, emoji } = route.params; // soporta ambos formatos
  const [comment, setComment] = React.useState('');
  const [userInitials, setUserInitials] = React.useState('??');
  const [comments, setComments] = React.useState([]);
  const [sendingComment, setSendingComment] = React.useState(false);

  React.useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        const name = user.user_metadata?.full_name;
        const initials = name
          ? name.trim().split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()
          : (user.email?.[0] ?? '?').toUpperCase();
        setUserInitials(initials);
      }
    });
    if (photo?.id) loadComments();
  }, []);

  const loadComments = async () => {
    const { data, error } = await supabase
      .from('photo_comments')
      .select('*')
      .eq('photo_id', photo.id)
      .order('created_at', { ascending: true });
    if (!error && data) setComments(data);
  };

  const sendComment = async () => {
    if (!comment.trim() || !photo?.id) return;
    setSendingComment(true);
    const { data: { user } } = await supabase.auth.getUser();
    const commentText = comment.trim();
    const { error } = await supabase.from('photo_comments').insert({
      photo_id: photo.id,
      user_id: user.id,
      user_initials: userInitials,
      text: commentText,
    });
    if (!error) {
      setComments(prev => [...prev, {
        id: Date.now().toString(),
        user_initials: userInitials,
        text: commentText,
        created_at: new Date().toISOString(),
      }]);
      setComment('');

      // Notificar al dueño de la foto (si es distinto al comentarista)
      if (photo.uploaded_by && photo.uploaded_by !== user.id) {
        const commenterName = user.user_metadata?.full_name || user.email?.split('@')[0] || 'Alguien';
        const notifTitle = commenterName + ' comentó tu foto';
        const notifBody = '"' + commentText.slice(0, 80) + (commentText.length > 80 ? '...' : '') + '"';
        const notifData = { album_id: photo.album_id, album_name: photo.album_name || '', album_emoji: '📸' };
        // Notificación en DB
        await supabase.from('notifications').insert({
          user_id: photo.uploaded_by,
          type: 'comment',
          title: notifTitle,
          body: notifBody,
          album_id: photo.album_id || null,
          photo_id: photo.id,
          read: false,
        });
        // Push al dispositivo
        await sendPushToUser(photo.uploaded_by, notifTitle, notifBody, notifData);
      }
    }
    setSendingComment(false);
  };

  const formatDate = (iso) => {
    if (!iso) return '';
    return new Date(iso).toLocaleDateString('es-CL', {
      day: 'numeric', month: 'long', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  };

  const formatCommentTime = (iso) => {
    if (!iso) return '';
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 60) return 'Ahora';
    if (diff < 3600) return Math.floor(diff / 60) + ' min';
    if (diff < 86400) return Math.floor(diff / 3600) + ' h';
    return Math.floor(diff / 86400) + ' d';
  };

  const imageUri = photo?.public_url || null;

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Foto</Text>
        {photo?.taken_at && (
          <Text style={styles.detailMeta}>{formatDate(photo.taken_at)}</Text>
        )}
      </View>

      {/* Imagen principal */}
      <View style={styles.photoDetailBig}>
        {imageUri ? (
          <Image
            source={{ uri: imageUri }}
            style={{ width: '100%', height: '100%', borderRadius: 16 }}
            resizeMode="cover"
          />
        ) : (
          <Text style={styles.photoDetailEmoji}>{emoji || '📷'}</Text>
        )}
      </View>

      {/* Metadatos */}
      {(photo?.lat || photo?.file_name) && (
        <View style={{marginHorizontal: 20, marginBottom: 16, gap: 4}}>
          {photo.lat && photo.lon && (
            <Text style={{fontSize: 12, color: 'rgba(0,0,0,0.4)'}}>
              📍 {photo.lat.toFixed(4)}, {photo.lon.toFixed(4)}
            </Text>
          )}
          {photo.file_name && (
            <Text style={{fontSize: 12, color: 'rgba(0,0,0,0.4)'}}>
              📄 {photo.file_name}
              {photo.width && photo.height ? `  ·  ${photo.width}×${photo.height}` : ''}
            </Text>
          )}
        </View>
      )}

      {/* Acciones */}
      <View style={styles.photoDetailActions}>
        <TouchableOpacity style={styles.photoActionBtn}>
          <Text style={styles.photoActionEmoji}>❤️</Text>
          <Text style={styles.photoActionText}>Me gusta</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.photoActionBtn}>
          <Text style={styles.photoActionEmoji}>💬</Text>
          <Text style={styles.photoActionText}>{comments.length}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.photoActionBtn}
          onPress={() => imageUri && Share.share({ url: imageUri, message: imageUri })}>
          <Text style={styles.photoActionEmoji}>⬇️</Text>
          <Text style={styles.photoActionText}>Guardar</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.photoActionBtn}
          onPress={() => imageUri && Share.share({ message: imageUri })}>
          <Text style={styles.photoActionEmoji}>↗️</Text>
          <Text style={styles.photoActionText}>Compartir</Text>
        </TouchableOpacity>
      </View>

      {/* Comentarios */}
      <Text style={styles.sectionTitle}>Comentarios {comments.length > 0 ? `(${comments.length})` : ''}</Text>
      {comments.length === 0 && (
        <Text style={{fontSize: 13, color: 'rgba(0,0,0,0.3)', textAlign: 'center', marginBottom: 16}}>
          Se el primero en comentar
        </Text>
      )}
      {comments.map((c, i) => (
        <View key={c.id ?? i} style={styles.commentItem}>
          <View style={styles.commentAvatar}>
            <Text style={styles.commentAvatarText}>{c.user_initials || '??'}</Text>
          </View>
          <View style={{flex: 1}}>
            <View style={styles.commentBubble}>
              <Text style={styles.commentText}>{c.text}</Text>
            </View>
            <Text style={styles.commentTime}>{formatCommentTime(c.created_at)}</Text>
          </View>
        </View>
      ))}

      {/* Input comentario */}
      <View style={[styles.commentInputRow, {marginBottom: 40}]}>
        <View style={styles.commentAvatar}>
          <Text style={styles.commentAvatarText}>{userInitials}</Text>
        </View>
        <TextInput
          style={[styles.commentInputBox, {color: C.text, paddingHorizontal: 14, fontSize: 14}]}
          placeholder="Agregar comentario..."
          placeholderTextColor="rgba(0,0,0,0.3)"
          value={comment}
          onChangeText={setComment}
          onSubmitEditing={sendComment}
          returnKeyType="send"
        />
        <TouchableOpacity
          style={[styles.commentSendBtn, {opacity: comment.trim() ? 1 : 0.4}]}
          onPress={sendComment}
          disabled={sendingComment || !comment.trim()}>
          <Text style={{color: 'white', fontSize: 16, fontFamily: F.medium}}>›</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

// Paleta fija para avatares de colaboradores
const CONTRIB_COLORS = [
  { bg: '#fbeaf0', text: '#d4537e' },
  { bg: '#e6f1fb', text: '#185FA5' },
  { bg: '#eaf3de', text: '#3B6D11' },
  { bg: '#faeeda', text: '#854F0B' },
  { bg: '#ede9fe', text: '#6D28D9' },
];

function AlbumStatsScreen({ route, navigation }) {
  const { album } = route.params;
  const fadeAnim = React.useRef(new Animated.Value(0)).current;

  const [loading, setLoading] = React.useState(true);
  const [weekPhotos, setWeekPhotos] = React.useState(0);
  const [totalComments, setTotalComments] = React.useState(0);
  const [totalPhotos, setTotalPhotos] = React.useState(album.photos ?? 0);
  const [weekData, setWeekData] = React.useState([0, 0, 0, 0, 0, 0, 0]);
  const [dayLabels, setDayLabels] = React.useState(['L', 'M', 'M', 'J', 'V', 'S', 'D']);
  const [topContribs, setTopContribs] = React.useState([]);
  const [lastPhotoAt, setLastPhotoAt] = React.useState(null);
  const [currentUserId, setCurrentUserId] = React.useState(null);
  const [currentUserName, setCurrentUserName] = React.useState('Tú');

  React.useEffect(() => {
    Animated.timing(fadeAnim, { toValue: 1, duration: 600, useNativeDriver: true }).start();
    loadStats();
  }, []);

  const loadStats = async () => {
    setLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    setCurrentUserId(user?.id);
    const name = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Tú';
    setCurrentUserName(name);

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    // Lanzar queries en paralelo para mayor velocidad
    const [allPhotosRes, weekPhotosRes, lastPhotoRes] = await Promise.all([
      supabase.from('photos').select('id, uploaded_by').eq('album_id', album.id),
      supabase.from('photos').select('created_at').eq('album_id', album.id).gte('created_at', sevenDaysAgo),
      supabase.from('photos').select('created_at').eq('album_id', album.id)
        .order('created_at', { ascending: false }).limit(1),
    ]);

    const allPhotos = allPhotosRes.data || [];
    const weekPhotosData = weekPhotosRes.data || [];

    // Total real de fotos
    setTotalPhotos(allPhotos.length);

    // Fotos esta semana
    setWeekPhotos(weekPhotosData.length);

    // Fotos por día — últimos 7 días (más reciente a la derecha)
    const dayBuckets = {};
    for (const p of weekPhotosData) {
      const day = p.created_at.slice(0, 10);
      dayBuckets[day] = (dayBuckets[day] || 0) + 1;
    }
    const DAY_NAMES = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
    const newWeekData = [];
    const newDayLabels = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      newWeekData.push(dayBuckets[key] || 0);
      newDayLabels.push(DAY_NAMES[d.getDay()]);
    }
    setWeekData(newWeekData);
    setDayLabels(newDayLabels);

    // Última foto subida
    setLastPhotoAt(lastPhotoRes.data?.[0]?.created_at ?? null);

    // Top contribuidores (agrupado por uploaded_by)
    const contribMap = {};
    for (const p of allPhotos) {
      if (p.uploaded_by) contribMap[p.uploaded_by] = (contribMap[p.uploaded_by] || 0) + 1;
    }
    const sorted = Object.entries(contribMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([userId, count]) => ({ userId, count }));
    setTopContribs(sorted);

    // Intentar obtener perfiles (tabla opcional)
    if (sorted.length > 0) {
      const userIds = sorted.map(c => c.userId);
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, full_name, email')
        .in('id', userIds);
      if (profiles && profiles.length > 0) {
        const profileMap = {};
        for (const p of profiles) profileMap[p.id] = p;
        setTopContribs(sorted.map(c => ({ ...c, profile: profileMap[c.userId] || null })));
      }
    }

    // Conteo de comentarios (solo si hay fotos)
    const photoIds = allPhotos.map(p => p.id).filter(Boolean);
    if (photoIds.length > 0) {
      const { count } = await supabase
        .from('photo_comments')
        .select('*', { count: 'exact', head: true })
        .in('photo_id', photoIds);
      setTotalComments(count ?? 0);
    }

    setLoading(false);
  };

  // Formatea la fecha de la última foto de manera amigable
  const formatLastPhoto = (iso) => {
    if (!iso) return 'Sin fotos aún';
    const d = new Date(iso);
    const now = new Date();
    const diffH = Math.floor((now - d) / 3600000);
    if (diffH < 1) return 'Hace menos de 1 hora';
    if (diffH < 24) return 'Hoy ' + d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
    if (diffH < 48) return 'Ayer ' + d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  // Nombre visible para un contribuidor
  const contribDisplayName = (c, idx) => {
    if (c.userId === currentUserId) return currentUserName;
    if (c.profile?.full_name) return c.profile.full_name;
    if (c.profile?.email) return c.profile.email.split('@')[0];
    return 'Colaborador ' + (idx + 1);
  };

  // Iniciales para el avatar
  const contribInitials = (c, idx) => {
    const name = contribDisplayName(c, idx);
    return name.trim().split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
  };

  const maxWeek = Math.max(...weekData, 1);

  return (
    <ScrollView style={styles.container}>
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Estadisticas</Text>
        <Text style={styles.detailMeta}>{album.emoji} {album.name}</Text>
      </View>

      {loading ? (
        <View style={{ padding: 20, gap: 14 }}>
          <View style={styles.statsRow}>
            <View style={[styles.statCard, { gap: 8 }]}>
              <SkeletonPulse style={{ width: 80, height: 12, borderRadius: 4 }} />
              <SkeletonPulse style={{ width: 50, height: 28, borderRadius: 6 }} />
            </View>
            <View style={[styles.statCard, { gap: 8 }]}>
              <SkeletonPulse style={{ width: 80, height: 12, borderRadius: 4 }} />
              <SkeletonPulse style={{ width: 50, height: 28, borderRadius: 6 }} />
            </View>
          </View>
          <SkeletonPulse style={{ height: 140, borderRadius: 14, marginHorizontal: 20 }} />
          <SkeletonPulse style={{ height: 120, borderRadius: 14, marginHorizontal: 20 }} />
        </View>
      ) : (
        <Animated.View style={{ opacity: fadeAnim }}>
          {/* Tarjetas de resumen */}
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Total fotos</Text>
              <Text style={styles.statVal}>{totalPhotos}</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Colaboradores</Text>
              <Text style={styles.statVal}>{topContribs.length || album.collaborators?.length || 0}</Text>
            </View>
          </View>
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Esta semana</Text>
              <Text style={styles.statVal}>{weekPhotos}</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Comentarios</Text>
              <Text style={styles.statVal}>{totalComments}</Text>
            </View>
          </View>

          {/* Gráfico de barras — fotos por día */}
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Fotos por dia (últimos 7 días)</Text>
            <View style={styles.chartWrap}>
              <View style={styles.chartBars}>
                {weekData.map((val, i) => (
                  <View key={i} style={styles.chartBarWrap}>
                    {val > 0
                      ? <Text style={styles.chartVal}>{val}</Text>
                      : <Text style={[styles.chartVal, { opacity: 0 }]}>0</Text>}
                    <View style={styles.chartBarBg}>
                      <View style={[
                        styles.chartBarFill,
                        { height: (val / maxWeek) * 100 + '%' },
                        val === 0 && { backgroundColor: 'rgba(0,0,0,0.06)' },
                      ]} />
                    </View>
                    <Text style={styles.chartDay}>{dayLabels[i]}</Text>
                  </View>
                ))}
              </View>
            </View>
            {weekPhotos === 0 && (
              <Text style={{ textAlign: 'center', fontSize: 12, color: 'rgba(0,0,0,0.3)', marginTop: 8, paddingBottom: 4 }}>
                Sin actividad esta semana
              </Text>
            )}
          </View>

          {/* Top contribuidores */}
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Top colaboradores</Text>
            {topContribs.length === 0 ? (
              <Text style={{ color: 'rgba(0,0,0,0.3)', fontSize: 13, paddingVertical: 12, paddingHorizontal: 4 }}>
                Aun no hay fotos subidas
              </Text>
            ) : topContribs.map((c, i) => {
              const palette = CONTRIB_COLORS[i % CONTRIB_COLORS.length];
              const displayName = contribDisplayName(c, i);
              const initials = contribInitials(c, i);
              const maxCount = topContribs[0].count;
              return (
                <View key={c.userId} style={styles.statsContrib}>
                  <View style={[styles.statsContribAvatar, { backgroundColor: palette.bg }]}>
                    <Text style={[styles.statsContribAvatarText, { color: palette.text }]}>{initials}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.statsContribHeader}>
                      <Text style={styles.statsContribName}>
                        {displayName}{c.userId === currentUserId ? ' (tú)' : ''}
                      </Text>
                      <Text style={styles.statsContribCount}>{c.count} foto{c.count !== 1 ? 's' : ''}</Text>
                    </View>
                    <View style={styles.statsContribBarBg}>
                      <View style={[
                        styles.statsContribBarFill,
                        { width: (c.count / maxCount * 100) + '%', backgroundColor: palette.text },
                      ]} />
                    </View>
                  </View>
                </View>
              );
            })}
          </View>

          {/* Resumen del álbum */}
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Resumen del album</Text>
            <View style={styles.configBlock}>
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Creado</Text>
                <Text style={styles.configVal}>
                  {album.created_at
                    ? new Date(album.created_at).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' })
                    : '—'}
                </Text>
              </View>
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Activo desde</Text>
                <Text style={styles.configVal}>
                  {album.startDate?.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }) ?? '—'}
                </Text>
              </View>
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Activo hasta</Text>
                <Text style={styles.configVal}>
                  {album.endDate?.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' }) ?? '—'}
                </Text>
              </View>
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Ultima foto</Text>
                <Text style={styles.configVal}>{formatLastPhoto(lastPhotoAt)}</Text>
              </View>
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Zona</Text>
                <Text style={styles.configVal}>
                  {album.zone_type === 'polygon' ? 'Polígono' : album.radiusKm + ' km de radio'}
                </Text>
              </View>
              <View style={[styles.configRow, { borderBottomWidth: 0 }]}>
                <Text style={styles.configLabel}>Plan</Text>
                <Text style={[styles.configVal, { color: C.brand }]}>{album.plan}</Text>
              </View>
            </View>
          </View>
        </Animated.View>
      )}
    </ScrollView>
  );
}

function ShareAlbumScreen({ route, navigation }) {
  const { album } = route.params;
  const [isPublic, setIsPublic] = React.useState(album?.privacy === 'publico');
  const [savingPrivacy, setSavingPrivacy] = React.useState(false);

  const inviteLink = album?.invite_link || 'alubum.app/join/' + (album?.id?.slice(0, 8) || '---');
  const shareText = '¡Te invito al album "' + album?.name + '" en alubum!\n' + inviteLink;

  const togglePrivacy = async () => {
    const newVal = !isPublic;
    setIsPublic(newVal);
    setSavingPrivacy(true);
    await supabase
      .from('albums')
      .update({ privacy: newVal ? 'publico' : 'privado' })
      .eq('id', album.id);
    setSavingPrivacy(false);
  };

  const handleShare = (method) => {
    switch (method) {
      case 'whatsapp':
        Linking.openURL('whatsapp://send?text=' + encodeURIComponent(shareText))
          .catch(() => Share.share({ message: shareText }));
        break;
      case 'email':
        Linking.openURL('mailto:?subject=' + encodeURIComponent('Te invito a ' + album.name) + '&body=' + encodeURIComponent(shareText))
          .catch(() => Share.share({ message: shareText }));
        break;
      case 'sms':
        Linking.openURL('sms:?body=' + encodeURIComponent(shareText))
          .catch(() => Share.share({ message: shareText }));
        break;
      case 'link':
      default:
        Share.share({ message: shareText, title: album.name });
        break;
    }
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Compartir album</Text>
        <Text style={styles.detailMeta}>{album.emoji} {album.name}</Text>
      </View>

      {/* Visibilidad */}
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Visibilidad del album</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.configVal}>Album publico</Text>
              <Text style={styles.notifSettingDesc}>
                {isPublic
                  ? 'Cualquier persona con el link puede ver las fotos'
                  : 'Solo los colaboradores invitados pueden ver las fotos'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={togglePrivacy}
              style={[styles.toggle, isPublic && styles.toggleOn]}
              disabled={savingPrivacy}>
              <View style={[styles.toggleThumb, isPublic && styles.toggleThumbOn]} />
            </TouchableOpacity>
          </View>
        </View>
        {savingPrivacy && (
          <Text style={{ fontSize: 12, color: 'rgba(0,0,0,0.3)', marginTop: 6, paddingHorizontal: 2 }}>
            Guardando...
          </Text>
        )}
      </View>

      {/* Link */}
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Link del album</Text>
        <View style={[styles.inviteLinkBox, { marginBottom: 10, opacity: isPublic ? 1 : 0.45 }]}>
          <Text style={[styles.inviteLinkText, { flex: 1 }]} numberOfLines={1}>{inviteLink}</Text>
          <TouchableOpacity
            style={styles.inviteLinkCopy}
            onPress={() => handleShare('link')}
            disabled={!isPublic}>
            <Text style={styles.inviteLinkCopyText}>Copiar</Text>
          </TouchableOpacity>
        </View>
        {!isPublic && (
          <View style={styles.shareWarning}>
            <Text style={styles.shareWarningText}>Activa el album publico para compartir el link</Text>
          </View>
        )}
      </View>

      {/* Botones de compartir */}
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Compartir via</Text>
        <View style={styles.shareGrid}>
          {[
            { emoji: '💬', label: 'WhatsApp', method: 'whatsapp' },
            { emoji: '📧', label: 'Email',    method: 'email'    },
            { emoji: '📱', label: 'SMS',      method: 'sms'      },
            { emoji: '🔗', label: 'Mas opciones', method: 'link' },
          ].map(s => (
            <TouchableOpacity
              key={s.label}
              style={[styles.shareOption, !isPublic && { opacity: 0.4 }]}
              onPress={() => isPublic && handleShare(s.method)}
              activeOpacity={isPublic ? 0.7 : 1}>
              <View style={styles.shareOptionIcon}>
                <Text style={{ fontSize: 24 }}>{s.emoji}</Text>
              </View>
              <Text style={styles.shareOptionLabel}>{s.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Invitar colaboradores directos */}
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Invitar colaboradores</Text>
        <TouchableOpacity
          style={[styles.btnGhost, { marginHorizontal: 0 }]}
          onPress={() => navigation.navigate('Invite', { album })}>
          <Text style={styles.btnGhostText}>👥 Buscar y agregar personas</Text>
        </TouchableOpacity>
      </View>

      {/* Configuración de acceso */}
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Configuracion de acceso</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <Text style={styles.configLabel}>Pueden ver fotos</Text>
            <Text style={styles.configVal}>{isPublic ? 'Todos' : 'Solo invitados'}</Text>
          </View>
          <View style={styles.configRow}>
            <Text style={styles.configLabel}>Pueden subir fotos</Text>
            <Text style={styles.configVal}>Solo invitados</Text>
          </View>
          <View style={[styles.configRow, { borderBottomWidth: 0 }]}>
            <Text style={styles.configLabel}>Pueden comentar</Text>
            <Text style={styles.configVal}>Solo invitados</Text>
          </View>
        </View>
      </View>
      <View style={{ height: 40 }} />
    </ScrollView>
  );
}

function EditProfileScreen({ navigation }) {
  const [name, setName] = React.useState('Maria Vargas');
  const [email, setEmail] = React.useState('maria@email.com');
  const [bio, setBio] = React.useState('');

  return (
    <ScrollView style={styles.container}>
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Editar perfil</Text>
      </View>
      <View style={styles.editAvatarWrap}>
        <View style={styles.editAvatar}>
          <Text style={styles.editAvatarText}>MA</Text>
        </View>
        <TouchableOpacity style={styles.editAvatarBtn}>
          <Text style={styles.editAvatarBtnText}>Cambiar foto</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Nombre completo</Text>
        <View style={[styles.inputField, {backgroundColor: C.surface}]}>
          <Text style={[styles.inputPlaceholder, {color: C.text}]}>{name}</Text>
        </View>
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Email</Text>
        <View style={[styles.inputField, {backgroundColor: C.surface}]}>
          <Text style={[styles.inputPlaceholder, {color: C.text}]}>{email}</Text>
        </View>
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Bio (opcional)</Text>
        <View style={[styles.inputField, {backgroundColor: C.surface, minHeight: 80}]}>
          <Text style={styles.inputPlaceholder}>{bio || 'Cuentanos algo sobre ti...'}</Text>
        </View>
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Plan actual</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <Text style={styles.configLabel}>Plan</Text>
            <Text style={styles.configVal}>Free</Text>
          </View>
          <View style={[styles.configRow, {borderBottomWidth: 0}]}>
            <Text style={styles.configLabel}>Almacenamiento</Text>
            <Text style={styles.configVal}>2.1 GB / 5 GB</Text>
          </View>
        </View>
        <TouchableOpacity style={[styles.btnPrimary, {marginHorizontal: 0, marginTop: 10}]}>
          <Text style={styles.btnText}>Ampliar a Premium</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Seguridad</Text>
        <View style={styles.configBlock}>
          <TouchableOpacity style={styles.configRow}>
            <Text style={styles.configLabel}>Cambiar contrasena</Text>
            <Text style={{color: C.brand, fontSize: 16}}>›</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.configRow, {borderBottomWidth: 0}]}>
            <Text style={styles.configLabel}>Verificacion en dos pasos</Text>
            <Text style={{color: C.brand, fontSize: 16}}>›</Text>
          </TouchableOpacity>
        </View>
      </View>
      <TouchableOpacity style={[styles.btnPrimary, {marginBottom: 20}]} onPress={() => navigation.goBack()}>
        <Text style={styles.btnText}>Guardar cambios</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.btnGhost, {marginBottom: 40, borderColor: 'rgba(200,50,50,0.3)'}]}>
        <Text style={[styles.btnGhostText, {color: 'rgba(200,50,50,0.6)'}]}>Eliminar cuenta</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function InviteScreen({ route, navigation }) {
  const { album } = route.params || {};
  const [activeTab, setActiveTab] = React.useState('search'); // 'search' | 'contacts'
  const [search, setSearch] = React.useState('');
  const [results, setResults] = React.useState([]);
  const [selected, setSelected] = React.useState([]);
  const [existingIds, setExistingIds] = React.useState([]);
  const [currentUserId, setCurrentUserId] = React.useState(null);
  const [searching, setSearching] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [doneMsg, setDoneMsg] = React.useState('');
  const [linkCopied, setLinkCopied] = React.useState(false);
  const debounceRef = React.useRef(null);
  // Contactos
  const [contactsLoading, setContactsLoading] = React.useState(false);
  const [contactsOnApp, setContactsOnApp] = React.useState([]);   // usuarios registrados
  const [contactsOff, setContactsOff] = React.useState([]);       // no registrados
  const [contactsLoaded, setContactsLoaded] = React.useState(false);

  // Cargar colaboradores actuales del album y el usuario actual
  React.useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      setCurrentUserId(user?.id);

      if (!album?.id) return;
      const { data } = await supabase
        .from('album_collaborators')
        .select('user_id')
        .eq('album_id', album.id);
      if (data) setExistingIds(data.map(r => r.user_id));
    };
    init();
  }, []);

  // Búsqueda de usuarios en profiles con debounce de 300ms
  React.useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (search.trim().length < 2) {
      setResults([]);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      setSearching(true);
      const q = search.trim().toLowerCase();
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, email')
        .or('full_name.ilike.%' + q + '%,email.ilike.%' + q + '%')
        .neq('id', currentUserId)
        .limit(20);
      setResults(error ? [] : (data || []));
      setSearching(false);
    }, 300);
  }, [search, currentUserId]);

  // Cargar contactos del teléfono y cruzar con usuarios registrados
  const loadContacts = async () => {
    setContactsLoading(true);
    try {
      const { status } = await Contacts.requestPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permiso denegado', 'Activa el acceso a contactos en Configuración del teléfono para usar esta función.');
        setContactsLoading(false);
        return;
      }
      const { data } = await Contacts.getContactsAsync({
        fields: [Contacts.Fields.Emails, Contacts.Fields.Name],
      });
      // Recolectar emails únicos con nombre
      const emailMap = {};
      for (const c of data) {
        if (c.emails?.length) {
          for (const e of c.emails) {
            const email = e.email?.toLowerCase().trim();
            if (email && !emailMap[email]) {
              emailMap[email] = c.name || email.split('@')[0];
            }
          }
        }
      }
      const allEmails = Object.keys(emailMap);
      if (allEmails.length === 0) {
        setContactsOff([]);
        setContactsOnApp([]);
        setContactsLoaded(true);
        setContactsLoading(false);
        return;
      }
      // Buscar cuáles están registrados en alubum
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, full_name, email')
        .in('email', allEmails);

      const registeredEmails = new Set((profiles || []).map(p => p.email?.toLowerCase()));
      const onApp = (profiles || []).filter(p => p.id !== currentUserId);
      const offApp = allEmails
        .filter(e => !registeredEmails.has(e))
        .map(e => ({ email: e, name: emailMap[e] }))
        .slice(0, 50); // limitar a 50

      setContactsOnApp(onApp);
      setContactsOff(offApp);
      setContactsLoaded(true);
    } catch (e) {
      Alert.alert('Error', 'No se pudieron cargar los contactos.');
    }
    setContactsLoading(false);
  };

  const getInitials = (name, email) => {
    const src = name || email || '?';
    return src.trim().split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
  };

  const toggleSelect = (user) => {
    setSelected(prev => {
      const already = prev.find(u => u.id === user.id);
      return already ? prev.filter(u => u.id !== user.id) : [...prev, user];
    });
  };

  const isSelected = (id) => selected.some(u => u.id === id);

  const handleSendInvites = async () => {
    if (!album?.id || selected.length === 0) return;
    setSending(true);
    setDoneMsg('');

    const { data: { user } } = await supabase.auth.getUser();
    let ok = 0;

    for (const invitee of selected) {
      // Insertar en album_collaborators
      const { error } = await supabase
        .from('album_collaborators')
        .upsert({
          album_id: album.id,
          user_id: invitee.id,
          role: 'editor',
          invited_by: user?.id,
          joined_at: new Date().toISOString(),
        }, { onConflict: 'album_id,user_id' });

      if (!error) {
        ok++;
        const senderName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Alguien';
        const notifTitle = 'Te invitaron al album "' + album.name + '"';
        const notifBody = senderName + ' te agregó como colaborador';
        // Notificación en DB (bell icon)
        await supabase.from('notifications').insert({
          user_id: invitee.id,
          type: 'new_collaborator',
          title: notifTitle,
          body: notifBody,
          album_id: album.id,
          read: false,
        });
        // Push notification al dispositivo del invitado
        await sendPushToUser(invitee.id, notifTitle, notifBody, {
          album_id: album.id,
          album_name: album.name,
          album_emoji: album.emoji || '📸',
        });
      }
    }

    // Actualizar array collaborators en albums para compatibilidad
    const { data: collabs } = await supabase
      .from('album_collaborators')
      .select('user_id')
      .eq('album_id', album.id);
    if (collabs) {
      await supabase
        .from('albums')
        .update({ collaborators: collabs.map(c => c.user_id) })
        .eq('id', album.id);
      setExistingIds(collabs.map(c => c.user_id));
    }

    setSending(false);
    setSelected([]);
    setSearch('');
    setResults([]);
    setDoneMsg('✓ ' + ok + ' colaborador' + (ok !== 1 ? 'es' : '') + ' agregado' + (ok !== 1 ? 's' : '') + ' correctamente');
    setTimeout(() => setDoneMsg(''), 4000);
  };

  const handleCopyLink = () => {
    const link = album?.invite_link || 'alubum.app/join/' + album?.id;
    Share.share({ message: '¡Te invito al album "' + (album?.name || '') + '" en alubum! ' + link });
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2500);
  };

  const inviteByWhatsApp = (contact) => {
    const link = album?.invite_link || '';
    const msg = encodeURIComponent(`¡Hola ${contact.name}! Te invito al álbum "${album?.name}" en alubum 📸. Descarga la app y únete: ${link}`);
    Linking.openURL(`whatsapp://send?text=${msg}`);
  };

  const UserRow = ({ u, alreadyIn }) => {
    const sel = isSelected(u.id);
    return (
      <TouchableOpacity
        style={[styles.inviteContact, alreadyIn && { opacity: 0.45 }]}
        onPress={() => !alreadyIn && toggleSelect(u)}
        activeOpacity={alreadyIn ? 1 : 0.7}>
        <View style={[styles.inviteAvatar, sel && styles.inviteAvatarOn]}>
          <Text style={[styles.inviteAvatarText, sel && { color: 'white' }]}>
            {getInitials(u.full_name, u.email)}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.searchResultName}>{u.full_name || u.email?.split('@')[0] || 'Usuario'}</Text>
          <Text style={styles.searchResultMeta}>{alreadyIn ? '✓ Ya es colaborador' : u.email}</Text>
        </View>
        {!alreadyIn && (
          <View style={[styles.inviteCheck, sel && styles.inviteCheckOn]}>
            {sel && <Text style={{ color: 'white', fontSize: 12 }}>✓</Text>}
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Invitar colaboradores</Text>
        <Text style={styles.detailMeta}>{album?.emoji} {album?.name}</Text>
      </View>

      {/* Pestañas */}
      <View style={{ flexDirection: 'row', marginHorizontal: 20, marginBottom: 16, backgroundColor: C.surface2, borderRadius: 12, padding: 4 }}>
        {[['search', '🔍 Buscar'], ['contacts', '👥 Contactos']].map(([tab, label]) => (
          <TouchableOpacity
            key={tab}
            style={{ flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center',
              backgroundColor: activeTab === tab ? C.surface : 'transparent' }}
            onPress={() => {
              setActiveTab(tab);
              if (tab === 'contacts' && !contactsLoaded) loadContacts();
            }}>
            <Text style={{ fontSize: 13, fontFamily: activeTab === tab ? F.semibold : F.regular,
              color: activeTab === tab ? C.brand : C.textSoft }}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Chips de seleccionados */}
      {selected.length > 0 && (
        <View style={styles.invitedWrap}>
          <Text style={styles.newAlbumLabel}>Para invitar ({selected.length})</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.invitedRow}>
            {selected.map(u => (
              <TouchableOpacity key={u.id} onPress={() => toggleSelect(u)} style={styles.invitedChip}>
                <View style={styles.invitedChipAvatar}>
                  <Text style={styles.invitedChipAvatarText}>{getInitials(u.full_name, u.email)}</Text>
                </View>
                <Text style={styles.invitedChipName}>{(u.full_name || u.email || '').split(' ')[0]}</Text>
                <Text style={styles.invitedChipX}>✕</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* ── Pestaña Buscar ── */}
      {activeTab === 'search' && (
        <>
          <View style={[styles.inviteSearchBox, { borderWidth: 1, borderColor: search.length > 0 ? C.brand : 'transparent' }]}>
            <Text style={styles.searchIcon}>🔍</Text>
            <TextInput
              style={{ flex: 1, fontSize: 15, color: C.text }}
              placeholder="Buscar por nombre o email..."
              placeholderTextColor={C.textFaint}
              value={search}
              onChangeText={setSearch}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => { setSearch(''); setResults([]); }}>
                <Text style={{ fontSize: 16, color: C.textFaint, paddingHorizontal: 6 }}>✕</Text>
              </TouchableOpacity>
            )}
          </View>
          {search.trim().length >= 2 ? (
            <View style={styles.newAlbumSection}>
              <Text style={styles.newAlbumLabel}>
                {searching ? 'Buscando...' : results.length + ' resultado' + (results.length !== 1 ? 's' : '')}
              </Text>
              {!searching && results.length === 0 && (
                <Text style={{ color: C.textFaint, fontSize: 13, paddingVertical: 10 }}>
                  No se encontraron usuarios con ese nombre o email
                </Text>
              )}
              {results.map(u => <UserRow key={u.id} u={u} alreadyIn={existingIds.includes(u.id)} />)}
            </View>
          ) : (
            <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>
              <Text style={{ fontSize: 13, color: C.textFaint }}>
                Escribe al menos 2 caracteres para buscar usuarios en alubum
              </Text>
            </View>
          )}
        </>
      )}

      {/* ── Pestaña Contactos ── */}
      {activeTab === 'contacts' && (
        <View style={{ paddingHorizontal: 20 }}>
          {contactsLoading && (
            <View style={{ alignItems: 'center', paddingVertical: 32 }}>
              <Text style={{ color: C.textFaint, fontSize: 14 }}>Cargando contactos...</Text>
            </View>
          )}
          {!contactsLoading && contactsLoaded && (
            <>
              {/* Contactos en alubum */}
              {contactsOnApp.length > 0 && (
                <>
                  <Text style={[styles.newAlbumLabel, { marginTop: 4 }]}>
                    En alubum ({contactsOnApp.length})
                  </Text>
                  {contactsOnApp.map(u => <UserRow key={u.id} u={u} alreadyIn={existingIds.includes(u.id)} />)}
                </>
              )}

              {/* Contactos sin la app */}
              {contactsOff.length > 0 && (
                <>
                  <Text style={[styles.newAlbumLabel, { marginTop: 16 }]}>
                    Invitar a unirse ({contactsOff.length})
                  </Text>
                  {contactsOff.map((c, i) => (
                    <View key={i} style={[styles.inviteContact]}>
                      <View style={styles.inviteAvatar}>
                        <Text style={styles.inviteAvatarText}>{getInitials(c.name, c.email)}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.searchResultName}>{c.name}</Text>
                        <Text style={styles.searchResultMeta}>{c.email}</Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => inviteByWhatsApp(c)}
                        style={{ backgroundColor: '#25D366', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 }}>
                        <Text style={{ color: 'white', fontSize: 12, fontFamily: F.medium }}>WhatsApp</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </>
              )}

              {contactsOnApp.length === 0 && contactsOff.length === 0 && (
                <Text style={{ color: C.textFaint, fontSize: 13, paddingVertical: 16 }}>
                  No se encontraron contactos con email registrado
                </Text>
              )}
            </>
          )}
          {!contactsLoading && !contactsLoaded && (
            <TouchableOpacity
              style={[styles.btnPrimary, { marginTop: 8 }]}
              onPress={loadContacts}>
              <Text style={styles.btnText}>Permitir acceso a contactos</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Mensaje de éxito */}
      {!!doneMsg && (
        <View style={{ marginHorizontal: 20, marginTop: 12, backgroundColor: C.successBg, borderRadius: 10, padding: 12 }}>
          <Text style={{ color: C.success, fontSize: 14, fontFamily: F.medium }}>{doneMsg}</Text>
        </View>
      )}

      {/* Link de invitación */}
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>O invita por link</Text>
        <View style={styles.inviteLinkBox}>
          <Text style={[styles.inviteLinkText, { flex: 1 }]} numberOfLines={1}>
            {album?.invite_link || 'alubum://join/' + (album?.id?.slice(0, 8) || '---')}
          </Text>
          <TouchableOpacity style={styles.inviteLinkCopy} onPress={handleCopyLink}>
            <Text style={styles.inviteLinkCopyText}>{linkCopied ? '✓ Listo' : 'Compartir'}</Text>
          </TouchableOpacity>
        </View>
        <Text style={{ fontSize: 12, color: C.textFaint, marginTop: 6 }}>
          Solo funciona si el destinatario tiene alubum instalado
        </Text>
      </View>

      {/* Botón enviar invitaciones */}
      {selected.length > 0 && (
        <TouchableOpacity
          style={[styles.btnPrimary, { marginBottom: 40, opacity: sending ? 0.6 : 1 }]}
          onPress={handleSendInvites}
          disabled={sending}>
          <Text style={styles.btnText}>
            {sending ? 'Agregando...' : 'Agregar ' + selected.length + ' colaborador' + (selected.length !== 1 ? 'es' : '')}
          </Text>
        </TouchableOpacity>
      )}
      {selected.length === 0 && <View style={{ height: 40 }} />}
    </ScrollView>
  );
}

function NotifSettingsScreen({ navigation }) {
  const [pushEnabled, setPushEnabled] = React.useState(true);
  const [newPhotos, setNewPhotos] = React.useState(true);
  const [comments, setComments] = React.useState(true);
  const [collaborators, setCollaborators] = React.useState(true);
  const [geoNearby, setGeoNearby] = React.useState(false);
  const [weeklySummary, setWeeklySummary] = React.useState(true);
  const [emailDigest, setEmailDigest] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [saveMsg, setSaveMsg] = React.useState('');

  // Cargar preferencias desde Supabase al abrir la pantalla
  React.useEffect(() => {
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from('notification_settings')
        .select('*')
        .eq('user_id', user.id)
        .single();
      if (data) {
        setPushEnabled(data.push_enabled ?? true);
        setNewPhotos(data.new_photos ?? true);
        setComments(data.comments ?? true);
        setCollaborators(data.new_collaborators ?? true);
        setGeoNearby(data.geo_nearby ?? false);
        setWeeklySummary(data.weekly_summary ?? true);
        setEmailDigest(data.email_digest ?? false);
      }
    };
    load();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setSaveMsg('');
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setSaving(false); return; }

    const payload = {
      user_id: user.id,
      push_enabled: pushEnabled,
      new_photos: newPhotos,
      comments,
      new_collaborators: collaborators,
      geo_nearby: geoNearby,
      weekly_summary: weeklySummary,
      email_digest: emailDigest,
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from('notification_settings')
      .upsert(payload, { onConflict: 'user_id' });

    setSaving(false);
    setSaveMsg(error ? '✗ Error al guardar' : '✓ Preferencias guardadas');
    setTimeout(() => setSaveMsg(''), 3000);
  };

  const Toggle = ({value, onPress}) => (
    <TouchableOpacity onPress={onPress} style={[styles.toggle, value && styles.toggleOn]}>
      <View style={[styles.toggleThumb, value && styles.toggleThumbOn]} />
    </TouchableOpacity>
  );

  return (
    <ScrollView style={styles.container}>
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Notificaciones</Text>
        <Text style={styles.detailMeta}>Configura que avisos quieres recibir</Text>
      </View>
      <View style={styles.notifSettingSection}>
        <Text style={styles.notifSettingTitle}>General</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Notificaciones push</Text>
              <Text style={styles.notifSettingDesc}>Recibir avisos en tu telefono</Text>
            </View>
            <Toggle value={pushEnabled} onPress={() => setPushEnabled(!pushEnabled)} />
          </View>
        </View>
      </View>
      <View style={[styles.notifSettingSection, {opacity: pushEnabled ? 1 : 0.4}]}>
        <Text style={styles.notifSettingTitle}>Actividad en albumes</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Nuevas fotos</Text>
              <Text style={styles.notifSettingDesc}>Cuando alguien sube fotos</Text>
            </View>
            <Toggle value={newPhotos} onPress={() => pushEnabled && setNewPhotos(!newPhotos)} />
          </View>
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Comentarios</Text>
              <Text style={styles.notifSettingDesc}>Cuando comentan tus fotos</Text>
            </View>
            <Toggle value={comments} onPress={() => pushEnabled && setComments(!comments)} />
          </View>
          <View style={[styles.configRow, {borderBottomWidth: 0}]}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Nuevos colaboradores</Text>
              <Text style={styles.notifSettingDesc}>Cuando alguien se une</Text>
            </View>
            <Toggle value={collaborators} onPress={() => pushEnabled && setCollaborators(!collaborators)} />
          </View>
        </View>
      </View>
      <View style={[styles.notifSettingSection, {opacity: pushEnabled ? 1 : 0.4}]}>
        <Text style={styles.notifSettingTitle}>Geolocalización</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Fotos cerca tuyo</Text>
              <Text style={styles.notifSettingDesc}>Cuando hay fotos a menos de 500 m · Premium</Text>
            </View>
            <Toggle value={geoNearby} onPress={() => pushEnabled && setGeoNearby(!geoNearby)} />
          </View>
        </View>
      </View>
      <View style={styles.notifSettingSection}>
        <Text style={styles.notifSettingTitle}>Resúmenes</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Resumen semanal</Text>
              <Text style={styles.notifSettingDesc}>Un resumen cada domingo</Text>
            </View>
            <Toggle value={weeklySummary} onPress={() => setWeeklySummary(!weeklySummary)} />
          </View>
          <View style={[styles.configRow, {borderBottomWidth: 0}]}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Digest por email</Text>
              <Text style={styles.notifSettingDesc}>Resumen mensual por correo</Text>
            </View>
            <Toggle value={emailDigest} onPress={() => setEmailDigest(!emailDigest)} />
          </View>
        </View>
      </View>
      {!!saveMsg && (
        <Text style={{
          textAlign: 'center', fontSize: 13, marginBottom: 8,
          color: saveMsg.startsWith('✓') ? '#3B6D11' : '#c0392b',
        }}>{saveMsg}</Text>
      )}
      <TouchableOpacity
        style={[styles.btnPrimary, {marginBottom: 40, opacity: saving ? 0.6 : 1}]}
        onPress={handleSave}
        disabled={saving}>
        <Text style={styles.btnText}>{saving ? 'Guardando...' : 'Guardar configuracion'}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function SearchScreen({ navigation }) {
  const [query, setQuery] = React.useState('');
  const [activeFilter, setActiveFilter] = React.useState('todos');
  const [allAlbums, setAllAlbums] = React.useState([]);
  const [results, setResults] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [searching, setSearching] = React.useState(false);
  const [recentSearches, setRecentSearches] = React.useState([]);
  const inputRef = React.useRef(null);

  const filters = [
    { id: 'todos',      label: 'Todos' },
    { id: 'activos',    label: 'Activos' },
    { id: 'archivados', label: 'Archivados' },
  ];

  // Carga inicial: todos los álbumes del usuario
  React.useEffect(() => {
    loadAllAlbums();
  }, []);

  const loadAllAlbums = async () => {
    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data, error } = await supabase
        .from('albums')
        .select('*')
        .eq('owner_id', user.id)
        .order('created_at', { ascending: false });
      if (!error && data) setAllAlbums(data.map(dbToAlbum));
    } catch (e) {
      console.log('Error cargando albumes en búsqueda:', e);
    }
    setLoading(false);
  };

  // Búsqueda debounced: espera 300ms tras el último keystroke
  React.useEffect(() => {
    if (query.trim().length === 0) { setResults([]); setSearching(false); return; }
    setSearching(true);
    const timer = setTimeout(() => searchAlbums(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const searchAlbums = async (term) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data, error } = await supabase
        .from('albums')
        .select('*')
        .eq('owner_id', user.id)
        .ilike('name', `%${term}%`)
        .order('created_at', { ascending: false })
        .limit(30);
      if (!error && data) setResults(data.map(dbToAlbum));
    } catch (e) {
      console.log('Error en búsqueda:', e);
    }
    setSearching(false);
  };

  const addToRecent = (term) => {
    if (!term.trim()) return;
    setRecentSearches(prev => {
      const deduped = prev.filter(s => s.toLowerCase() !== term.toLowerCase());
      return [term, ...deduped].slice(0, 5);
    });
  };

  const handleSubmit = () => {
    if (query.trim()) addToRecent(query.trim());
  };

  const clearQuery = () => { setQuery(''); setResults([]); };

  const removeRecent = (term) =>
    setRecentSearches(prev => prev.filter(s => s !== term));

  const openAlbum = (album) => {
    if (query.trim()) addToRecent(query.trim());
    // Navega al stack de Inicio → AlbumDetail
    navigation.navigate('Inicio', { screen: 'AlbumDetail', params: { album } });
  };

  // Aplica el filtro de tab sobre la lista activa
  const applyFilter = (list) => {
    const now = new Date();
    if (activeFilter === 'activos')    return list.filter(a => now >= a.startDate && now <= a.endDate);
    if (activeFilter === 'archivados') return list.filter(a => now > a.endDate);
    return list;
  };

  const displayList = applyFilter(query.trim().length > 0 ? results : allAlbums);

  const formatDate = (album) => {
    if (!album.startDate) return '';
    return album.startDate.toLocaleDateString('es-CL', { month: 'short', year: 'numeric' });
  };

  const isActive = (album) => {
    const now = new Date();
    return now >= album.startDate && now <= album.endDate;
  };

  // Resalta la parte del nombre que coincide con la búsqueda
  const HighlightName = ({ name }) => {
    if (!query.trim()) return <Text style={styles.searchResultName}>{name}</Text>;
    const idx = name.toLowerCase().indexOf(query.trim().toLowerCase());
    if (idx === -1) return <Text style={styles.searchResultName}>{name}</Text>;
    return (
      <Text style={styles.searchResultName}>
        {name.slice(0, idx)}
        <Text style={{color: C.brand, fontFamily: F.semibold}}>{name.slice(idx, idx + query.trim().length)}</Text>
        {name.slice(idx + query.trim().length)}
      </Text>
    );
  };

  return (
    <ScrollView
      style={styles.container}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag">

      <View style={styles.uploadHeader}>
        <Text style={styles.uploadTitle}>Buscar</Text>
      </View>

      {/* Caja de búsqueda */}
      <View style={styles.searchBox}>
        <Text style={styles.searchIcon}>🔍</Text>
        <TextInput
          ref={inputRef}
          style={[styles.searchInputWrap, {color: C.text, flex: 1, fontSize: 15}]}
          placeholder="Buscar álbumes..."
          placeholderTextColor="rgba(0,0,0,0.3)"
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={handleSubmit}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          clearButtonMode="never"
        />
        {query !== '' && (
          <TouchableOpacity onPress={clearQuery} hitSlop={{top:8,bottom:8,left:8,right:8}}>
            <Text style={{fontSize: 16, color: 'rgba(0,0,0,0.3)'}}>✕</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Filtros de tab */}
      <View style={styles.filterRow}>
        {filters.map(f => (
          <TouchableOpacity
            key={f.id}
            onPress={() => setActiveFilter(f.id)}
            style={[styles.filterChip, activeFilter === f.id && styles.filterChipOn]}>
            <Text style={[styles.filterChipText, activeFilter === f.id && styles.filterChipTextOn]}>
              {f.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Búsquedas recientes (solo cuando no hay query) */}
      {query === '' && recentSearches.length > 0 && (
        <View style={styles.newAlbumSection}>
          <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8}}>
            <Text style={styles.newAlbumLabel}>Búsquedas recientes</Text>
            <TouchableOpacity onPress={() => setRecentSearches([])}>
              <Text style={{fontSize: 12, color: C.brand}}>Borrar todo</Text>
            </TouchableOpacity>
          </View>
          {recentSearches.map(r => (
            <TouchableOpacity
              key={r}
              onPress={() => setQuery(r)}
              style={styles.recentSearch}>
              <Text style={{fontSize: 16, color: 'rgba(0,0,0,0.3)'}}>🕐</Text>
              <Text style={[styles.recentSearchText, {flex: 1}]}>{r}</Text>
              <TouchableOpacity onPress={() => removeRecent(r)} hitSlop={{top:8,bottom:8,left:8,right:8}}>
                <Text style={{fontSize: 14, color: 'rgba(0,0,0,0.2)'}}>✕</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Resultados */}
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>
          {loading || searching
            ? 'Buscando...'
            : query !== ''
              ? `${displayList.length} resultado${displayList.length !== 1 ? 's' : ''}`
              : `${displayList.length} álbum${displayList.length !== 1 ? 'es' : ''}`}
        </Text>

        {/* Skeleton mientras carga o busca */}
        {(loading || searching) ? (
          [1,2,3].map(i => (
            <View key={i} style={[styles.searchResult, {gap: 12}]}>
              <SkeletonPulse style={{width: 44, height: 44, borderRadius: 22}} />
              <View style={{flex: 1, gap: 8}}>
                <SkeletonPulse style={{width: '60%', height: 13, borderRadius: 4}} />
                <SkeletonPulse style={{width: '35%', height: 11, borderRadius: 4}} />
              </View>
            </View>
          ))
        ) : displayList.length === 0 ? (
          /* Estado vacío */
          <View style={{alignItems: 'center', paddingVertical: 32}}>
            <Text style={{fontSize: 32, marginBottom: 10}}>
              {query !== '' ? '🔍' : activeFilter === 'activos' ? '📅' : '📦'}
            </Text>
            <Text style={{fontSize: 15, fontFamily: F.medium, color: C.text, marginBottom: 6}}>
              {query !== ''
                ? `Sin resultados para "${query}"`
                : activeFilter === 'activos'
                  ? 'No hay álbumes activos ahora'
                  : activeFilter === 'archivados'
                    ? 'No hay álbumes archivados'
                    : 'Aún no tienes álbumes'}
            </Text>
            <Text style={{fontSize: 13, color: 'rgba(0,0,0,0.4)', textAlign: 'center'}}>
              {query !== ''
                ? 'Intenta con otro nombre'
                : 'Crea tu primer álbum desde la pantalla Inicio'}
            </Text>
          </View>
        ) : (
          displayList.map(album => (
            <TouchableOpacity
              key={album.id}
              style={styles.searchResult}
              activeOpacity={0.75}
              onPress={() => openAlbum(album)}>
              <Text style={styles.searchResultEmoji}>{album.emoji}</Text>
              <View style={{flex: 1}}>
                <HighlightName name={album.name} />
                <Text style={styles.searchResultMeta}>
                  {album.photos} foto{album.photos !== 1 ? 's' : ''}
                  {formatDate(album) ? ` · ${formatDate(album)}` : ''}
                  {album.zone_type === 'polygon' ? ' · Polígono' : ''}
                </Text>
              </View>
              <View style={{alignItems: 'flex-end', gap: 4}}>
                {isActive(album) && (
                  <View style={{backgroundColor: C.successBg, borderRadius: 10, paddingHorizontal: 6, paddingVertical: 2}}>
                    <Text style={{fontSize: 10, color: C.success, fontFamily: F.semibold}}>Activo</Text>
                  </View>
                )}
                <View style={styles.searchResultBadge}>
                  <Text style={styles.searchResultBadgeText}>{album.plan}</Text>
                </View>
              </View>
            </TouchableOpacity>
          ))
        )}
      </View>
    </ScrollView>
  );
}

// Devuelve "5 min", "2 h", "Ayer", "lun 7 abr", etc.
const formatRelativeTime = (isoString) => {
  if (!isoString) return '';
  const now = new Date();
  const d = new Date(isoString);
  const diffMs = now - d;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'ahora';
  if (diffMin < 60) return diffMin + ' min';
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return diffH + ' h';
  const diffD = Math.floor(diffH / 24);
  if (diffD === 1) return 'Ayer';
  if (diffD < 7) return d.toLocaleDateString('es-CL', {weekday: 'short', day: 'numeric', month: 'short'});
  return d.toLocaleDateString('es-CL', {day: 'numeric', month: 'short'});
};

const NOTIF_TYPE_META = {
  new_photo:         { emoji: '📸', color: '#fbeaf0' },
  comment:           { emoji: '💬', color: '#eaf3de' },
  new_collaborator:  { emoji: '👥', color: '#e6f1fb' },
  geo_nearby:        { emoji: '📍', color: '#faeeda' },
  upload_success:    { emoji: '✅', color: '#edf7ed' },
};

function NotificationsScreen({ navigation }) {
  const [notifs, setNotifs] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [activeFilter, setActiveFilter] = React.useState('Todas');

  const FILTERS = ['Todas', 'Fotos', 'Comentarios', 'Geo'];
  const FILTER_TYPES = {
    'Fotos': ['new_photo', 'upload_success'],
    'Comentarios': ['comment'],
    'Geo': ['geo_nearby'],
  };

  const loadNotifs = React.useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setLoading(false); setRefreshing(false); return; }

    let query = supabase
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(60);

    const { data, error } = await query;
    if (!error && data) setNotifs(data);

    // Marcar todas como leídas en cuanto el usuario abre la pantalla
    await supabase
      .from('notifications')
      .update({ read: true })
      .eq('user_id', user.id)
      .eq('read', false);

    setLoading(false);
    setRefreshing(false);
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      loadNotifs();
    }, [loadNotifs])
  );

  const filteredNotifs = React.useMemo(() => {
    if (activeFilter === 'Todas') return notifs;
    const types = FILTER_TYPES[activeFilter] || [];
    return notifs.filter(n => types.includes(n.type));
  }, [notifs, activeFilter]);

  const handleTap = (n) => {
    if (n.album_id) {
      navigation.navigate('Inicio', {
        screen: 'AlbumDetail',
        params: { album: { id: n.album_id, name: n.body || 'Album', emoji: '📸' } },
      });
    }
  };

  const renderNotif = ({ item: n }) => {
    const meta = NOTIF_TYPE_META[n.type] || { emoji: '🔔', color: '#f2efe9' };
    return (
      <TouchableOpacity
        key={n.id}
        style={[styles.notifItem, !n.read && { backgroundColor: '#fff8fb' }]}
        onPress={() => handleTap(n)}
        activeOpacity={0.75}>
        <View style={[styles.notifIcon, { backgroundColor: meta.color }]}>
          <Text style={{ fontSize: 18 }}>{meta.emoji}</Text>
          {!n.read && (
            <View style={{
              position: 'absolute', top: -2, right: -2,
              width: 8, height: 8, borderRadius: 4,
              backgroundColor: C.brand, borderWidth: 1.5, borderColor: '#fff',
            }} />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.notifTitle, !n.read && { fontFamily: F.semibold }]}>{n.title}</Text>
          {!!n.body && <Text style={styles.notifSub}>{n.body}</Text>}
        </View>
        <Text style={styles.notifTime}>{formatRelativeTime(n.created_at)}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.uploadHeader}>
        <Text style={styles.uploadTitle}>Notificaciones</Text>
      </View>

      {/* Filtros */}
      <View style={styles.filterRow}>
        {FILTERS.map(f => (
          <TouchableOpacity
            key={f}
            style={[styles.filterChip, activeFilter === f && styles.filterChipOn]}
            onPress={() => setActiveFilter(f)}>
            <Text style={activeFilter === f ? styles.filterChipTextOn : styles.filterChipText}>{f}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <View style={{ padding: 40, alignItems: 'center' }}>
          <Text style={{ color: 'rgba(0,0,0,0.3)', fontSize: 14 }}>Cargando...</Text>
        </View>
      ) : filteredNotifs.length === 0 ? (
        <View style={{ padding: 60, alignItems: 'center' }}>
          <Text style={{ fontSize: 36, marginBottom: 12 }}>🔔</Text>
          <Text style={{ fontSize: 16, fontFamily: F.medium, color: C.text, marginBottom: 6 }}>Sin notificaciones</Text>
          <Text style={{ fontSize: 13, color: 'rgba(0,0,0,0.4)', textAlign: 'center' }}>
            {activeFilter === 'Todas'
              ? 'Aqui apareceran las novedades de tus albumes'
              : 'No hay notificaciones de este tipo aun'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredNotifs}
          keyExtractor={n => n.id}
          renderItem={renderNotif}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadNotifs(true)} tintColor="#d4537e" />
          }
        />
      )}
    </View>
  );
}

function ProfileScreen({ navigation }) {
  const theme = useTheme();
  const [user, setUser] = React.useState(null);
  const [loggingOut, setLoggingOut] = React.useState(false);
  const [autoUploadOn, setAutoUploadOn] = React.useState(true);

  React.useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setUser(user));
    AsyncStorage.getItem(AUTO_UPLOAD_ENABLED_KEY).then(val => {
      setAutoUploadOn(val !== 'false');
    });
  }, []);

  const toggleAutoUpload = async (val) => {
    setAutoUploadOn(val);
    await AsyncStorage.setItem(AUTO_UPLOAD_ENABLED_KEY, val ? 'true' : 'false');
  };

  const getInitials = () => {
    if (!user) return '??';
    const name = user.user_metadata?.full_name;
    if (name) {
      return name.trim().split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
    }
    return (user.email?.[0] ?? '?').toUpperCase();
  };

  const getDisplayName = () => {
    if (!user) return 'Cargando...';
    return user.user_metadata?.full_name || user.email?.split('@')[0] || 'Usuario';
  };

  const getMemberSince = () => {
    if (!user?.created_at) return '';
    const d = new Date(user.created_at);
    return d.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    await supabase.auth.signOut();
    // onAuthStateChange en App() redirige automáticamente a Login
    setLoggingOut(false);
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.profileHeader}>
        <TouchableOpacity style={styles.profileAvatar} onPress={() => navigation.navigate('EditProfile')}>
          <Text style={styles.profileAvatarText}>{getInitials()}</Text>
        </TouchableOpacity>
        <Text style={styles.profileName}>{getDisplayName()}</Text>
        <Text style={styles.profileEmail}>{user?.email ?? ''}</Text>
        <View style={styles.profileBadge}>
          <Text style={styles.profileBadgeText}>Plan Free</Text>
        </View>
      </View>
      <View style={styles.configBlock}>
        <View style={styles.configRow}>
          <Text style={styles.configLabel}>Almacenamiento</Text>
          <Text style={styles.configVal}>0 GB / 5 GB</Text>
        </View>
        <View style={styles.configRow}>
          <Text style={styles.configLabel}>Albums activos</Text>
          <Text style={styles.configVal}>0 / 3</Text>
        </View>
        <View style={[styles.configRow, {borderBottomWidth: 0}]}>
          <Text style={styles.configLabel}>Miembro desde</Text>
          <Text style={styles.configVal}>{getMemberSince()}</Text>
        </View>
      </View>
      <View style={styles.storageBarWrap}>
        <View style={styles.storageBarBg}>
          <View style={[styles.storageBarFill, {width: '0%'}]} />
        </View>
        <Text style={styles.storageBarLabel}>0 GB de 5 GB usados</Text>
      </View>
      <TouchableOpacity style={styles.btnPrimary} onPress={() => navigation.navigate('Planes')}>
        <Text style={styles.btnText}>Ampliar a Premium</Text>
      </TouchableOpacity>
      <Text style={styles.sectionTitle}>Configuracion</Text>
      <View style={styles.configBlock}>
        <TouchableOpacity style={styles.configRow} onPress={() => navigation.navigate('NotifSettings')}>
          <Text style={styles.configLabel}>Notificaciones</Text>
          <Text style={{color: C.brand, fontSize: 16}}>›</Text>
        </TouchableOpacity>
        <View style={styles.configRow}>
          <View style={{flex:1}}>
            <Text style={styles.configLabel}>Subida automática de fotos</Text>
            <Text style={{fontSize:11, color:C.textFaint, fontFamily:F.regular, marginTop:2}}>Sube fotos al estar en la zona del álbum</Text>
          </View>
          <TouchableOpacity onPress={() => toggleAutoUpload(!autoUploadOn)} style={[styles.toggle, autoUploadOn && styles.toggleOn]}>
            <View style={[styles.toggleThumb, autoUploadOn && styles.toggleThumbOn]} />
          </TouchableOpacity>
        </View>
        <View style={styles.configRow}>
          <Text style={styles.configLabel}>Modo oscuro</Text>
          <TouchableOpacity onPress={() => theme.toggle()} style={[styles.toggle, theme.dark && styles.toggleOn]}>
            <View style={[styles.toggleThumb, theme.dark && styles.toggleThumbOn]} />
          </TouchableOpacity>
        </View>
        <TouchableOpacity style={styles.configRow}>
          <Text style={styles.configLabel}>Privacidad</Text>
          <Text style={{color: C.brand, fontSize: 16}}>›</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.configRow, {borderBottomWidth: 0}]}>
          <Text style={styles.configLabel}>Ayuda</Text>
          <Text style={{color: C.brand, fontSize: 16}}>›</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity
        style={[styles.btnGhost, {marginTop: 8, marginBottom: 40, opacity: loggingOut ? 0.6 : 1}]}
        onPress={handleLogout}
        disabled={loggingOut}>
        <Text style={[styles.btnGhostText, {color: 'rgba(200,50,50,0.7)'}]}>
          {loggingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}
        </Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function OnboardingScreen({ navigation }) {
  const [page, setPage] = React.useState(0);
  const pages = [
    {
      emoji: '📸',
      title: 'Tus momentos,\norganizados solos',
      desc: 'alubum captura automaticamente las fotos de cada evento segun lugar, fecha y horario. Sin esfuerzo.',
      color: '#fbeaf0',
    },
    {
      emoji: '📍',
      title: 'Define la zona\ny el horario',
      desc: 'Dibuja un radio o poligono en el mapa. Solo las fotos tomadas dentro de tu zona se suben al album.',
      color: '#e6f1fb',
    },
    {
      emoji: '👥',
      title: 'Comparte con\ntus colaboradores',
      desc: 'Invita a familia, amigos o colegas. Todos aportan fotos al mismo album automaticamente.',
      color: '#eaf3de',
    },
    {
      emoji: '⭐',
      title: 'Elige el plan\nque necesitas',
      desc: 'Empieza gratis con 5 GB. Amplia a Premium para poligonos personalizados y modo offline.',
      color: '#faeeda',
    },
  ];

  const current = pages[page];
  const isLast = page === pages.length - 1;

  return (
    <View style={[styles.onboardingContainer, {backgroundColor: current.color}]}>
      <View style={styles.onboardingSkip}>
        <TouchableOpacity onPress={() => navigation.replace('Login')}>
          <Text style={styles.onboardingSkipText}>Saltar</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.onboardingContent}>
        <Text style={styles.onboardingEmoji}>{current.emoji}</Text>
        <Text style={styles.onboardingTitle}>{current.title}</Text>
        <Text style={styles.onboardingDesc}>{current.desc}</Text>
      </View>
      <View style={styles.onboardingDots}>
        {pages.map((_, i) => (
          <View key={i} style={[styles.onboardingDot, i === page && styles.onboardingDotActive]} />
        ))}
      </View>
      <View style={styles.onboardingActions}>
        {page > 0 && (
          <TouchableOpacity style={styles.onboardingBtnBack} onPress={() => setPage(page - 1)}>
            <Text style={styles.onboardingBtnBackText}>Atras</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.onboardingBtnNext, {flex: page > 0 ? 1 : undefined, width: page === 0 ? '100%' : undefined}]}
          onPress={() => isLast ? navigation.replace('Login') : setPage(page + 1)}>
          <Text style={styles.onboardingBtnNextText}>{isLast ? 'Comenzar' : 'Siguiente'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const AUTH_ERRORS = {
  'Invalid login credentials': 'Email o contraseña incorrectos',
  'Email not confirmed': 'Debes confirmar tu email antes de ingresar',
  'User already registered': 'Ya existe una cuenta con ese email',
  'Password should be at least 6 characters': 'La contraseña debe tener al menos 6 caracteres',
  'Unable to validate email address: invalid format': 'El formato del email no es válido',
};

function translateAuthError(msg) {
  if (!msg) return 'Ocurrió un error. Inténtalo de nuevo.';
  for (const [key, val] of Object.entries(AUTH_ERRORS)) {
    if (msg.includes(key)) return val;
  }
  return msg;
}

function LoginScreen({ navigation }) {
  const [email, setEmail] = React.useState('');
  const [name, setName] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [successMsg, setSuccessMsg] = React.useState('');
  const [isRegister, setIsRegister] = React.useState(false);
  const [showForgot, setShowForgot] = React.useState(false);

  const handleLogin = async () => {
    if (!email || !password) { setError('Ingresa tu email y contraseña'); return; }
    setLoading(true); setError('');
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (authError) setError(translateAuthError(authError.message));
      // Si hay sesión, onAuthStateChange en App() redirige automáticamente a Main
    } catch (e) {
      setError('Error al iniciar sesión. Verifica tu conexión.');
    }
    setLoading(false);
  };

  const handleRegister = async () => {
    if (!name.trim()) { setError('Ingresa tu nombre'); return; }
    if (!email) { setError('Ingresa tu email'); return; }
    if (password.length < 6) { setError('La contraseña debe tener al menos 6 caracteres'); return; }
    setLoading(true); setError('');
    try {
      const { error: authError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { full_name: name.trim() } },
      });
      if (authError) {
        setError(translateAuthError(authError.message));
      } else {
        setSuccessMsg('¡Cuenta creada! Revisa tu email para confirmar tu cuenta.');
        setIsRegister(false);
      }
    } catch (e) {
      setError('Error al crear cuenta. Verifica tu conexión.');
    }
    setLoading(false);
  };

  const handleForgotPassword = async () => {
    if (!email) { setError('Ingresa tu email primero'); return; }
    setLoading(true); setError('');
    try {
      const { error: authError } = await supabase.auth.resetPasswordForEmail(email.trim());
      if (authError) setError(translateAuthError(authError.message));
      else { setSuccessMsg('Te enviamos un link para restablecer tu contraseña'); setShowForgot(false); }
    } catch (e) {
      setError('Error al enviar el email');
    }
    setLoading(false);
  };

  const switchMode = () => { setIsRegister(!isRegister); setError(''); setSuccessMsg(''); setName(''); };

  return (
    <ScrollView style={styles.loginContainer} contentContainerStyle={{flexGrow: 1}} keyboardShouldPersistTaps="handled">
      <View style={styles.loginContent}>
        <Text style={styles.loginLogo}>alubum</Text>
        <Text style={styles.loginTagline}>Albums compartidos inteligentes</Text>
        <View style={styles.loginForm}>

          {successMsg !== '' && (
            <View style={{backgroundColor: C.successBg, borderRadius: 8, padding: 12, marginBottom: 14}}>
              <Text style={{fontSize: 13, color: C.success, textAlign: 'center'}}>{successMsg}</Text>
            </View>
          )}

          {isRegister && (
            <View style={styles.inputWrap}>
              <Text style={styles.inputLabel}>Nombre</Text>
              <TextInput
                style={[styles.inputField, {color: C.text}]}
                placeholder="Tu nombre"
                placeholderTextColor="rgba(0,0,0,0.25)"
                value={name}
                onChangeText={setName}
                autoCapitalize="words"
              />
            </View>
          )}

          <View style={styles.inputWrap}>
            <Text style={styles.inputLabel}>Email</Text>
            <TextInput
              style={[styles.inputField, {color: C.text}]}
              placeholder="tu@email.com"
              placeholderTextColor="rgba(0,0,0,0.25)"
              value={email}
              onChangeText={v => { setEmail(v); setError(''); }}
              autoCapitalize="none"
              keyboardType="email-address"
              autoCorrect={false}
            />
          </View>

          <View style={styles.inputWrap}>
            <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6}}>
              <Text style={styles.inputLabel}>Contraseña</Text>
              {!isRegister && (
                <TouchableOpacity onPress={() => setShowForgot(true)}>
                  <Text style={{fontSize: 12, color: C.brand}}>¿Olvidaste tu contraseña?</Text>
                </TouchableOpacity>
              )}
            </View>
            <TextInput
              style={[styles.inputField, {color: C.text}]}
              placeholder="••••••••"
              placeholderTextColor="rgba(0,0,0,0.25)"
              value={password}
              onChangeText={v => { setPassword(v); setError(''); }}
              secureTextEntry
            />
          </View>

          {error !== '' && (
            <View style={{backgroundColor: C.brandLight, borderRadius: 8, padding: 10, marginBottom: 12}}>
              <Text style={{fontSize: 13, color: C.brand, textAlign: 'center'}}>{error}</Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.loginBtn, {opacity: loading ? 0.6 : 1}]}
            onPress={isRegister ? handleRegister : handleLogin}
            disabled={loading}>
            <Text style={styles.loginBtnText}>
              {loading ? 'Cargando...' : isRegister ? 'Crear cuenta' : 'Ingresar'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.loginBtnGhost} onPress={switchMode}>
            <Text style={styles.loginBtnGhostText}>
              {isRegister ? '¿Ya tienes cuenta? Ingresar' : 'Crear cuenta gratis'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Modal: Recuperar contraseña */}
      <Modal visible={showForgot} transparent animationType="slide">
        <View style={{flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end'}}>
          <View style={{backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 28, paddingBottom: 48}}>
            <Text style={{fontSize: 20, fontFamily: F.medium, color: C.text, marginBottom: 6}}>Recuperar contraseña</Text>
            <Text style={{fontSize: 14, color: 'rgba(0,0,0,0.4)', marginBottom: 20}}>Te enviaremos un link a tu email para restablecer tu contraseña.</Text>
            <View style={styles.inputWrap}>
              <Text style={styles.inputLabel}>Email</Text>
              <TextInput
                style={[styles.inputField, {color: C.text}]}
                placeholder="tu@email.com"
                placeholderTextColor="rgba(0,0,0,0.25)"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
              />
            </View>
            {error !== '' && (
              <View style={{backgroundColor: C.brandLight, borderRadius: 8, padding: 10, marginBottom: 12}}>
                <Text style={{fontSize: 13, color: C.brand, textAlign: 'center'}}>{error}</Text>
              </View>
            )}
            <TouchableOpacity
              style={[styles.loginBtn, {opacity: loading ? 0.6 : 1}]}
              onPress={handleForgotPassword}
              disabled={loading}>
              <Text style={styles.loginBtnText}>{loading ? 'Enviando...' : 'Enviar link'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { setShowForgot(false); setError(''); }} style={{alignItems: 'center', padding: 14}}>
              <Text style={{fontSize: 14, color: 'rgba(0,0,0,0.4)'}}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function HomeTabs() {
  const [unreadCount, setUnreadCount] = React.useState(0);

  // Cargar conteo inicial y suscribirse a cambios en tiempo real
  React.useEffect(() => {
    let channel;

    const loadUnread = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { count } = await supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('read', false);

      setUnreadCount(count ?? 0);

      // Realtime: escuchar INSERT y UPDATE en la tabla notifications del usuario
      channel = supabase
        .channel('notif-badge-' + user.id)
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: 'user_id=eq.' + user.id,
        }, async () => {
          // Recalcular badge al recibir cualquier cambio
          const { count: newCount } = await supabase
            .from('notifications')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', user.id)
            .eq('read', false);
          setUnreadCount(newCount ?? 0);
        })
        .subscribe();
    };

    loadUnread();

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  const tabIcon = (name, focused, badge = false) => (
    <View style={{position: 'relative', alignItems: 'center', justifyContent: 'center'}}>
      <Ionicons
        name={focused ? name : name + '-outline'}
        size={24}
        color={focused ? C.brand : C.textFaint}
      />
      {badge && unreadCount > 0 && (
        <View style={{
          position: 'absolute', top: -3, right: -8,
          backgroundColor: C.brand, borderRadius: 8,
          minWidth: 16, height: 16, alignItems: 'center', justifyContent: 'center',
          paddingHorizontal: 3, borderWidth: 1.5, borderColor: C.surface,
        }}>
          <Text style={{color: '#fff', fontSize: 9, fontFamily: F.bold}}>
            {unreadCount > 99 ? '99+' : unreadCount}
          </Text>
        </View>
      )}
    </View>
  );

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarStyle: {
          backgroundColor: C.surface,
          borderTopColor: C.border,
          borderTopWidth: 1,
          height: Platform.OS === 'ios' ? 84 : 64,
          paddingBottom: Platform.OS === 'ios' ? 24 : 8,
          paddingTop: 8,
          ...C.shadowSm,
        },
        tabBarActiveTintColor: C.brand,
        tabBarInactiveTintColor: C.textFaint,
        tabBarLabelStyle: {fontSize: 11, fontFamily: F.medium, marginTop: 2},
      })}>
      <Tab.Screen name="Inicio" component={HomeStack}
        options={{tabBarIcon: ({focused}) => tabIcon('home', focused)}} />
      <Tab.Screen name="Buscar" component={SearchScreen}
        options={{tabBarIcon: ({focused}) => tabIcon('search', focused)}} />
      <Tab.Screen name="Subir" component={UploadScreen}
        options={{
          tabBarIcon: ({focused}) => (
            <View style={{
              width: 44, height: 44, borderRadius: 22,
              backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center',
              marginTop: -12, ...C.shadow,
            }}>
              <Ionicons name="arrow-up" size={22} color="#fff" />
            </View>
          ),
          tabBarLabel: () => null,
        }}
      />
      <Tab.Screen name="Avisos" component={NotificationsScreen}
        options={{tabBarIcon: ({focused}) => tabIcon('notifications', focused, true)}} />
      <Tab.Screen name="Perfil" component={ProfileScreen}
        options={{tabBarIcon: ({focused}) => tabIcon('person', focused)}} />
    </Tab.Navigator>
  );
}

class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (this.state.error) {
      return (
        <View style={{flex:1, backgroundColor:'#fff', padding:24, paddingTop:60}}>
          <Text style={{fontSize:18, fontWeight:'bold', color:'#C94B75', marginBottom:12}}>⚠️ Error de inicio</Text>
          <Text style={{fontSize:13, color:'#333', fontFamily:'monospace'}}>{String(this.state.error)}</Text>
          <Text style={{fontSize:11, color:'#999', marginTop:16}}>{this.state.error?.stack?.slice(0,400)}</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

function App() {
  const [dark, setDark] = React.useState(false);
  const [authChecked, setAuthChecked] = React.useState(false);
  const [initialRoute, setInitialRoute] = React.useState('Onboarding');
  const navigationRef = React.useRef(null);
  const theme = {dark, toggle: () => setDark(d => !d)};

  const [fontsLoaded, fontError] = useFonts({
    DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold,
  });
  const fontsReady = fontsLoaded || !!fontError;

  React.useEffect(() => {
    // Verificar sesión activa al arrancar (timeout de 4s por si AsyncStorage cuelga)
    const sessionTimeout = setTimeout(() => {
      setInitialRoute('Onboarding');
      setAuthChecked(true);
    }, 4000);

    supabase.auth.getSession()
      .then(({ data: { session } }) => {
        clearTimeout(sessionTimeout);
        setInitialRoute(session ? 'Main' : 'Onboarding');
        setAuthChecked(true);
        if (session) registerForPushNotifications().then(token => savePushToken(token));
      })
      .catch(() => {
        clearTimeout(sessionTimeout);
        setInitialRoute('Onboarding');
        setAuthChecked(true);
      });

    // Auto-upload: revisar fotos nuevas cada vez que la app vuelve a primer plano
    const appStateSub = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') autoUploadCheck();
    });

    // Deep links: manejar alubum://join/ALBUM_ID
    const handleDeepLink = async ({ url }) => {
      if (!url || !url.startsWith('alubum://join/')) return;
      const albumId = url.replace('alubum://join/', '').trim();
      if (!albumId) return;
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      // Unir al usuario como colaborador
      await supabase.from('album_collaborators').upsert(
        { album_id: albumId, user_id: user.id, role: 'viewer' },
        { onConflict: 'album_id,user_id' }
      );
      // Cargar álbum y navegar
      const { data: album } = await supabase.from('albums').select('*').eq('id', albumId).single();
      if (album && navigationRef.current) {
        navigationRef.current.reset({ index: 0, routes: [{ name: 'Main' }] });
        setTimeout(() => {
          navigationRef.current?.navigate('Inicio', {
            screen: 'AlbumDetail',
            params: { album: dbToAlbum(album) },
          });
        }, 400);
      }
    };
    const deepLinkSub = Linking.addEventListener('url', handleDeepLink);
    // Manejar si la app fue abierta desde un link
    Linking.getInitialURL().then(url => { if (url) handleDeepLink({ url }); });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        navigationRef.current?.reset({ index: 0, routes: [{ name: 'Login' }] });
      } else if (event === 'SIGNED_IN') {
        registerForPushNotifications().then(token => savePushToken(token));
        if (navigationRef.current) {
          const currentRoute = navigationRef.current.getCurrentRoute()?.name;
          if (currentRoute === 'Login' || currentRoute === 'Onboarding') {
            navigationRef.current.reset({ index: 0, routes: [{ name: 'Main' }] });
          }
        }
      }
    });

    // Notificación recibida con app en primer plano
    const notifListener = Notifications.addNotificationReceivedListener(() => {});

    // Usuario tocó una notificación
    const responseListener = Notifications.addNotificationResponseReceivedListener(response => {
      const data = response.notification.request.content.data || {};
      if (!navigationRef.current) return;
      navigationRef.current.reset({ index: 0, routes: [{ name: 'Main' }] });
      setTimeout(() => {
        if (data.album_id) {
          navigationRef.current?.navigate('Inicio', {
            screen: 'AlbumDetail',
            params: {
              album: {
                id: data.album_id,
                name: data.album_name || 'Album',
                emoji: data.album_emoji || '📸',
                photos: 0,
                collaborators: [],
                plan: 'Free',
                zone_type: 'circle',
                radiusKm: 10,
                startDate: new Date(),
                endDate: new Date(),
              },
            },
          });
        } else {
          navigationRef.current?.navigate('Avisos');
        }
      }, 400);
    });

    // Notificación inicial si la app fue abierta desde una push
    Notifications.getLastNotificationResponseAsync().then(response => {
      if (!response || !navigationRef.current) return;
      const data = response.notification.request.content.data || {};
      if (data.album_id) {
        setTimeout(() => {
          navigationRef.current?.navigate('Inicio', {
            screen: 'AlbumDetail',
            params: {
              album: {
                id: data.album_id,
                name: data.album_name || 'Album',
                emoji: data.album_emoji || '📸',
                photos: 0,
                collaborators: [],
                plan: 'Free',
                zone_type: 'circle',
                radiusKm: 10,
                startDate: new Date(),
                endDate: new Date(),
              },
            },
          });
        }, 1000);
      }
    });

    return () => {
      subscription.unsubscribe();
      notifListener.remove();
      responseListener.remove();
      appStateSub.remove();
      deepLinkSub.remove();
    };
  }, []);

  // Splash mientras cargan fuentes o se verifica la sesión
  if (!authChecked || !fontsReady) {
    return (
      <View style={{flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center'}}>
        <StatusBar barStyle="dark-content" backgroundColor={C.bg} />
        <Text style={{fontSize: 38, fontFamily: fontsReady ? F.medium : undefined, color: C.brand, letterSpacing: -1}}>alubum</Text>
      </View>
    );
  }

  return (
    <ThemeContext.Provider value={theme}>
      <NavigationContainer ref={navigationRef}>
        <Stack.Navigator
          initialRouteName={initialRoute}
          screenOptions={{headerShown: false, animation: 'slide_from_right'}}>
          <Stack.Screen name="Onboarding" component={OnboardingScreen} />
          <Stack.Screen name="Login" component={LoginScreen} />
          <Stack.Screen name="Main" component={HomeTabs} />
        </Stack.Navigator>
      </NavigationContainer>
    </ThemeContext.Provider>
  );
}

const styles = StyleSheet.create({
  // ── Layout base ──────────────────────────────────────────────────────────────
  container:          {flex: 1, backgroundColor: C.bg},

  // ── HomeScreen header ────────────────────────────────────────────────────────
  header:             {paddingTop: 60, paddingBottom: 20, paddingHorizontal: 20},
  logo:               {fontSize: 34, fontFamily: F.semibold, color: C.brand, letterSpacing: -1},
  tagline:            {fontSize: 14, fontFamily: F.regular, color: C.textFaint, marginTop: 2},

  // ── Stat cards ───────────────────────────────────────────────────────────────
  statsRow:           {flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginBottom: 24},
  statCard:           {flex: 1, backgroundColor: C.surface, borderRadius: 16, padding: 16, ...C.shadowSm},
  statLabel:          {fontSize: 11, fontFamily: F.medium, color: C.textFaint, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.4},
  statVal:            {fontSize: 28, fontFamily: F.semibold, color: C.text},

  // ── Section title ────────────────────────────────────────────────────────────
  sectionTitle:       {fontSize: 17, fontFamily: F.semibold, color: C.text, paddingHorizontal: 20, marginBottom: 14},

  // ── Album card (lista) ────────────────────────────────────────────────────────
  albumCard:          {flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.surface, marginHorizontal: 20, marginBottom: 10, borderRadius: 16, padding: 16, ...C.shadowSm},
  albumEmoji:         {fontSize: 30},
  albumName:          {fontSize: 15, fontFamily: F.semibold, color: C.text, marginBottom: 3},
  albumMeta:          {fontSize: 12, fontFamily: F.regular, color: C.textFaint},

  // ── Botones principales ───────────────────────────────────────────────────────
  btnPrimary:         {backgroundColor: C.brand, marginHorizontal: 20, marginTop: 16, marginBottom: 20, padding: 16, borderRadius: 14, alignItems: 'center', ...C.shadow},
  btnText:            {color: 'white', fontSize: 15, fontFamily: F.semibold},
  btnGhost:           {borderWidth: 1.5, borderColor: C.border, marginHorizontal: 20, marginTop: 12, marginBottom: 8, padding: 14, borderRadius: 14, alignItems: 'center'},
  btnGhostText:       {color: C.textSoft, fontSize: 14, fontFamily: F.medium},

  // ── Cabeceras de detalle ──────────────────────────────────────────────────────
  detailHeader:       {paddingTop: 56, paddingHorizontal: 20, paddingBottom: 20},
  backBtn:            {marginBottom: 14, flexDirection: 'row', alignItems: 'center', gap: 4},
  backText:           {fontSize: 16, fontFamily: F.medium, color: C.brand},
  detailTitle:        {fontSize: 28, fontFamily: F.bold, color: C.text, marginBottom: 4},
  detailMeta:         {fontSize: 13, fontFamily: F.regular, color: C.textFaint},

  // ── Grilla de fotos ───────────────────────────────────────────────────────────
  photoGrid:          {flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 20, gap: 3, marginBottom: 24},
  photoCell:          {width: '31%', aspectRatio: 1, backgroundColor: C.surface2, borderRadius: 10, alignItems: 'center', justifyContent: 'center', overflow: 'hidden'},

  // ── Colaboradores ─────────────────────────────────────────────────────────────
  collaboratorsRow:   {flexDirection: 'row', paddingHorizontal: 20, gap: 8, marginBottom: 20},
  avatar:             {width: 42, height: 42, borderRadius: 21, backgroundColor: C.brandLight, alignItems: 'center', justifyContent: 'center'},
  avatarText:         {fontSize: 13, fontFamily: F.semibold, color: C.brand},
  avatarAdd:          {backgroundColor: C.surface2, borderWidth: 1.5, borderColor: C.border, borderStyle: 'dashed'},
  avatarAddText:      {fontSize: 18, color: C.textFaint},
  actionRow:          {flexDirection: 'row', paddingHorizontal: 20, marginBottom: 40},

  // ── Pantalla de subida ────────────────────────────────────────────────────────
  uploadHeader:       {paddingTop: 56, paddingHorizontal: 20, paddingBottom: 16},
  uploadTitle:        {fontSize: 28, fontFamily: F.bold, color: C.text},

  // ── Config block / rows ───────────────────────────────────────────────────────
  configBlock:        {backgroundColor: C.surface, marginHorizontal: 20, borderRadius: 16, marginBottom: 16, overflow: 'hidden', ...C.shadowSm},
  configRow:          {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 0.5, borderBottomColor: C.border},
  configLabel:        {fontSize: 14, fontFamily: F.regular, color: C.textSoft},
  configVal:          {fontSize: 14, fontFamily: F.medium, color: C.text},

  // ── Toggle ────────────────────────────────────────────────────────────────────
  toggle:             {width: 48, height: 28, borderRadius: 14, backgroundColor: C.border, justifyContent: 'center', padding: 2},
  toggleOn:           {backgroundColor: C.brand},
  toggleThumb:        {width: 24, height: 24, borderRadius: 12, backgroundColor: 'white', ...C.shadowSm},
  toggleThumbOn:      {alignSelf: 'flex-end'},

  // ── Progress bar ─────────────────────────────────────────────────────────────
  progressWrap:       {marginHorizontal: 20, marginBottom: 12},
  progressBg:         {height: 6, borderRadius: 3, backgroundColor: C.border, overflow: 'hidden', marginBottom: 6},
  progressFill:       {height: '100%', borderRadius: 3, backgroundColor: C.brand},
  progressLabel:      {fontSize: 12, fontFamily: F.regular, color: C.textFaint, textAlign: 'center'},

  // ── Recent / upload items ────────────────────────────────────────────────────
  recentTitle:        {fontSize: 16, fontFamily: F.semibold, color: C.text, paddingHorizontal: 20, marginBottom: 10},
  recentItem:         {flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, marginBottom: 8, padding: 12, backgroundColor: C.surface, borderRadius: 12, ...C.shadowSm},
  recentEmoji:        {fontSize: 24},
  recentName:         {fontSize: 13, fontFamily: F.semibold, color: C.text, marginBottom: 2},
  recentMeta:         {fontSize: 11, fontFamily: F.regular, color: C.textFaint},
  recentOk:           {fontSize: 12, fontFamily: F.semibold, color: C.success},
  recentWarn:         {fontSize: 12, fontFamily: F.semibold, color: C.warn},

  // ── Plans ────────────────────────────────────────────────────────────────────
  plansTitle:         {fontSize: 28, fontFamily: F.semibold, color: C.text, textAlign: 'center', marginTop: 70, marginBottom: 28},
  planCard:           {backgroundColor: C.surface, marginHorizontal: 20, marginBottom: 14, borderRadius: 20, padding: 24, ...C.shadowSm},
  planFeatured:       {borderWidth: 2, borderColor: C.brand},
  planPopular:        {fontSize: 11, fontFamily: F.bold, color: C.brand, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.5},
  planTier:           {fontSize: 13, fontFamily: F.regular, color: C.textFaint, marginBottom: 4},
  planPrice:          {fontSize: 38, fontFamily: F.bold, color: C.text, marginBottom: 8},
  planDesc:           {fontSize: 13, fontFamily: F.regular, color: C.textSoft, marginBottom: 4},

  // ── Map ──────────────────────────────────────────────────────────────────────
  mapArea:            {backgroundColor: C.surface2, marginHorizontal: 20, borderRadius: 14, height: 200, position: 'relative', overflow: 'hidden', marginBottom: 12},
  mapGrid:            {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: 0.5, borderColor: C.border},
  mapPin:             {position: 'absolute', alignItems: 'center'},
  pinBubble:          {backgroundColor: C.surface, borderWidth: 0.5, borderColor: C.border, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, ...C.shadowSm},
  pinText:            {fontSize: 10, fontFamily: F.semibold, color: C.text},
  pinDot:             {width: 6, height: 6, borderRadius: 3, backgroundColor: C.brand, marginTop: 2},

  // ── Filter chips ─────────────────────────────────────────────────────────────
  filterRow:          {flexDirection: 'row', paddingHorizontal: 20, gap: 8, marginBottom: 16, flexWrap: 'wrap'},
  filterChip:         {paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20, backgroundColor: C.surface, ...C.shadowSm},
  filterChipOn:       {backgroundColor: C.brand},
  filterChipText:     {fontSize: 13, fontFamily: F.medium, color: C.textFaint},
  filterChipTextOn:   {fontSize: 13, fontFamily: F.semibold, color: 'white'},

  // ── Login ────────────────────────────────────────────────────────────────────
  loginContainer:     {flex: 1, backgroundColor: C.bg, justifyContent: 'center'},
  loginContent:       {paddingHorizontal: 28, paddingVertical: 40},
  loginLogo:          {fontSize: 52, fontFamily: F.bold, color: C.brand, letterSpacing: -2, textAlign: 'center', marginBottom: 8},
  loginTagline:       {fontSize: 14, fontFamily: F.regular, color: C.textFaint, textAlign: 'center', marginBottom: 48},
  loginForm:          {width: '100%'},
  inputWrap:          {marginBottom: 16},
  inputLabel:         {fontSize: 12, fontFamily: F.semibold, color: C.textSoft, marginBottom: 7, textTransform: 'uppercase', letterSpacing: 0.4},
  inputField:         {backgroundColor: C.surface, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: C.border},
  inputPlaceholder:   {fontSize: 15, fontFamily: F.regular, color: C.textFaint},
  loginBtn:           {backgroundColor: C.brand, borderRadius: 14, padding: 16, alignItems: 'center', marginTop: 8, marginBottom: 10, ...C.shadow},
  loginBtnText:       {color: 'white', fontSize: 16, fontFamily: F.semibold},
  loginBtnGhost:      {borderWidth: 1.5, borderColor: C.brand, borderRadius: 14, padding: 14, alignItems: 'center', marginBottom: 24},
  loginBtnGhostText:  {color: C.brand, fontSize: 15, fontFamily: F.medium},
  loginOr:            {fontSize: 12, fontFamily: F.regular, color: C.textFaint, textAlign: 'center', marginBottom: 16},
  socialRow:          {flexDirection: 'row', gap: 10},
  socialBtn:          {flex: 1, backgroundColor: C.surface, borderRadius: 14, padding: 13, alignItems: 'center', borderWidth: 1, borderColor: C.border},
  socialBtnText:      {color: C.textSoft, fontSize: 14, fontFamily: F.medium},

  // ── Formulario nuevo album / secciones ───────────────────────────────────────
  newAlbumSection:    {paddingHorizontal: 20, marginBottom: 24},
  newAlbumLabel:      {fontSize: 12, fontFamily: F.semibold, color: C.textSoft, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5},
  presetGrid:         {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  presetCard:         {width: '30%', backgroundColor: C.surface, borderRadius: 14, padding: 14, alignItems: 'center', ...C.shadowSm},
  presetCardOn:       {backgroundColor: C.brandLight, borderWidth: 1.5, borderColor: C.brand},
  presetEmoji:        {fontSize: 26, marginBottom: 6},
  presetLabel:        {fontSize: 11, fontFamily: F.regular, color: C.textFaint, textAlign: 'center'},
  presetLabelOn:      {fontFamily: F.semibold, color: C.brand},
  privacyRow:         {flexDirection: 'row', gap: 10},
  privacyBtn:         {flex: 1, padding: 13, borderRadius: 12, borderWidth: 1, borderColor: C.border, alignItems: 'center', backgroundColor: C.surface},
  privacyBtnOn:       {backgroundColor: C.brandLight, borderColor: C.brand},
  privacyBtnText:     {fontSize: 13, fontFamily: F.medium, color: C.textSoft},
  privacyBtnTextOn:   {fontFamily: F.semibold, color: C.brand},

  // ── Notifications ────────────────────────────────────────────────────────────
  notifItem:          {flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, marginBottom: 8, padding: 14, backgroundColor: C.surface, borderRadius: 14, ...C.shadowSm},
  notifIcon:          {width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexShrink: 0},
  notifTitle:         {fontSize: 13, fontFamily: F.semibold, color: C.text, marginBottom: 2},
  notifSub:           {fontSize: 12, fontFamily: F.regular, color: C.textFaint},
  notifTime:          {fontSize: 11, fontFamily: F.regular, color: C.textFaint, flexShrink: 0},

  // ── Profile ──────────────────────────────────────────────────────────────────
  profileHeader:      {alignItems: 'center', paddingTop: 70, paddingBottom: 28},
  profileAvatar:      {width: 86, height: 86, borderRadius: 43, backgroundColor: C.brandLight, alignItems: 'center', justifyContent: 'center', marginBottom: 14, borderWidth: 3, borderColor: C.brand},
  profileAvatarText:  {fontSize: 30, fontFamily: F.bold, color: C.brand},
  profileName:        {fontSize: 22, fontFamily: F.bold, color: C.text, marginBottom: 4},
  profileEmail:       {fontSize: 14, fontFamily: F.regular, color: C.textFaint, marginBottom: 12},
  profileBadge:       {backgroundColor: C.surface2, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 5},
  profileBadgeText:   {fontSize: 12, fontFamily: F.medium, color: C.textSoft},

  // ── Storage bar ──────────────────────────────────────────────────────────────
  storageBarWrap:     {paddingHorizontal: 20, marginBottom: 8},
  storageBarBg:       {height: 6, borderRadius: 3, backgroundColor: C.border, overflow: 'hidden', marginBottom: 6},
  storageBarFill:     {width: '42%', height: '100%', borderRadius: 3, backgroundColor: C.brand},
  storageBarLabel:    {fontSize: 12, fontFamily: F.regular, color: C.textFaint, textAlign: 'center'},

  // ── Search ───────────────────────────────────────────────────────────────────
  searchBox:          {flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, marginBottom: 16, backgroundColor: C.surface, borderRadius: 14, padding: 14, ...C.shadowSm},
  searchIcon:         {fontSize: 16},
  searchInputWrap:    {flex: 1},
  searchPlaceholder:  {fontSize: 14, fontFamily: F.regular, color: C.textFaint},
  recentSearch:       {flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: 0.5, borderBottomColor: C.border},
  recentSearchText:   {flex: 1, fontSize: 14, fontFamily: F.regular, color: C.text},
  searchResult:       {flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.surface, borderRadius: 14, padding: 14, marginBottom: 8, ...C.shadowSm},
  searchResultEmoji:  {fontSize: 28},
  searchResultName:   {fontSize: 14, fontFamily: F.semibold, color: C.text, marginBottom: 2},
  searchResultMeta:   {fontSize: 12, fontFamily: F.regular, color: C.textFaint},
  searchResultBadge:  {backgroundColor: C.surface2, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3},
  searchResultBadgeText: {fontSize: 10, fontFamily: F.medium, color: C.textSoft},

  // ── Photo detail ─────────────────────────────────────────────────────────────
  photoDetailBig:     {backgroundColor: C.surface2, marginHorizontal: 20, borderRadius: 20, height: 300, alignItems: 'center', justifyContent: 'center', marginBottom: 16, overflow: 'hidden'},
  photoDetailEmoji:   {fontSize: 100},
  photoDetailActions: {flexDirection: 'row', justifyContent: 'space-around', marginHorizontal: 20, marginBottom: 24, backgroundColor: C.surface, borderRadius: 16, padding: 16, ...C.shadowSm},
  photoActionBtn:     {alignItems: 'center', gap: 6},
  photoActionEmoji:   {fontSize: 22},
  photoActionText:    {fontSize: 11, fontFamily: F.medium, color: C.textFaint},

  // ── Comments ─────────────────────────────────────────────────────────────────
  commentItem:        {flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginBottom: 12, alignItems: 'flex-start'},
  commentAvatar:      {width: 36, height: 36, borderRadius: 18, backgroundColor: C.brandLight, alignItems: 'center', justifyContent: 'center', flexShrink: 0},
  commentAvatarText:  {fontSize: 12, fontFamily: F.semibold, color: C.brand},
  commentBubble:      {backgroundColor: C.surface2, borderRadius: 14, padding: 10, marginBottom: 4},
  commentName:        {fontSize: 12, fontFamily: F.semibold, color: C.text, marginBottom: 2},
  commentText:        {fontSize: 13, fontFamily: F.regular, color: C.text},
  commentTime:        {fontSize: 10, fontFamily: F.regular, color: C.textFaint, paddingLeft: 4},
  commentInputRow:    {flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginTop: 8, marginBottom: 40, alignItems: 'center'},
  commentInputBox:    {flex: 1, backgroundColor: C.surface, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: C.border, fontSize: 14, fontFamily: F.regular, color: C.text},
  commentSendBtn:     {width: 40, height: 40, borderRadius: 20, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center', ...C.shadowSm},

  // ── Notif settings ────────────────────────────────────────────────────────────
  notifSettingSection: {paddingHorizontal: 20, marginBottom: 20},
  notifSettingTitle:   {fontSize: 11, fontFamily: F.bold, color: C.textFaint, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8},
  notifSettingDesc:    {fontSize: 12, fontFamily: F.regular, color: C.textFaint, marginTop: 2},

  // ── Onboarding ────────────────────────────────────────────────────────────────
  onboardingContainer: {flex: 1, paddingHorizontal: 28, backgroundColor: C.bg},
  onboardingSkip:      {paddingTop: 60, alignItems: 'flex-end'},
  onboardingSkipText:  {fontSize: 14, fontFamily: F.medium, color: C.textFaint},
  onboardingContent:   {flex: 1, alignItems: 'center', justifyContent: 'center'},
  onboardingEmoji:     {fontSize: 90, marginBottom: 32},
  onboardingTitle:     {fontSize: 32, fontFamily: F.bold, color: C.text, textAlign: 'center', marginBottom: 16, lineHeight: 40},
  onboardingDesc:      {fontSize: 16, fontFamily: F.regular, color: C.textSoft, textAlign: 'center', lineHeight: 26},
  onboardingDots:      {flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 24},
  onboardingDot:       {width: 8, height: 8, borderRadius: 4, backgroundColor: C.border},
  onboardingDotActive: {width: 28, backgroundColor: C.brand},
  onboardingActions:   {flexDirection: 'row', gap: 10, paddingBottom: 48},
  onboardingBtnBack:   {paddingVertical: 16, paddingHorizontal: 24, borderRadius: 14, borderWidth: 1, borderColor: C.border, alignItems: 'center'},
  onboardingBtnBackText: {fontSize: 15, fontFamily: F.medium, color: C.textSoft},
  onboardingBtnNext:   {flex: 1, backgroundColor: C.brand, paddingVertical: 16, paddingHorizontal: 32, borderRadius: 14, alignItems: 'center', ...C.shadow},
  onboardingBtnNextText: {fontSize: 15, fontFamily: F.semibold, color: 'white'},

  // ── Invite ────────────────────────────────────────────────────────────────────
  inviteSearchBox:    {flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, marginBottom: 16, backgroundColor: C.surface, borderRadius: 14, padding: 14, ...C.shadowSm},
  invitedWrap:        {paddingHorizontal: 20, marginBottom: 16},
  invitedRow:         {flexDirection: 'row'},
  invitedChip:        {alignItems: 'center', marginRight: 12},
  invitedChipAvatar:  {width: 48, height: 48, borderRadius: 24, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center', marginBottom: 4},
  invitedChipAvatarText: {fontSize: 14, fontFamily: F.semibold, color: 'white'},
  invitedChipName:    {fontSize: 11, fontFamily: F.medium, color: C.textSoft},
  invitedChipX:       {fontSize: 9, color: C.textFaint},
  inviteContact:      {flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.surface, borderRadius: 14, padding: 14, marginBottom: 8, ...C.shadowSm},
  inviteAvatar:       {width: 46, height: 46, borderRadius: 23, backgroundColor: C.brandLight, alignItems: 'center', justifyContent: 'center'},
  inviteAvatarOn:     {backgroundColor: C.brand},
  inviteAvatarText:   {fontSize: 14, fontFamily: F.semibold, color: C.brand},
  inviteCheck:        {width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: C.border, alignItems: 'center', justifyContent: 'center'},
  inviteCheckOn:      {backgroundColor: C.brand, borderColor: C.brand},
  inviteLinkBox:      {flexDirection: 'row', alignItems: 'center', backgroundColor: C.surface, borderRadius: 14, padding: 14, gap: 10, ...C.shadowSm},
  inviteLinkText:     {flex: 1, fontSize: 13, fontFamily: F.regular, color: C.textFaint},
  inviteLinkCopy:     {backgroundColor: C.brand, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8},
  inviteLinkCopyText: {fontSize: 13, fontFamily: F.semibold, color: 'white'},

  // ── Edit profile ─────────────────────────────────────────────────────────────
  editAvatarWrap:     {alignItems: 'center', marginBottom: 28},
  editAvatar:         {width: 96, height: 96, borderRadius: 48, backgroundColor: C.brandLight, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: C.brand, marginBottom: 12},
  editAvatarText:     {fontSize: 34, fontFamily: F.bold, color: C.brand},
  editAvatarBtn:      {backgroundColor: C.brandLight, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 7},
  editAvatarBtnText:  {fontSize: 13, fontFamily: F.semibold, color: C.brand},

  // ── Share ─────────────────────────────────────────────────────────────────────
  shareWarning:       {backgroundColor: C.warnBg, borderRadius: 10, padding: 10, marginTop: 4},
  shareWarningText:   {fontSize: 12, fontFamily: F.medium, color: C.warn, textAlign: 'center'},
  shareGrid:          {flexDirection: 'row', flexWrap: 'wrap', gap: 12},
  shareOption:        {width: '22%', alignItems: 'center', gap: 6},
  shareOptionIcon:    {width: 58, height: 58, borderRadius: 18, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center', ...C.shadow},
  shareOptionLabel:   {fontSize: 11, fontFamily: F.medium, color: C.textSoft, textAlign: 'center'},

  // ── Stats chart ──────────────────────────────────────────────────────────────
  chartWrap:          {backgroundColor: C.surface, borderRadius: 16, padding: 16, ...C.shadowSm},
  chartBars:          {flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 120, gap: 6},
  chartBarWrap:       {flex: 1, alignItems: 'center', gap: 4},
  chartVal:           {fontSize: 9, fontFamily: F.medium, color: C.textFaint},
  chartBarBg:         {width: '100%', height: 80, backgroundColor: C.surface2, borderRadius: 6, justifyContent: 'flex-end', overflow: 'hidden'},
  chartBarFill:       {width: '100%', backgroundColor: C.brand, borderRadius: 6},
  chartDay:           {fontSize: 11, fontFamily: F.semibold, color: C.textSoft},
  statsContrib:       {flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14},
  statsContribAvatar: {width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', flexShrink: 0},
  statsContribAvatarText: {fontSize: 13, fontFamily: F.semibold},
  statsContribHeader: {flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6},
  statsContribName:   {fontSize: 13, fontFamily: F.semibold, color: C.text},
  statsContribCount:  {fontSize: 12, fontFamily: F.regular, color: C.textFaint},
  statsContribBarBg:  {height: 5, borderRadius: 3, backgroundColor: C.surface2, overflow: 'hidden'},
  statsContribBarFill: {height: '100%', borderRadius: 3},
  statsLink:          {marginTop: 8},
  statsLinkText:      {fontSize: 13, fontFamily: F.medium, color: C.brand},

  // ── Geo card ─────────────────────────────────────────────────────────────────
  geoCard:            {backgroundColor: C.surface, marginHorizontal: 20, borderRadius: 16, padding: 16, marginBottom: 16, ...C.shadowSm},
  geoCardHeader:      {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12},
  geoCardTitle:       {fontSize: 14, fontFamily: F.semibold, color: C.text},
  geoCardBtn:         {backgroundColor: C.brand, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 7},
  geoCardBtnText:     {fontSize: 12, fontFamily: F.semibold, color: 'white'},
  geoStatusBadge:     {borderRadius: 10, padding: 10, marginBottom: 8},
  geoStatusText:      {fontSize: 13, fontFamily: F.semibold, textAlign: 'center'},
  geoCoords:          {flexDirection: 'row', justifyContent: 'space-around'},
  geoCoordsText:      {fontSize: 11, fontFamily: F.regular, color: C.textFaint},

  // ── Step indicator ────────────────────────────────────────────────────────────
  stepIndicator:      {flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 24},
  stepDot:            {width: 10, height: 10, borderRadius: 5, backgroundColor: C.border},
  stepDotActive:      {width: 28, backgroundColor: C.brand},
  stepDotDone:        {backgroundColor: C.brand, opacity: 0.45},

  // ── Map controls ─────────────────────────────────────────────────────────────
  mapFull:            {height: 320, marginHorizontal: 20, borderRadius: 16, overflow: 'hidden', marginBottom: 12},
  mapControls:        {flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginBottom: 12},
  mapControlBtn:      {flex: 1, padding: 11, borderRadius: 12, borderWidth: 1.5, borderColor: C.brand, alignItems: 'center'},
  mapControlBtnOn:    {backgroundColor: C.brand},
  mapControlBtnText:  {fontSize: 13, fontFamily: F.semibold, color: C.brand},
  mapControlBtnClear: {padding: 11, borderRadius: 12, borderWidth: 1, borderColor: C.border, alignItems: 'center', paddingHorizontal: 16},
  mapControlBtnClearText: {fontSize: 13, fontFamily: F.medium, color: C.textSoft},

  // ── Misc ─────────────────────────────────────────────────────────────────────
  durationBadge:      {backgroundColor: C.brandLight, borderRadius: 12, padding: 12},
  durationText:       {fontSize: 13, fontFamily: F.medium, color: C.brand, textAlign: 'center'},
  textInput:          {backgroundColor: C.surface, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: C.border, fontSize: 15, fontFamily: F.regular, color: C.text},
});

registerRootComponent(App);