// alboom v1.2.0
import { supabase } from './supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as MediaLibrary from 'expo-media-library';
import * as ImageManipulator from 'expo-image-manipulator';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
// expo-background-fetch desactivado temporalmente
import * as Contacts from 'expo-contacts';
import * as ImagePicker from 'expo-image-picker';
import DateTimePicker from '@react-native-community/datetimepicker';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { registerRootComponent } from 'expo';
import React from 'react';
import { StyleSheet, Text, View, ScrollView, FlatList, TouchableOpacity, Animated, Easing, RefreshControl, TextInput, Platform, Share, Linking, Modal, Image, ImageBackground, StatusBar, AppState, Alert, KeyboardAvoidingView, Dimensions, ActivityIndicator } from 'react-native';
import { NavigationContainer, useFocusEffect } from '@react-navigation/native';
import { useColorScheme } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
// ── Fuentes alboom v1 (handoff Claude Design) ──
import {
  Newsreader_500Medium,
  Newsreader_700Bold,
  Newsreader_500Medium_Italic,
} from '@expo-google-fonts/newsreader';
import {
  Geist_400Regular,
  Geist_500Medium,
  Geist_600SemiBold,
  Geist_700Bold,
} from '@expo-google-fonts/geist';
import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono';
// DM Sans se mantiene como fallback de seguridad durante la transición
import { DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import { StatusToast } from './src/components/animations/StatusToast';
import { UploadIndicator } from './src/components/animations/UploadIndicator';
import { ReactionPicker } from './src/components/animations/ReactionPicker';
import { RefreshLogo } from './src/components/animations/RefreshLogo';
import { AnimatedTabBar } from './src/components/animations/AnimatedTabBar';
import { CopyLinkButton } from './src/components/animations/CopyLinkButton';
import { WizardSuccessScreen } from './src/components/animations/WizardSuccessScreen';
import { PhotoActionsRow } from './src/components/PhotoActionsRow';
import { Image as ExpoImage } from 'expo-image';
import Stepper from './src/screens/CreateAlbum/Stepper';
import { EVENTS, EventIcon } from './src/screens/CreateAlbum/EventTypeIcons';
import { GoogleIcon, OnbCamera, OnbZone, OnbPeople, OnbPlans } from './src/screens/auth/Illustrations';
import { PinIcon, PinCheckIcon, CameraIcon, EditIcon, RefreshIcon, SearchIcon, TrashIcon, CheckIcon, UploadIcon } from './src/screens/AutoUpload/AutoUploadIcons';
import MapView, { Polygon, Marker, Circle } from 'react-native-maps';
import { Video, ResizeMode } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import { STORE_LINKS, STORES_PUBLISHED, buildInviteMessage, buildJoinUrl, parseJoinUrl, buildPhotoUrl, parsePhotoUrl, SUPPORT_EMAIL } from './src/config/links';
import { COLORS_LIGHT, COLORS_DARK, F, ThemeContext, useTheme, useC, SP, R, T, SIZE, shadow } from './src/theme';
import { isVideoFile, getInitials, fmtDate, fmtDateTime, fmtRelative, formatBytes, formatRadiusKm } from './src/utils/format';
import { albumHasZone, isInZone } from './src/utils/geo';
import { classifyMedia } from './src/utils/cameraMedia';
import { albumDateStart, albumDateEnd, passesDateFilter as assetPassesDateFilter } from './src/utils/dateFilters';
import { sanitizeText, isValidUUID, validateImageBuffer, validateDeepLinkId } from './src/utils/security';
import { compressImage } from './src/services/imageCompression';
import {
  setupPushNotificationHandler,
  registerForPushNotifications,
  savePushToken,
  sendPushToUsers,
  sendPushToUser,
  sendPushBatch,
  notifyAlbumCollaborators,
} from './src/services/pushNotifications';
import { initPurchases, purchaseProduct, restorePurchases, PRODUCT_IDS } from './src/services/payments';
import {
  enqueuePendingUploads,
  claimPendingUploads,
  getPendingUploadItems,
  getPendingUploadSummary,
  markPendingUploadFailed,
  markPendingUploadSkipped,
  markPendingUploadSucceeded,
  getAssetMediaType,
} from './src/services/uploadQueue';
import { registerGeofences, enableBackgroundUpload, isBackgroundUploadEnabled, getPendingGeoUploads, uploadPendingForAlbum, clearPendingGeoUpload } from './src/services/geofencing';

const LOCATION_TASK = 'background-location-task';

TaskManager.defineTask(LOCATION_TASK, async ({ data, error }) => {
  if (error) return;
  if (data) {
    const { locations } = data;
    console.log('Ubicacion en background:', locations);
  }
});

// ─── Push Notifications ───────────────────────────────────────────────────────
setupPushNotificationHandler();

// ─── URLs firmadas para Storage privado ───────────────────────────────────────
// El bucket 'alubum-photos' es privado: las fotos solo se ven con una URL firmada
// (válida por tiempo limitado) que únicamente puede generar un miembro del álbum
// (gateado por RLS). Cacheamos en memoria por storage_path para no re-firmar ni
// re-descargar en cada render.
// Tag de build visible en Perfil — para confirmar qué versión está instalada.
// Bumpear en cada build de prueba.
const BUILD_TAG = 'build 16 · mapa y cámara';
const PHOTO_BUCKET = 'alubum-photos';
const SIGNED_URL_TTL = 3600; // segundos (1h)
const _signedUrlCache = new Map(); // storage_path -> { url, exp }
// Cache de GPS por asset.id (leer EXIF es lento) -> el 2º escaneo es instantáneo.
const _assetGpsCache = new Map(); // asset.id -> {latitude,longitude} | null

// Acepta un storage_path crudo o una URL pública legacy y devuelve el path limpio.
function storagePathOf(value) {
  if (!value || typeof value !== 'string') return null;
  const marker = '/' + PHOTO_BUCKET + '/';
  const i = value.indexOf(marker);
  if (i !== -1) return decodeURIComponent(value.slice(i + marker.length).split('?')[0]);
  if (value.startsWith('http')) return null; // URL de otro bucket / desconocida
  return value;
}

async function signOne(value) {
  const path = storagePathOf(value);
  if (!path) return null;
  const now = Date.now();
  const hit = _signedUrlCache.get(path);
  if (hit && hit.exp > now + 60000) return hit.url;
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrl(path, SIGNED_URL_TTL);
  if (error || !data?.signedUrl) return null;
  _signedUrlCache.set(path, { url: data.signedUrl, exp: now + SIGNED_URL_TTL * 1000 });
  return data.signedUrl;
}

// Firma una lista de valores (storage_path o URL legacy) en lote.
// Devuelve un Map: value_original -> signedUrl.
async function signMany(values) {
  const out = new Map();
  const now = Date.now();
  const need = []; // { value, path }
  for (const v of values) {
    const path = storagePathOf(v);
    if (!path) continue;
    const hit = _signedUrlCache.get(path);
    if (hit && hit.exp > now + 60000) { out.set(v, hit.url); continue; }
    need.push({ value: v, path });
  }
  if (need.length) {
    const paths = [...new Set(need.map(n => n.path))];
    const { data } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, SIGNED_URL_TTL);
    const byPath = new Map();
    if (data) {
      for (const item of data) {
        if (item.signedUrl && !item.error) {
          _signedUrlCache.set(item.path, { url: item.signedUrl, exp: now + SIGNED_URL_TTL * 1000 });
          byPath.set(item.path, item.signedUrl);
        }
      }
    }
    for (const n of need) {
      const url = byPath.get(n.path);
      if (url) out.set(n.value, url);
    }
  }
  return out;
}

// Firma una URL de MINIATURA con transformación server-side (redimensionada).
// Para grillas/timeline: bajar ~600px (decenas de KB) en vez de la foto completa
// (cientos de KB) reduce drásticamente descarga y decodificación → scroll fluido.
const THUMB_WIDTH = 600;
async function signThumb(value, width = THUMB_WIDTH) {
  const path = storagePathOf(value);
  if (!path) return null;
  const key = path + '|w' + width;
  const now = Date.now();
  const hit = _signedUrlCache.get(key);
  if (hit && hit.exp > now + 60000) return hit.url;
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL, { transform: { width, height: width, resize: 'cover' } });
  if (error || !data?.signedUrl) return null;
  _signedUrlCache.set(key, { url: data.signedUrl, exp: now + SIGNED_URL_TTL * 1000 });
  return data.signedUrl;
}

// Hook: firma la MINIATURA de una foto de forma perezosa (por celda), sin
// bloquear la carga de la lista. Si ya está en caché, la devuelve sincrónica
// (sin parpadeo). Antes se firmaban las 30 miniaturas de la página ANTES de
// mostrar nada → la lista tardaba en aparecer. Ahora la lista aparece al
// instante y cada celda trae su miniatura sola.
function usePhotoThumb(value, width = THUMB_WIDTH) {
  const path = storagePathOf(value);
  const cacheKey = path ? path + '|w' + width : null;
  const [uri, setUri] = React.useState(() => {
    if (!cacheKey) return null;
    const hit = _signedUrlCache.get(cacheKey);
    return (hit && hit.exp > Date.now() + 60000) ? hit.url : null;
  });
  React.useEffect(() => {
    if (!path || uri) return;
    let alive = true;
    signThumb(value, width).then(u => { if (alive && u) setUri(u); });
    return () => { alive = false; };
  }, [path, width]); // eslint-disable-line
  return uri;
}

// Imagen del visor a pantalla completa: usa una versión MEDIANA (1280px) firmada
// + expo-image con caché en disco, en vez de la foto original completa (lenta).
// Los vecinos se precargan solos porque el FlatList del visor monta ±2 ítems.
function ViewerImage({ photo, style }) {
  const uri = usePhotoThumb(photo.storage_path || photo.public_url, 1280);
  const [failed, setFailed] = React.useState(false);
  return (
    <ExpoImage
      source={failed ? { uri: photo.public_url } : (uri ? { uri } : null)}
      style={style}
      contentFit="cover"
      cachePolicy="memory-disk"
      recyclingKey={photo.id}
      transition={120}
      onError={() => { if (!failed) setFailed(true); }}
    />
  );
}

// Reemplaza el campo `field` de cada fila por una URL firmada (full). NO firma
// miniaturas acá (eso lo hace cada celda con usePhotoThumb) para que la lista
// aparezca de inmediato.
async function withSignedPhotoUrls(rows, field = 'public_url', pathField = 'storage_path') {
  if (!rows?.length) return rows;
  const map = await signMany(rows.map(r => r[pathField] || r[field]));
  return rows.map(r => {
    const signed = map.get(r[pathField] || r[field]);
    return signed ? { ...r, [field]: signed } : r;
  });
}

// <Image> que firma su fuente bajo demanda (para portadas guardadas como storage_path).
function SignedImage({ path, style, resizeMode }) {
  const [uri, setUri] = React.useState(null);
  React.useEffect(() => {
    let alive = true;
    signOne(path).then(u => { if (alive) setUri(u); });
    return () => { alive = false; };
  }, [path]);
  if (!uri) return <View style={style} />;
  return <ExpoImage source={{ uri }} style={style} contentFit={resizeMode || 'cover'} cachePolicy="memory-disk" recyclingKey={uri} transition={0} />;
}

// ─── Bloqueo de álbumes privados (estilo Carpeta bloqueada) ───────────────────
// Store a nivel de módulo: el estado "desbloqueado" se comparte entre pantallas
// (Home, detalle) sin necesidad de context. Se resetea al mandar la app a
// segundo plano (ver AppState más abajo) → cada sesión exige la clave de nuevo.
const AlbumLock = {
  unlocked: false,
  listeners: new Set(),
  set(v) {
    if (this.unlocked === v) return;
    this.unlocked = v;
    this.listeners.forEach(l => { try { l(v); } catch (_) {} });
  },
  subscribe(l) { this.listeners.add(l); return () => this.listeners.delete(l); },
};
function useAlbumUnlocked() {
  const [u, setU] = React.useState(AlbumLock.unlocked);
  React.useEffect(() => AlbumLock.subscribe(setU), []);
  return u;
}

// ─── Shared UI components ─────────────────────────────────────────────────────

/**
 * Toggle switch reutilizable.
 * Props: value (bool), onPress (fn), accessibilityLabel (string)
 */
function AppToggle({ value, onPress, accessibilityLabel }) {
  const C = useC();
  const styles = useStyles();
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      style={{
        width: 48, height: 28, borderRadius: 14,
        backgroundColor: value ? C.brand : C.border,
        justifyContent: 'center', padding: 2,
      }}>
      <View style={{
        width: 24, height: 24, borderRadius: 12,
        backgroundColor: 'white',
        alignSelf: value ? 'flex-end' : 'flex-start',
        shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 2,
        shadowOffset: {width: 0, height: 1}, elevation: 2,
      }} />
    </TouchableOpacity>
  );
}
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Modal de clave de álbumes privados. Cubre 3 flujos con `mode`:
 *   'unlock' → ingresar la clave para desbloquear la sesión
 *   'set'    → crear o cambiar la clave (si ya existe, pide la actual)
 *   'remove' → quitar la clave (pide la actual)
 * onSuccess() se llama al validar OK.
 */
function LockPasswordModal({ visible, mode, onClose, onSuccess }) {
  const C = useC();
  const [pwd, setPwd] = React.useState('');
  const [pwd2, setPwd2] = React.useState('');
  const [current, setCurrent] = React.useState('');
  const [hasLock, setHasLock] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');

  React.useEffect(() => {
    if (!visible) { setPwd(''); setPwd2(''); setCurrent(''); setErr(''); setBusy(false); return; }
    if (mode === 'set') {
      supabase.rpc('has_album_lock').then(({ data }) => setHasLock(!!data)).catch(() => {});
    }
  }, [visible, mode]);

  const title = mode === 'unlock' ? '🔒 Álbumes privados'
    : mode === 'remove' ? 'Quitar clave'
    : (hasLock ? 'Cambiar clave' : 'Crear clave');
  const cta = mode === 'unlock' ? 'Desbloquear' : mode === 'remove' ? 'Quitar' : 'Guardar';

  const submit = async () => {
    setErr(''); setBusy(true);
    try {
      if (mode === 'unlock') {
        const { data, error } = await supabase.rpc('verify_album_lock', { password: pwd });
        if (error) throw error;
        if (!data) { setErr('Clave incorrecta'); setBusy(false); return; }
      } else if (mode === 'set') {
        if (pwd.length < 4) { setErr('La clave debe tener al menos 4 caracteres'); setBusy(false); return; }
        if (pwd !== pwd2) { setErr('Las claves no coinciden'); setBusy(false); return; }
        const { data, error } = await supabase.rpc('set_album_lock', {
          new_password: pwd,
          current_password: hasLock ? current : null,
        });
        if (error) { setErr(error.message || 'No se pudo guardar'); setBusy(false); return; }
        if (!data) { setErr('No se pudo guardar'); setBusy(false); return; }
      } else if (mode === 'remove') {
        const { data, error } = await supabase.rpc('clear_album_lock', { current_password: current });
        if (error) throw error;
        if (!data) { setErr('Clave incorrecta'); setBusy(false); return; }
      }
      setBusy(false);
      onSuccess && onSuccess();
    } catch (e) {
      setErr(e?.message || 'Error'); setBusy(false);
    }
  };

  const input = (val, setVal, ph) => (
    <TextInput
      value={val}
      onChangeText={setVal}
      placeholder={ph}
      placeholderTextColor={C.textFaint}
      secureTextEntry
      autoCapitalize="none"
      style={{
        backgroundColor: C.surface2, borderRadius: 12, paddingHorizontal: 14,
        paddingVertical: 12, fontSize: 16, color: C.text, marginBottom: 10,
        borderWidth: 1, borderColor: C.border,
      }}
    />
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 24 }}>
        <View style={{ backgroundColor: C.surface, borderRadius: 18, padding: 22 }}>
          <Text style={{ fontSize: 18, fontFamily: F.semibold, color: C.text, marginBottom: 4 }}>{title}</Text>
          <Text style={{ fontSize: 13, color: C.textFaint, marginBottom: 16, fontFamily: F.regular }}>
            {mode === 'unlock' ? 'Ingresa tu clave para ver los álbumes privados.'
              : mode === 'remove' ? 'Ingresa tu clave actual. Los álbumes dejarán de estar bloqueados.'
              : (hasLock ? 'Ingresa tu clave actual y la nueva.' : 'Elige una clave para tus álbumes privados (mínimo 4 caracteres).')}
          </Text>

          {(mode === 'remove' || (mode === 'set' && hasLock)) && input(current, setCurrent, 'Clave actual')}
          {(mode === 'unlock') && input(pwd, setPwd, 'Clave')}
          {(mode === 'set') && input(pwd, setPwd, hasLock ? 'Nueva clave' : 'Clave')}
          {(mode === 'set') && input(pwd2, setPwd2, 'Repetir clave')}

          {err ? <Text style={{ color: C.error, fontSize: 13, marginBottom: 10, fontFamily: F.medium }}>{err}</Text> : null}

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
            <TouchableOpacity onPress={onClose} disabled={busy}
              style={{ flex: 1, paddingVertical: 13, borderRadius: 12, alignItems: 'center', backgroundColor: C.surface2 }}>
              <Text style={{ color: C.text, fontFamily: F.semibold }}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={submit} disabled={busy}
              style={{ flex: 1, paddingVertical: 13, borderRadius: 12, alignItems: 'center', backgroundColor: mode === 'remove' ? C.error : C.brand, opacity: busy ? 0.6 : 1 }}>
              <Text style={{ color: 'white', fontFamily: F.semibold }}>{busy ? '...' : cta}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Avatar de usuario reutilizable.
 * Muestra la foto de perfil si existe; de lo contrario, iniciales sobre fondo brand.
 * Props: url (string|null), name (string), email (string), size (number, default 48)
 */
function UserAvatar({ url, name, email, size = 48 }) {
  const C = useC();
  const initials = getInitials(name, email);
  if (url) {
    return (
      <Image
        source={{ uri: url }}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.surface2 }}
      />
    );
  }
  return (
    <View style={{
      width: size, height: size, borderRadius: size / 2,
      backgroundColor: C.brandLight, alignItems: 'center', justifyContent: 'center',
    }}>
      <Text style={{ fontSize: Math.round(size * 0.35), fontFamily: F.semibold, color: C.brand }}>
        {initials}
      </Text>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const HomeStackNav = createNativeStackNavigator();
const ProfileStackNav = createNativeStackNavigator();

// Permisos de colaborador. 3 roles + dueño:
//   'view'   → ver, reaccionar y comentar
//   'collab' → + subir fotos y borrar las propias
//   'editor' → + borrar cualquier foto, editar zona/fechas y portada
//   'owner'  → control total (resuelto aparte comparando con owner_id)
// Normaliza valores históricos ('viewer' y 'editor' se usaban sin aplicarse).
const normalizeRole = (r) => {
  if (r === 'view' || r === 'viewer') return 'view';
  if (r === 'editor' || r === 'admin') return 'editor';
  return 'collab'; // default seguro: coincide con el comportamiento previo (subir + borrar propias)
};
const roleCanUpload = (role) => role === 'owner' || role === 'editor' || role === 'collab';
const roleIsEditor = (role) => role === 'owner' || role === 'editor';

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
    startDate: row.start_date || null,
    endDate: row.end_date || null,
    dateFilter: row.date_filter !== false,
    zones: row.zones
      ? (typeof row.zones === 'string' ? JSON.parse(row.zones) : row.zones)
      : null,
    autoUpload: row.auto_upload !== false,
    maxPhotosPerUser: row.max_photos_per_user ?? null,
    uploadQuality: row.upload_quality || 'media',
    allowCollabInvites: row.allow_collab_invites === true,
    allowDownload: row.allow_download !== false, // default: descargas permitidas
    ownerId: row.owner_id || null,
    isActive: row.is_active !== false,
    privacy: row.privacy || 'privado',
    isLocked: row.is_locked === true,
    invite_link: row.invite_link || '',
    created_at: row.created_at,
    cover_url: row.cover_url || null,
  };
};

// ─── Auto-upload en background ────────────────────────────────────────────────
const AUTO_UPLOAD_TASK        = 'alubum-auto-upload';
const LAST_CHECK_KEY          = 'lastAutoUploadCheck';
const LAST_NOTIFY_KEY         = 'lastNotifyTime';
const AUTO_UPLOAD_ENABLED_KEY = 'autoUploadEnabled'; // global on/off
const DISMISSED_PHOTOS_KEY    = 'alboom_dismissed_photos'; // IDs de fotos que el usuario descartó
const UPLOADED_ASSETS_KEY     = 'alboom_uploaded_assets'; // IDs de fotos ya subidas (cache local)

// ── Fotos ya subidas localmente ─────────────────────────────────────────────
// Capa local que complementa el chequeo en BD para ser 100% robustos:
// aunque por algún motivo `wasUploaded` (basado en timestamp) falle, este set
// garantiza que una foto ya subida no vuelve a aparecer en la lista de candidatos.
const loadUploadedAssetIds = async () => {
  try {
    const raw = await AsyncStorage.getItem(UPLOADED_ASSETS_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch (_) { return new Set(); }
};
const addUploadedAssetIds = async (assetIds) => {
  if (!Array.isArray(assetIds) || assetIds.length === 0) return;
  try {
    const set = await loadUploadedAssetIds();
    for (const id of assetIds) if (id) set.add(String(id));
    // Limitar a 5000 IDs (FIFO) para no crecer indefinidamente
    const arr = Array.from(set).slice(-5000);
    await AsyncStorage.setItem(UPLOADED_ASSETS_KEY, JSON.stringify(arr));
  } catch (_) {}
};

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
    // Solo fotos de cámara: fuera capturas de pantalla, descargas, WhatsApp, etc.
    const cameraAssets = (assets || []).filter(a => classifyMedia(a).verdict !== 'other');
    if (cameraAssets.length === 0) return 0;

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
      const sd = new Date(album.startDate); sd.setHours(0,0,0,0);
      const ed = new Date(album.endDate); ed.setHours(23,59,59,999);
      return nowDate >= sd && nowDate <= ed;
    });
    if (matchingAlbums.length === 0) return 0;

    // 6. Encolar cada foto y dejar que la pantalla de subida procese reintentos.
    const candidates = cameraAssets.map(asset => ({
      id: asset.id,
      asset,
      targetAlbums: matchingAlbums,
      selected: true,
      gpsCoords: coords,
    }));
    const { requested = 0, inserted = 0, requeued = 0 } = await enqueuePendingUploads({
      userId: user.id,
      candidates,
      source: 'background',
    });

    // 7. Notificar al usuario cuántas fotos quedaron en cola
    if (requested > 0) {
      const albumNames = matchingAlbums.map(a => a.name).join(', ');
      await Notifications.scheduleNotificationAsync({
        content: {
          title: '📸 Subida automática en cola',
          body: `${requested} foto${requested !== 1 ? 's' : ''} preparada${requested !== 1 ? 's' : ''} (${inserted} nueva${inserted !== 1 ? 's' : ''}, ${requeued} reintento${requeued !== 1 ? 's' : ''}) para: ${albumNames}`,
          data: {},
        },
        trigger: null,
      });
    }

    return requested;
  } catch (e) {
    console.log('autoUploadCheck error:', e.message);
    return 0;
  }
};

// Tarea de background (desactivada hasta resolver compatibilidad nativa)
// TaskManager.defineTask(AUTO_UPLOAD_TASK, async () => { ... });

// ─────────────────────────────────────────────────────────────────────────────

// ── Pantalla para editar un álbum existente ──────────────────────────────
// Dueño: todos los ajustes. Editor: nombre, emoji, calidad y fechas.
// No edita la geometría de la zona (eso queda fijo al crear).
function EditAlbumScreen({ route, navigation }) {
  const C = useC();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { album } = route.params;

  const presets = [
    {id: 'cumple',   emoji: '🎂', label: 'Cumpleaños'},
    {id: 'boda',     emoji: '💍', label: 'Boda'},
    {id: 'empresa',  emoji: '🏢', label: 'Empresa'},
    {id: 'viaje',    emoji: '✈️',  label: 'Viaje'},
    {id: 'festival', emoji: '🎪', label: 'Festival'},
    {id: 'custom',   emoji: '✏️', label: 'Personalizado'},
  ];

  // Estados pre-cargados con los datos actuales del álbum
  const [name, setName] = React.useState(album.name || '');
  const initialPreset = presets.find(p => p.emoji === album.emoji)?.id || 'custom';
  const [preset, setPreset] = React.useState(initialPreset);
  const [privacy, setPrivacy] = React.useState(album.privacy || 'privado');
  const [allowCollabInvites, setAllowCollabInvites] = React.useState(album.allowCollabInvites === true);
  const [allowDownload, setAllowDownload] = React.useState(album.allowDownload !== false);
  const [albumQuality, setAlbumQuality] = React.useState(album.uploadQuality || 'media');
  const [maxPhotosPerUser, setMaxPhotosPerUser] = React.useState(album.maxPhotosPerUser);
  const [dateFilter, setDateFilter] = React.useState(album.dateFilter !== false);
  const [startDate, setStartDate] = React.useState(album.startDate ? new Date(album.startDate) : new Date());
  const [endDate, setEndDate] = React.useState(album.endDate ? new Date(album.endDate) : new Date(Date.now() + 5*24*60*60*1000));
  const [showStartDate, setShowStartDate] = React.useState(false);
  const [showStartTime, setShowStartTime] = React.useState(false);
  const [showEndDate, setShowEndDate] = React.useState(false);
  const [showEndTime, setShowEndTime] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  // El dueño ve todos los ajustes; un editor solo nombre, emoji y fechas.
  const [isOwner, setIsOwner] = React.useState(album.ownerId == null);
  React.useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      setIsOwner(!!user && user.id === album.ownerId);
    })();
  }, []);

  const formatDateUI = (date) => date.toLocaleDateString('es-CL', {day: 'numeric', month: 'short', year: 'numeric'});
  const formatTimeUI = (date) => date.toLocaleTimeString('es-CL', {hour: '2-digit', minute: '2-digit'});

  const handleSave = async () => {
    setSaving(true);
    const safeName = sanitizeText(name, 'name');
    if (!safeName) {
      Alert.alert('Error', 'El nombre del álbum no es válido.');
      setSaving(false);
      return;
    }
    const selectedPreset = presets.find(p => p.id === preset);
    const newEmoji = selectedPreset?.emoji || album.emoji || '📸';

    // Campos que cualquier editor puede cambiar
    const payload = {
      name: safeName,
      emoji: newEmoji,
      upload_quality: albumQuality,
      date_filter: dateFilter,
      start_date: dateFilter ? startDate.toISOString() : null,
      end_date: dateFilter ? endDate.toISOString() : null,
    };
    // Campos reservados al dueño (el trigger del servidor también los protege)
    if (isOwner) {
      payload.privacy = privacy;
      payload.allow_collab_invites = allowCollabInvites;
      payload.allow_download = allowDownload;
      payload.max_photos_per_user = maxPhotosPerUser;
    }
    const { error } = await supabase.from('albums').update(payload).eq('id', album.id);

    setSaving(false);
    if (error) {
      Alert.alert('Error', 'No se pudo guardar: ' + (error.message || ''));
    } else {
      Alert.alert('Cambios guardados', 'El álbum se actualizó correctamente.', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    }
  };

  const handleDelete = () => {
    Alert.alert(
      'Eliminar álbum',
      `¿Eliminar "${album.name}" permanentemente? Esta acción no se puede deshacer y borrará todas las fotos del álbum.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase.from('albums').delete().eq('id', album.id);
            if (error) Alert.alert('Error', error.message);
            else navigation.navigate('HomeRoot');
          },
        },
      ]
    );
  };

  return (
    <ScrollView style={{flex: 1, backgroundColor: C.bg}} contentContainerStyle={{paddingBottom: insets.bottom + 40}}>
      {/* Hero header pink */}
      <View style={styles.editAlbumHero}>
        <View style={styles.editAlbumHeroTop}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.albumHeroIconBtn} accessibilityLabel="Volver">
            <Text style={{fontSize: 18, color: 'white', fontFamily: F.semibold}}>←</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.editAlbumTitle}>
          Editar <Text style={{fontFamily: F.displayItalic, fontStyle: 'italic'}}>álbum</Text>
        </Text>
        <Text style={styles.editAlbumSub}>
          La zona geográfica no se puede modificar una vez creado el álbum.
        </Text>
      </View>

      {/* Form */}
      <View style={{paddingHorizontal: 22, paddingTop: 24}}>
        {/* Nombre */}
        <Text style={styles.editFieldLabel}>NOMBRE DEL ÁLBUM</Text>
        <TextInput
          style={styles.editFieldInput}
          placeholder="Ej: Cumpleaños de Sofía"
          placeholderTextColor={C.textFaint}
          value={name}
          onChangeText={setName}
          maxLength={80}
        />

        {/* Tipo de evento */}
        <Text style={[styles.editFieldLabel, {marginTop: 28}]}>TIPO DE EVENTO</Text>
        <View style={styles.editPresetGrid}>
          {presets.map(p => (
            <TouchableOpacity
              key={p.id}
              onPress={() => setPreset(p.id)}
              style={[styles.editPresetCard, preset === p.id && styles.editPresetCardSelected]}>
              <Text style={{fontSize: 26}}>{p.emoji}</Text>
              <Text style={[styles.editPresetLabel, preset === p.id && {color: C.brand, fontFamily: F.semibold}]}>{p.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Privacidad */}
        {isOwner && (<>
        <Text style={[styles.editFieldLabel, {marginTop: 28}]}>PRIVACIDAD</Text>
        <View style={styles.editTabs}>
          <TouchableOpacity
            onPress={() => setPrivacy('privado')}
            style={[styles.editTab, privacy === 'privado' && styles.editTabActive]}>
            <Text style={[styles.editTabText, privacy === 'privado' && styles.editTabTextActive]}>Solo invitados</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setPrivacy('publico')}
            style={[styles.editTab, privacy === 'publico' && styles.editTabActive]}>
            <Text style={[styles.editTabText, privacy === 'publico' && styles.editTabTextActive]}>Público</Text>
          </TouchableOpacity>
        </View>
        </>)}

        {/* Toggles */}
        <View style={[styles.configBlock, {marginTop: 20, marginHorizontal: 0}]}>
          {isOwner && (
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configLabel}>Permitir invitaciones de colaboradores</Text>
              <Text style={{fontSize: 11, color: C.textFaint, marginTop: 2, fontFamily: F.regular}}>
                Los colaboradores pueden invitar a otros
              </Text>
            </View>
            <AppToggle value={allowCollabInvites} onPress={() => setAllowCollabInvites(v => !v)} accessibilityLabel="Permitir invitaciones de colaboradores" />
          </View>
          )}

          {isOwner && (
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configLabel}>Permitir descargar fotos</Text>
              <Text style={{fontSize: 11, color: C.textFaint, marginTop: 2, fontFamily: F.regular}}>
                {allowDownload ? 'Todos pueden guardar las fotos del álbum' : 'Solo tú y los editores pueden descargar'}
              </Text>
            </View>
            <AppToggle value={allowDownload} onPress={() => setAllowDownload(v => !v)} accessibilityLabel="Permitir descargar fotos" />
          </View>
          )}

          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configLabel}>Limitar por fecha y hora</Text>
              <Text style={{fontSize: 11, color: C.textFaint, marginTop: 2, fontFamily: F.regular}}>
                Las fotos solo se suben durante el período definido
              </Text>
            </View>
            <AppToggle value={dateFilter} onPress={() => setDateFilter(v => !v)} accessibilityLabel="Limitar por fecha" />
          </View>
        </View>

        {/* Date pickers (solo si dateFilter) */}
        {dateFilter && (
          <View style={[styles.configBlock, {marginTop: 12, marginHorizontal: 0}]}>
            <TouchableOpacity style={styles.configRow} onPress={() => setShowStartDate(true)}>
              <Text style={styles.configLabel}>Inicio</Text>
              <Text style={{fontFamily: F.medium, color: C.text, fontSize: 14}}>
                {formatDateUI(startDate)} · {formatTimeUI(startDate)}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.configRow, {borderBottomWidth: 0}]} onPress={() => setShowEndDate(true)}>
              <Text style={styles.configLabel}>Cierre</Text>
              <Text style={{fontFamily: F.medium, color: C.text, fontSize: 14}}>
                {formatDateUI(endDate)} · {formatTimeUI(endDate)}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Calidad de subida */}
        <Text style={[styles.editFieldLabel, {marginTop: 28}]}>CALIDAD DE SUBIDA</Text>
        <View style={styles.editTabs}>
          {[
            {id: 'alta', label: 'Alta', desc: '1920px · 85%'},
            {id: 'media', label: 'Media', desc: '1280px · 72%'},
            {id: 'baja', label: 'Baja', desc: '800px · 50%'},
          ].map(q => (
            <TouchableOpacity
              key={q.id}
              onPress={() => setAlbumQuality(q.id)}
              style={[styles.editQualityCard, albumQuality === q.id && styles.editQualityCardSelected]}>
              <Text style={[styles.editQualityLabel, albumQuality === q.id && {color: 'white'}]}>{q.label}</Text>
              <Text style={[styles.editQualityDesc, albumQuality === q.id && {color: 'rgba(255,255,255,0.85)'}]}>{q.desc}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Botón guardar */}
        <TouchableOpacity
          onPress={handleSave}
          disabled={saving}
          style={[styles.btnPrimary, {marginHorizontal: 0, marginTop: 32, marginBottom: 12, opacity: saving ? 0.6 : 1}]}>
          <Text style={styles.btnText}>{saving ? 'Guardando...' : 'Guardar cambios'}</Text>
        </TouchableOpacity>

        {/* Eliminar álbum — solo el dueño */}
        {isOwner && (
          <TouchableOpacity onPress={handleDelete} style={{paddingVertical: 14, alignItems: 'center', marginTop: 8}}>
            <Text style={{fontSize: 13, color: C.error, fontFamily: F.medium, textDecorationLine: 'underline'}}>
              Eliminar álbum permanentemente
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Date pickers (nativos) */}
      {showStartDate && (
        <DateTimePicker
          value={startDate} mode="date" display="default"
          onChange={(e, d) => { setShowStartDate(false); if (d) { setStartDate(d); setShowStartTime(true); } }}
        />
      )}
      {showStartTime && (
        <DateTimePicker
          value={startDate} mode="time" display="default"
          onChange={(e, d) => { setShowStartTime(false); if (d) setStartDate(d); }}
        />
      )}
      {showEndDate && (
        <DateTimePicker
          value={endDate} mode="date" display="default"
          onChange={(e, d) => { setShowEndDate(false); if (d) { setEndDate(d); setShowEndTime(true); } }}
        />
      )}
      {showEndTime && (
        <DateTimePicker
          value={endDate} mode="time" display="default"
          onChange={(e, d) => { setShowEndTime(false); if (d) setEndDate(d); }}
        />
      )}
    </ScrollView>
  );
}

// Marcador con vista propia que se dibuja y luego se queda quieto. Por defecto la
// librería vuelve a pintar cada marcador propio 25 veces por segundo, y eso frena el
// mapa. 'signature' describe su aspecto: al montarse o cuando cambia, se pinta
// durante medio segundo y se detiene. (Mover 'coordinate' no necesita repintar.)
function StaticMarker({ signature, children, ...props }) {
  const [tracking, setTracking] = React.useState(true);
  React.useEffect(() => {
    setTracking(true);
    const t = setTimeout(() => setTracking(false), 500);
    return () => clearTimeout(t);
  }, [signature]);
  return <Marker {...props} tracksViewChanges={tracking}>{children}</Marker>;
}

function NewAlbumScreen({ navigation }) {
  const C = useC();
  const styles = useStyles();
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
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [createdLink, setCreatedLink] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  // Zona geográfica
  const [dateFilter, setDateFilter] = React.useState(true);
  const [maxPhotosPerUser, setMaxPhotosPerUser] = React.useState(null); // null = ilimitado
  const [albumQuality, setAlbumQuality] = React.useState('media');
  const [allowCollabInvites, setAllowCollabInvites] = React.useState(false);
  const [allowDownload, setAllowDownload] = React.useState(true);
  const [zoneType, setZoneType] = React.useState('circle');
  const [radiusKm, setRadiusKm] = React.useState(0.5);
  const [locationSearch, setLocationSearch] = React.useState('');
  const [locationSearching, setLocationSearching] = React.useState(false);
  // Zonas del álbum. Una zona queda agregada apenas se marca en el mapa. La "activa"
  // es la que se está editando: tocar el mapa la mueve, − / + cambian su radio y el
  // campo de texto le pone nombre (opcional).
  const [zones, setZones] = React.useState([]);
  const [activeZoneId, setActiveZoneId] = React.useState(null);
  const [mapHintSeen, setMapHintSeen] = React.useState(false);
  const [showAdvanced, setShowAdvanced] = React.useState(false);
  const [userLocation, setUserLocation] = React.useState(null);
  const [locating, setLocating] = React.useState(false);
  // El mapa NO se controla con estado: eso re-dibujaba toda la pantalla en cada
  // movimiento y peleaba con los gestos. Se mueve con mapRef; la última región
  // conocida queda en regionRef (sirve de región inicial al volver al paso 3).
  const mapRef = React.useRef(null);
  const mapReadyRef = React.useRef(false);
  const regionRef = React.useRef({
    latitude: -33.4489, longitude: -70.6693,
    latitudeDelta: 0.05, longitudeDelta: 0.05,
  });
  const moveMap = (region) => {
    regionRef.current = region;
    if (mapReadyRef.current) mapRef.current?.animateToRegion(region, 350);
  };
  // Valores "al día" para el código asíncrono (ubicación, búsqueda): cuando una
  // espera termina, el render que la inició ya puede estar viejo.
  const latest = React.useRef({});
  // Cada búsqueda de "Mi ubicación" tiene su número; si cambia, la anterior quedó cancelada.
  const locateRun = React.useRef(0);

  const albumLink = createdLink; // link real del álbum, disponible tras crearlo

  // Ubicación del teléfono.
  // · Aproximada: la última conocida, inmediata. Solo sirve para CENTRAR el mapa.
  // · Precisa: una lectura reciente y con poco margen de error, o una nueva del GPS
  //   (con tope de tiempo). Es la única que se usa para MARCAR una zona, porque la
  //   zona decide qué fotos se suben al álbum.
  const toCoords = (loc) => ({ latitude: loc.coords.latitude, longitude: loc.coords.longitude });
  const getRoughCoords = async () => {
    try {
      const last = await Location.getLastKnownPositionAsync({ maxAge: 120000 });
      return last ? toCoords(last) : null;
    } catch (_) { return null; }
  };
  const getPreciseCoords = async (opts) => {
    const anyAccuracy = !!opts && opts.anyAccuracy === true; // solo para centrar el mapa
    try {
      const recent = await Location.getLastKnownPositionAsync({ maxAge: 30000, requiredAccuracy: 50 });
      if (recent) return toCoords(recent);
    } catch (_) {}
    const fresh = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 12000)),
    ]);
    if (!anyAccuracy && fresh.coords.accuracy != null && fresh.coords.accuracy > 150) throw new Error('imprecise');
    return toCoords(fresh);
  };

  // Al llegar al paso 3, centrar el mapa en la ubicación del usuario (sin crear zona)
  React.useEffect(() => {
    if (step !== 3) {
      mapReadyRef.current = false;
      locateRun.current++;       // cancela un "Mi ubicación" que siga esperando
      setLocating(false);
      return;
    }
    let alive = true;
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') return;
        const coords = (await getRoughCoords()) || (await getPreciseCoords({ anyAccuracy: true }));
        if (!alive) return;
        setUserLocation(coords);
        // Si ya hay zonas marcadas, no le movemos el mapa al usuario
        if ((latest.current.zones || []).length === 0) {
          moveMap({ ...coords, latitudeDelta: 0.02, longitudeDelta: 0.02 });
        }
      } catch (_) {}
    })();
    return () => { alive = false; };
  }, [step]);

  // Si se sale de la pantalla completa (botón atrás), cancelar también la búsqueda
  React.useEffect(() => () => { locateRun.current++; }, []);

  // Botón "Mi ubicación": centra el mapa de inmediato y, en modo radio, deja la zona
  // donde estás, pero solo cuando tiene una posición precisa.
  const goToMyLocation = async () => {
    if (locating) return;
    const run = ++locateRun.current;
    const cancelled = () => run !== locateRun.current;
    // Las zonas tal como estaban al tocar el botón: si cambian mientras se espera
    // al GPS, el usuario ya marcó algo a mano y la lectura no debe mover nada.
    const zonesAtStart = latest.current.zones;
    const userTouchedZones = () => latest.current.zones !== zonesAtStart;
    setLocating(true);
    let centered = false;
    try {
      let perm = await Location.getForegroundPermissionsAsync();
      if (perm.status !== 'granted') perm = await Location.requestForegroundPermissionsAsync();
      if (cancelled()) return;
      if (perm.status !== 'granted') {
        Alert.alert(
          'Permiso de ubicación',
          'alboom necesita permiso de ubicación para centrar el mapa donde estás. Actívalo en los ajustes del teléfono.',
          [
            { text: 'Ahora no', style: 'cancel' },
            { text: 'Abrir ajustes', onPress: () => Linking.openSettings() },
          ]
        );
        return;
      }
      if (!(await Location.hasServicesEnabledAsync())) {
        Alert.alert('Ubicación desactivada', 'Activa la ubicación (GPS) del teléfono y vuelve a intentarlo.');
        return;
      }
      // 1) Respuesta inmediata: centrar el mapa con la posición aproximada
      const rough = await getRoughCoords();
      if (cancelled()) return;
      if (rough) {
        moveMap({ ...rough, latitudeDelta: 0.02, longitudeDelta: 0.02 });
        centered = true;
      }
      // 2) La zona se marca solo con una posición precisa
      const coords = await getPreciseCoords();
      if (cancelled()) return;
      setUserLocation(coords);
      if (userTouchedZones()) return;
      moveMap({ ...coords, latitudeDelta: 0.02, longitudeDelta: 0.02 });
      if (latest.current.zoneType === 'circle') latest.current.placeCircle(coords);
    } catch (e) {
      if (cancelled() || userTouchedZones()) return;
      Alert.alert(
        'No pudimos ubicarte con precisión',
        centered
          ? 'El mapa quedó centrado cerca de ti. Toca el punto exacto para marcar la zona.'
          : 'Revisa que el GPS esté activado y vuelve a intentarlo, o toca el mapa para marcar la zona.'
      );
    } finally {
      if (!cancelled()) setLocating(false);
    }
  };

  const presets = [
    {id: 'cumple', emoji: '🎂', label: 'Cumpleanos'},
    {id: 'boda', emoji: '💍', label: 'Boda'},
    {id: 'empresa', emoji: '🏢', label: 'Empresa'},
    {id: 'viaje', emoji: '✈️', label: 'Viaje'},
    {id: 'festival', emoji: '🎪', label: 'Festival'},
    {id: 'custom', emoji: '✏️', label: 'Personalizado'},
  ];

  const formatDate = (date) => date.toLocaleDateString('es-CL', {day: 'numeric', month: 'short', year: 'numeric'});
  const formatDateNoYear = (date) => date.toLocaleDateString('es-CL', {day: 'numeric', month: 'short'});
  const formatTime = (date) => date.toLocaleTimeString('es-CL', {hour: '2-digit', minute: '2-digit'});
  const periodDays = Math.max(1, Math.ceil((endDate - startDate) / 86400000));

  // Calcula el centroide de un polígono (para guardar lat/lon del álbum)
  const polygonCentroid = (points) => ({
    latitude:  points.reduce((s, p) => s + p.latitude,  0) / points.length,
    longitude: points.reduce((s, p) => s + p.longitude, 0) / points.length,
  });

  const searchLocation = async () => {
    if (!locationSearch.trim()) return;
    setLocationSearching(true);
    try {
      const results = await Location.geocodeAsync(locationSearch.trim());
      if (results && results.length > 0) {
        const { latitude, longitude } = results[0];
        const newCoords = { latitude, longitude };
        moveMap({ latitude, longitude, latitudeDelta: 0.05, longitudeDelta: 0.05 });
        // Buscar un lugar equivale a marcarlo: en modo radio la zona activa queda ahí.
        // En modo polígono se empieza un área nueva, para no unir puntos de dos lugares.
        if (latest.current.zoneType === 'circle') latest.current.placeCircle(newCoords);
        else latest.current.startNewZone();
      } else {
        Alert.alert('Ubicación no encontrada', 'Prueba con otro nombre (ej: "Roma, Italia")');
      }
    } catch (e) {
      Alert.alert('Error', 'No se pudo buscar la ubicación. Verifica tu conexión.');
    }
    setLocationSearching(false);
  };

  const saveAlbumToSupabase = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;

      // Sanitizar inputs antes de guardar
      const safeName = sanitizeText(name, 'name');
      if (!safeName) { Alert.alert('Error', 'El nombre del álbum no es válido.'); return null; }

      // Usar la primera zona como referencia para lat/lon/radio (compatibilidad)
      // El nombre de cada zona es opcional: si quedó vacío se guarda "Zona N", como antes.
      const finalZones = zones.map((z, i) => ({ ...z, name: zoneLabel(z, i) }));
      const firstZone = finalZones[0];
      const lat = firstZone.lat;
      const lon = firstZone.lon;
      const radius_km = firstZone.type === 'circle' ? firstZone.radius_km : null;
      const polygonData = firstZone.type === 'polygon' ? JSON.stringify(firstZone.points) : null;
      const zoneTypePrimary = firstZone.type;

      // Link de invitación único — usa el ID real del álbum (se obtiene después del insert)
      // El link provisional usa slug+code; se actualiza con el ID real tras crear
      const slug = name.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').slice(0, 30);
      const code = Math.random().toString(36).substring(2, 6);
      const link = `alubum://join/${slug}-${code}`;

      const { data, error } = await supabase.from('albums').insert([{
        name: safeName,
        emoji: presets.find(p => p.id === preset)?.emoji || '📸',
        owner_id: user.id,
        lat,
        lon,
        radius_km,
        polygon: polygonData,
        zone_type: zoneTypePrimary,
        zones: JSON.stringify(finalZones),
        start_date: dateFilter ? startDate.toISOString() : null,
        end_date: dateFilter ? endDate.toISOString() : null,
        date_filter: dateFilter,
        privacy,
        invite_link: link,
        plan: 'Free',
        max_photos_per_user: maxPhotosPerUser,
        upload_quality: albumQuality,
        allow_collab_invites: allowCollabInvites,
        allow_download: allowDownload,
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
    if (data) { setCreatedLink(buildJoinUrl(data.id)); setShowSuccess(true); }
  };

  const shareWhatsApp = () => {
    const msg = encodeURIComponent(buildInviteMessage(name, albumLink));
    Linking.openURL('whatsapp://send?text=' + msg);
  };

  const shareEmail = () => {
    const subject = encodeURIComponent('Te invito al álbum ' + name + ' en alboom');
    const body = encodeURIComponent(buildInviteMessage(name, albumLink));
    Linking.openURL('mailto:?subject=' + subject + '&body=' + body);
  };

  const shareSMS = () => {
    const msg = encodeURIComponent(buildInviteMessage(name, albumLink));
    Linking.openURL('sms:?body=' + msg);
  };

  const shareNative = () => {
    Share.share({message: buildInviteMessage(name, albumLink)});
  };

  const canCreate = zones.length > 0;
  const activeZone = zones.find(z => z.id === activeZoneId) || null;
  const zoneLabel = (z, i) => (z.name || '').trim() || 'Zona ' + (i + 1);
  const radiusLabel = formatRadiusKm(radiusKm);

  // Modo radio: marcar la zona. Si hay un círculo activo lo mueve; si no, crea uno.
  const placeCircle = (coord) => {
    setMapHintSeen(true);
    if (activeZone && activeZone.type === 'circle') {
      setZones(prev => prev.map(z => z.id === activeZone.id
        ? { ...z, lat: coord.latitude, lon: coord.longitude } : z));
      return;
    }
    const id = Date.now().toString();
    setZones(prev => [...prev, {
      id, name: '', type: 'circle',
      lat: coord.latitude, lon: coord.longitude, radius_km: radiusKm,
    }]);
    setActiveZoneId(id);
  };

  const changeRadius = (deltaKm) => {
    const next = +Math.max(0.1, radiusKm + deltaKm).toFixed(1);
    setRadiusKm(next);
    if (activeZone && activeZone.type === 'circle') {
      setZones(prev => prev.map(z => z.id === activeZone.id ? { ...z, radius_km: next } : z));
    }
  };

  // Modo polígono: 'polygon' guarda los puntos del área en curso. Con 3 o más puntos
  // el área ya es una zona del álbum; con menos todavía no lo es (o deja de serlo).
  const syncPolygon = (points) => {
    setPolygon(points);
    const editingId = activeZone && activeZone.type === 'polygon' ? activeZone.id : null;
    if (points.length >= 3) {
      const center = polygonCentroid(points);
      if (editingId) {
        setZones(prev => prev.map(z => z.id === editingId
          ? { ...z, lat: center.latitude, lon: center.longitude, points } : z));
      } else {
        const id = Date.now().toString();
        setZones(prev => [...prev, {
          id, name: '', type: 'polygon',
          lat: center.latitude, lon: center.longitude, points,
        }]);
        setActiveZoneId(id);
      }
    } else if (editingId) {
      setZones(prev => prev.filter(z => z.id !== editingId));
      setActiveZoneId(null);
    }
  };

  // Deja de editar la zona actual: el próximo toque en el mapa crea otra.
  const startNewZone = () => {
    setActiveZoneId(null);
    setPolygon([]);
    setMapHintSeen(false);
  };

  // Cambiar entre Radio y Polígono no borra lo ya marcado: empieza una zona nueva.
  const switchZoneType = (type) => {
    if (type === zoneType) return;
    setZoneType(type);
    setDrawing(type === 'polygon');
    startNewZone();
  };

  // Tocar una zona de la lista la deja activa para moverla, renombrarla o ajustarla.
  const selectZone = (z) => {
    setActiveZoneId(z.id);
    setZoneType(z.type);
    setDrawing(false);
    setMapHintSeen(true);
    if (z.type === 'circle') { setRadiusKm(z.radius_km); setPolygon([]); }
    else { setPolygon(z.points); }
    moveMap({ ...regionRef.current, latitude: z.lat, longitude: z.lon });
  };

  const removeZone = (z) => {
    setZones(prev => prev.filter(x => x.id !== z.id));
    if (z.id === activeZoneId) { setActiveZoneId(null); setPolygon([]); }
  };

  const renameActiveZone = (text) => {
    if (!activeZone) return;
    setZones(prev => prev.map(z => z.id === activeZone.id ? { ...z, name: text } : z));
  };

  // Un toque (o toque largo) en cualquier parte del mapa
  const handleMapTap = (coord) => {
    if (!coord) return;
    setMapHintSeen(true);
    if (zoneType === 'circle') placeCircle(coord);
    else if (drawing) syncPolygon([...polygon, coord]);
  };

  // En Android los marcadores se quedan con el toque (el mapa no recibe onPress):
  // tocar la etiqueta de otra zona la deja activa; tocar el punto azul equivale al
  // botón "Mi ubicación" (el punto puede ser aproximado: no se marca ahí directamente).
  const handleMarkerTap = (markerId) => {
    if (markerId === 'me') { goToMyLocation(); return; }
    if (typeof markerId === 'string' && markerId.startsWith('zone:')) {
      const z = zones.find(x => 'zone:' + x.id === markerId);
      if (z && z.id !== activeZoneId) selectZone(z);
    }
  };

  // Por qué "Crear álbum" está deshabilitado (null = se puede crear)
  const createBlockedReason = (saving || canCreate) ? null
    : zoneType === 'circle' ? 'Toca el mapa para marcar la zona del álbum.'
    : polygon.length > 0 ? 'Marca al menos 3 puntos para cerrar el área (llevas ' + polygon.length + ').'
    : drawing ? 'Toca el mapa para marcar los puntos del área.'
    : 'Pulsa "Dibujar" y toca el mapa para marcar el área.';

  // Resumen de las opciones avanzadas, visible con la sección cerrada
  const advancedSummary = [
    maxPhotosPerUser === null ? 'Fotos ilimitadas'
      : maxPhotosPerUser + (maxPhotosPerUser === 1 ? ' foto' : ' fotos') + ' por persona',
    'Calidad ' + albumQuality,
    allowCollabInvites ? 'Todos pueden invitar' : 'Solo tú invitas',
    allowDownload ? 'Con descargas' : 'Sin descargas',
  ].join(' · ');

  latest.current = { zones, zoneType, placeCircle, startNewZone };

  if (step === 3) {
    return (
      <View style={{flex: 1, backgroundColor: C.bg}}>

        {/* ── Hero pink compacto para step 3 ── */}
        <View style={styles.wizardHeroCompact}>
          <TouchableOpacity onPress={() => setStep(2)} style={styles.albumHeroIconBtn} accessibilityLabel="Atrás">
            <Text style={{fontSize: 18, color: 'white', fontFamily: F.semibold}}>←</Text>
          </TouchableOpacity>
          <Text style={styles.wizardHeroTitleCompact}>
            Zona <Text style={{fontFamily: F.displayItalic, fontStyle: 'italic'}}>geográfica</Text>
          </Text>
        </View>

        {/* Stepper editorial — paso 3 */}
        <View style={{paddingTop: 6, paddingBottom: 4}}>
          <Stepper current={3} />
        </View>

        {/* Buscador de ubicación */}
        <View style={{flexDirection: 'row', marginHorizontal: 16, marginBottom: 8, gap: 8}}>
          <TextInput
            style={[styles.input, {flex: 1, marginBottom: 0, height: 40, fontSize: 13, paddingVertical: 0, paddingHorizontal: 14}]}
            placeholder="Buscar ciudad o lugar..."
            placeholderTextColor={C.textFaint}
            value={locationSearch}
            onChangeText={setLocationSearch}
            onSubmitEditing={searchLocation}
            returnKeyType="search"
          />
          <TouchableOpacity
            style={{backgroundColor: C.brand, borderRadius: 12, width: 40, height: 40, alignItems: 'center', justifyContent: 'center'}}
            onPress={searchLocation}
            disabled={locationSearching}
            accessibilityLabel="Buscar ubicación">
            <Text style={{fontSize: 16}}>{locationSearching ? '⏳' : '🔍'}</Text>
          </TouchableOpacity>
        </View>

        {/* Mapa — ocupa la mayor parte de la pantalla */}
        <View style={{flex: 1, position: 'relative'}}>
        {/* poiClickEnabled={false}: tocar un comercio o lugar con nombre cuenta como toque
            en el mapa (si no, Google Maps se queda con ese toque y la zona no se marca).
            moveOnMarkerPress={false}: tocar un marcador no mueve el mapa. */}
        <MapView
          ref={mapRef}
          style={{flex: 1}}
          initialRegion={regionRef.current}
          onMapReady={() => {
            mapReadyRef.current = true;
            mapRef.current?.animateToRegion(regionRef.current, 1);
          }}
          onRegionChangeComplete={(r) => { if (mapReadyRef.current) regionRef.current = r; }}
          poiClickEnabled={false}
          moveOnMarkerPress={false}
          onPress={(e) => handleMapTap(e.nativeEvent.coordinate)}
          onLongPress={(e) => handleMapTap(e.nativeEvent.coordinate)}
          onMarkerPress={(e) => handleMarkerTap(e.nativeEvent.id)}>

          {/* Vértices del área en curso (modo polígono) */}
          {zoneType === 'polygon' && polygon.map((pt, i) => (
            <StaticMarker key={i} identifier="vtx" signature={i === 0 ? 'first' : 'pt'} coordinate={pt} anchor={{x: 0.5, y: 0.5}}>
              <View style={{
                width: i === 0 ? 14 : 10,
                height: i === 0 ? 14 : 10,
                borderRadius: i === 0 ? 7 : 5,
                backgroundColor: i === 0 ? C.brand : C.brandLight,
                borderWidth: 2, borderColor: 'white'
              }} />
            </StaticMarker>
          ))}

          {/* Zonas del álbum: la activa en rosado, las demás en verde */}
          {zones.map((z, i) => {
            const isActive = z.id === activeZoneId;
            const stroke = isActive ? 'rgba(212,83,126,0.9)' : 'rgba(59,109,17,0.8)';
            const fill = isActive ? 'rgba(212,83,126,0.15)' : 'rgba(59,109,17,0.12)';
            const tagBg = isActive ? C.brand : C.successDark;
            return z.type === 'circle' ? (
              <React.Fragment key={z.id}>
                <Circle
                  center={{ latitude: z.lat, longitude: z.lon }}
                  radius={z.radius_km * 1000}
                  strokeColor={stroke}
                  fillColor={fill}
                  strokeWidth={2}
                />
                <StaticMarker identifier={'zone:' + z.id} signature={zoneLabel(z, i) + (isActive ? '|activa' : '|otra')} coordinate={{ latitude: z.lat, longitude: z.lon }} anchor={{x: 0.5, y: 1}}>
                  <View style={{alignItems: 'center'}}>
                    <View style={{backgroundColor: tagBg, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2, marginBottom: 2}}>
                      <Text style={{fontSize: 10, color: 'white', fontFamily: F.medium}}>{zoneLabel(z, i)}</Text>
                    </View>
                    <View style={{width: 10, height: 10, borderRadius: 5, backgroundColor: tagBg, borderWidth: 2, borderColor: 'white'}} />
                  </View>
                </StaticMarker>
              </React.Fragment>
            ) : (
              <React.Fragment key={z.id}>
                <Polygon
                  coordinates={z.points}
                  strokeColor={stroke}
                  fillColor={fill}
                  strokeWidth={2}
                />
                <StaticMarker identifier={'zone:' + z.id} signature={zoneLabel(z, i) + (isActive ? '|activa' : '|otra')} coordinate={{ latitude: z.lat, longitude: z.lon }} anchor={{x: 0.5, y: 1}}>
                  <View style={{backgroundColor: tagBg, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2}}>
                    <Text style={{fontSize: 10, color: 'white', fontFamily: F.medium}}>{zoneLabel(z, i)}</Text>
                  </View>
                </StaticMarker>
              </React.Fragment>
            );
          })}

          {/* Punto azul = ubicación actual del usuario */}
          {userLocation && (
            <StaticMarker identifier="me" signature="me" coordinate={userLocation} anchor={{x: 0.5, y: 0.5}}>
              <View style={{width: 14, height: 14, borderRadius: 7, backgroundColor: '#4285F4', borderWidth: 3, borderColor: 'white'}} />
            </StaticMarker>
          )}
        </MapView>

        {/* ── Overlay: centrar en mi ubicación (esquina superior izquierda) ── */}
        <TouchableOpacity
          accessibilityLabel="Centrar en mi ubicación"
          style={{
            position: 'absolute', top: 10, left: 10,
            backgroundColor: 'rgba(255,255,255,0.95)', borderRadius: 20,
            paddingHorizontal: 12, paddingVertical: 7, ...C.shadowSm,
            flexDirection: 'row', alignItems: 'center', gap: 6,
          }}
          onPress={goToMyLocation}
          disabled={locating}>
          {locating
            ? <ActivityIndicator size="small" color={C.brand} />
            : <Text style={{fontSize: 14}}>📍</Text>}
          <Text style={{fontSize: 12, fontFamily: F.semibold, color: C.text}}>{locating ? 'Buscando…' : 'Mi ubicación'}</Text>
        </TouchableOpacity>

        {/* ── Overlay: tipo de zona (esquina superior derecha del mapa) ── */}
        <View style={{
          position: 'absolute', top: 10, right: 10,
          gap: 6,
        }}>
          <TouchableOpacity
            style={{
              backgroundColor: zoneType === 'circle' ? C.brand : 'rgba(255,255,255,0.95)',
              borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7,
              ...C.shadowSm,
            }}
            onPress={() => switchZoneType('circle')}>
            <Text style={{fontSize: 12, fontFamily: F.semibold, color: zoneType === 'circle' ? 'white' : C.text}}>
              📍 Radio
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{
              backgroundColor: zoneType === 'polygon' ? C.brand : 'rgba(255,255,255,0.95)',
              borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7,
              ...C.shadowSm,
            }}
            onPress={() => switchZoneType('polygon')}>
            <Text style={{fontSize: 12, fontFamily: F.semibold, color: zoneType === 'polygon' ? 'white' : C.text}}>
              ✏️ Polígono
            </Text>
          </TouchableOpacity>
        </View>

        {/* ── Overlay: controles de radio (modo círculo) ── */}
        {zoneType === 'circle' && (
          <View style={{
            position: 'absolute', bottom: 10, left: 10,
            flexDirection: 'row', alignItems: 'center', gap: 6,
          }}>
            <TouchableOpacity
              style={{backgroundColor: 'rgba(255,255,255,0.95)', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, ...C.shadowSm}}
              onPress={() => changeRadius(-0.5)}>
              <Text style={{fontSize: 13, fontFamily: F.semibold, color: C.text}}>−</Text>
            </TouchableOpacity>
            <View style={{backgroundColor: C.brand, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, ...C.shadowSm}}>
              <Text style={{fontSize: 12, fontFamily: F.bold, color: 'white'}}>{radiusLabel}</Text>
            </View>
            <TouchableOpacity
              style={{backgroundColor: 'rgba(255,255,255,0.95)', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, ...C.shadowSm}}
              onPress={() => changeRadius(0.5)}>
              <Text style={{fontSize: 13, fontFamily: F.semibold, color: C.text}}>+</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ── Overlay: controles de polígono ── */}
        {zoneType === 'polygon' && (
          <View style={{
            position: 'absolute', bottom: 10, left: 10,
            flexDirection: 'row', gap: 6, alignItems: 'center',
          }}>
            <TouchableOpacity
              style={{
                backgroundColor: drawing ? C.brand : 'rgba(255,255,255,0.95)',
                borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, ...C.shadowSm,
              }}
              onPress={() => setDrawing(!drawing)}>
              <Text style={{fontSize: 12, fontFamily: F.semibold, color: drawing ? 'white' : C.text}}>
                {drawing ? `✏️ ${polygon.length} pts` : '✏️ Dibujar'}
              </Text>
            </TouchableOpacity>
            {polygon.length > 1 && (
              <TouchableOpacity
                style={{backgroundColor: 'rgba(255,255,255,0.95)', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, ...C.shadowSm}}
                onPress={() => syncPolygon(polygon.slice(0, -1))}>
                <Text style={{fontSize: 12, fontFamily: F.semibold, color: C.text}}>↩</Text>
              </TouchableOpacity>
            )}
            {polygon.length > 0 && (
              <TouchableOpacity
                style={{backgroundColor: 'rgba(255,255,255,0.95)', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 7, ...C.shadowSm}}
                onPress={() => syncPolygon([])}>
                <Text style={{fontSize: 12, fontFamily: F.semibold, color: C.error}}>✕</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* ── Ayuda: una sola línea pegada abajo (no tapa el centro del mapa) y solo
            hasta el primer toque. Vuelve al pedir "Otra zona" o cambiar de modo. ── */}
        {!mapHintSeen && (
          <View style={{
            position:'absolute', bottom: 52, left: 16, right: 16,
            alignItems:'center', pointerEvents:'none',
          }}>
            <View style={{
              backgroundColor:'rgba(20,5,20,0.80)', borderRadius:14,
              paddingHorizontal:14, paddingVertical:7,
              borderWidth:1, borderColor:'rgba(201,75,117,0.45)',
            }}>
              <Text numberOfLines={1} style={{color:'white', fontSize:12, fontFamily:F.medium, textAlign:'center'}}>
                {zoneType === 'circle'
                  ? (zones.length === 0 ? '📍 Toca el mapa para marcar la zona' : '📍 Toca el mapa para marcar otra zona')
                  : '✏️ Toca el mapa para marcar los puntos del área'}
              </Text>
            </View>
          </View>
        )}

        </View>{/* fin wrapper mapa */}

        {/* ── Panel inferior ── */}
        <View style={{backgroundColor: C.bg, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16}}>

          {/* Zonas del álbum: tocar una la deja activa para editarla */}
          {zones.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{marginBottom: 10}}>
              <View style={{flexDirection: 'row', gap: 6}}>
                {zones.map((z, i) => {
                  const isActive = z.id === activeZoneId;
                  return (
                    <TouchableOpacity
                      key={z.id}
                      activeOpacity={0.7}
                      onPress={() => selectZone(z)}
                      accessibilityLabel={'Editar ' + zoneLabel(z, i)}
                      style={{
                        flexDirection: 'row', alignItems: 'center', gap: 6,
                        backgroundColor: isActive ? C.brandLight : C.successBg, borderRadius: 20,
                        paddingHorizontal: 10, paddingVertical: 5,
                        borderWidth: 1, borderColor: isActive ? C.brand : C.successDark,
                      }}>
                      <Text style={{fontSize: 12, color: isActive ? C.brand : C.success, fontFamily: F.medium}}>
                        {z.type === 'circle' ? '📍' : '✏️'} {zoneLabel(z, i)}
                        {' · '}{z.type === 'circle' ? formatRadiusKm(z.radius_km) : 'polígono'}
                      </Text>
                      <TouchableOpacity
                        onPress={() => removeZone(z)}
                        hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                        accessibilityLabel={'Quitar ' + zoneLabel(z, i)}>
                        <Text style={{fontSize: 13, color: C.error}}>✕</Text>
                      </TouchableOpacity>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
          )}

          {/* Nombre (opcional) de la zona activa + empezar otra zona */}
          <View style={{flexDirection: 'row', gap: 8, marginBottom: 10}}>
            <TextInput
              style={[styles.input, {flex: 1, marginBottom: 0, height: 42, fontSize: 13, paddingVertical: 0, paddingHorizontal: 14, opacity: activeZone ? 1 : 0.5}]}
              placeholder={activeZone ? 'Nombre de la zona (opcional)' : 'Nombre de la zona: marca primero el mapa'}
              placeholderTextColor={C.textFaint}
              value={activeZone ? activeZone.name : ''}
              onChangeText={renameActiveZone}
              editable={!!activeZone}
            />
            <TouchableOpacity
              style={{
                backgroundColor: C.surface2,
                borderRadius: 12, paddingHorizontal: 14, height: 42,
                alignItems: 'center', justifyContent: 'center',
                borderWidth: 1, borderColor: C.border,
              }}
              onPress={startNewZone}
              disabled={!activeZone}
              accessibilityLabel="Agregar otra zona">
              <Text style={{fontSize: 13, fontFamily: F.semibold, color: activeZone ? C.text : C.textFaint}}>
                + Otra zona
              </Text>
            </TouchableOpacity>
          </View>

          {/* Botones principales */}
          <View style={{flexDirection: 'row', gap: 10}}>
            <TouchableOpacity
              style={[styles.btnGhost, {flex: 1, marginHorizontal: 0, marginTop: 0, marginBottom: 0}]}
              onPress={() => setStep(2)}>
              <Text style={styles.btnGhostText}>← Atrás</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btnPrimary, {flex: 2, marginHorizontal: 0, marginTop: 0, marginBottom: 0,
                backgroundColor: '#1A1614',
                opacity: (!canCreate || saving) ? 0.5 : 1}]}
              disabled={!canCreate || saving}
              onPress={handleCreateAlbum}>
              <Text style={styles.btnText}>{saving ? 'Creando...' : 'Crear álbum ✓'}</Text>
            </TouchableOpacity>
          </View>
          {createBlockedReason && (
            <Text style={{fontSize: 12, color: C.textFaint, fontFamily: F.regular, textAlign: 'center', marginTop: 8}}>
              {createBlockedReason}
            </Text>
          )}
        </View>

        {/* Modal de compartir (igual que antes) */}
        <Modal visible={showShareModal} transparent animationType="slide">
          <View style={{flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end'}}>
            <View style={{backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 28, paddingBottom: 48}}>
              <Text style={{fontSize: 20, fontFamily: F.medium, color: C.text, marginBottom: 6}}>Álbum creado 🎉</Text>
              <Text style={{fontSize: 14, color: C.textFaint, marginBottom: 24}}>Comparte el link con tus colaboradores</Text>
              <View style={{backgroundColor: C.surface2, borderRadius: 12, padding: 14, marginBottom: 20}}>
                <Text style={{fontSize: 12, color: C.textSoft}}>{albumLink}</Text>
              </View>
              <TouchableOpacity onPress={shareWhatsApp} style={{flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#25D366', borderRadius: 14, padding: 16, marginBottom: 10}}>
                <Text style={{fontSize: 22}}>💬</Text>
                <Text style={{fontSize: 15, fontFamily: F.medium, color: 'white'}}>Compartir por WhatsApp</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={shareEmail} style={{flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.surface, borderRadius: 14, padding: 16, marginBottom: 10, borderWidth: 0.5, borderColor: C.border}}>
                <Text style={{fontSize: 22}}>📧</Text>
                <Text style={{fontSize: 15, fontFamily: F.medium, color: C.text}}>Enviar por Email</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={shareSMS} style={{flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.surface, borderRadius: 14, padding: 16, marginBottom: 10, borderWidth: 0.5, borderColor: C.border}}>
                <Text style={{fontSize: 22}}>📱</Text>
                <Text style={{fontSize: 15, fontFamily: F.medium, color: C.text}}>Enviar por SMS</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={shareNative} style={{flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.surface, borderRadius: 14, padding: 16, marginBottom: 20, borderWidth: 0.5, borderColor: C.border}}>
                <Text style={{fontSize: 22}}>↗️</Text>
                <Text style={{fontSize: 15, fontFamily: F.medium, color: C.text}}>Mas opciones</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => { setShowShareModal(false); navigation.goBack(); }} style={{alignItems: 'center', padding: 14}}>
                <Text style={{fontSize: 14, color: C.textFaint}}>Saltar por ahora</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
        <WizardSuccessScreen
          visible={showSuccess}
          albumName={name}
          onDone={() => { setShowSuccess(false); setShowShareModal(true); }}
        />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingBottom: 40}}>
      {/* ── Hero pink con título "Nuevo álbum" italic ── */}
      <View style={styles.wizardHero}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.albumHeroIconBtn} accessibilityLabel="Volver">
          <Text style={{fontSize: 18, color: 'white', fontFamily: F.semibold}}>←</Text>
        </TouchableOpacity>
        <Text style={styles.wizardHeroTitle}>
          Nuevo <Text style={{fontFamily: F.displayItalic, fontStyle: 'italic'}}>álbum</Text>
        </Text>
        <Text style={styles.wizardHeroSub}>
          Paso {step} de 3 · {step === 1 ? 'Información básica' : step === 2 ? 'Detalles' : 'Zona geográfica'}
        </Text>
      </View>

      {/* ── Stepper editorial (Fase 3a) ── */}
      <View style={{paddingTop: 14}}>
        <Stepper current={step} />
      </View>

      {step === 1 && (
        <View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Nombre del álbum</Text>
            <TextInput
              style={styles.textInput}
              placeholder="Ej: Cumpleaños de Sofía"
              placeholderTextColor={C.textFaint}
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
            />
          </View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Tipo de evento</Text>
            <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8}}>
              {EVENTS.map(p => {
                const active = preset === p.id;
                return (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => setPreset(p.id)}
                    style={{
                      width: '31.5%', aspectRatio: 1 / 1.1, borderRadius: 16,
                      alignItems: 'center', justifyContent: 'center', gap: 8,
                      backgroundColor: active ? C.brandLight : C.surface,
                      borderWidth: active ? 1.5 : 1,
                      borderColor: active ? C.brand : C.border,
                    }}>
                    {p.icon(active ? C.brand : C.text, 26)}
                    <Text style={{
                      fontSize: 11.5, textAlign: 'center', paddingHorizontal: 4,
                      fontFamily: active ? F.semibold : F.regular,
                      color: active ? C.brand : C.text,
                    }}>
                      {p.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Privacidad</Text>
            <View style={{flexDirection: 'row', gap: 8, backgroundColor: C.surface2, borderRadius: 14, padding: 4}}>
              {[{id: 'privado', l: 'Solo invitados'}, {id: 'publico', l: 'Público'}].map(p => {
                const active = privacy === p.id;
                return (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => setPrivacy(p.id)}
                    style={[
                      {flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center'},
                      active && {backgroundColor: C.surface, ...shadow.sm},
                    ]}>
                    <Text style={{fontSize: 13, fontFamily: active ? F.semibold : F.regular, color: active ? C.text : C.textFaint}}>
                      {p.l}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          {/* Opciones avanzadas: plegable y cerrada por defecto (permisos de colaboradores) */}
          <View style={styles.newAlbumSection}>
            <TouchableOpacity
              onPress={() => setShowAdvanced(v => !v)}
              accessibilityRole="button"
              accessibilityState={{expanded: showAdvanced}}
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 12,
                backgroundColor: C.surface, borderRadius: 14,
                paddingHorizontal: 16, paddingVertical: 14,
                borderWidth: 1, borderColor: C.border,
              }}>
              <View style={{flex: 1}}>
                <Text style={{fontSize: 14, fontFamily: F.semibold, color: C.text}}>Opciones avanzadas</Text>
                <Text style={{fontSize: 11, color: C.textFaint, fontFamily: F.regular, marginTop: 3, lineHeight: 15}}>
                  {advancedSummary}
                </Text>
              </View>
              <Text style={{fontSize: 16, color: C.textFaint}}>{showAdvanced ? '▴' : '▾'}</Text>
            </TouchableOpacity>
            {showAdvanced && (
              <View style={{marginTop: 14}}>
            <Text style={styles.newAlbumLabel}>Permisos de colaboradores</Text>
            <View style={styles.configBlock}>

              {/* Fotos por colaborador */}
              <View style={[styles.configRow, {flexDirection: 'column', alignItems: 'flex-start', gap: 10}]}>
                <Text style={styles.configLabel}>Fotos por colaborador</Text>
                <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8}}>
                  {[1, 5, 10, 20, 50, null].map(v => (
                    <TouchableOpacity
                      key={String(v)}
                      onPress={() => setMaxPhotosPerUser(v)}
                      style={{
                        paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20,
                        backgroundColor: maxPhotosPerUser === v ? C.brand : C.surface2,
                        borderWidth: 1, borderColor: maxPhotosPerUser === v ? C.brand : C.border,
                      }}>
                      <Text style={{fontSize: 13, fontFamily: F.medium, color: maxPhotosPerUser === v ? 'white' : C.text}}>
                        {v === null ? '∞ Ilimitadas' : v}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Calidad de subida */}
              <View style={[styles.configRow, {flexDirection: 'column', alignItems: 'flex-start', gap: 10}]}>
                <Text style={styles.configLabel}>Calidad máxima de fotos</Text>
                <View style={{flexDirection: 'row', gap: 8}}>
                  {[['baja', 'Baja'], ['media', 'Media'], ['alta', 'Alta']].map(([val, label]) => (
                    <TouchableOpacity
                      key={val}
                      onPress={() => setAlbumQuality(val)}
                      style={{
                        paddingHorizontal: 18, paddingVertical: 7, borderRadius: 20,
                        backgroundColor: albumQuality === val ? C.brand : C.surface2,
                        borderWidth: 1, borderColor: albumQuality === val ? C.brand : C.border,
                      }}>
                      <Text style={{fontSize: 13, fontFamily: F.medium, color: albumQuality === val ? 'white' : C.text}}>
                        {label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Colaboradores pueden invitar */}
              <View style={styles.configRow}>
                <View style={{flex: 1}}>
                  <Text style={styles.configLabel}>Colaboradores pueden invitar</Text>
                  <Text style={{fontSize: 11, color: C.textFaint, fontFamily: F.regular, marginTop: 2}}>
                    {allowCollabInvites ? 'Cualquier colaborador puede agregar más personas' : 'Solo el anfitrión puede invitar'}
                  </Text>
                </View>
                <AppToggle value={allowCollabInvites} onPress={() => setAllowCollabInvites(v => !v)} accessibilityLabel="Permitir que colaboradores inviten" />
              </View>

              {/* Permitir descargas */}
              <View style={[styles.configRow, {borderBottomWidth: 0}]}>
                <View style={{flex: 1}}>
                  <Text style={styles.configLabel}>Permitir descargar fotos</Text>
                  <Text style={{fontSize: 11, color: C.textFaint, fontFamily: F.regular, marginTop: 2}}>
                    {allowDownload ? 'Todos pueden guardar las fotos del álbum' : 'Solo tú y los editores pueden descargar'}
                  </Text>
                </View>
                <AppToggle value={allowDownload} onPress={() => setAllowDownload(v => !v)} accessibilityLabel="Permitir descargar fotos" />
              </View>

            </View>
              </View>
            )}
          </View>

          <TouchableOpacity
            style={[styles.btnPrimary, {marginBottom: 20, opacity: name.length < 2 ? 0.5 : 1}]}
            onPress={() => name.length >= 2 && setStep(2)}>
            <Text style={styles.btnText}>Siguiente: Detalles →</Text>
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
                <AppToggle value={dateFilter} onPress={() => setDateFilter(v => !v)} accessibilityLabel="Filtrar por fecha" />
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
                <View style={{flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.brandLight, borderRadius: 18, padding: 16}}>
                  <View style={{width: 44, height: 44, borderRadius: 12, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center'}}>
                    {EventIcon.clock(C.brand, 22)}
                  </View>
                  <View style={{flex: 1}}>
                    <Text style={{fontSize: 11, letterSpacing: 1.2, textTransform: 'uppercase', color: C.brand, fontFamily: F.semibold, marginBottom: 3}}>
                      {periodDays} día{periodDays !== 1 ? 's' : ''}
                    </Text>
                    <Text style={{fontSize: 16, color: C.text, fontFamily: F.display}}>
                      <Text style={{fontFamily: F.displayItalic, fontStyle: 'italic'}}>Del </Text>
                      {formatDateNoYear(startDate)}
                      <Text style={{fontFamily: F.displayItalic, fontStyle: 'italic'}}> al </Text>
                      {formatDate(endDate)}
                    </Text>
                  </View>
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
              <Text style={styles.btnGhostText}>← Atrás</Text>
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

// ─── Skeleton: una sola animación compartida entre todas las instancias ───────
const _skeletonAnim = new Animated.Value(0.3);
(function startSkeletonLoop() {
  Animated.loop(
    Animated.sequence([
      Animated.timing(_skeletonAnim, {toValue: 1, duration: 800, easing: Easing.ease, useNativeDriver: true}),
      Animated.timing(_skeletonAnim, {toValue: 0.3, duration: 800, easing: Easing.ease, useNativeDriver: true}),
    ])
  ).start();
})();
function SkeletonPulse({ style }) {
  return <Animated.View style={[style, {opacity: _skeletonAnim, backgroundColor: '#e8e4de', borderRadius: 8}]} />;
}

function HomeScreenSkeleton() {
  const styles = useStyles();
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
  const C = useC();
  const styles = useStyles();
  const scaleAnim = React.useRef(new Animated.Value(1)).current;

  const onPressIn = () => {
    Animated.spring(scaleAnim, {toValue: 0.97, useNativeDriver: true}).start();
  };
  const onPressOut = () => {
    Animated.spring(scaleAnim, {toValue: 1, useNativeDriver: true}).start();
  };

  const formatDateRange = () => {
    const opts = { day: 'numeric', month: 'short' };
    if (!album.dateFilter || !album.startDate || !album.endDate) return 'Sin límite de fecha';
    const from = new Date(album.startDate).toLocaleDateString('es-CL', opts);
    const to = new Date(album.endDate).toLocaleDateString('es-CL', opts);
    return from === to ? from : `${from} — ${to}`;
  };

  const isActive = () => {
    if (!album.dateFilter || !album.startDate || !album.endDate) return true;
    const now = new Date();
    return now >= new Date(album.startDate) && now <= new Date(album.endDate);
  };

  // Nombre legible de la zona geográfica
  const zoneName = (() => {
    if (Array.isArray(album.zones) && album.zones.length > 0) {
      const first = album.zones[0]?.name;
      if (first) return album.zones.length > 1 ? `${first} +${album.zones.length - 1}` : first;
    }
    if (album.lat != null && album.lon != null) {
      return `${Number(album.lat).toFixed(2)}, ${Number(album.lon).toFixed(2)}`;
    }
    return 'Sin zona';
  })();

  const photosLabel = album.photos === 0
    ? 'Esperando primera foto'
    : `${album.photos} foto${album.photos !== 1 ? 's' : ''}`;

  const dateLabel = formatDateRange();
  const active = isActive();

  return (
    <TouchableOpacity
      activeOpacity={0.92}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      onPress={() => navigation.navigate('AlbumDetail', {album})}>
      <Animated.View style={[styles.travelCard, {transform: [{scale: scaleAnim}]}]}>
        {/* COVER 16:9 */}
        <View style={styles.travelCover}>
          {album.cover_url ? (
            <SignedImage
              path={album.cover_url}
              style={{ width: '100%', height: '100%' }}
              resizeMode="cover"
            />
          ) : (
            <View style={[styles.travelCoverEmpty, { backgroundColor: C.brandLight }]}>
              <View style={[styles.travelCoverGlow, { backgroundColor: C.brand, opacity: 0.08 }]} />
              <Text style={{ fontSize: 56, opacity: 0.85 }}>{album.emoji}</Text>
            </View>
          )}

          {/* Chip geo (top-left) */}
          <View style={styles.travelChipGeo}>
            <Text style={{ fontSize: 11 }}>📍</Text>
            <Text style={[T.micro, { color: '#FFFFFF', fontFamily: F.semibold }]} numberOfLines={1}>
              {zoneName}
            </Text>
          </View>

          {/* Chip colaboradores (top-right) */}
          {album.collaborators?.length > 0 && (
            <View style={styles.travelChipPeople}>
              <Text style={{ fontSize: 11 }}>👥</Text>
              <Text style={[T.micro, { color: '#FFFFFF', fontFamily: F.semibold }]}>
                {album.collaborators.length}
              </Text>
            </View>
          )}

          {/* Badge ACTIVO (bottom-left, sobre cover) */}
          {active && (
            <View style={styles.travelBadgeActive}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: C.success }} />
              <Text style={[T.micro, { color: '#FFFFFF', fontFamily: F.bold, letterSpacing: 0.4 }]}>
                ACTIVO
              </Text>
            </View>
          )}
        </View>

        {/* BODY */}
        <View style={styles.travelBody}>
          <Text style={[T.h3, { color: C.text }]} numberOfLines={1}>
            {album.name}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: SP.sm, marginTop: 2, flexWrap: 'wrap' }}>
            {dateLabel !== 'Sin límite de fecha' && (
              <Text style={[T.caption, { color: C.textSoft }]}>{dateLabel}</Text>
            )}
            {dateLabel !== 'Sin límite de fecha' && (
              <Text style={[T.caption, { color: C.textFaint }]}>·</Text>
            )}
            <Text style={[T.caption, { color: album.photos === 0 ? C.textFaint : C.textSoft, fontFamily: album.photos === 0 ? F.regular : F.medium }]}>
              {photosLabel}
            </Text>
          </View>
        </View>
      </Animated.View>
    </TouchableOpacity>
  );
}

// Album card compacto para el rail horizontal de Home
// Diseño: cuadrado con cover + name (Newsreader) + meta debajo
function AlbumCardRail({ album, navigation }) {
  const C = useC();
  const styles = useStyles();
  const scaleAnim = React.useRef(new Animated.Value(1)).current;

  const formatPhotoCount = () => {
    if (album.photos === 0) return 'Sin fotos aún';
    return `${album.photos} foto${album.photos !== 1 ? 's' : ''}`;
  };

  const isLive = () => {
    if (!album.dateFilter || !album.startDate || !album.endDate) return false;
    const now = new Date();
    return now >= new Date(album.startDate) && now <= new Date(album.endDate);
  };

  // Gradiente de placeholder cuando no hay cover (basado en emoji/nombre)
  const gradientColors = [
    ['#F4C2A1', '#C66866'],  // warm peach
    ['#A8C5E8', '#5F8FB8'],  // calm blue
    ['#C8A8E8', '#7E5FB8'],  // soft purple
    ['#A8E8C0', '#5FB888'],  // sage
    ['#E8B8A8', '#B86F5F'],  // terracotta
  ];
  const hash = (album.name || '').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const gradient = gradientColors[hash % gradientColors.length];

  return (
    <TouchableOpacity
      activeOpacity={0.92}
      onPressIn={() => Animated.spring(scaleAnim, {toValue: 0.96, useNativeDriver: true}).start()}
      onPressOut={() => Animated.spring(scaleAnim, {toValue: 1, useNativeDriver: true}).start()}
      onPress={() => navigation.navigate('AlbumDetail', {album})}>
      <Animated.View style={[styles.railCard, {transform: [{scale: scaleAnim}]}]}>
        {/* COVER cuadrado */}
        <View style={styles.railCover}>
          {album.cover_url ? (
            <SignedImage path={album.cover_url} style={StyleSheet.absoluteFill} resizeMode="cover" />
          ) : (
            <View style={[StyleSheet.absoluteFill, {backgroundColor: gradient[0], alignItems: 'center', justifyContent: 'center'}]}>
              <View style={{position: 'absolute', bottom: 0, left: 0, right: 0, height: '70%', backgroundColor: gradient[1], opacity: 0.5}} />
              <Text style={{fontSize: 48, opacity: 0.9}}>{album.emoji}</Text>
            </View>
          )}
          {/* Badge EN VIVO si está activo */}
          {isLive() && (
            <View style={styles.railBadgeLive}>
              <View style={styles.railBadgeDot} />
              <Text style={styles.railBadgeText}>EN VIVO</Text>
            </View>
          )}
        </View>
        {/* BODY: name + meta */}
        <View style={styles.railBody}>
          <Text style={styles.railName} numberOfLines={1}>{album.name}</Text>
          <Text style={styles.railMeta} numberOfLines={1}>{formatPhotoCount()}</Text>
        </View>
      </Animated.View>
    </TouchableOpacity>
  );
}

function HomeScreen({ navigation }) {
  const C = useC();
  const styles = useStyles();
  const [albums, setAlbums] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [totalPhotos, setTotalPhotos] = React.useState(0);
  const [usedBytes, setUsedBytes] = React.useState(0);
  const [user, setUser] = React.useState(null);
  const [sharedCount, setSharedCount] = React.useState(0); // álbumes donde otros también colaboran
  const unlocked = useAlbumUnlocked();
  const [unlockModal, setUnlockModal] = React.useState(false);
  const HOME_MAX_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB plan Free
  const fadeAnim = React.useRef(new Animated.Value(0)).current;
  const slideAnim = React.useRef(new Animated.Value(30)).current;

  // ── Saludo según hora del día ─────────────────────────────────────────────
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'BUEN DÍA';
    if (hour < 19) return 'BUENAS TARDES';
    return 'BUENAS NOCHES';
  };
  const getFirstName = () => {
    if (!user) return '';
    const fullName = user.user_metadata?.full_name || user.email?.split('@')[0] || '';
    return fullName.split(' ')[0];
  };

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
      setUser(user);
      // Álbumes propios
      const { data: owned } = await supabase
        .from('albums')
        .select('*')
        .eq('owner_id', user.id)
        .order('created_at', { ascending: false });
      // Álbumes donde el usuario es colaborador (no dueño)
      // ⚠️ Nota: NO usar .neq('albums.owner_id', ...) — PostgREST interpreta
      //    ese string como nombre de columna en album_collaborators → devuelve null.
      //    Hacemos dos queries separadas y deduplicamos en JS.
      const { data: collabRows } = await supabase
        .from('album_collaborators')
        .select('album_id')
        .eq('user_id', user.id);
      let collabAlbums = [];
      if (collabRows && collabRows.length > 0) {
        const ownedIds = new Set((owned || []).map(a => a.id));
        const collabIds = collabRows
          .map(r => r.album_id)
          .filter(id => !ownedIds.has(id));
        if (collabIds.length > 0) {
          const { data: albumData } = await supabase
            .from('albums')
            .select('*')
            .in('id', collabIds);
          collabAlbums = albumData || [];
        }
      }
      const all = [...(owned || []), ...collabAlbums]
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      let normalized = all.map(dbToAlbum);

      // Fix bug "Sin fotos aún": contar fotos REALES por álbum (no confiar en photo_count que puede estar desfasado)
      // También fetch primera foto si no hay cover_url (fallback de auto-cover)
      const albumIds = normalized.map(a => a.id);
      if (albumIds.length > 0) {
        const { data: photosForCount } = await supabase
          .from('photos')
          .select('album_id, storage_path, taken_at')
          .in('album_id', albumIds)
          .order('taken_at', { ascending: true });
        const countMap = {};
        const firstCoverMap = {};
        for (const p of (photosForCount || [])) {
          countMap[p.album_id] = (countMap[p.album_id] || 0) + 1;
          if (!firstCoverMap[p.album_id] && p.storage_path) firstCoverMap[p.album_id] = p.storage_path;
        }
        normalized = normalized.map(a => ({
          ...a,
          photos: countMap[a.id] ?? 0,
          cover_url: a.cover_url || firstCoverMap[a.id] || null,
        }));
      }

      setAlbums(normalized);
      setTotalPhotos(normalized.reduce((sum, a) => sum + (a.photos || 0), 0));
      // "Compartidos" = álbumes que tienen ≥1 colaborador (excluyendo al dueño)
      setSharedCount((collabAlbums || []).length + (owned || []).filter(a => a.collaborators?.length > 0).length);
      // Calcular espacio usado
      const { data: photoSizes } = await supabase
        .from('photos').select('file_size').eq('uploaded_by', user.id);
      if (photoSizes) {
        setUsedBytes(photoSizes.reduce((sum, p) => sum + (p.file_size || 0), 0));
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

  const HomeHeader = () => (
    <Animated.View style={{opacity: fadeAnim, transform: [{translateY: slideAnim}]}}>
      {/* ── Greeting header con avatar ── */}
      <View style={styles.greetingHeader}>
        <View style={{flex: 1}}>
          <Text style={styles.greetingLabel}>{getGreeting()}</Text>
          <View style={{flexDirection: 'row', alignItems: 'baseline', gap: 8}}>
            <Text style={styles.greetingName}>{getFirstName() || 'Hola'}</Text>
            <Text style={{fontSize: 22, color: C.brand}}>★</Text>
          </View>
        </View>
        <TouchableOpacity onPress={() => navigation.navigate('Perfil')} accessibilityLabel="Abrir perfil">
          <UserAvatar
            url={user?.user_metadata?.avatar_url || null}
            name={user?.user_metadata?.full_name}
            email={user?.email}
            size={44}
          />
        </TouchableOpacity>
      </View>

      {/* ── Stats 3 columnas (sin cards, estilo editorial) ── */}
      <View style={styles.statsRowV2}>
        <View style={styles.statCol}>
          <Text style={styles.statVal}>{albums.length}</Text>
          <Text style={styles.statLabelV2}>álbumes</Text>
        </View>
        <View style={[styles.statCol, styles.statColDivider]}>
          <Text style={styles.statVal}>{totalPhotos > 999 ? (totalPhotos/1000).toFixed(1) + 'k' : totalPhotos}</Text>
          <Text style={styles.statLabelV2}>fotos</Text>
        </View>
        <View style={[styles.statCol, styles.statColDivider]}>
          <Text style={styles.statVal}>{sharedCount}</Text>
          <Text style={styles.statLabelV2}>compartidos</Text>
        </View>
      </View>

      {/* Barra compacta de almacenamiento */}
      <View style={{ marginHorizontal: 20, marginBottom: 18 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
          <Text style={{ fontSize: 12, color: C.textFaint, fontFamily: F.regular }}>Almacenamiento</Text>
          <Text style={{ fontSize: 12, color: C.textSoft, fontFamily: F.mono }}>
            {formatBytes(usedBytes)} / 5 GB
          </Text>
        </View>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: C.surface2, overflow: 'hidden' }}>
          <View style={{
            height: 4, borderRadius: 2,
            width: Math.min((usedBytes / HOME_MAX_BYTES) * 100, 100) + '%',
            backgroundColor: usedBytes / HOME_MAX_BYTES > 0.85 ? C.error : C.brand,
          }} />
        </View>
      </View>

      {/* ── Sección "Tus álbumes" + link "Ver todos" (solo si > 6) ── */}
      <View style={styles.sectionTitleRow}>
        <Text style={styles.sectionTitleV2}>Tus álbumes</Text>
        {albums.length > 6 && (
          <TouchableOpacity onPress={() => navigation.navigate('Buscar')}>
            <Text style={styles.sectionLink}>Ver todos →</Text>
          </TouchableOpacity>
        )}
      </View>
    </Animated.View>
  );

  const lockedCount = albums.filter(a => a.isLocked).length;
  const visibleAlbums = unlocked ? albums : albums.filter(a => !a.isLocked);

  return (
    <View style={{ flex: 1 }}>
    <ScrollView
      style={styles.container}
      contentContainerStyle={{paddingBottom: 40}}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor="transparent"
          colors={['transparent']}
          progressBackgroundColor="transparent"
        />
      }>
      <HomeHeader />
      {/* ── Rail horizontal de álbumes ── */}
      {albums.length === 0 ? (
        <Animated.View style={{opacity: fadeAnim, marginHorizontal: 20, backgroundColor: C.surface2, borderRadius: 18, padding: 32, alignItems: 'center', marginBottom: 12}}>
          <Text style={{fontSize: 32, marginBottom: 10}}>📸</Text>
          <Text style={{fontSize: 16, fontFamily: F.display, color: C.text, marginBottom: 6}}>Aún no tienes álbumes</Text>
          <Text style={{fontSize: 13, color: C.textFaint, textAlign: 'center', lineHeight: 18}}>
            Crea tu primer álbum y empieza a capturar momentos automáticamente
          </Text>
        </Animated.View>
      ) : (
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={visibleAlbums.slice(0, 6)}
          keyExtractor={(a) => a.id}
          renderItem={({item}) => <AlbumCardRail album={item} navigation={navigation} />}
          contentContainerStyle={{paddingHorizontal: 20, gap: 12, paddingBottom: 12}}
        />
      )}

      {/* ── Carpeta privada: card para desbloquear / bloquear ── */}
      {lockedCount > 0 && (
        <TouchableOpacity
          onPress={() => { if (unlocked) { AlbumLock.set(false); } else { setUnlockModal(true); } }}
          style={{
            marginHorizontal: 20, marginBottom: 12, padding: 16, borderRadius: 16,
            backgroundColor: C.surface2, flexDirection: 'row', alignItems: 'center', gap: 12,
            borderWidth: 1, borderColor: C.border,
          }}>
          <Text style={{ fontSize: 22 }}>{unlocked ? '🔓' : '🔒'}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontFamily: F.semibold, color: C.text }}>
              {unlocked ? 'Álbumes privados visibles' : 'Álbumes privados'}
            </Text>
            <Text style={{ fontSize: 12, color: C.textFaint, fontFamily: F.regular }}>
              {unlocked
                ? `${lockedCount} álbum${lockedCount !== 1 ? 'es' : ''} · toca para bloquear`
                : `${lockedCount} álbum${lockedCount !== 1 ? 'es' : ''} ocultos · toca para desbloquear`}
            </Text>
          </View>
          <Text style={{ color: C.textFaint, fontSize: 18 }}>›</Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity style={styles.btnPrimary} onPress={() => navigation.navigate('NewAlbum')}>
        <Text style={styles.btnText}>+ Crear nuevo álbum</Text>
      </TouchableOpacity>
    </ScrollView>
    <RefreshLogo refreshing={refreshing} />
    <LockPasswordModal
      visible={unlockModal}
      mode="unlock"
      onClose={() => setUnlockModal(false)}
      onSuccess={() => { setUnlockModal(false); AlbumLock.set(true); }}
    />
    </View>
  );
}

// ─── Slideshow Modal ──────────────────────────────────────────────────────────
function SlideshowModal({ photos, visible, onClose, initialIndex = 0 }) {
  const C = useC();
  const styles = useStyles();
  const [idx, setIdx] = React.useState(initialIndex);
  const [paused, setPaused] = React.useState(false);
  const { width, height } = require('react-native').Dimensions.get('window');
  const INTERVAL = 3500;

  React.useEffect(() => {
    if (visible) { setIdx(initialIndex); setPaused(false); }
  }, [visible]);

  React.useEffect(() => {
    if (paused || !visible || photos.length <= 1) return;
    const timer = setTimeout(() => setIdx(i => (i + 1) % photos.length), INTERVAL);
    return () => clearTimeout(timer);
  }, [idx, paused, visible]);

  if (!visible || photos.length === 0) return null;

  const photo = photos[idx];
  const dots = photos.length <= 30 ? photos : photos.slice(0, 30);

  return (
    <Modal visible={visible} animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {/* Barra superior */}
        <View style={{ position: 'absolute', top: 52, left: 0, right: 0, zIndex: 10, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20 }}>
          <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 14, fontFamily: F.medium, flex: 1 }}>
            {idx + 1} / {photos.length}
          </Text>
          <TouchableOpacity onPress={onClose}
            style={{ backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 6 }}>
            <Text style={{ color: 'white', fontSize: 14, fontFamily: F.medium }}>✕ Salir</Text>
          </TouchableOpacity>
        </View>

        {/* Barra de progreso */}
        <View style={{ position: 'absolute', top: 44, left: 0, right: 0, zIndex: 10, flexDirection: 'row', gap: 3, paddingHorizontal: 20 }}>
          {dots.map((_, i) => (
            <View key={i} style={{ flex: 1, height: 2.5, borderRadius: 2, backgroundColor: i < idx ? 'white' : i === idx ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.3)' }} />
          ))}
        </View>

        {/* Foto */}
        <TouchableOpacity activeOpacity={1} onPress={() => setPaused(p => !p)}
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Image source={{ uri: photo?.public_url }} style={{ width, height }} resizeMode="contain" />
        </TouchableOpacity>

        {/* Controles inferiores */}
        <View style={{ position: 'absolute', bottom: 48, left: 0, right: 0, zIndex: 10, alignItems: 'center', gap: 12 }}>
          {paused && (
            <View style={{ backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 20, paddingHorizontal: 18, paddingVertical: 8 }}>
              <Text style={{ color: 'white', fontSize: 13, fontFamily: F.medium }}>⏸ Pausado — toca para continuar</Text>
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 16 }}>
            <TouchableOpacity
              onPress={() => setIdx(i => (i - 1 + photos.length) % photos.length)}
              style={{ backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 22, paddingHorizontal: 20, paddingVertical: 10 }}>
              <Text style={{ color: 'white', fontSize: 16 }}>‹ Anterior</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setPaused(p => !p)}
              style={{ backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 22, paddingHorizontal: 20, paddingVertical: 10 }}>
              <Text style={{ color: 'white', fontSize: 16 }}>{paused ? '▶ Play' : '⏸ Pausa'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setIdx(i => (i + 1) % photos.length)}
              style={{ backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 22, paddingHorizontal: 20, paddingVertical: 10 }}>
              <Text style={{ color: 'white', fontSize: 16 }}>Siguiente ›</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ─── PhotoCell: memoizado para evitar re-renders de toda la grilla ────────────
// Tamaño de celda del grid — calculado UNA vez (app es portrait-locked), no por
// celda/render. Antes se hacía require()+Dimensions.get dentro del render de cada
// celda, lo que penalizaba mucho el scroll.
const _GRID_SCREEN_W = Dimensions.get('window').width;
const GRID_CELL = (_GRID_SCREEN_W - 40 - 6) / 3; // 20px padding cada lado, 3px gap × 2
const GRID_ROW_H = GRID_CELL + 3; // celda + marginBottom del columnWrapper
// Alturas DETERMINISTAS del timeline → permiten getItemLayout (sin medición al
// vuelo, que es lo que tironeaba el scroll con cientos de filas variables).
const TL_IMG_H = Math.round((_GRID_SCREEN_W - 40) * 3 / 4); // imagen full-width 4:3
const TL_CAPTION_H = 34;        // barra de hora/colaborador (altura fija)
const TL_PHOTO_H = TL_IMG_H + TL_CAPTION_H + 12; // + separación inferior
const TL_HEADER_H = 52;         // separador de fecha

const PhotoCell = React.memo(function PhotoCell({
  photo, index, selectionMode, isSelected, C,
  onPress, onLongPress, isNew,
}) {
  const cellSize = GRID_CELL;
  const [thumbFailed, setThumbFailed] = React.useState(false);
  const thumbUri = usePhotoThumb(photo.storage_path || photo.public_url);
  // Entrada de fotos nuevas: fade + scale-up con stagger (solo si es nueva)
  const enterOpacity = React.useRef(new Animated.Value(isNew ? 0 : 1)).current;
  const enterScale = React.useRef(new Animated.Value(isNew ? 0.92 : 1)).current;
  React.useEffect(() => {
    if (!isNew) return;
    const delay = Math.min(index, 6) * 80;
    Animated.parallel([
      Animated.timing(enterOpacity, { toValue: 1, duration: 420, delay, useNativeDriver: true }),
      Animated.timing(enterScale, { toValue: 1, duration: 420, delay, useNativeDriver: true }),
    ]).start();
  }, []); // eslint-disable-line
  const cell = (
    <TouchableOpacity
      style={[{
        width: cellSize, height: cellSize,
        backgroundColor: C.surface2, borderRadius: 10,
        overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
      }, isSelected && { borderWidth: 3, borderColor: C.brand }]}
      activeOpacity={0.85}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}>
      <ExpoImage
        source={thumbFailed ? { uri: photo.public_url } : (thumbUri ? { uri: thumbUri } : null)}
        style={{ width: '100%', height: '100%', borderRadius: 8, opacity: selectionMode && !isSelected ? 0.5 : 1 }}
        contentFit="cover"
        cachePolicy="memory-disk"
        recyclingKey={photo.id}
        transition={0}
        onError={() => { if (!thumbFailed) setThumbFailed(true); }}
      />
      {/* Overlay video */}
      {(photo.media_type === 'video' || isVideoFile(photo.public_url)) && !selectionMode && (
        <View style={{position:'absolute', top:0, left:0, right:0, bottom:0, alignItems:'center', justifyContent:'center', borderRadius:8}}>
          <View style={{backgroundColor:'rgba(0,0,0,0.5)', borderRadius:18, width:34, height:34, alignItems:'center', justifyContent:'center'}}>
            <Text style={{fontSize:14, color:'white'}}>▶</Text>
          </View>
        </View>
      )}
      {/* Checkmark cuando está seleccionada */}
      {selectionMode && (
        <View style={{
          position: 'absolute', top: 6, right: 6,
          width: 22, height: 22, borderRadius: 11,
          backgroundColor: isSelected ? C.brand : 'rgba(255,255,255,0.85)',
          borderWidth: isSelected ? 0 : 1.5, borderColor: C.brand,
          alignItems: 'center', justifyContent: 'center',
        }}>
          {isSelected && <Text style={{color: 'white', fontSize: 12, fontFamily: F.bold}}>✓</Text>}
        </View>
      )}
      {/* Overlay con fecha */}
      {photo.taken_at && !selectionMode && (
        <View style={{
          position: 'absolute', bottom: 0, left: 0, right: 0,
          backgroundColor: 'rgba(0,0,0,0.45)',
          paddingHorizontal: 5, paddingVertical: 3,
          borderBottomLeftRadius: 8, borderBottomRightRadius: 8,
        }}>
          <Text style={{ color: 'white', fontSize: 9, fontFamily: F.bold }}>
            {new Date(photo.taken_at).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' })}
            {' '}
            {new Date(photo.taken_at).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
  // Solo envolvemos en Animated.View las fotos nuevas (animación de entrada).
  // Las ya existentes (la gran mayoría al scrollear) evitan ese overhead.
  if (!isNew) return cell;
  return (
    <Animated.View style={{ opacity: enterOpacity, transform: [{ scale: enterScale }] }}>
      {cell}
    </Animated.View>
  );
});

// Celda del timeline — memoizada y de altura fija (TL_PHOTO_H) → scroll fluido.
// Recibe props primitivas (isSelected, uploaderName) y callbacks estables, así
// React.memo evita re-renders innecesarios al scrollear.
const TimelineCell = React.memo(function TimelineCell({ photo, isSelected, selectionMode, uploaderName, C, onOpen, onLong }) {
  const thumbUri = usePhotoThumb(photo.storage_path || photo.public_url);
  const [thumbFailed, setThumbFailed] = React.useState(false);
  return (
    <View style={{ height: TL_PHOTO_H, paddingBottom: 12 }}>
      <TouchableOpacity
        style={{ flex: 1, marginHorizontal: 20, borderRadius: 14, overflow: 'hidden', ...C.shadowSm }}
        activeOpacity={0.92}
        onPress={() => onOpen(photo)}
        onLongPress={() => onLong(photo.id)}
      >
        <ExpoImage
          source={thumbFailed ? { uri: photo.public_url } : (thumbUri ? { uri: thumbUri } : null)}
          style={{ width: '100%', height: TL_IMG_H, backgroundColor: C.surface2 }}
          contentFit="cover"
          cachePolicy="memory-disk"
          recyclingKey={photo.id}
          transition={0}
          onError={() => { if (!thumbFailed) setThumbFailed(true); }}
        />
        {selectionMode && (
          <View style={{
            position: 'absolute', top: 8, right: 8, width: 24, height: 24, borderRadius: 12,
            backgroundColor: isSelected ? C.brand : 'rgba(255,255,255,0.7)',
            borderWidth: 2, borderColor: isSelected ? C.brand : 'white',
            alignItems: 'center', justifyContent: 'center',
          }}>
            {isSelected && <Text style={{ color: 'white', fontSize: 13, fontFamily: F.bold }}>✓</Text>}
          </View>
        )}
        <View style={{ height: TL_CAPTION_H, justifyContent: 'center', paddingHorizontal: 12, backgroundColor: C.surface }}>
          <Text style={{ fontSize: 12, color: C.textFaint, fontFamily: F.regular }} numberOfLines={1}>
            {photo.taken_at ? new Date(photo.taken_at).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' }) : ''}
            {uploaderName ? '  ·  ' + uploaderName : ''}
          </Text>
        </View>
      </TouchableOpacity>
    </View>
  );
});

// ─── Paginación de fotos de un álbum ──────────────────────────────────────────
// Una página de fotos, más nuevas primero. La usan la grilla del álbum
// (AlbumDetailScreen) y el visor (PhotoDetailScreen): misma consulta y mismo
// orden, para que el visor continúe exactamente donde quedó la grilla.
const ALBUM_PAGE_SIZE = 30;
const queryAlbumPhotosPage = (albumId, from, selectOptions) =>
  supabase
    .from('photos')
    .select('*', selectOptions)
    .eq('album_id', albumId)
    .order('taken_at', { ascending: false })
    .range(from, from + ALBUM_PAGE_SIZE - 1);

function AlbumDetailScreen({ route, navigation }) {
  const C = useC();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { album } = route.params;
  const collaborators = album.collaborators || [];
  const [photos, setPhotos] = React.useState([]);
  const [loadingPhotos, setLoadingPhotos] = React.useState(true);
  const [photoCount, setPhotoCount] = React.useState(album.photos ?? 0);
  const [autoUpload, setAutoUpload] = React.useState(album.auto_upload !== false);
  const [isActive, setIsActive] = React.useState(album.isActive !== false);
  const [uploadPaused, setUploadPaused] = React.useState(false);
  const [myRole, setMyRole] = React.useState(null); // 'owner' | 'editor' | 'collab' | 'view'
  const [currentUserId, setCurrentUserId] = React.useState(null);
  const [deleting, setDeleting] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [uploaderMap, setUploaderMap] = React.useState({});
  // Colaboradores completos con user_id + nombre (para mostrar avatars y poder eliminar)
  const [fullCollaborators, setFullCollaborators] = React.useState([]);
  // Ref siempre actualizada para evitar stale closure en callbacks de Supabase Realtime
  const uploaderMapRef = React.useRef({});
  const [showSlideshow, setShowSlideshow] = React.useState(false);
  const [page, setPage] = React.useState(0);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [hasMore, setHasMore] = React.useState(false);
  const PAGE_SIZE = ALBUM_PAGE_SIZE;
  // ── Selección múltiple ────────────────────────────────────────────────────────
  const [selectedPhotos, setSelectedPhotos] = React.useState(new Set());
  const [selectionMode, setSelectionMode] = React.useState(false);
  const [batchDeleting, setBatchDeleting] = React.useState(false);
  const [batchDownloading, setBatchDownloading] = React.useState(false);
  // ── Vista timeline / cuadrícula ───────────────────────────────────────────────
  const [viewMode, setViewMode] = React.useState('grid'); // 'grid' | 'timeline'
  // ── Descargar todo el álbum ───────────────────────────────────────────────────
  const [downloadingAll, setDownloadingAll] = React.useState(false);
  // ── Tomar foto con la cámara ──────────────────────────────────────────────────
  const [takingPhoto, setTakingPhoto] = React.useState(false);
  // ── Real-time: "alguien está subiendo" ────────────────────────────────────────
  const [rtBanner, setRtBanner] = React.useState(null); // {name, count}
  const rtBannerTimer = React.useRef(null);
  // ── Animación: zona ──────────────────────────────────────────────────────────
  const [isUserInZone, setIsUserInZone] = React.useState(false);
  const [zoneToastVisible, setZoneToastVisible] = React.useState(false);
  const [zoneToastConfig, setZoneToastConfig] = React.useState({ message: '', dotColor: '#7EB88E' });
  const prevInZoneRef = React.useRef(null);
  const haloScale = React.useRef(new Animated.Value(1)).current;
  const haloOpacity = React.useRef(new Animated.Value(0)).current;
  const haloLoopRef = React.useRef(null);
  const dotColor = React.useRef(new Animated.Value(0)).current; // 0 = fuera de zona, 1 = en zona
  // Fotos recién llegadas (para animar su entrada en la grilla)
  const [recentlyAddedIds, setRecentlyAddedIds] = React.useState(() => new Set());
  // Modo captura rápida: cámara que se reabre sola, sube cada foto al instante
  const [quickCapture, setQuickCapture] = React.useState(false);
  const [camUploadCount, setCamUploadCount] = React.useState(0);

  // Cuenta regresiva del álbum
  const daysRemaining = React.useMemo(() => {
    if (!album.endDate) return null;
    const end = new Date(album.endDate);
    end.setHours(23, 59, 59, 999);
    // Días de calendario restantes: 0 = último día, 1 = cierra mañana
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diff = Math.floor((end - today) / (1000 * 60 * 60 * 24));
    return diff;
  }, [album.endDate]);
  const isAlbumClosed = daysRemaining !== null && daysRemaining < 0;

  const onRefresh = async () => {
    setRefreshing(true);
    setPage(0);
    setHasMore(false);
    await loadPhotos();
    setRefreshing(false);
  };

  const toggleAutoUpload = async (val) => {
    setAutoUpload(val);
    await supabase.from('albums').update({ auto_upload: val }).eq('id', album.id);
  };

  // Captura rápida — preferencia local por álbum (no toca la BD)
  React.useEffect(() => {
    AsyncStorage.getItem('quickCapture:' + album.id)
      .then(v => { if (v === 'true') setQuickCapture(true); })
      .catch(() => {});
  }, [album.id]);

  const toggleQuickCapture = async (val) => {
    setQuickCapture(val);
    try { await AsyncStorage.setItem('quickCapture:' + album.id, val ? 'true' : 'false'); } catch (e) {}
  };

  const toggleAlbumActive = async (val) => {
    setIsActive(val);
    await supabase.from('albums').update({ is_active: val }).eq('id', album.id);
  };

  const toggleMyUploadPaused = async (val) => {
    setUploadPaused(val);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from('album_collaborators')
      .update({ upload_paused: val })
      .eq('album_id', album.id)
      .eq('user_id', user.id);
  };

  // Carga la lista completa de colaboradores con sus perfiles
  const loadFullCollaborators = async () => {
    const { data: rows } = await supabase
      .from('album_collaborators')
      .select('user_id')
      .eq('album_id', album.id);
    if (!rows?.length) { setFullCollaborators([]); return; }
    const userIds = rows.map(r => r.user_id);
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, full_name, email, avatar_url')
      .in('id', userIds);
    const list = (profiles || []).map(p => {
      const name = p.full_name || p.email?.split('@')[0] || 'Usuario';
      return {
        userId: p.id,
        name,
        email: p.email,
        avatar_url: p.avatar_url,
        initials: getInitials(name, p.email),
      };
    });
    setFullCollaborators(list);
  };

  // Eliminar un colaborador del álbum (solo el owner puede)
  const removeCollaborator = (collab) => {
    if (currentUserId !== album.ownerId) return;
    Alert.alert(
      `Quitar a ${collab.name}`,
      `¿Eliminar a ${collab.name} de "${album.name}"? Ya no podrá subir fotos ni ver el álbum.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Quitar del álbum',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase
              .from('album_collaborators')
              .delete()
              .eq('album_id', album.id)
              .eq('user_id', collab.userId);
            if (error) {
              Alert.alert('Error', error.message);
            } else {
              setFullCollaborators(prev => prev.filter(c => c.userId !== collab.userId));
            }
          },
        },
      ]
    );
  };

  // ── Mover fotos entre álbumes ──────────────────────────────────────────────
  const [showMoveModal, setShowMoveModal] = React.useState(false);
  const [moveAlbums, setMoveAlbums] = React.useState([]);
  const [loadingMoveAlbums, setLoadingMoveAlbums] = React.useState(false);
  const [batchMoving, setBatchMoving] = React.useState(false);

  const openMoveModal = async () => {
    setLoadingMoveAlbums(true);
    setShowMoveModal(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setLoadingMoveAlbums(false); return; }
    // Álbumes donde el usuario es miembro, excepto el actual
    const { data } = await supabase
      .from('album_collaborators')
      .select('album_id, albums(id, name, emoji)')
      .eq('user_id', user.id)
      .neq('album_id', album.id);
    const list = (data || [])
      .map(r => r.albums)
      .filter(Boolean)
      .filter((a, i, arr) => arr.findIndex(x => x.id === a.id) === i); // dedup
    setMoveAlbums(list);
    setLoadingMoveAlbums(false);
  };

  const batchMovePhotos = async (targetAlbum) => {
    if (selectedPhotos.size === 0) return;
    if (!currentUserId) return;
    setBatchMoving(true);
    const ids = [...selectedPhotos];
    // .eq('uploaded_by', currentUserId) garantiza que solo el autor de cada foto
    // puede moverla — la RLS es la última línea de defensa, pero este filtro
    // evita que un colaborador mueva fotos ajenas incluso si RLS fallara.
    const { error, count } = await supabase.from('photos')
      .update({ album_id: targetAlbum.id })
      .in('id', ids)
      .eq('uploaded_by', currentUserId)
      .select('id', { count: 'exact', head: true });
    if (!error) {
      setPhotos(prev => prev.filter(p => !selectedPhotos.has(p.id)));
      setPhotoCount(prev => Math.max(0, prev - ids.length));
    }
    setBatchMoving(false);
    setShowMoveModal(false);
    exitSelectionMode();
    Alert.alert('✅ Movidas', `${ids.length} foto${ids.length !== 1 ? 's' : ''} movida${ids.length !== 1 ? 's' : ''} a "${targetAlbum.name}".`);
  };

  // ── Selección múltiple: helpers ────────────────────────────────────────────
  const toggleSelectPhoto = (photoId) => {
    setSelectedPhotos(prev => {
      const next = new Set(prev);
      if (next.has(photoId)) next.delete(photoId); else next.add(photoId);
      return next;
    });
  };

  const enterSelectionMode = (photoId) => {
    setSelectionMode(true);
    setSelectedPhotos(new Set([photoId]));
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedPhotos(new Set());
  };

  const batchDeletePhotos = async () => {
    if (selectedPhotos.size === 0) return;
    Alert.alert(
      `Eliminar ${selectedPhotos.size} foto${selectedPhotos.size !== 1 ? 's' : ''}`,
      'Esta acción no se puede deshacer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Eliminar', style: 'destructive', onPress: async () => {
          setBatchDeleting(true);
          const ids = [...selectedPhotos];
          // Eliminar filas de la tabla
          await supabase.from('photos').delete().in('id', ids);
          // Eliminar del storage (best-effort)
          for (const id of ids) {
            const photo = photos.find(p => p.id === id);
            if (photo?.storage_path) {
              supabase.storage.from('photos').remove([photo.storage_path]).catch(() => {});
            }
          }
          setPhotos(prev => prev.filter(p => !selectedPhotos.has(p.id)));
          setPhotoCount(prev => Math.max(0, prev - ids.length));
          setBatchDeleting(false);
          exitSelectionMode();
        }},
      ]
    );
  };

  const batchDownloadPhotos = async () => {
    if (selectedPhotos.size === 0) return;
    setBatchDownloading(true);
    const { status: perm } = await MediaLibrary.requestPermissionsAsync();
    if (perm !== 'granted') {
      Alert.alert('Permiso denegado', 'Activa el acceso a la galería en Configuración.');
      setBatchDownloading(false);
      return;
    }
    let saved = 0;
    for (const id of selectedPhotos) {
      const photo = photos.find(p => p.id === id);
      if (!photo?.public_url) continue;
      try {
        if (isVideoFile(photo.public_url)) {
          // Videos: FileSystem.downloadAsync con verificación de status HTTP
          const ext = photo.public_url.split('?')[0].split('.').pop() || 'mp4';
          const cacheUri = FileSystem.cacheDirectory + `alboom_${photo.id}.${ext}`;
          const dl = await FileSystem.downloadAsync(photo.public_url, cacheUri);
          if (dl.status === 200) {
            await MediaLibrary.saveToLibraryAsync(dl.uri);
            saved++;
          }
          FileSystem.deleteAsync(cacheUri, { idempotent: true }).catch(() => {});
        } else {
          // Imágenes: ImageManipulator maneja redirects CDN correctamente
          // (mismo patrón que saveToGallery en PhotoDetailScreen, que funciona)
          const result = await ImageManipulator.manipulateAsync(
            photo.public_url, [], { format: ImageManipulator.SaveFormat.JPEG }
          );
          await MediaLibrary.saveToLibraryAsync(result.uri);
          saved++;
        }
      } catch (e) {
        console.log('Error descargando foto:', e);
      }
    }
    setBatchDownloading(false);
    exitSelectionMode();
    Alert.alert('✅ Descargadas', `${saved} foto${saved !== 1 ? 's' : ''} guardada${saved !== 1 ? 's' : ''} en tu galería.`);
  };

  // ── Descargar todo el álbum ────────────────────────────────────────────────
  const downloadAllPhotos = async () => {
    const { status } = await MediaLibrary.requestPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permiso denegado', 'Activa el acceso a la galería en Configuración.');
      return;
    }
    setDownloadingAll(true);
    const { data: rawPhotos } = await supabase
      .from('photos').select('id, public_url, storage_path').eq('album_id', album.id);
    const allPhotos = await withSignedPhotoUrls(rawPhotos);
    if (!allPhotos?.length) {
      setDownloadingAll(false);
      Alert.alert('Sin fotos', 'No hay fotos en este álbum todavía.');
      return;
    }
    let saved = 0;
    for (const photo of allPhotos) {
      if (!photo.public_url) continue;
      try {
        if (isVideoFile(photo.public_url)) {
          const ext = photo.public_url.split('?')[0].split('.').pop() || 'mp4';
          const cacheUri = FileSystem.cacheDirectory + `alboom_${photo.id}.${ext}`;
          const dl = await FileSystem.downloadAsync(photo.public_url, cacheUri);
          if (dl.status === 200) {
            await MediaLibrary.saveToLibraryAsync(dl.uri);
            saved++;
          }
          FileSystem.deleteAsync(cacheUri, { idempotent: true }).catch(() => {});
        } else {
          const result = await ImageManipulator.manipulateAsync(
            photo.public_url, [], { format: ImageManipulator.SaveFormat.JPEG }
          );
          await MediaLibrary.saveToLibraryAsync(result.uri);
          saved++;
        }
      } catch (e) {
        console.log('Error descargando foto:', e);
      }
    }
    setDownloadingAll(false);
    Alert.alert('✅ Descargadas', `${saved} de ${allPhotos.length} foto${allPhotos.length !== 1 ? 's' : ''} guardadas en tu galería.`);
  };

  // ── Tomar foto con la cámara y subirla al álbum ────────────────────────────
  // Sube un asset de cámara al álbum: comprime, sube a storage, inserta y notifica.
  const uploadCameraAsset = async (asset) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Sin sesión');
    const fileName = `${Date.now()}_cam.jpg`;
    const path = `${album.id}/${user.id}/${fileName}`;
    const manipResult = await ImageManipulator.manipulateAsync(
      asset.uri, [], { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG }
    );
    const arrayBuffer = await fetch(manipResult.uri).then(r => r.arrayBuffer());
    const { error: uploadError } = await supabase.storage
      .from('alubum-photos')
      .upload(path, arrayBuffer, { contentType: 'image/jpeg', upsert: false });
    if (uploadError) throw uploadError;
    const { data: { publicUrl } } = supabase.storage.from('alubum-photos').getPublicUrl(path);
    const { error: insertError } = await supabase.from('photos').insert({
      album_id: album.id,
      uploaded_by: user.id,
      storage_path: path,
      public_url: publicUrl,
      file_size: Math.round(arrayBuffer.byteLength),
      taken_at: new Date().toISOString(),
    });
    if (insertError) throw insertError;
    notifyAlbumCollaborators(
      album.id, user.id,
      `📸 ${album.emoji} ${album.name}`,
      `Nueva foto tomada desde la cámara`,
      { albumId: album.id }
    ).catch(() => {});
  };

  const launchCamera = () =>
    ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.85,
      allowsEditing: false,
    });

  const takePhotoAndUpload = async () => {
    if (isAlbumClosed) {
      Alert.alert('Álbum cerrado', 'Este álbum ya no acepta fotos nuevas.');
      return;
    }
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permiso denegado', 'Activa el acceso a la cámara en Configuración.');
      return;
    }

    // ── Modo captura rápida: la cámara se reabre sola tras cada foto ──────────
    if (quickCapture) {
      if (albumHasZone(album) && !isUserInZone) {
        Alert.alert(
          'Fuera de la zona',
          'Acércate a la zona del álbum para usar la captura rápida.'
        );
        return;
      }
      while (true) {
        const result = await launchCamera();
        if (result.canceled) break;
        const asset = result.assets[0];
        setCamUploadCount(c => c + 1);
        uploadCameraAsset(asset)
          .then(() => loadPhotos())
          .catch(e => Alert.alert('Error', 'No se pudo subir una foto: ' + (e.message || e)))
          .finally(() => setCamUploadCount(c => Math.max(0, c - 1)));
      }
      return;
    }

    // ── Modo normal: una foto con confirmación ───────────────────────────────
    const result = await launchCamera();
    if (result.canceled) return;
    setTakingPhoto(true);
    try {
      await uploadCameraAsset(result.assets[0]);
      await loadPhotos();
      Alert.alert('✅ Foto subida', 'Tu foto se guardó en el álbum correctamente.');
    } catch (e) {
      Alert.alert('Error', 'No se pudo subir la foto: ' + (e.message || e));
    }
    setTakingPhoto(false);
  };

  const deleteAlbum = () => {
    Alert.alert(
      'Eliminar álbum',
      '¿Estás seguro? Se eliminarán todas las fotos permanentemente y no se puede deshacer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              // 1. Eliminar archivos de Storage (carpetas por user_id dentro del album)
              const { data: folders } = await supabase.storage
                .from('alubum-photos')
                .list(album.id);
              if (folders && folders.length > 0) {
                for (const folder of folders) {
                  const { data: files } = await supabase.storage
                    .from('alubum-photos')
                    .list(album.id + '/' + folder.name);
                  if (files && files.length > 0) {
                    const paths = files.map(f => album.id + '/' + folder.name + '/' + f.name);
                    await supabase.storage.from('alubum-photos').remove(paths);
                  }
                }
              }
              // 2. Eliminar registros de fotos
              await supabase.from('photos').delete().eq('album_id', album.id);
              // 3. Eliminar colaboradores
              await supabase.from('album_collaborators').delete().eq('album_id', album.id);
              // 4. Eliminar notificaciones del álbum
              await supabase.from('notifications').delete().eq('data->>album_id', album.id);
              // 5. Eliminar el álbum
              const { error } = await supabase.from('albums').delete().eq('id', album.id);
              if (error) throw error;
              navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
            } catch (e) {
              console.log('Error eliminando álbum:', e);
              Alert.alert('Error', 'No se pudo eliminar el álbum. Intenta de nuevo.');
              setDeleting(false);
            }
          },
        },
      ]
    );
  };

  React.useEffect(() => {
    loadPhotos();
    let myUserId = null;
    // Función async extraída para evitar mezcla de .then() con async/await
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      myUserId = user.id;
      setCurrentUserId(user.id);
      if (user.id === album.ownerId) {
        setMyRole('owner');
      } else {
        const { data: collab } = await supabase
          .from('album_collaborators')
          .select('upload_paused, role')
          .eq('album_id', album.id)
          .eq('user_id', user.id)
          .maybeSingle();
        if (collab) {
          setUploadPaused(collab.upload_paused === true);
          setMyRole(normalizeRole(collab.role));
        }
      }
      // Cargar lista completa de colaboradores con perfiles (para avatars + eliminar)
      await loadFullCollaborators();
    })();

    // ── Real-time: detectar fotos nuevas de otros colaboradores ──────────────
    const channel = supabase
      .channel('album-rt-' + album.id)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'photos',
        filter: `album_id=eq.${album.id}`,
      }, async (payload) => {
        const newPhoto = payload.new;
        // Si la foto la subió otro usuario, mostrar banner y agregar a la lista
        if (newPhoto.uploaded_by && newPhoto.uploaded_by !== myUserId) {
          // Obtener nombre del uploader
          const { data: prof } = await supabase.from('profiles')
            .select('full_name, email').eq('id', newPhoto.uploaded_by).single();
          const uploaderName = prof?.full_name || prof?.email?.split('@')[0] || 'Un colaborador';
          setRtBanner(prev => ({
            name: uploaderName,
            count: (prev?.name === uploaderName ? (prev.count ?? 1) + 1 : 1),
          }));
          clearTimeout(rtBannerTimer.current);
          rtBannerTimer.current = setTimeout(() => setRtBanner(null), 5000);
          // Agregar foto al principio de la lista local (con URL firmada)
          const rtSigned = await signOne(newPhoto.storage_path || newPhoto.public_url);
          setPhotos(prev => [rtSigned ? { ...newPhoto, public_url: rtSigned } : newPhoto, ...prev]);
          setPhotoCount(prev => prev + 1);
          // Marcar como recién llegada para animar su entrada
          setRecentlyAddedIds(prev => { const n = new Set(prev); n.add(newPhoto.id); return n; });
          setTimeout(() => setRecentlyAddedIds(prev => {
            const n = new Set(prev); n.delete(newPhoto.id); return n;
          }), 2200);
          await mergeUploaderProfiles([newPhoto]);
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
      clearTimeout(rtBannerTimer.current);
    };
  }, []);

  // Pulso del halo cuando el usuario está en zona
  React.useEffect(() => {
    // Dot: blanco en zona, gris al salir (fade 240ms)
    Animated.timing(dotColor, {
      toValue: isUserInZone ? 1 : 0,
      duration: 240,
      useNativeDriver: false,
    }).start();
    if (isUserInZone) {
      haloScale.setValue(1);
      haloOpacity.setValue(0.6);
      const loop = Animated.loop(
        Animated.parallel([
          Animated.timing(haloScale, { toValue: 2.5, duration: 1200, useNativeDriver: true }),
          Animated.timing(haloOpacity, { toValue: 0, duration: 1200, useNativeDriver: true }),
        ])
      );
      haloLoopRef.current = loop;
      loop.start();
    } else {
      haloLoopRef.current?.stop();
      Animated.parallel([
        Animated.timing(haloScale, { toValue: 1, duration: 240, useNativeDriver: true }),
        Animated.timing(haloOpacity, { toValue: 0, duration: 240, useNativeDriver: true }),
      ]).start();
    }
    return () => haloLoopRef.current?.stop();
  }, [isUserInZone]);

  // Detecta entrada/salida de zona en foreground
  React.useEffect(() => {
    if (!albumHasZone(album)) return;
    let sub;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return;
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, distanceInterval: 30 },
        ({ coords }) => {
          const inZone = isInZone(coords, album);
          setIsUserInZone(inZone);
          if (prevInZoneRef.current === null) { prevInZoneRef.current = inZone; return; }
          if (!prevInZoneRef.current && inZone) {
            setZoneToastConfig({ message: 'ESTÁS EN ZONA', dotColor: '#7EB88E' });
            setZoneToastVisible(true);
          } else if (prevInZoneRef.current && !inZone) {
            setZoneToastConfig({ message: 'SALISTE DE LA ZONA', dotColor: '#8A807A' });
            setZoneToastVisible(true);
          }
          prevInZoneRef.current = inZone;
        }
      );
    })();
    return () => sub?.remove();
  }, [album.id]);

  // Carga perfiles de uploaders y los fusiona en el mapa existente
  // Usa uploaderMapRef para el check de "ya cargado" y evitar stale closure
  const mergeUploaderProfiles = async (newPhotos) => {
    const newIds = newPhotos.map(p => p.uploaded_by).filter(Boolean);
    // Usar el ref (siempre fresco) para filtrar IDs ya cargados
    const missingIds = [...new Set(newIds)].filter(id => !uploaderMapRef.current[id]);
    if (missingIds.length === 0) return;
    const { data: profiles } = await supabase
      .from('profiles').select('id, full_name, email').in('id', missingIds);
    if (profiles) {
      setUploaderMap(prev => {
        const updated = { ...prev };
        for (const p of profiles) updated[p.id] = p.full_name || p.email?.split('@')[0] || 'Colaborador';
        // Mantener el ref sincronizado
        uploaderMapRef.current = updated;
        return updated;
      });
    }
  };

  // Carga inicial (page 0) — resetea todo
  const loadPhotos = async () => {
    setLoadingPhotos(true);
    try {
      const { data, error, count } = await queryAlbumPhotosPage(album.id, 0, { count: 'exact' });
      if (!error && data) {
        const signed = await withSignedPhotoUrls(data);
        setPhotos(signed);
        setPhotoCount(count ?? data.length);
        setPage(1);
        setHasMore(data.length === PAGE_SIZE);
        await mergeUploaderProfiles(signed);
      }
    } catch (e) {
      console.log('Error cargando fotos del album:', e);
    }
    setLoadingPhotos(false);
  };

  // Carga siguiente página y la agrega al array existente
  const loadMorePhotos = async () => {
    if (loadingMore || !hasMore || loadingPhotos) return;
    setLoadingMore(true);
    try {
      const from = page * PAGE_SIZE;
      const { data, error } = await queryAlbumPhotosPage(album.id, from);
      if (!error && data) {
        const signed = await withSignedPhotoUrls(data);
        setPhotos(prev => [...prev, ...signed]);
        setPage(prev => prev + 1);
        setHasMore(data.length === PAGE_SIZE);
        await mergeUploaderProfiles(signed);
      }
    } catch (e) {
      console.log('Error cargando más fotos:', e);
    }
    setLoadingMore(false);
  };

  const filteredPhotos = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return photos;
    return photos.filter(p => {
      const name = (uploaderMap[p.uploaded_by] || '').toLowerCase();
      const dateStr = p.taken_at ? new Date(p.taken_at).toLocaleDateString('es-CL') : '';
      return name.includes(q) || dateStr.includes(q);
    });
  }, [photos, searchQuery, uploaderMap]);

  // Datos enriquecidos para la vista timeline: intercala separadores de fecha
  const timelineData = React.useMemo(() => {
    if (viewMode !== 'timeline') return filteredPhotos;
    const sorted = [...filteredPhotos].sort((a, b) =>
      new Date(b.taken_at || b.created_at) - new Date(a.taken_at || a.created_at)
    );
    const result = [];
    let lastDay = null;
    for (const photo of sorted) {
      const day = (photo.taken_at || photo.created_at || '').slice(0, 10);
      if (day !== lastDay) {
        result.push({ type: 'date_header', id: 'h_' + day, date: day });
        lastDay = day;
      }
      result.push({ ...photo, type: 'photo' });
    }
    return result;
  }, [filteredPhotos, viewMode]);

  // Mapa id→índice precomputado UNA vez. Antes el timeline hacía
  // filteredPhotos.findIndex() en CADA celda y CADA render (O(n) por celda →
  // O(n²) al scrollear), lo que trababa el scroll incluso en gama alta.
  const photoIndexById = React.useMemo(() => {
    const m = new Map();
    filteredPhotos.forEach((p, i) => m.set(p.id, i));
    return m;
  }, [filteredPhotos]);

  // Offsets precomputados del timeline (alturas deterministas) → getItemLayout
  // sin medición al vuelo. Es lo que faltaba para que el scroll del timeline
  // con cientos de filas variables sea fluido.
  const timelineLayout = React.useMemo(() => {
    if (viewMode !== 'timeline') return null;
    let offset = 0;
    const arr = new Array(timelineData.length);
    for (let i = 0; i < timelineData.length; i++) {
      const h = timelineData[i].type === 'date_header' ? TL_HEADER_H : TL_PHOTO_H;
      arr[i] = { length: h, offset };
      offset += h;
    }
    return arr;
  }, [timelineData, viewMode]);

  const formatDateRange = () => {
    if (!album.startDate || !album.endDate) return '';
    const opts = { day: 'numeric', month: 'short' };
    const from = new Date(album.startDate).toLocaleDateString('es-CL', opts);
    const to = new Date(album.endDate).toLocaleDateString('es-CL', opts);
    return from === to ? from : `${from} — ${to}`;
  };

  const isInDateRange = () => {
    const now = new Date();
    return album.startDate && album.endDate && now >= new Date(album.startDate) && now <= new Date(album.endDate);
  };

  const formatPhotoDate = (iso) => {
    if (!iso) return '';
    return new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  // Callbacks estables (no cambian al scrollear) → React.memo del TimelineCell es efectivo.
  const openPhoto = React.useCallback((item) => {
    if (selectionMode) { toggleSelectPhoto(item.id); }
    else { navigation.navigate('PhotoDetail', { photo: item, photos: filteredPhotos, initialIndex: photoIndexById.get(item.id) ?? 0, totalCount: filteredPhotos.length === photos.length ? photoCount : undefined }); }
  }, [selectionMode, filteredPhotos, photoIndexById, navigation]);
  const longPressPhoto = React.useCallback((id) => enterSelectionMode(id), []);

  // Renderiza cada ítem de la grilla o del timeline
  const renderPhotoItem = React.useCallback(({ item, index }) => {
    if (item.type === 'date_header') {
      const dateLabel = item.date
        ? new Date(item.date).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
        : '';
      return (
        <View style={{ height: TL_HEADER_H, paddingHorizontal: 20, paddingTop: 18 }}>
          <Text style={{ fontSize: 13, fontFamily: F.semibold, color: C.textSoft, textTransform: 'capitalize' }}>
            {dateLabel}
          </Text>
          <View style={{ height: 1, backgroundColor: C.border, marginTop: 6 }} />
        </View>
      );
    }
    if (viewMode === 'timeline') {
      return (
        <TimelineCell
          photo={item}
          isSelected={selectedPhotos.has(item.id)}
          selectionMode={selectionMode}
          uploaderName={uploaderMap[item.uploaded_by] || ''}
          C={C}
          onOpen={openPhoto}
          onLong={longPressPhoto}
        />
      );
    }
    return (
      <PhotoCell
        photo={item}
        index={index}
        selectionMode={selectionMode}
        isSelected={selectedPhotos.has(item.id)}
        C={C}
        isNew={recentlyAddedIds.has(item.id)}
        onPress={() => {
          if (selectionMode) { toggleSelectPhoto(item.id); }
          else { navigation.navigate('PhotoDetail', { photo: item, photos: filteredPhotos, initialIndex: index, totalCount: filteredPhotos.length === photos.length ? photoCount : undefined }); }
        }}
        onLongPress={() => enterSelectionMode(item.id)}
      />
    );
  }, [selectionMode, selectedPhotos, filteredPhotos, viewMode, C, uploaderMap, recentlyAddedIds, photoIndexById, openPhoto, longPressPhoto]);  // eslint-disable-line

  // Helpers para el nuevo header
  const getDayLabel = () => {
    const days = ['DOMINGO', 'LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES', 'SÁBADO'];
    const d = album.startDate ? new Date(album.startDate) : new Date();
    return days[d.getDay()];
  };
  // Aplica italic al último (o últimos 2 si empieza con preposición) palabra del nombre
  const renderTitleWithItalic = () => {
    const name = album.name || '';
    const words = name.split(' ');
    if (words.length === 1) return <Text style={styles.albumHeroTitle}>{name}</Text>;
    // Si la penúltima es preposición, italic ambas (ej: "Cumple de Tomi" → "Cumple **de Tomi**")
    const prepositions = ['de', 'del', 'para', 'en', 'con', 'sin', 'a', 'el', 'la', 'los', 'las'];
    const italicStart = prepositions.includes(words[words.length - 2].toLowerCase()) ? words.length - 2 : words.length - 1;
    const regular = words.slice(0, italicStart).join(' ');
    const italic = words.slice(italicStart).join(' ');
    return (
      <Text style={styles.albumHeroTitle}>
        {regular} <Text style={styles.albumHeroTitleItalic}>{italic}</Text>
      </Text>
    );
  };

  // Permisos derivados del rol del usuario en este álbum.
  // Mientras carga (myRole === null) no ocultamos los controles de subida.
  const canUpload = myRole == null ? true : roleCanUpload(myRole);
  const canDownload = roleIsEditor(myRole) || album.allowDownload !== false;

  const AlbumHeader = React.useMemo(() => (
    <View>
      {/* ── HERO CARD pink con título serif ── */}
      <View style={styles.albumHero}>
        {/* Decorative ring rings (subtle) */}
        <View style={styles.albumHeroRing1} pointerEvents="none" />
        <View style={styles.albumHeroRing2} pointerEvents="none" />

        {/* Top row: back + edit (solo owner) + share */}
        <View style={styles.albumHeroTop}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.albumHeroIconBtn} accessibilityLabel="Volver">
            <Text style={{fontSize: 18, color: 'white', fontFamily: F.semibold}}>←</Text>
          </TouchableOpacity>
          <View style={{flex: 1}} />
          {(currentUserId === album.ownerId || myRole === 'editor') && (
            <TouchableOpacity
              onPress={() => navigation.navigate('EditAlbum', {album})}
              style={[styles.albumHeroIconBtn, {marginRight: 8}]}
              accessibilityLabel="Editar álbum">
              <Text style={{fontSize: 16, color: 'white'}}>✏</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={() => navigation.navigate('ShareAlbum', {album})} style={styles.albumHeroIconBtn} accessibilityLabel="Compartir">
            <Text style={{fontSize: 18, color: 'white'}}>↗</Text>
          </TouchableOpacity>
        </View>

        {/* EN VIVO pill si el álbum está activo */}
        {isInDateRange() && (
          <View style={styles.albumLivePill}>
            <View style={{ width: 7, height: 7, justifyContent: 'center', alignItems: 'center' }}>
              {isUserInZone && (
                <Animated.View style={{
                  position: 'absolute', width: 7, height: 7, borderRadius: 3.5,
                  backgroundColor: 'white',
                  opacity: haloOpacity,
                  transform: [{ scale: haloScale }],
                }} />
              )}
              <Animated.View style={[styles.albumLiveDot, {
                backgroundColor: dotColor.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['#8A807A', '#FFFFFF'],
                }),
              }]} />
            </View>
            <Text style={styles.albumLivePillText}>EN VIVO · {photoCount}</Text>
          </View>
        )}

        {/* Title block */}
        <View style={styles.albumTitleBlock}>
          <Text style={styles.albumDayLabel}>{getDayLabel()}</Text>
          {renderTitleWithItalic()}
          <Text style={styles.albumHeroMeta}>
            {photoCount} foto{photoCount !== 1 ? 's' : ''} · {collaborators.length} colaborador{collaborators.length !== 1 ? 'es' : ''}
            {formatDateRange() ? ` · ${formatDateRange()}` : ''}
          </Text>
        </View>
      </View>

      {/* Acciones secundarias (fuera del hero) */}
      <View style={styles.albumActionsRow}>
        <TouchableOpacity onPress={() => navigation.navigate('AlbumStats', {album})} style={styles.albumActionChip}>
          <Text style={styles.albumActionChipText}>Ver estadísticas →</Text>
        </TouchableOpacity>
        {photos.length > 0 && (
          <TouchableOpacity
            onPress={() => setShowSlideshow(true)}
            style={styles.albumActionChip}>
            <Text style={styles.albumActionChipText}>▶ Slideshow</Text>
          </TouchableOpacity>
        )}
        {photos.length > 0 && (
          <TouchableOpacity
            onPress={() => setViewMode(v => v === 'grid' ? 'timeline' : 'grid')}
            style={[styles.albumActionChip, viewMode === 'timeline' && {backgroundColor: C.brand}]}>
            <Text style={[styles.albumActionChipText, viewMode === 'timeline' && {color: 'white'}]}>
              {viewMode === 'timeline' ? '⊞ Cuadrícula' : '≡ Timeline'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Banner álbum cerrado */}
      {isAlbumClosed && (
        <View style={{ marginHorizontal: 20, marginBottom: 12, backgroundColor: C.neutral, borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: C.neutralBorder }}>
          <Text style={{ fontSize: 22 }}>🔒</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14, fontFamily: F.semibold, color: '#374151' }}>Álbum cerrado</Text>
            <Text style={{ fontSize: 12, color: '#6B7280', fontFamily: F.regular, marginTop: 2 }}>
              Cerró el {new Date(album.endDate).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })}. Las fotos siguen disponibles.
            </Text>
          </View>
        </View>
      )}
      {!isAlbumClosed && daysRemaining !== null && daysRemaining <= 7 && daysRemaining >= 0 && (
        <View style={{ marginHorizontal: 20, marginBottom: 12, backgroundColor: daysRemaining <= 1 ? '#FEF2F2' : '#FFFBEB', borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: daysRemaining <= 1 ? '#FCA5A5' : '#FDE68A' }}>
          <Text style={{ fontSize: 22 }}>{daysRemaining <= 1 ? '🚨' : '⏳'}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14, fontFamily: F.semibold, color: daysRemaining <= 1 ? '#DC2626' : '#92400E' }}>
              {daysRemaining === 0 ? '¡Último día!' : daysRemaining === 1 ? 'Cierra mañana' : `Cierra en ${daysRemaining} días`}
            </Text>
            <Text style={{ fontSize: 12, color: daysRemaining <= 1 ? '#B91C1C' : '#78350F', fontFamily: F.regular, marginTop: 2 }}>
              Fecha de cierre: {new Date(album.endDate).toLocaleDateString('es-CL', { day: 'numeric', month: 'long' })}
            </Text>
          </View>
        </View>
      )}

      {/* Barra de búsqueda */}
      {photos.length > 0 && (
        <View style={{ marginHorizontal: 20, marginBottom: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: C.surface, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, gap: 8, ...C.shadowSm }}>
          <Text style={{ fontSize: 15, color: C.textFaint }}>🔍</Text>
          <TextInput
            style={{ flex: 1, fontSize: 14, fontFamily: F.regular, color: C.text }}
            placeholder="Buscar por colaborador o fecha..."
            placeholderTextColor={C.textFaint}
            value={searchQuery}
            onChangeText={setSearchQuery}
            clearButtonMode="while-editing"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Text style={{ color: C.textFaint, fontSize: 16 }}>✕</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Banner real-time: alguien está subiendo */}
      {rtBanner && (
        <View style={{ marginHorizontal: 20, marginBottom: 10, borderRadius: 14, backgroundColor: C.brandLight, borderWidth: 1, borderColor: C.brand, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10 }}>
          <Text style={{fontSize: 20}}>📤</Text>
          <View style={{flex: 1}}>
            <Text style={{fontSize: 13, fontFamily: F.semibold, color: C.brand}}>{rtBanner.name} está subiendo fotos</Text>
            {rtBanner.count > 1 && <Text style={{fontSize: 11, color: C.brand, fontFamily: F.regular}}>{rtBanner.count} fotos nuevas en este álbum</Text>}
          </View>
          <TouchableOpacity onPress={() => setRtBanner(null)} accessibilityLabel="Cerrar aviso">
            <Text style={{fontSize: 16, color: C.brand}}>✕</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Barra de selección múltiple */}
      {selectionMode && (
        <View style={{ marginHorizontal: 20, marginBottom: 6, borderRadius: 14, backgroundColor: C.surface, borderWidth: 1.5, borderColor: C.brand, ...C.shadowSm }}>
          {/* Fila superior: contador + cancelar */}
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingTop: 10, paddingBottom: 8, gap: 8 }}>
            <TouchableOpacity onPress={exitSelectionMode} accessibilityLabel="Cancelar selección" style={{paddingRight: 4}}>
              <Text style={{fontSize: 18, color: C.brand}}>✕</Text>
            </TouchableOpacity>
            <Text style={{flex: 1, fontSize: 14, fontFamily: F.semibold, color: C.text}}>
              {selectedPhotos.size} seleccionada{selectedPhotos.size !== 1 ? 's' : ''}
            </Text>
            {/* Seleccionar todo / ninguno */}
            <TouchableOpacity
              onPress={() => {
                if (selectedPhotos.size === filteredPhotos.length) {
                  exitSelectionMode();
                } else {
                  setSelectionMode(true);
                  setSelectedPhotos(new Set(filteredPhotos.map(p => p.id)));
                }
              }}
              accessibilityLabel="Seleccionar todas las fotos"
              style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: C.brandLight }}>
              <Text style={{ fontSize: 12, fontFamily: F.semibold, color: C.brand }}>
                {selectedPhotos.size === filteredPhotos.length ? 'Ninguna' : 'Todas'}
              </Text>
            </TouchableOpacity>
          </View>
          {/* Fila inferior: acciones */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingBottom: 10 }}>
            {canDownload && (
              <TouchableOpacity onPress={batchDownloadPhotos} disabled={batchDownloading || selectedPhotos.size === 0} accessibilityLabel="Descargar fotos seleccionadas" style={{flex: 1, backgroundColor: C.brandLight, borderRadius: 10, paddingVertical: 7, alignItems: 'center'}}>
                <Text style={{fontSize: 12, fontFamily: F.semibold, color: C.brand}}>{batchDownloading ? '⏳' : '⬇ Descargar'}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={openMoveModal} disabled={batchMoving || selectedPhotos.size === 0} accessibilityLabel="Mover fotos a otro álbum" style={{flex: 1, backgroundColor: C.surface2, borderRadius: 10, paddingVertical: 7, alignItems: 'center'}}>
              <Text style={{fontSize: 12, fontFamily: F.semibold, color: C.text}}>{batchMoving ? '⏳' : '📂 Mover'}</Text>
            </TouchableOpacity>
            {currentUserId === album.ownerId && (
              <TouchableOpacity onPress={batchDeletePhotos} disabled={batchDeleting || selectedPhotos.size === 0} accessibilityLabel="Eliminar fotos seleccionadas" style={{flex: 1, backgroundColor: '#FDECEA', borderRadius: 10, paddingVertical: 7, alignItems: 'center'}}>
                <Text style={{fontSize: 12, fontFamily: F.semibold, color: C.error}}>{batchDeleting ? '⏳' : '🗑 Eliminar'}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      {/* Skeleton mientras cargan las fotos */}
      {loadingPhotos && (
        <View style={[styles.photoGrid, {paddingHorizontal: 20}]}>
          {[...Array(9)].map((_, i) => (
            <SkeletonPulse key={i} style={{width: '31%', aspectRatio: 1, borderRadius: 8}} />
          ))}
        </View>
      )}
    </View>
  ), [album, photoCount, collaborators, C, isAlbumClosed, daysRemaining, photos.length, loadingPhotos,
      isInDateRange, formatDateRange, searchQuery, rtBanner, selectionMode, selectedPhotos.size,
      batchDownloading, batchDeleting, batchMoving, currentUserId, uploadPaused, autoUpload,
      viewMode, setViewMode, isUserInZone, canDownload, myRole]); // eslint-disable-line

  const AlbumFooter = (
    <View>
      {/* Footer de paginación */}
      {loadingMore && (
        <View style={{ paddingVertical: 20, alignItems: 'center', gap: 6 }}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {[0, 1, 2].map(i => <View key={i} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: C.brand, opacity: 0.3 + i * 0.3 }} />)}
          </View>
          <Text style={{ fontSize: 12, color: C.textFaint, fontFamily: F.regular }}>Cargando más fotos...</Text>
        </View>
      )}
      {!loadingMore && !hasMore && photos.length > 0 && (
        <View style={{ paddingVertical: 16, alignItems: 'center' }}>
          <Text style={{ fontSize: 12, color: C.textFaint, fontFamily: F.regular }}>
            {photos.length === photoCount
              ? `✓ ${photoCount} foto${photoCount !== 1 ? 's' : ''} en total`
              : `${photos.length} de ${photoCount} foto${photoCount !== 1 ? 's' : ''}`}
          </Text>
        </View>
      )}

      {/* Colaboradores */}
      <Text style={styles.sectionTitle}>Colaboradores</Text>
      <View style={styles.collaboratorsRow}>
        {fullCollaborators.map((c) => (
          <TouchableOpacity
            key={c.userId}
            onLongPress={() => currentUserId === album.ownerId && removeCollaborator(c)}
            delayLongPress={500}
            accessibilityLabel={`Colaborador ${c.name}${currentUserId === album.ownerId ? ' — mantén presionado para quitar' : ''}`}>
            {c.avatar_url ? (
              <Image source={{uri: c.avatar_url}} style={[styles.avatar, {backgroundColor: C.surface2}]} />
            ) : (
              <View style={styles.avatar}><Text style={styles.avatarText}>{c.initials}</Text></View>
            )}
          </TouchableOpacity>
        ))}
        {(album.allowCollabInvites || currentUserId === album.ownerId) && (
          <TouchableOpacity style={[styles.avatar, styles.avatarAdd]} onPress={() => navigation.navigate('Invite', { album })}>
            <Text style={styles.avatarAddText}>+</Text>
          </TouchableOpacity>
        )}
      </View>
      {currentUserId === album.ownerId && fullCollaborators.length > 0 && (
        <Text style={{fontSize: 11, color: C.textFaint, paddingHorizontal: 22, marginTop: -12, marginBottom: 16, fontFamily: F.regular}}>
          Mantén presionado un avatar para quitarlo del álbum
        </Text>
      )}

      {/* Controles del álbum — solo para quien puede subir */}
      {canUpload && (
      <View style={[styles.configBlock, {marginHorizontal: 20, marginBottom: 12}]}>
        {currentUserId === album.ownerId && (
          <View style={styles.configRow}>
            <View style={{flex:1}}>
              <Text style={[styles.configLabel, {fontSize: 14}]}>Álbum activo</Text>
              <Text style={{fontSize:11, color:C.textFaint, fontFamily:F.regular, marginTop:2}}>
                {isActive ? 'Aceptando fotos de todos' : 'Pausado — nadie puede subir fotos'}
              </Text>
            </View>
            <AppToggle value={isActive} onPress={() => toggleAlbumActive(!isActive)} accessibilityLabel="Activar álbum" />
          </View>
        )}
        {currentUserId && currentUserId !== album.ownerId && (
          <View style={styles.configRow}>
            <View style={{flex:1}}>
              <Text style={[styles.configLabel, {fontSize: 14}]}>Mis subidas</Text>
              <Text style={{fontSize:11, color:C.textFaint, fontFamily:F.regular, marginTop:2}}>
                {uploadPaused ? 'Pausadas — no subirás fotos a este álbum' : 'Activas'}
              </Text>
            </View>
            <AppToggle value={!uploadPaused} onPress={() => toggleMyUploadPaused(!uploadPaused)} accessibilityLabel="Activar subida de fotos" />
          </View>
        )}
        <View style={styles.configRow}>
          <View style={{flex:1}}>
            <Text style={[styles.configLabel, {fontSize: 14}]}>Subida automática</Text>
            <Text style={{fontSize:11, color:C.textFaint, fontFamily:F.regular, marginTop:2}}>
              {autoUpload ? 'Las fotos se suben solas al estar en la zona' : 'Desactivado — usa subida manual'}
            </Text>
          </View>
          <AppToggle value={autoUpload} onPress={() => toggleAutoUpload(!autoUpload)} accessibilityLabel="Activar subida automática" />
        </View>
        <View style={[styles.configRow, {borderBottomWidth: 0}]}>
          <View style={{flex:1}}>
            <Text style={[styles.configLabel, {fontSize: 14}]}>Captura rápida</Text>
            <Text style={{fontSize:11, color:C.textFaint, fontFamily:F.regular, marginTop:2}}>
              {quickCapture
                ? 'La cámara se reabre sola y cada foto sube al instante'
                : 'Desactivado — la cámara toma una foto a la vez'}
            </Text>
          </View>
          <AppToggle value={quickCapture} onPress={() => toggleQuickCapture(!quickCapture)} accessibilityLabel="Activar captura rápida" />
        </View>
      </View>
      )}

      {/* Subida manual */}
      {canUpload && !autoUpload && !isAlbumClosed && (
        <TouchableOpacity style={[styles.btnPrimary, {marginHorizontal: 20, marginBottom: 12}]} onPress={() => navigation.navigate('Subir', { albumId: album.id })}>
          <Text style={styles.btnText}>📤 Subir fotos manualmente</Text>
        </TouchableOpacity>
      )}

      {/* Acciones principales */}
      <View style={styles.actionRow}>
        <TouchableOpacity style={styles.btnGhost} onPress={() => navigation.navigate('ShareAlbum', {album})}>
          <Text style={styles.btnGhostText}>Compartir link</Text>
        </TouchableOpacity>
        {!canUpload ? null : !isAlbumClosed ? (
          <TouchableOpacity style={[styles.btnPrimary, {flex: 1, marginHorizontal: 0, marginLeft: 8}]} onPress={() => navigation.navigate('Subir', { albumId: album.id })}>
            <Text style={styles.btnText}>⬆ Subir fotos</Text>
          </TouchableOpacity>
        ) : (
          <View style={[styles.btnPrimary, {flex: 1, marginHorizontal: 0, marginLeft: 8, backgroundColor: C.neutralBorder, opacity: 0.7}]}>
            <Text style={styles.btnText}>🔒 Álbum cerrado</Text>
          </View>
        )}
      </View>

      {/* Acciones secundarias: cámara + descarga completa */}
      {(((!isAlbumClosed && canUpload)) || (photos.length > 0 && canDownload)) && (
      <View style={[styles.actionRow, { marginTop: 0, marginBottom: 12 }]}>
        {!isAlbumClosed && canUpload && (
          <TouchableOpacity
            style={[styles.btnGhost, { flex: 1, marginHorizontal: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }]}
            onPress={takePhotoAndUpload}
            disabled={takingPhoto}
            accessibilityLabel="Tomar foto con cámara">
            <Text style={styles.btnGhostText}>{takingPhoto ? '⏳' : (quickCapture ? '📷 Captura rápida' : '📷 Cámara')}</Text>
          </TouchableOpacity>
        )}
        {photos.length > 0 && canDownload && (
          <TouchableOpacity
            style={[styles.btnGhost, { flex: 1, marginHorizontal: 0, marginLeft: (isAlbumClosed || !canUpload) ? 0 : 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }]}
            onPress={downloadAllPhotos}
            disabled={downloadingAll}
            accessibilityLabel="Descargar todas las fotos">
            <Text style={styles.btnGhostText}>{downloadingAll ? '⏳ Descargando...' : '⬇ Descargar todo'}</Text>
          </TouchableOpacity>
        )}
      </View>
      )}

      {/* Eliminar álbum */}
      {currentUserId === album.ownerId && (
        <TouchableOpacity style={[styles.btnGhost, {marginHorizontal: 20, marginBottom: 32, borderColor: C.error}]} onPress={deleteAlbum} disabled={deleting} accessibilityLabel="Eliminar álbum">
          <Text style={[styles.btnGhostText, {color: C.error}]}>{deleting ? 'Eliminando...' : '🗑 Eliminar álbum'}</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      {/* Slideshow Modal (fuera del FlatList para no re-renderizar la grilla) */}
      <SlideshowModal photos={photos} visible={showSlideshow} onClose={() => setShowSlideshow(false)} />

      {/* FlatList virtualizado: cuadrícula 3-columnas o timeline */}
      <FlatList
        key={viewMode}
        style={styles.container}
        contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
        data={loadingPhotos ? [] : timelineData}
        numColumns={viewMode === 'grid' ? 3 : 1}
        keyExtractor={(item) => item.id || item.id}
        renderItem={renderPhotoItem}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="transparent" colors={['transparent']} progressBackgroundColor="transparent" />}
        onEndReached={viewMode === 'grid' ? loadMorePhotos : undefined}
        onEndReachedThreshold={0.4}
        windowSize={viewMode === 'grid' ? 7 : 5}
        maxToRenderPerBatch={viewMode === 'grid' ? 12 : 4}
        initialNumToRender={viewMode === 'grid' ? 24 : 7}
        updateCellsBatchingPeriod={60}
        removeClippedSubviews={true}
        getItemLayout={viewMode === 'grid'
          ? (data, index) => ({ length: GRID_ROW_H, offset: GRID_ROW_H * Math.floor(index / 3), index })
          : (timelineLayout
              ? (data, index) => {
                  const l = timelineLayout[index];
                  return l ? { length: l.length, offset: l.offset, index } : { length: TL_PHOTO_H, offset: TL_PHOTO_H * index, index };
                }
              : undefined)}
        columnWrapperStyle={viewMode === 'grid' ? {paddingHorizontal: 20, gap: 3, marginBottom: 3} : undefined}
        ListHeaderComponent={AlbumHeader}
        ListFooterComponent={AlbumFooter}
        ListEmptyComponent={
          loadingPhotos ? null :
          photos.length === 0 ? (
            <View style={{marginHorizontal: 20, backgroundColor: C.surface2, borderRadius: 14, padding: 32, alignItems: 'center', marginBottom: 20}}>
              <Text style={{fontSize: 32, marginBottom: 10}}>📷</Text>
              <Text style={{fontSize: 15, fontFamily: F.medium, color: C.text, marginBottom: 6}}>Sin fotos aun</Text>
              <Text style={{fontSize: 13, color: C.textFaint, textAlign: 'center'}}>Las fotos se suben automaticamente cuando estes dentro de la zona del album</Text>
            </View>
          ) : filteredPhotos.length === 0 && searchQuery.trim() ? (
            <View style={{ marginHorizontal: 20, backgroundColor: C.surface2, borderRadius: 14, padding: 24, alignItems: 'center', marginBottom: 20 }}>
              <Text style={{ fontSize: 24, marginBottom: 8 }}>🔍</Text>
              <Text style={{ fontSize: 14, fontFamily: F.medium, color: C.textSoft }}>Sin resultados para "{searchQuery}"</Text>
            </View>
          ) : null
        }
      />

      {/* Modal: mover fotos a otro álbum */}
      <Modal visible={showMoveModal} transparent animationType="slide">
        <View style={{flex:1, backgroundColor:'rgba(0,0,0,0.45)', justifyContent:'flex-end'}}>
          <View style={{backgroundColor:C.bg, borderTopLeftRadius:24, borderTopRightRadius:24, paddingTop:20, paddingBottom:40, maxHeight:'70%'}}>
            <View style={{flexDirection:'row', alignItems:'center', paddingHorizontal:20, marginBottom:16}}>
              <Text style={{flex:1, fontSize:17, fontFamily:F.semibold, color:C.text}}>
                Mover {selectedPhotos.size} foto{selectedPhotos.size!==1?'s':''} a…
              </Text>
              <TouchableOpacity onPress={() => setShowMoveModal(false)} accessibilityLabel="Cerrar">
                <Text style={{fontSize:18, color:C.textFaint}}>✕</Text>
              </TouchableOpacity>
            </View>
            {loadingMoveAlbums ? (
              <View style={{padding:24, alignItems:'center'}}>
                <Text style={{color:C.textFaint, fontFamily:F.regular}}>Cargando álbumes…</Text>
              </View>
            ) : moveAlbums.length === 0 ? (
              <View style={{padding:24, alignItems:'center'}}>
                <Text style={{fontSize:14, color:C.textFaint, fontFamily:F.regular, textAlign:'center'}}>
                  No tienes otros álbumes disponibles.{'\n'}Crea otro álbum primero.
                </Text>
              </View>
            ) : (
              <ScrollView>
                {moveAlbums.map(a => (
                  <TouchableOpacity key={a.id} onPress={() => batchMovePhotos(a)} disabled={batchMoving}
                    style={{flexDirection:'row', alignItems:'center', gap:14, paddingHorizontal:20, paddingVertical:14, borderBottomWidth:1, borderBottomColor:C.border}}>
                    <Text style={{fontSize:26}}>{a.emoji || '📸'}</Text>
                    <Text style={{flex:1, fontSize:15, fontFamily:F.medium, color:C.text}}>{a.name}</Text>
                    <Text style={{fontSize:14, color:C.brand, fontFamily:F.semibold}}>{batchMoving ? '⏳' : 'Mover →'}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
      <StatusToast
        visible={zoneToastVisible}
        message={zoneToastConfig.message}
        dotColor={zoneToastConfig.dotColor}
        onHide={() => setZoneToastVisible(false)}
      />
      <RefreshLogo refreshing={refreshing} />
      <UploadIndicator count={camUploadCount} />
    </View>
  );
}


function HomeStack() {
  return (
    <HomeStackNav.Navigator screenOptions={{headerShown: false, animation: 'slide_from_right'}}>
      <HomeStackNav.Screen name="HomeMain" component={HomeScreen} />
      <HomeStackNav.Screen name="AlbumDetail" component={AlbumDetailScreen} />
      <HomeStackNav.Screen name="NewAlbum" component={NewAlbumScreen} />
      <HomeStackNav.Screen name="EditAlbum" component={EditAlbumScreen} />
      <HomeStackNav.Screen name="PhotoDetail" component={PhotoDetailScreen} />
      <HomeStackNav.Screen name="NotifSettings" component={NotifSettingsScreen} />
      <HomeStackNav.Screen name="Invite" component={InviteScreen} />
      <HomeStackNav.Screen name="EditProfile" component={EditProfileScreen} />
      <HomeStackNav.Screen name="ShareAlbum" component={ShareAlbumScreen} />
      <HomeStackNav.Screen name="AlbumStats" component={AlbumStatsScreen} />
      <HomeStackNav.Screen name="Planes" component={PlansScreen} />
      <HomeStackNav.Screen name="Privacidad" component={PrivacyScreen} />
      <HomeStackNav.Screen name="Ayuda" component={HelpScreen} />
    </HomeStackNav.Navigator>
  );
}

// Stack propio del tab Perfil — cada pantalla vuelve correctamente al Perfil
function ProfileStack() {
  return (
    <ProfileStackNav.Navigator screenOptions={{headerShown: false, animation: 'slide_from_right'}}>
      <ProfileStackNav.Screen name="ProfileMain" component={ProfileScreen} />
      <ProfileStackNav.Screen name="EditProfile"  component={EditProfileScreen} />
      <ProfileStackNav.Screen name="NotifSettings" component={NotifSettingsScreen} />
      <ProfileStackNav.Screen name="Planes"       component={PlansScreen} />
      <ProfileStackNav.Screen name="Privacidad"   component={PrivacyScreen} />
      <ProfileStackNav.Screen name="Ayuda"        component={HelpScreen} />
    </ProfileStackNav.Navigator>
  );
}

function MapScreen() {
  const C = useC();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { width } = require('react-native').Dimensions.get('window');
  const [albums, setAlbums] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [userLocation, setUserLocation] = React.useState(null);
  const [totalGeoPhotos, setTotalGeoPhotos] = React.useState(0);
  const [region, setRegion] = React.useState({
    latitude: -33.4489, longitude: -70.6693,
    latitudeDelta: 0.5, longitudeDelta: 0.5,
  });

  React.useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      // Obtener álbumes del usuario (propios y colaborativos) que tienen zona
      const { data: owned } = await supabase.from('albums').select('*').eq('owner_id', user.id);
      // Dos queries separadas (evita bug PostgREST con .neq en foreign table)
      const { data: collabRows } = await supabase
        .from('album_collaborators').select('album_id').eq('user_id', user.id);
      let collabAlbums = [];
      if (collabRows && collabRows.length > 0) {
        const ownedIds = new Set((owned || []).map(a => a.id));
        const collabIds = collabRows.map(r => r.album_id).filter(id => !ownedIds.has(id));
        if (collabIds.length > 0) {
          const { data: cd } = await supabase.from('albums').select('*').in('id', collabIds);
          collabAlbums = cd || [];
        }
      }
      const all = [...(owned || []), ...collabAlbums]
        .filter((a, i, arr) => arr.findIndex(b => b.id === a.id) === i)
        .map(dbToAlbum)
        .filter(a => albumHasZone(a));
      setAlbums(all);
      // Contar fotos con coordenadas GPS
      if (all.length > 0) {
        const ids = all.map(a => a.id);
        const { count } = await supabase.from('photos').select('id', { count: 'exact', head: true })
          .in('album_id', ids).not('latitude', 'is', null);
        setTotalGeoPhotos(count || 0);
      }
      // Ubicación del usuario para centrar el mapa
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === 'granted') {
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        const coords = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
        setUserLocation(coords);
        setRegion({ ...coords, latitudeDelta: 0.3, longitudeDelta: 0.3 });
      } else if (all.length > 0 && all[0].lat != null && all[0].lon != null) {
        setRegion({ latitude: all[0].lat, longitude: all[0].lon, latitudeDelta: 0.3, longitudeDelta: 0.3 });
      }
    } catch (e) {
      console.log('Error cargando mapa:', e);
    }
    setLoading(false);
  };

  const MAP_HEIGHT = 340;

  return (
    <View style={[styles.container, {paddingTop: insets.top}]}>
      <View style={[styles.uploadHeader, {paddingTop: 12}]}>
        <Text style={styles.uploadTitle}>Mis zonas</Text>
      </View>
      {loading ? (
        <View style={{height: MAP_HEIGHT, justifyContent: 'center', alignItems: 'center', backgroundColor: C.surface2}}>
          <Text style={{color: C.textFaint, fontFamily: F.regular}}>Cargando mapa…</Text>
        </View>
      ) : (
        <MapView
          style={{width, height: MAP_HEIGHT}}
          region={region}
          onRegionChangeComplete={setRegion}
          showsUserLocation={!!userLocation}
          showsMyLocationButton={true}>
          {albums.map(album => {
            // dbToAlbum usa lat/lon para el centro y polygonPoints para el polígono
            const center = (album.lat != null && album.lon != null)
              ? { latitude: album.lat, longitude: album.lon }
              : null;
            if (!center) return null;
            if (album.zone_type === 'polygon' && album.polygonPoints?.length > 2) {
              return (
                <React.Fragment key={album.id}>
                  <Polygon
                    coordinates={album.polygonPoints}
                    strokeColor={C.brand}
                    fillColor="rgba(201,75,117,0.18)"
                    strokeWidth={2}
                  />
                  <Marker coordinate={center} title={album.name} description={album.emoji}>
                    <View style={{backgroundColor: C.brand, borderRadius: 16, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 2, borderColor: 'white'}}>
                      <Text style={{color: 'white', fontSize: 11, fontFamily: F.semibold}}>{album.emoji} {album.name}</Text>
                    </View>
                  </Marker>
                </React.Fragment>
              );
            }
            const radiusM = (album.radiusKm || 1) * 1000;
            return (
              <React.Fragment key={album.id}>
                <Circle
                  center={center}
                  radius={radiusM}
                  strokeColor={C.brand}
                  fillColor="rgba(201,75,117,0.15)"
                  strokeWidth={2}
                />
                <Marker coordinate={center} title={album.name} description={album.emoji}>
                  <View style={{backgroundColor: C.brand, borderRadius: 16, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 2, borderColor: 'white'}}>
                    <Text style={{color: 'white', fontSize: 11, fontFamily: F.semibold}}>{album.emoji} {album.name}</Text>
                  </View>
                </Marker>
              </React.Fragment>
            );
          })}
        </MapView>
      )}
      {/* Stats */}
      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Álbumes con zona</Text>
          <Text style={styles.statVal}>{albums.length}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Fotos geo</Text>
          <Text style={styles.statVal}>{totalGeoPhotos}</Text>
        </View>
      </View>
      {/* Lista de álbumes */}
      {albums.length === 0 && !loading && (
        <View style={{margin: 20, padding: 28, backgroundColor: C.surface2, borderRadius: 14, alignItems: 'center'}}>
          <Text style={{fontSize: 28, marginBottom: 8}}>🗺️</Text>
          <Text style={{fontSize: 15, fontFamily: F.medium, color: C.text, marginBottom: 6}}>Sin zonas configuradas</Text>
          <Text style={{fontSize: 13, color: C.textFaint, textAlign: 'center'}}>Crea un álbum con zona geográfica y aparecerá aquí</Text>
        </View>
      )}
      <FlatList
        data={albums}
        keyExtractor={a => a.id}
        scrollEnabled={false}
        contentContainerStyle={{paddingHorizontal: 16, paddingBottom: 20}}
        renderItem={({item}) => (
          <View style={[{flexDirection: 'row', alignItems: 'center', padding: 12, marginBottom: 8, borderRadius: 12, backgroundColor: C.surface}, C.shadowSm]}>
            <Text style={{fontSize: 22, marginRight: 10}}>{item.emoji}</Text>
            <View style={{flex: 1}}>
              <Text style={{fontFamily: F.semibold, color: C.text, fontSize: 14}}>{item.name}</Text>
              <Text style={{fontFamily: F.regular, color: C.textFaint, fontSize: 12}}>
                {item.zone_type === 'polygon' ? 'Polígono' : `Radio ${formatRadiusKm(item.radiusKm || 1)}`}
              </Text>
            </View>
            <Text style={{fontFamily: F.regular, color: C.textSoft, fontSize: 12}}>{item.photos || 0} fotos</Text>
          </View>
        )}
      />
    </View>
  );
}

function UploadScreen({ route }) {
  const C = useC();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const manualAlbumId = route?.params?.albumId || null;
  const [useTime, setUseTime] = React.useState(true);
  const [useGeo, setUseGeo] = React.useState(true);
  const [uploading, setUploading] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [location, setLocation] = React.useState(null);
  const [geoStatus, setGeoStatus] = React.useState('Sin ubicacion');
  const [locationPermission, setLocationPermission] = React.useState(null);
  const [mediaPermission, setMediaPermission] = React.useState(null);
  const [recentPhotos, setRecentPhotos] = React.useState([]);
  const [loadingRecent, setLoadingRecent] = React.useState(false);
  const [autoUploadActive, setAutoUploadActive] = React.useState(false);
  const [activeAlbum, setActiveAlbum] = React.useState(null);
  const [uploadStatus, setUploadStatus] = React.useState('');
  const [albums, setAlbums] = React.useState([]);
  const [compressionQuality, setCompressionQuality] = React.useState('media');
  const [savedBytes, setSavedBytes] = React.useState(null);
  const [showPreview, setShowPreview] = React.useState(false);
  const [previewCandidates, setPreviewCandidates] = React.useState([]); // [{asset, targetAlbums, selected}]
  const [preparingPreview, setPreparingPreview] = React.useState(false);
  const [albumPickerIdx, setAlbumPickerIdx] = React.useState(null); // índice del candidato sin GPS esperando album
  const [refreshing, setRefreshing] = React.useState(false);
  const [showAllPhotos, setShowAllPhotos] = React.useState(false); // bypass dismissed + mostrar todas
  const [diagnosticInfo, setDiagnosticInfo] = React.useState(null); // info última corrida
  const [mediaAccessLevel, setMediaAccessLevel] = React.useState(null); // 'all' | 'limited' | 'none'
  const [cameraAlbumName, setCameraAlbumName] = React.useState(undefined); // null = no encontrado, string = encontrado
  const [queueSummary, setQueueSummary] = React.useState({ queued: 0, processing: 0, retrying: 0, failed: 0, total: 0, lastError: null });
  const [queueItems, setQueueItems] = React.useState([]);
  const queueProcessingRef = React.useRef(false);
  // Contador animado de fotos en cola de subida
  const [uploadRemaining, setUploadRemaining] = React.useState(0);
  // Tamaño de thumbnail en el grid de preview (2 columnas)
  const previewThumb = (Dimensions.get('window').width - 30) / 2;

  // ── Estado solo de interfaz (no participa en la lógica de subida) ─────────
  const [showAdvanced, setShowAdvanced] = React.useState(false);       // "Opciones avanzadas", cerrada por defecto
  const [showOtherPhotos, setShowOtherPhotos] = React.useState(false); // "Otras fotos" en la hoja de revisión
  const [gpsScanStatus, setGpsScanStatus] = React.useState('');        // "GPS leído / Sin GPS" del último análisis
  const [readyCount, setReadyCount] = React.useState(null);            // fotos listas para subir; null = aún sin revisar
  const [toast, setToast] = React.useState({ visible: false, message: '' });
  const showToast = (message) => setToast({ visible: true, message });

  // Subida en segundo plano (geofencing)
  const [bgUploadOn, setBgUploadOn] = React.useState(false);
  React.useEffect(() => {
    isBackgroundUploadEnabled().then(setBgUploadOn).catch(() => {});
  }, []);
  const handleEnableBgUpload = async () => {
    const res = await enableBackgroundUpload();
    if (res.ok) {
      setBgUploadOn(true);
      showToast('Subida en segundo plano activada');
    } else if (res.reason === 'foreground' || res.reason === 'background') {
      Alert.alert(
        'Permiso necesario',
        'Para subir en segundo plano necesitas dar permiso de ubicación en modo "Permitir siempre" desde los ajustes del teléfono.'
      );
    } else {
      Alert.alert(
        'Sin zonas configuradas',
        'Ninguno de tus álbumes tiene una zona geográfica. Crea un álbum con zona para usar esta función.'
      );
    }
  };
  // La app no tiene cómo apagar el geofencing: se explica dónde hacerlo.
  const explainBgUploadOff = () => {
    Alert.alert(
      'Subida en segundo plano',
      'Ya está activada. Para desactivarla, cambia el permiso de ubicación de alboom en los ajustes del teléfono.',
      [
        { text: 'Cerrar', style: 'cancel' },
        { text: 'Abrir ajustes', onPress: () => Linking.openSettings() },
      ]
    );
  };

  const findActiveAlbum = (coords, albumList) => {
    const now = new Date();
    const list = albumList || albums;
    for (const album of list) {
      // Si el álbum tiene zona, verificar; si no tiene, se considera "en zona" siempre
      const inZone = albumHasZone(album) ? isInZone(coords, album) : true;
      // Si dateFilter está desactivado o no tiene fechas, siempre está "en horario"
      const inTime = !album.dateFilter || !album.startDate || !album.endDate
        ? true
        : (() => { const sd = new Date(album.startDate); sd.setHours(0,0,0,0); const ed = new Date(album.endDate); ed.setHours(23,59,59,999); return now >= sd && now <= ed; })();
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

  // Lee un archivo local como ArrayBuffer (fetch funciona en RN 0.73+)
  const readFileAsArrayBuffer = async (uri) => {
    const response = await fetch(uri);
    if (!response.ok && response.status !== 0) {
      throw new Error('fetch status ' + response.status);
    }
    return response.arrayBuffer();
  };

  const refreshUploadQueueSummary = async () => {
    try {
      const [summary, items] = await Promise.all([
        getPendingUploadSummary(),
        getPendingUploadItems(12),
      ]);
      setQueueSummary(summary);
      setQueueItems(items);
      return summary;
    } catch (e) {
      console.log('pending_uploads summary error:', e?.message || e);
      return null;
    }
  };

  const getAlbumForQueueRow = async (row) => {
    const localAlbum = albums.find(a => a.id === row.album_id) || (activeAlbum?.id === row.album_id ? activeAlbum : null);
    if (localAlbum) return localAlbum;
    const { data } = await supabase.from('albums').select('*').eq('id', row.album_id).single();
    return data ? dbToAlbum(data) : null;
  };

  const normalizeAssetLocation = (loc) => {
    const value = loc?.coords || loc;
    if (value?.latitude == null || value?.longitude == null) return null;
    return { latitude: Number(value.latitude), longitude: Number(value.longitude) };
  };

  const resolveQueuedAsset = async (row) => {
    const previewAsset = previewCandidates.find(c => String(c.asset?.id) === String(row.asset_id))?.asset;
    const recentAsset = recentPhotos.find(a => String(a.id) === String(row.asset_id));
    const localAsset = previewAsset || recentAsset || null;
    let info = null;
    try {
      info = await MediaLibrary.getAssetInfoAsync(localAsset || row.asset_id);
    } catch (e) {
      info = null;
    }

    const uri = info?.localUri || info?.uri || localAsset?.uri || row.asset_uri;
    return {
      ...(localAsset || {}),
      ...(info || {}),
      id: localAsset?.id || row.asset_id,
      uri,
      filename: localAsset?.filename || info?.filename || row.file_name || (row.media_type === 'video' ? 'video' : 'photo'),
      creationTime: localAsset?.creationTime || (row.taken_at ? new Date(row.taken_at).getTime() : Date.now()),
      width: localAsset?.width || info?.width || row.width,
      height: localAsset?.height || info?.height || row.height,
      fileSize: localAsset?.fileSize || info?.fileSize || row.source_file_size || null,
      mediaType: row.media_type === 'video' ? 'video' : 'photo',
      _queueLocation: normalizeAssetLocation(
        row.lat != null && row.lon != null
          ? { latitude: row.lat, longitude: row.lon }
          : (localAsset?._exifLocation || info?.location)
      ),
    };
  };

  const isDuplicateStorageError = (error) =>
    /duplicate|already exists|exists|409/i.test(error?.message || error?.error || String(error || ''));

  const finishUploadedAlbums = async (affectedAlbumIds, uploaded, user) => {
    const affectedAlbumIdList = [...affectedAlbumIds];
    if (uploaded <= 0 || affectedAlbumIdList.length === 0) return;

    const uploaderName = user.user_metadata?.full_name || user.email?.split('@')[0] || 'Alguien';
    const mySuccessNotifs = affectedAlbumIdList.map(albumId => ({
      user_id: user.id,
      type: 'upload_success',
      title: uploaded + ' foto' + (uploaded !== 1 ? 's' : '') + ' subida' + (uploaded !== 1 ? 's' : '') + ' correctamente',
      body: albums.find(a => a.id === albumId)?.name || '',
      data: { album_id: albumId },
      read: false,
    }));

    await Promise.all([
      ...affectedAlbumIdList.map(async albumId => {
        const { count } = await supabase.from('photos').select('*', { count: 'exact', head: true }).eq('album_id', albumId);
        // Auto-cover: si el álbum no tiene cover_url, settearla con la primera foto
        const { data: albumRow } = await supabase.from('albums').select('cover_url').eq('id', albumId).maybeSingle();
        const updates = { photo_count: count };
        if (!albumRow?.cover_url) {
          const { data: firstPhoto } = await supabase
            .from('photos').select('storage_path')
            .eq('album_id', albumId)
            .order('taken_at', { ascending: true })
            .limit(1).maybeSingle();
          if (firstPhoto?.storage_path) updates.cover_url = firstPhoto.storage_path;
        }
        await supabase.from('albums').update(updates).eq('id', albumId);
      }),
      supabase.from('notifications').insert(mySuccessNotifs),
    ]);

    const { data: collabs } = await supabase
      .from('album_collaborators')
      .select('user_id, album_id')
      .in('album_id', affectedAlbumIdList)
      .neq('user_id', user.id);

    if (!collabs?.length) return;

    const pushTitle = uploaderName + ' subio ' + uploaded + ' foto' + (uploaded !== 1 ? 's' : '');
    const collabNotifs = collabs.map(c => {
      const album = albums.find(a => a.id === c.album_id);
      return {
        user_id: c.user_id,
        type: 'new_photo',
        title: pushTitle,
        body: 'Album: ' + (album?.name || ''),
        data: { album_id: c.album_id },
        read: false,
      };
    });
    const pushMessages = collabs.map(c => {
      const album = albums.find(a => a.id === c.album_id);
      return {
        userId: c.user_id,
        title: pushTitle,
        body: album?.name || '',
        data: { album_id: c.album_id, album_name: album?.name || '', album_emoji: album?.emoji },
      };
    });

    await Promise.all([
      supabase.from('notifications').insert(collabNotifs),
      sendPushBatch(pushMessages),
    ]);
  };

  const uploadPendingRow = async (row, user) => {
    const album = await getAlbumForQueueRow(row);
    if (!album) throw new Error('Album no encontrado para la cola.');

    const asset = await resolveQueuedAsset(row);
    if (!asset?.uri) throw new Error('No se pudo obtener el archivo local.');

    // Cola automática: solo fotos y videos de cámara. Las filas manuales no se filtran.
    if (row.source !== 'manual' && classifyMedia(asset).verdict !== 'camera') {
      await markPendingUploadSkipped(row, 'No es foto de cámara');
      return { uploaded: false, skipped: true };
    }

    const assetIsVideo = row.media_type === 'video' || getAssetMediaType(asset) === 'video';
    const assetLocation = asset._queueLocation || normalizeAssetLocation(location);

    if (!assetIsVideo && row.source === 'auto' && useGeo && albumHasZone(album) && assetLocation && !isInZone(assetLocation, album)) {
      await markPendingUploadSkipped(row, 'Fuera de zona');
      return { uploaded: false, skipped: true };
    }

    let arrayBuffer, fileExt, contentType;
    let originalBytes = 0, compressedBytes = 0;

    if (assetIsVideo) {
      fileExt = (asset.filename?.split('.').pop()?.toLowerCase()) || 'mp4';
      contentType = fileExt === 'mov' ? 'video/quicktime' : 'video/mp4';
      arrayBuffer = await readFileAsArrayBuffer(asset.uri);
      originalBytes = asset.fileSize || arrayBuffer.byteLength;
      compressedBytes = arrayBuffer.byteLength;
    } else {
      const effectiveQuality = album.uploadQuality || compressionQuality;
      const compressedUri = await compressImage(asset.uri, asset.width || row.width, effectiveQuality);
      arrayBuffer = await readFileAsArrayBuffer(compressedUri);
      const validationError = validateImageBuffer(arrayBuffer, 'image/jpeg');
      if (validationError) throw new Error(validationError);
      fileExt = 'jpg';
      contentType = 'image/jpeg';
      originalBytes = asset.fileSize || row.source_file_size || arrayBuffer.byteLength;
      compressedBytes = arrayBuffer.byteLength;
    }

    const baseName = (asset.filename || row.file_name || (assetIsVideo ? 'video' : 'photo')).replace(/\.[^.]+$/, '');
    const storagePath = row.storage_path || row.album_id + '/' + user.id + '/' + row.id + '_' + baseName + '.' + fileExt;
    const { error: storageErr } = await supabase.storage
      .from('alubum-photos')
      .upload(storagePath, arrayBuffer, { contentType, upsert: false });

    if (storageErr && !isDuplicateStorageError(storageErr)) throw storageErr;

    const { data: urlData } = supabase.storage.from('alubum-photos').getPublicUrl(storagePath);
    const photoPayload = {
      album_id: row.album_id,
      uploaded_by: user.id,
      storage_path: storagePath,
      public_url: urlData.publicUrl,
      taken_at: row.taken_at || new Date(asset.creationTime || Date.now()).toISOString(),
      lat: assetIsVideo ? null : (assetLocation?.latitude ?? null),
      lon: assetIsVideo ? null : (assetLocation?.longitude ?? null),
      file_name: baseName + '.' + fileExt,
      width: asset.width || row.width || null,
      height: asset.height || row.height || null,
      file_size: arrayBuffer.byteLength,
      // media_type omitido — la tabla `photos` no tiene esa columna todavía.
      // Cuando se agregue en Supabase, descomenta la línea:
      // media_type: assetIsVideo ? 'video' : 'photo',
    };

    const { data: photoRow, error: dbErr } = await supabase
      .from('photos')
      .insert(photoPayload)
      .select('id')
      .single();

    if (dbErr) {
      const { data: existingPhoto } = await supabase
        .from('photos')
        .select('id')
        .eq('storage_path', storagePath)
        .maybeSingle();
      if (!existingPhoto?.id) throw dbErr;
      await markPendingUploadSucceeded(row.id, { photoId: existingPhoto.id, storagePath });
      return { uploaded: true, albumId: row.album_id, originalBytes, compressedBytes };
    }

    await markPendingUploadSucceeded(row.id, { photoId: photoRow?.id, storagePath });
    return { uploaded: true, albumId: row.album_id, originalBytes, compressedBytes };
  };

  const processPendingUploadQueue = async ({ silent = false } = {}) => {
    if (queueProcessingRef.current) return;
    queueProcessingRef.current = true;
    setAutoUploadActive(true);
    setUploading(true);
    setProgress(0);

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      setUploading(false);
      setAutoUploadActive(false);
      queueProcessingRef.current = false;
      return;
    }

    let uploaded = 0, failed = 0, skipped = 0;
    let lastError = '';
    let totalOriginalBytes = 0, totalCompressedBytes = 0;
    const affectedAlbumIds = new Set();

    try {
      let rows = await claimPendingUploads(12);
      if (rows.length === 0) {
        if (!silent) setUploadStatus('No hay subidas pendientes.');
        return;
      }

      let processed = 0;
      while (rows.length > 0 && processed < 100) {
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          setUploadStatus('Procesando cola ' + (processed + 1) + '...');
          try {
            const result = await uploadPendingRow(row, user);
            if (result?.uploaded) {
              uploaded++;
              affectedAlbumIds.add(result.albumId);
              totalOriginalBytes += result.originalBytes || 0;
              totalCompressedBytes += result.compressedBytes || 0;
            } else if (result?.skipped) {
              skipped++;
            }
          } catch (e) {
            lastError = e?.message || String(e);
            failed++;
            await markPendingUploadFailed(row, e).catch(err => console.log('pending_uploads fail update error:', err?.message || err));
          }
          processed++;
          setProgress(Math.min(99, Math.round(((i + 1) / rows.length) * 100)));
        }
        rows = await claimPendingUploads(12);
      }
      setProgress(100);

      if (totalOriginalBytes > 0 && totalCompressedBytes > 0) {
        setSavedBytes(totalOriginalBytes - totalCompressedBytes);
      }

      await finishUploadedAlbums(affectedAlbumIds, uploaded, user);
      await refreshUploadQueueSummary();

      const savingsStr = (totalOriginalBytes > 0 && totalCompressedBytes > 0 && totalOriginalBytes > totalCompressedBytes)
        ? ' · ahorrado ' + formatBytes(totalOriginalBytes - totalCompressedBytes)
        : '';

      if (uploaded > 0 && failed === 0) {
        setUploadStatus('✓ ' + uploaded + ' subida' + (uploaded !== 1 ? 's' : '') + savingsStr + (skipped > 0 ? ' · ' + skipped + ' omitida' + (skipped !== 1 ? 's' : '') : ''));
      } else if (uploaded > 0) {
        setUploadStatus('✓ ' + uploaded + ' subida' + (uploaded !== 1 ? 's' : '') + savingsStr + ' · ' + failed + ' en reintento');
      } else if (skipped > 0 && failed === 0) {
        setUploadStatus('Ninguna foto pendiente cumple los filtros actuales.');
      } else {
        setUploadStatus('No se pudo completar la cola.' + (lastError ? ' (' + lastError + ')' : ''));
      }
    } catch (e) {
      lastError = e?.message || String(e);
      setUploadStatus('Error en cola de subida: ' + lastError);
      await refreshUploadQueueSummary();
    } finally {
      setUploading(false);
      setAutoUploadActive(false);
      queueProcessingRef.current = false;
    }
  };

  const loadRecentPhotos = async () => {
    setLoadingRecent(true);
    try {
      // Escaneo acotado (todas las de zona + últimas 400 sin zona). Evita cargar
      // miles de fotos y miles de lecturas de GPS → pantalla mucho más liviana.
      const assets = await scanCameraPhotos(getZonedAlbums());
      setRecentPhotos(assets);
      // Detectar el nivel de acceso de la galería (granted-all vs limited)
      try {
        const perm = await MediaLibrary.getPermissionsAsync();
        // Android 14+ y iOS exponen accessPrivileges: 'all' | 'limited' | 'none'
        const level = perm?.accessPrivileges || (perm?.granted ? 'all' : 'none');
        setMediaAccessLevel(level);
      } catch (_) {}
    } catch (e) {
      console.log('Error cargando fotos:', e);
    } finally {
      setLoadingRecent(false);
    }
  };

  const loadUserAlbums = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [];

      // Álbumes propios
      const { data: ownData } = await supabase
        .from('albums')
        .select('*')
        .eq('owner_id', user.id)
        .order('created_at', { ascending: false });

      // Álbumes donde es colaborador
      const { data: collabRows } = await supabase
        .from('album_collaborators')
        .select('album_id')
        .eq('user_id', user.id);

      let collabData = [];
      if (collabRows && collabRows.length > 0) {
        const ids = collabRows.map(r => r.album_id);
        const { data: cd } = await supabase
          .from('albums')
          .select('*')
          .in('id', ids);
        if (cd) collabData = cd;
      }

      const seen = new Set();
      const all = [...(ownData || []), ...collabData].filter(r => {
        if (seen.has(r.id)) return false;
        seen.add(r.id);
        return true;
      });

      const normalized = all.map(dbToAlbum);
      setAlbums(normalized);
      return normalized;
    } catch (e) {
      console.log('Error cargando albumes en Upload:', e);
    }
    return [];
  };

  const requestPermissions = async (albumList) => {
    const locPerm = await Location.requestForegroundPermissionsAsync();
    setLocationPermission(locPerm.status);
    // Pedir acceso completo a la galería (necesario para GPS de fotos)
    const mediaPerm = await MediaLibrary.requestPermissionsAsync(false);
    setMediaPermission(mediaPerm.status);
    // Detectar nivel de acceso (Android 14+ y iOS soportan 'limited')
    const level = mediaPerm?.accessPrivileges || (mediaPerm.status === 'granted' ? 'all' : 'none');
    setMediaAccessLevel(level);
    if (locPerm.status === 'granted') getCurrentLocation(albumList);
    if (mediaPerm.status === 'granted') loadRecentPhotos();
  };

  // Detecta el álbum de cámara de forma robusta:
  //   1) Nombre exacto coincide con "Camera"/"Cámara"/"DCIM" → usar ese
  //   2) Fallback: inspeccionar la ruta del archivo del primer asset de cada álbum;
  //      las fotos de cámara siempre viven en /DCIM/ (Android) o cumplen criterios
  //      de iOS. Screenshots, WhatsApp, descargas se ignoran.
  const findCameraAlbum = async () => {
    try {
      const allAlbums = await MediaLibrary.getAlbumsAsync({ includeSmartAlbums: false });
      // Paso 1: match por nombre, eligiendo el de más fotos si hay varios
      const NAME_REGEX = /^(camera|cámara|camara|dcim|samsung camera|fotos cámara)$/i;
      const nameMatches = allAlbums
        .filter(a => NAME_REGEX.test((a.title || '').trim()))
        .sort((a, b) => (b.assetCount || 0) - (a.assetCount || 0));
      if (nameMatches[0]) return nameMatches[0];

      // Paso 2: identificar por la ruta real del archivo (más confiable que el nombre)
      // Android: las fotos de cámara están en /DCIM/Camera/... — WhatsApp, screenshots,
      // descargas viven en otros directorios. Ordenamos por assetCount descendente
      // para revisar primero los álbumes con más fotos (más probable que sea el de cámara).
      const sortedBySize = [...allAlbums].sort((a, b) => (b.assetCount || 0) - (a.assetCount || 0));
      for (const album of sortedBySize) {
        try {
          const { assets: sample } = await MediaLibrary.getAssetsAsync({
            album: album,
            first: 1,
          });
          if (!sample?.[0]) continue;
          const info = await MediaLibrary.getAssetInfoAsync(sample[0]);
          const path = String(info?.localUri || info?.uri || sample[0].uri || '').toLowerCase();
          // Camera = en DCIM, NO en subcarpeta de app social/screenshots
          const isCameraPath =
            path.includes('/dcim/') &&
            !/whatsapp|telegram|messenger|screenshot|signal|wechat|line|facebook/.test(path);
          if (isCameraPath) return album;
        } catch (_) {}
      }
      return null;
    } catch (e) {
      return null;
    }
  };

  // Además de limitarse al álbum de cámara, el análisis automático revisa archivo por
  // archivo (carpeta de origen y nombre) y descarta capturas de pantalla, descargas y
  // archivos de otras apps. En la subida manual (abierta desde un álbum) no se
  // descarta nada aquí: las capturas piden confirmación al subir (executeUpload).
  const passesCameraFilter = (asset) => !!manualAlbumId || classifyMedia(asset).verdict !== 'other';

  // Obtiene EXCLUSIVAMENTE fotos tomadas con la cámara del dispositivo.
  // Filtra por álbum/ruta — no por GPS ni heurísticas de EXIF (más robusto).
  // Si no detecta álbum de cámara, devuelve [] y `setCameraAlbumName(null)`.
  // Carga TODAS las fotos de la cámara paginando con endCursor (sin tope artificial
  // de 200; un viaje puede tener miles). onPage(parcial) permite ir actualizando la
  // UI a medida que llegan las páginas (estilo "scroll infinito"). PHOTO_LOAD_MAX es
  // un tope de seguridad para librerías enormes.
  const PHOTO_LOAD_PAGE = 200;
  const PHOTO_LOAD_MAX = 10000;
  const getCameraPhotos = async (onPage) => {
    const cameraAlbum = await findCameraAlbum();
    if (!cameraAlbum) {
      setCameraAlbumName(null);
      return [];
    }
    setCameraAlbumName(cameraAlbum.title);
    let all = [];
    let after;
    try {
      while (all.length < PHOTO_LOAD_MAX) {
        const page = await MediaLibrary.getAssetsAsync({
          album: cameraAlbum,
          mediaType: [MediaLibrary.MediaType.photo, MediaLibrary.MediaType.video],
          sortBy: [['creationTime', false]],
          first: PHOTO_LOAD_PAGE,
          after,
        });
        const assets = page?.assets || [];
        if (assets.length === 0) break;
        all = all.concat(assets.filter(passesCameraFilter));
        if (onPage) onPage(all);
        if (!page.hasNextPage) break;
        after = page.endCursor;
      }
      return all;
    } catch (e) {
      console.log('getCameraPhotos error:', e?.message || e);
      return all;
    }
  };

  // Álbumes con zona relevantes para el escaneo (según modo y si la validación
  // de zona está activa). Si no hay ninguno, el escaneo cae a "últimas 400".
  const getZonedAlbums = () => {
    if (!useGeo) return [];
    if (manualAlbumId && activeAlbum) return albumHasZone(activeAlbum) ? [activeAlbum] : [];
    return albums.filter(a => a.isActive !== false && albumHasZone(a));
  };

  // Escaneo acotado de fotos de cámara (recientes primero) con la regla del usuario:
  //   • TODAS las fotos dentro de la zona de algún álbum relevante.
  //   • Las que NO están en zona (sin GPS o fuera): solo las últimas NONZONE_CAP.
  // Lee el GPS durante el escaneo y lo adjunta como asset._exifLocation, para que
  // prepareUploadCandidates lo reutilice y no lo vuelva a leer.
  // Corte de costo: si NO hay zonas → no lee GPS, trae las últimas NONZONE_CAP.
  // Con zonas + fechas → corta al pasar la ventana del evento. Tope duro de seguridad.
  const NONZONE_CAP = 400;
  const SCAN_HARD_CAP = 4000;
  const scanCameraPhotos = async (zonedAlbums, onProgress) => {
    const cameraAlbum = await findCameraAlbum();
    if (!cameraAlbum) { setCameraAlbumName(null); return []; }
    setCameraAlbumName(cameraAlbum.title);

    // Caso barato: sin zonas → solo últimas NONZONE_CAP, sin leer GPS.
    if (!zonedAlbums || zonedAlbums.length === 0) {
      try {
        const page = await MediaLibrary.getAssetsAsync({
          album: cameraAlbum,
          mediaType: [MediaLibrary.MediaType.photo, MediaLibrary.MediaType.video],
          sortBy: [['creationTime', false]],
          first: NONZONE_CAP,
        });
        return (page?.assets || []).filter(passesCameraFilter);
      } catch (e) { console.log('scanCameraPhotos(simple) error:', e?.message || e); return []; }
    }

    // Piso de fecha: inicio más antiguo entre álbumes con zona Y filtro de fecha.
    // Si algún álbum con zona NO tiene filtro de fecha, no hay piso (puede haber
    // fotos en zona de cualquier época) → escaneamos hasta el tope duro.
    let dateFloor = null, anyZoneWithoutDate = false;
    for (const a of zonedAlbums) {
      if (a.dateFilter && a.startDate && a.endDate) {
        const s = albumDateStart(a.startDate).getTime();
        dateFloor = dateFloor == null ? s : Math.min(dateFloor, s);
      } else { anyZoneWithoutDate = true; }
    }

    // SOLO fotos con GPS (las sin ubicación no se cargan). Si hay álbum con zona
    // sin filtro de fecha, no hay piso → acotamos el escaneo a NODATE_SCAN_CAP
    // para que sea responsivo (el GPS se lee con getAssetInfoAsync, que es lento).
    const cap = anyZoneWithoutDate ? 1500 : SCAN_HARD_CAP;
    const withGps = [];
    let after, scanned = 0;
    try {
      while (scanned < cap) {
        const page = await MediaLibrary.getAssetsAsync({
          album: cameraAlbum,
          mediaType: [MediaLibrary.MediaType.photo, MediaLibrary.MediaType.video],
          sortBy: [['creationTime', false]],
          first: PHOTO_LOAD_PAGE, after,
        });
        const assets = page?.assets || [];
        if (assets.length === 0) break;
        for (const asset of assets) {
          scanned++;
          if (!passesCameraFilter(asset)) { if (onProgress) onProgress(scanned); continue; }
          // GPS desde cache; si no está, leer EXIF (lento) y cachear.
          let assetLocation = _assetGpsCache.get(asset.id);
          if (assetLocation === undefined) {
            assetLocation = null;
            try {
              const info = await MediaLibrary.getAssetInfoAsync(asset, { shouldDownloadFromNetwork: false });
              let loc = info?.location; if (loc?.coords) loc = loc.coords;
              if (loc?.latitude != null) assetLocation = { latitude: Number(loc.latitude), longitude: Number(loc.longitude) };
            } catch {}
            _assetGpsCache.set(asset.id, assetLocation);
          }
          asset._exifLocation = assetLocation;
          if (assetLocation) withGps.push(asset); // solo con GPS
          if (onProgress) onProgress(scanned);
        }
        const lastTs = new Date(assets[assets.length - 1].creationTime).getTime();
        if (dateFloor != null && lastTs < dateFloor) break; // pasamos la ventana del evento
        if (!page.hasNextPage) break;
        after = page.endCursor;
      }
    } catch (e) { console.log('scanCameraPhotos error:', e?.message || e); }
    return withGps.sort((a, b) => new Date(b.creationTime) - new Date(a.creationTime));
  };

  // Filtra fotos por rango de fechas del album (sync, no necesita EXIF)
  const passesDateFilter = (asset, album) => assetPassesDateFilter(asset, album, useTime);

  // ── Feature 3: distribuir fotos por EXIF GPS a múltiples álbumes ──────────────
  const prepareUploadCandidates = async () => {
    setPreparingPreview(true);
    setUploadStatus('Cargando fotos...');
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setPreparingPreview(false); return; }

    // 1. Cargar SOLO fotos de la cámara del dispositivo (no galería completa ni Google Photos)
    setUploadStatus('Cargando fotos de la cámara...');
    let freshPhotos = [];
    try {
      // Pedir permiso explícitamente (incluye ACCESS_MEDIA_LOCATION para leer GPS)
      const mediaPerm = await MediaLibrary.requestPermissionsAsync(false);
      if (mediaPerm.status !== 'granted') {
        setUploadStatus('Se necesita permiso de galería para continuar. Ve a Ajustes > Aplicaciones > alboom > Permisos.');
        setPreparingPreview(false);
        return;
      }
      // Escaneo acotado: todas las de zona + últimas 400 sin zona. Adjunta el GPS
      // leído en asset._exifLocation, que el loop de abajo reutiliza (sin re-leer).
      freshPhotos = await scanCameraPhotos(getZonedAlbums(), (n) => {
        setUploadStatus('Analizando fotos de la cámara... (' + n + ')');
      });
    } catch (e) {
      setUploadStatus('Error al leer fotos: ' + e.message);
      setPreparingPreview(false);
      return;
    }

    if (freshPhotos.length === 0) {
      setUploadStatus('No se encontraron fotos de cámara. Toma fotos con la cámara del teléfono y vuelve a intentar.');
      setPreparingPreview(false);
      return;
    }

    // 2. Obtener GPS actual si no está disponible (fallback para fotos sin EXIF)
    let currentLocation = location;
    if (!currentLocation) {
      try {
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        currentLocation = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
        setLocation(currentLocation);
        setGeoStatus('GPS obtenido ✓');
      } catch (e) { /* sin GPS */ }
    }

    // Modo manual: todas las fotos recientes → álbum específico.
    // Si el álbum tiene zona, las fotos fuera del radio quedan VISIBLES pero
    // sin tildar — el usuario puede subirlas igual si quiere, pero no se
    // auto-seleccionan para evitar subir fotos de otros lugares por accidente.
    if (manualAlbumId && activeAlbum) {
      const hasZone = albumHasZone(activeAlbum);
      const candidates = [];
      for (const asset of freshPhotos) {
        // Leer GPS de la foto (EXIF o MediaLibrary)
        let assetLocation = asset._exifLocation || null;
        if (!asset._fromPicker && !assetLocation) {
          try {
            const info = await MediaLibrary.getAssetInfoAsync(asset, { shouldDownloadFromNetwork: false });
            const loc = info?.location;
            if (loc && loc.latitude != null && loc.longitude != null) {
              assetLocation = { latitude: Number(loc.latitude), longitude: Number(loc.longitude) };
            }
          } catch {}
        }
        const inZone = !hasZone || (!!assetLocation && isInZone(assetLocation, activeAlbum));
        candidates.push({
          id: asset.id, asset,
          targetAlbums: [activeAlbum],
          selected: inZone,
          noGps: hasZone && !assetLocation,
          noMatch: hasZone && !!assetLocation && !inZone,
          gpsCoords: assetLocation,
        });
      }
      setPreviewCandidates(candidates);
      setShowPreview(true);
      setPreparingPreview(false);
      return;
    }

    // Modo auto: cada foto → álbumes cuya zona coincide con GPS de la foto (EXIF)
    const { data: collabPaused } = await supabase
      .from('album_collaborators')
      .select('album_id, upload_paused, role')
      .eq('user_id', user.id);
    const pausedIds = new Set((collabPaused || []).filter(r => r.upload_paused).map(r => r.album_id));
    // Álbumes donde solo soy "invitado" (view): no puedo subir
    const viewOnlyIds = new Set(
      (collabPaused || []).filter(r => normalizeRole(r.role) === 'view').map(r => r.album_id)
    );

    const activeAlbums = albums.filter(a =>
      a.isActive !== false && !pausedIds.has(a.id) &&
      (a.ownerId === user.id || !viewOnlyIds.has(a.id))
    );
    if (activeAlbums.length === 0) {
      setUploadStatus('No hay álbumes activos disponibles.');
      setPreparingPreview(false);
      return;
    }

    // NOTA: NO llamar a requestPermissionsAsync(true) aquí — en Android 14+
    // dispara el "Selector de fotos" del sistema, lo que rompe el flujo automático.
    // El permiso ACCESS_MEDIA_LOCATION se otorga vía manifest (app.json plugin config).

    // ── Fotos ya subidas por este usuario → excluirlas ────────────────────────
    const activeAlbumIds = activeAlbums.map(a => a.id);
    const { data: uploadedPhotos } = await supabase
      .from('photos')
      .select('taken_at, album_id, file_size, file_name')
      .eq('uploaded_by', user.id);

    // Clave robusta: redondear a segundos (no milisegundos) para tolerar diferencias
    // de precisión entre creationTime de MediaLibrary y taken_at en la BD
    const tsKey = (ms) => Math.floor(ms / 1000);
    const uploadedSet = new Set(
      (uploadedPhotos || []).map(p => tsKey(new Date(p.taken_at).getTime()) + '|' + p.album_id)
    );
    // Set global: timestamps de fotos que el usuario YA subió a cualquier álbum.
    // Independiente de AsyncStorage → sobrevive a reinstalaciones de la app.
    const uploadedTimestamps = new Set(
      (uploadedPhotos || []).map(p => tsKey(new Date(p.taken_at).getTime()))
    );
    const wasUploaded = (asset, albumId) =>
      uploadedSet.has(tsKey(new Date(asset.creationTime).getTime()) + '|' + albumId);
    const isUploadedAnywhere = (asset) =>
      activeAlbumIds.some(id => wasUploaded(asset, id));

    // Cargar IDs de fotos que el usuario descartó permanentemente
    // (si showAllPhotos = true, ignorar la lista de descartadas para mostrar absolutamente todo)
    let dismissedIds = new Set();
    if (!showAllPhotos) {
      try {
        const dismissedStr = await AsyncStorage.getItem(DISMISSED_PHOTOS_KEY);
        if (dismissedStr) dismissedIds = new Set(JSON.parse(dismissedStr));
      } catch (_) {}
    }

    // Cargar IDs de fotos ya subidas localmente (cache redundante con la BD)
    const uploadedAssetIds = await loadUploadedAssetIds();

    const candidates = [];
    setUploadStatus('Analizando ' + freshPhotos.length + ' fotos en ' + activeAlbums.length + ' álbumes...');
    let geoFailCount = 0, timeFailCount = 0, gpsReadCount = 0, noGpsCount = 0, alreadyUploadedCount = 0, dismissedCount = 0;
    for (const asset of freshPhotos) {
      // Saltar fotos que el usuario descartó permanentemente
      if (dismissedIds.has(asset.id)) { dismissedCount++; continue; }
      // Saltar fotos ya subidas (cache local) — capa adicional de seguridad
      if (uploadedAssetIds.has(String(asset.id))) { alreadyUploadedCount++; continue; }
      // Saltar fotos ya subidas a cualquier álbum (chequeo global por timestamp en BD).
      // Se omite solo si el usuario pidió explícitamente "Mostrar todas".
      if (!showAllPhotos && uploadedTimestamps.has(tsKey(new Date(asset.creationTime).getTime()))) {
        alreadyUploadedCount++;
        continue;
      }
      // Para assets del picker la ubicación viene del EXIF directamente
      let assetLocation = asset._exifLocation || null;
      if (!asset._fromPicker && !assetLocation) {
        try {
          const info = await MediaLibrary.getAssetInfoAsync(asset, { shouldDownloadFromNetwork: false });
          // Samsung/Android puede devolver location en distintos formatos
          let loc = info?.location;
          if (loc?.coords) loc = loc.coords;
          if (loc?.latitude != null) {
            assetLocation = { latitude: Number(loc.latitude), longitude: Number(loc.longitude) };
          } else if (info?.exif) {
            // Fallback: leer directamente del EXIF si está disponible
            const exif = info.exif;
            const rawLat = exif?.GPSLatitude ?? exif?.['{GPS}']?.Latitude;
            const rawLon = exif?.GPSLongitude ?? exif?.['{GPS}']?.Longitude;
            const latRef = exif?.GPSLatitudeRef ?? exif?.['{GPS}']?.LatitudeRef ?? 'N';
            const lonRef = exif?.GPSLongitudeRef ?? exif?.['{GPS}']?.LongitudeRef ?? 'W';
            if (rawLat != null && rawLon != null) {
              assetLocation = {
                latitude: Number(rawLat) * (latRef === 'S' ? -1 : 1),
                longitude: Number(rawLon) * (lonRef === 'W' ? -1 : 1),
              };
            }
          }
        } catch (e) {}
      }

      const locToCheck = assetLocation;
      const photoHasGps = locToCheck != null;
      if (photoHasGps) gpsReadCount++; else noGpsCount++;
      // Actualizar estado con diagnóstico en tiempo real
      setGpsScanStatus('GPS leído: ' + gpsReadCount + ' fotos ✓  |  Sin GPS: ' + noGpsCount + ' fotos');

      // Lógica de matching según combinación de filtros activos
      // Reglas:
      //   useGeo + useTime → debe cumplir AMBAS condiciones
      //   solo useGeo      → solo condición de zona
      //   solo useTime     → solo condición de fecha
      //   ninguno          → incluir en todos los álbumes activos

      const matchingAlbums = activeAlbums.filter(album => {
        // ── Filtro geográfico ──────────────────────────────────────────────
        if (useGeo && albumHasZone(album)) {
          if (!photoHasGps) {
            // Foto sin GPS leído: NO puede verificarse zona → excluir si solo hay geo
            // Solo incluir si también hay filtro de tiempo y la fecha coincide
            if (!useTime) { geoFailCount++; return false; }
            // Si hay tiempo también, dejar que el filtro de tiempo decida
          } else {
            if (!isInZone(locToCheck, album)) { geoFailCount++; return false; }
          }
        }

        // ── Filtro de fecha ────────────────────────────────────────────────
        if (useTime) {
          if (!album.dateFilter || !album.startDate || !album.endDate) return true;
          const takenAt = new Date(asset.creationTime);
          if (!(takenAt >= albumDateStart(album.startDate) && takenAt <= albumDateEnd(album.endDate))) {
            timeFailCount++;
            return false;
          }
        }

        return true;
      });

      // Filtrar álbumes donde la foto YA fue subida
      const freshAlbums = matchingAlbums.filter(album => !wasUploaded(asset, album.id));

      if (photoHasGps && freshAlbums.length > 0) {
        // GPS + coincide con álbum(es) nuevos → asignación automática
        candidates.push({
          id: asset.id, asset, targetAlbums: freshAlbums,
          selected: true, noGps: false, noMatch: false, gpsCoords: locToCheck,
        });
      } else if (photoHasGps && matchingAlbums.length > 0 && freshAlbums.length === 0) {
        // GPS + coincide con álbumes pero ya fue subida a todos ellos → omitir
        alreadyUploadedCount++;
      } else if (photoHasGps && matchingAlbums.length === 0) {
        // GPS + no coincide con ninguna zona → mostrar para asignación manual
        // (NO descartar silenciosamente — el usuario puede asignarla manualmente)
        if (!isUploadedAnywhere(asset)) {
          candidates.push({
            id: asset.id, asset, targetAlbums: [],
            selected: false, noGps: false, noMatch: true, gpsCoords: locToCheck,
          });
        } else {
          alreadyUploadedCount++;
        }
      } else if (!photoHasGps) {
        // Sin GPS → mostrar para asignación manual SIN auto-asignar.
        // Importante: NO inferir el álbum por la ubicación actual del dispositivo.
        // Inferir desde el GPS actual hace que screenshots, fotos descargadas,
        // etc. se auto-asignen al álbum donde estás físicamente, lo que es incorrecto.
        // Si la foto no tiene GPS propio, el USUARIO debe decidir el álbum manualmente.
        if (!isUploadedAnywhere(asset)) {
          candidates.push({
            id: asset.id, asset,
            targetAlbums: [],          // sin auto-asignar
            selected: false,           // sin auto-seleccionar
            noGps: true, noMatch: false,
            gpsCoords: null,
            inferred: false,
          });
        } else {
          alreadyUploadedCount++;
        }
      }
    }

    // Guardar info de diagnóstico para mostrar al usuario
    const diag = {
      total: freshPhotos.length,
      withGps: gpsReadCount,
      withoutGps: noGpsCount,
      uploaded: alreadyUploadedCount,
      dismissed: dismissedCount,
      geoFail: geoFailCount,
      timeFail: timeFailCount,
      candidates: candidates.length,
    };
    setDiagnosticInfo(diag);

    if (candidates.length === 0) {
      let reason = 'No hay fotos nuevas para subir.';
      if (freshPhotos.length === 0) {
        reason = 'No se detectaron fotos en el teléfono. Verifica permisos en Ajustes.';
      } else if (dismissedCount === freshPhotos.length) {
        reason = 'Todas las fotos están descartadas. Puedes restaurarlas en Opciones avanzadas.';
      } else if (alreadyUploadedCount > 0 && alreadyUploadedCount === freshPhotos.length - dismissedCount) {
        reason = 'Todas tus fotos ya fueron subidas (' + alreadyUploadedCount + ').';
      } else if (alreadyUploadedCount > 0) {
        reason = alreadyUploadedCount + ' ya subidas, ' + dismissedCount + ' descartadas. Las demás no coinciden con ningún álbum activo.';
      } else if (useGeo && geoFailCount > 0 && timeFailCount === 0) {
        reason = 'Ninguna foto está dentro de la zona de tus álbumes. Prueba desactivar "Validar zona" en Opciones avanzadas.';
      } else if (useTime && timeFailCount > 0 && geoFailCount === 0) {
        reason = 'Ninguna foto está dentro del horario de tus álbumes. Prueba desactivar "Validar horario" en Opciones avanzadas.';
      } else if (useGeo && useTime && (geoFailCount > 0 || timeFailCount > 0)) {
        reason = 'Ninguna foto coincide con la zona y horario. Prueba desactivar los filtros en Opciones avanzadas.';
      } else if (freshPhotos.length > 0) {
        reason = 'Las ' + freshPhotos.length + ' fotos no coinciden con ningún álbum activo.';
      }
      setUploadStatus(reason);
      setPreparingPreview(false);
      return;
    }

    setPreviewCandidates(candidates);
    setShowPreview(true);
    setPreparingPreview(false);
  };

  // ── Modo diagnóstico: mostrar TODAS las fotos sin filtros ──────────────────
  // Útil cuando el usuario dice "tomé una foto y no aparece"
  const prepareUploadAllPhotos = async () => {
    setShowAllPhotos(true);
    // forzar nueva ejecución después de actualizar el estado
    setTimeout(() => prepareUploadCandidates().finally(() => setShowAllPhotos(false)), 50);
  };

  // Limpiar lista de fotos descartadas
  const clearDismissedPhotos = async () => {
    Alert.alert(
      'Restaurar fotos descartadas',
      '¿Quieres volver a ver todas las fotos que habías descartado con la X?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Restaurar',
          onPress: async () => {
            try { await AsyncStorage.removeItem(DISMISSED_PHOTOS_KEY); } catch (_) {}
            setUploadStatus('✓ Lista de descartadas borrada. Toca "Ver fotos a subir" de nuevo.');
            setDiagnosticInfo(null);
          },
        },
      ]
    );
  };

  // ── Ejecutar subida desde la preview confirmada ────────────────────────────
  const executeUpload = async (opts) => {
    let toUpload = previewCandidates.filter(c => c.selected);
    if (toUpload.length === 0) return;

    // Se puede elegir cualquier imagen, pero una captura de pantalla nunca se sube
    // sin que el usuario lo confirme. (onPress pasa el evento del toque como 'opts':
    // por eso se compara con === true.)
    const decided = !!opts && opts.screenshotsDecided === true;
    const shots = toUpload.filter(c => classifyMedia(c.asset).screenshot);
    if (shots.length > 0 && !decided) {
      const one = shots.length === 1;
      const allShots = shots.length === toUpload.length; // no hay nada más que subir
      const what = allShots
        ? (one ? 'La foto elegida parece una captura de pantalla.' : 'Las ' + shots.length + ' fotos elegidas parecen capturas de pantalla.')
        : (one ? 'Una de las fotos elegidas parece una captura de pantalla.' : shots.length + ' de las fotos elegidas parecen capturas de pantalla.');
      Alert.alert(
        one ? 'Hay una captura de pantalla' : 'Hay ' + shots.length + ' capturas de pantalla',
        what + ' ¿Quieres subir' + (one ? 'la' : 'las') + ' al álbum?',
        [
          { text: 'Cancelar', style: 'cancel' },
          // "Subir sin capturas" solo tiene sentido si queda algo más que subir
          ...(allShots ? [] : [
            { text: 'Subir sin capturas', onPress: () => executeUpload({ screenshotsDecided: true, skipScreenshots: true }) },
          ]),
          { text: one ? 'Subirla igual' : 'Subirlas igual', onPress: () => executeUpload({ screenshotsDecided: true }) },
        ]
      );
      return;
    }
    if (decided && opts.skipScreenshots === true) {
      toUpload = toUpload.filter(c => !classifyMedia(c.asset).screenshot);
      if (toUpload.length === 0) return;
    }
    setShowPreview(false);
    setAutoUploadActive(true);
    setUploading(true);
    setProgress(0);
    setUploadRemaining(toUpload.length);

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setUploading(false); setAutoUploadActive(false); return; }

    // Subida directa: foto por foto, insert directo en `photos` table.
    // (NO usamos la cola pending_uploads porque requiere funciones SQL que aún
    // no están desplegadas. Cuando se desplieguen, podemos reactivar el path de cola.)
    let uploaded = 0, failed = 0, lastError = '';
    let totalOriginalBytes = 0, totalCompressedBytes = 0;
    const affectedAlbumIds = new Set();
    const successfulAssetIds = []; // IDs de fotos subidas con éxito (para cache local)

    for (let i = 0; i < toUpload.length; i++) {
      const { asset, targetAlbums } = toUpload[i];
      setUploadStatus('Subiendo ' + (i + 1) + ' de ' + toUpload.length + '...');
      try {
        const assetIsVideo = asset.mediaType === 'video' || isVideoFile(asset.filename);

        let arrayBuffer, fileExt, contentType;
        if (assetIsVideo) {
          // ── Video: subir sin comprimir ────────────────────────────────────────
          setUploadStatus('Subiendo video ' + (i + 1) + ' de ' + toUpload.length + '...');
          arrayBuffer = await fetch(asset.uri).then(r => r.arrayBuffer());
          fileExt = (asset.filename?.split('.').pop()?.toLowerCase()) || 'mp4';
          contentType = fileExt === 'mov' ? 'video/quicktime' : 'video/mp4';
          if (asset.fileSize) { totalOriginalBytes += asset.fileSize; totalCompressedBytes += arrayBuffer.byteLength; }
        } else {
          // ── Foto: comprimir como antes ────────────────────────────────────────
          setUploadStatus('Comprimiendo ' + (i + 1) + ' de ' + toUpload.length + '...');
          const compressedUri = await compressImage(asset.uri, asset.width, compressionQuality);
          if (asset.fileSize) totalOriginalBytes += asset.fileSize;
          arrayBuffer = await fetch(compressedUri).then(r => r.arrayBuffer());
          const validationError = validateImageBuffer(arrayBuffer);
          if (validationError) { lastError = validationError; failed++; continue; }
          totalCompressedBytes += arrayBuffer.byteLength;
          fileExt = 'jpg'; contentType = 'image/jpeg';
        }

        // Ubicación: del EXIF (picker) o de MediaLibrary (solo fotos), o fallback al GPS actual
        let assetLocation = asset._exifLocation || null;
        if (!assetIsVideo && !asset._fromPicker && !assetLocation) {
          try {
            const info = await MediaLibrary.getAssetInfoAsync(asset);
            assetLocation = info?.location || null;
          } catch (e) {}
        }

        setUploadStatus('Subiendo ' + (i + 1) + ' de ' + toUpload.length + '...');
        for (const album of targetAlbums) {
          const baseName = asset.filename?.replace(/\.[^.]+$/, '') || (assetIsVideo ? 'video' : 'photo');
          const fileName = Date.now() + '_' + baseName + '.' + fileExt;
          const storagePath = album.id + '/' + user.id + '/' + fileName;
          const { error: storageErr } = await supabase.storage
            .from('alubum-photos')
            .upload(storagePath, arrayBuffer, { contentType, upsert: false });
          if (storageErr) { lastError = storageErr.message || JSON.stringify(storageErr); failed++; continue; }
          const { data: urlData } = supabase.storage.from('alubum-photos').getPublicUrl(storagePath);
          const { error: dbErr } = await supabase.from('photos').insert({
            album_id: album.id, uploaded_by: user.id, storage_path: storagePath,
            public_url: urlData.publicUrl, taken_at: new Date(asset.creationTime).toISOString(),
            lat: assetIsVideo ? null : (assetLocation?.latitude ?? location?.latitude ?? null),
            lon: assetIsVideo ? null : (assetLocation?.longitude ?? location?.longitude ?? null),
            file_name: fileName, width: asset.width ?? null, height: asset.height ?? null,
            file_size: arrayBuffer.byteLength,
            // media_type omitido — la tabla no tiene esa columna en BD aún
          });
          if (dbErr) { lastError = 'DB: ' + (dbErr.message || JSON.stringify(dbErr)); failed++; }
          else { uploaded++; affectedAlbumIds.add(album.id); }
        }
        // Si al menos UN álbum se subió exitosamente, marcar el asset como subido
        if (asset?.id) successfulAssetIds.push(String(asset.id));
      } catch (e) { lastError = e?.message || String(e); failed++; }
      setProgress(Math.round(((i + 1) / toUpload.length) * 100));
      setUploadRemaining(toUpload.length - (i + 1));
    }

    // Persistir los IDs en AsyncStorage para que no vuelvan a aparecer
    await addUploadedAssetIds(successfulAssetIds);

    if (totalOriginalBytes > 0 && totalCompressedBytes > 0)
      setSavedBytes(totalOriginalBytes - totalCompressedBytes);

    // Actualizar photo_count y notificar — batch por álbum afectado
    const affectedAlbumIdList = [...affectedAlbumIds];
    const uploaderName = user.user_metadata?.full_name || user.email?.split('@')[0] || 'Alguien';
    const mySuccessNotifs = affectedAlbumIdList.map(albumId => ({
      user_id: user.id, type: 'upload_success',
      title: uploaded + ' foto' + (uploaded !== 1 ? 's' : '') + ' subida' + (uploaded !== 1 ? 's' : '') + ' correctamente',
      body: albums.find(a => a.id === albumId)?.name || '', album_id: albumId, read: false,
    }));
    await Promise.all([
      // a) actualizar photo_count + auto-cover en todos los álbumes afectados
      ...affectedAlbumIdList.map(async albumId => {
        const { count } = await supabase.from('photos').select('*', { count: 'exact', head: true }).eq('album_id', albumId);
        const { data: albumRow } = await supabase.from('albums').select('cover_url').eq('id', albumId).maybeSingle();
        const updates = { photo_count: count };
        if (!albumRow?.cover_url) {
          const { data: firstPhoto } = await supabase
            .from('photos').select('storage_path')
            .eq('album_id', albumId)
            .order('taken_at', { ascending: true })
            .limit(1).maybeSingle();
          if (firstPhoto?.storage_path) updates.cover_url = firstPhoto.storage_path;
        }
        await supabase.from('albums').update(updates).eq('id', albumId);
      }),
      // b) notificación de éxito al propio usuario (batch)
      mySuccessNotifs.length > 0
        ? supabase.from('notifications').insert(mySuccessNotifs)
        : Promise.resolve(),
    ]);
    // c) notificar colaboradores de todos los álbumes (batch de tokens por álbum)
    let allCollabs = [];
    if (affectedAlbumIdList.length > 0) {
      const { data } = await supabase
        .from('album_collaborators')
        .select('user_id, album_id')
        .in('album_id', affectedAlbumIdList)
        .neq('user_id', user.id);
      allCollabs = data || [];
    }
    if (allCollabs?.length > 0) {
      const pushTitle = uploaderName + ' subió ' + uploaded + ' foto' + (uploaded !== 1 ? 's' : '');
      const collabNotifs = allCollabs.map(c => {
        const album = albums.find(a => a.id === c.album_id);
        return { user_id: c.user_id, type: 'new_photo', title: pushTitle, body: 'Album: ' + (album?.name || ''), album_id: c.album_id, read: false };
      });
      const pushMessages = allCollabs.map(c => {
        const album = albums.find(a => a.id === c.album_id);
        return {
          userId: c.user_id,
          title: pushTitle,
          body: album?.name || '',
          data: { album_id: c.album_id, album_name: album?.name || '', album_emoji: album?.emoji },
        };
      });
      await Promise.all([
        supabase.from('notifications').insert(collabNotifs),
        sendPushBatch(pushMessages),
      ]);
    }

    setUploading(false);
    setAutoUploadActive(false);
    const savingsStr = (totalOriginalBytes > 0 && totalCompressedBytes > 0 && totalOriginalBytes > totalCompressedBytes)
      ? ' · ahorrado ' + formatBytes(totalOriginalBytes - totalCompressedBytes) : '';
    if (uploaded > 0 && failed === 0)
      setUploadStatus('✓ ' + uploaded + ' foto' + (uploaded !== 1 ? 's' : '') + ' subida' + (uploaded !== 1 ? 's' : '') + savingsStr);
    else if (uploaded > 0)
      setUploadStatus('✓ ' + uploaded + ' subidas' + savingsStr + (failed > 0 ? ' · ' + failed + ' fallaron' : ''));
    else
      setUploadStatus('Error al subir.' + (lastError ? ' (' + lastError + ')' : ' Verifica tu conexión.'));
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

    // En modo manual se saltan los filtros de zona y fecha
    if (!manualAlbumId) {
      const now = new Date();
      // Respetar dateFilter: si el álbum no tiene límite de tiempo, siempre está "en horario"
      const inTime = !activeAlbum.dateFilter || !activeAlbum.startDate || !activeAlbum.endDate
        ? true
        : (now >= new Date(activeAlbum.startDate) && now <= new Date(activeAlbum.endDate));
      if (useTime && !inTime) {
        setUploadStatus('El album "' + activeAlbum.name + '" esta fuera de su horario.');
        return;
      }
    }

    // En modo manual se suben todas las fotos recientes; en automático se filtra por fecha
    const candidates = manualAlbumId
      ? recentPhotos
      : recentPhotos.filter(a => passesDateFilter(a, activeAlbum));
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

    // ── Límite de fotos por colaborador ──────────────────────────────────────
    let effectiveCandidates = candidates;
    if (activeAlbum.maxPhotosPerUser !== null && activeAlbum.maxPhotosPerUser !== undefined) {
      const { count: alreadyUploaded } = await supabase
        .from('photos')
        .select('id', { count: 'exact', head: true })
        .eq('album_id', activeAlbum.id)
        .eq('uploaded_by', user.id);
      const remaining = activeAlbum.maxPhotosPerUser - (alreadyUploaded || 0);
      if (remaining <= 0) {
        setUploading(false);
        setAutoUploadActive(false);
        setUploadStatus('Ya alcanzaste el límite de ' + activeAlbum.maxPhotosPerUser + ' foto' + (activeAlbum.maxPhotosPerUser !== 1 ? 's' : '') + ' para este álbum.');
        return;
      }
      effectiveCandidates = candidates.slice(0, remaining);
      if (effectiveCandidates.length < candidates.length) {
        setUploadStatus('Subiendo ' + effectiveCandidates.length + ' foto' + (effectiveCandidates.length !== 1 ? 's' : '') + ' (límite del álbum)...');
      }
    }

    try {
      const queueCandidates = effectiveCandidates.map(asset => ({
        id: asset.id,
        asset,
        targetAlbums: [activeAlbum],
        selected: true,
      }));
      const { requested = 0, inserted = 0, requeued = 0 } = await enqueuePendingUploads({ userId: user.id, candidates: queueCandidates, source: 'auto' });
      await refreshUploadQueueSummary();
      setUploadStatus('Cola preparada: ' + requested + ' foto' + (requested !== 1 ? 's' : '') + ' (' + inserted + ' nueva' + (inserted !== 1 ? 's' : '') + ', ' + requeued + ' reactivada' + (requeued !== 1 ? 's' : '') + ').');
      await processPendingUploadQueue();
    } catch (e) {
      setUploading(false);
      setAutoUploadActive(false);
      setUploadStatus('No se pudo preparar la cola: ' + (e?.message || String(e)));
    }
    return;

    // Calidad efectiva: el álbum manda sobre la preferencia del usuario
    const effectiveQuality = activeAlbum.uploadQuality || compressionQuality;

    let uploaded = 0;
    let skipped = 0;
    let failed = 0;
    let lastError = '';
    let totalOriginalBytes = 0;
    let totalCompressedBytes = 0;

    for (let i = 0; i < effectiveCandidates.length; i++) {
      const asset = effectiveCandidates[i];
      setUploadStatus('Procesando ' + (i + 1) + ' de ' + effectiveCandidates.length + '...');
      try {
        // Obtener URI local y datos EXIF
        // En Android 10+ getAssetInfoAsync puede lanzar error si falta ACCESS_MEDIA_LOCATION;
        // en ese caso usamos los datos básicos del asset sin EXIF de ubicación.
        let info = null;
        let assetLocation = null;
        try {
          info = await MediaLibrary.getAssetInfoAsync(asset);
          assetLocation = info?.location || null;
        } catch (exifErr) {
          // Sin permiso de ubicación EXIF — continuamos sin ella
          info = { localUri: asset.uri, uri: asset.uri };
        }
        const uri = info.localUri || info.uri || asset.uri;
        if (!uri) { failed++; lastError = 'No se pudo obtener la ruta de la foto.'; continue; }

        // Filtro geo sobre coordenadas EXIF del asset (solo si están disponibles)
        if (useGeo && assetLocation) {
          if (!isInZone(assetLocation, activeAlbum)) { skipped++; continue; }
        }

        // ── Comprimir imagen ──────────────────────────────────────────────────
        setUploadStatus('Comprimiendo ' + (i + 1) + ' de ' + effectiveCandidates.length + '...');
        const compressedUri = await compressImage(uri, asset.width, effectiveQuality);

        // Leer como ArrayBuffer via XHR (más fiable que fetch para file:// en Android)
        if (asset.fileSize) totalOriginalBytes += asset.fileSize;
        const arrayBuffer = await readFileAsArrayBuffer(compressedUri);

        // Validar tamaño y tipo antes de subir
        const validationError = validateImageBuffer(arrayBuffer);
        if (validationError) {
          lastError = validationError;
          failed++;
          continue;
        }
        totalCompressedBytes += arrayBuffer.byteLength;

        setUploadStatus('Subiendo ' + (i + 1) + ' de ' + effectiveCandidates.length + '...');

        // Ruta en Storage — siempre .jpg tras comprimir
        const fileName = Date.now() + '_' + (asset.filename?.replace(/\.[^.]+$/, '') || 'photo') + '.jpg';
        const storagePath = activeAlbum.id + '/' + user.id + '/' + fileName;

        const { error: storageErr } = await supabase.storage
          .from('alubum-photos')
          .upload(storagePath, arrayBuffer, { contentType: 'image/jpeg', upsert: false });

        if (storageErr) {
          console.log('Storage error:', storageErr.message, storageErr);
          lastError = storageErr.message || storageErr.error || JSON.stringify(storageErr);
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
          lat: assetLocation?.latitude ?? location?.latitude ?? null,
          lon: assetLocation?.longitude ?? location?.longitude ?? null,
          file_name: fileName,
          width: asset.width ?? null,
          height: asset.height ?? null,
          file_size: arrayBuffer.byteLength,
        });

        if (dbErr) {
          console.log('DB error:', dbErr.message, dbErr);
          lastError = 'DB: ' + (dbErr.message || dbErr.details || JSON.stringify(dbErr));
          failed++;
        } else {
          uploaded++;
        }

      } catch (e) {
        console.log('Error subiendo foto ' + i + ':', e);
        lastError = e?.message || String(e);
        failed++;
      }

      setProgress(Math.round(((i + 1) / effectiveCandidates.length) * 100));
    }

    // Calcular y guardar bytes ahorrados para mostrar en UI
    if (totalOriginalBytes > 0 && totalCompressedBytes > 0) {
      setSavedBytes(totalOriginalBytes - totalCompressedBytes);
    }

    // Actualizar photo_count + auto-cover en el album
    if (uploaded > 0) {
      const { count } = await supabase
        .from('photos')
        .select('*', { count: 'exact', head: true })
        .eq('album_id', activeAlbum.id);
      const { data: albumRow } = await supabase.from('albums').select('cover_url').eq('id', activeAlbum.id).maybeSingle();
      const updates = { photo_count: count };
      if (!albumRow?.cover_url) {
        const { data: firstPhoto } = await supabase
          .from('photos').select('storage_path')
          .eq('album_id', activeAlbum.id)
          .order('taken_at', { ascending: true })
          .limit(1).maybeSingle();
        if (firstPhoto?.storage_path) updates.cover_url = firstPhoto.storage_path;
      }
      await supabase.from('albums').update(updates).eq('id', activeAlbum.id);

      // Insertar notificación de subida exitosa para el propio usuario
      await supabase.from('notifications').insert({
        user_id: user.id,
        type: 'upload_success',
        title: uploaded + ' foto' + (uploaded !== 1 ? 's' : '') + ' subida' + (uploaded !== 1 ? 's' : '') + ' correctamente',
        body: activeAlbum.name,
        data: { album_id: activeAlbum.id },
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
          data: { album_id: activeAlbum.id },
          read: false,
        }));
        await supabase.from('notifications').insert(notifRows);
        // Batch: un solo fetch de tokens + un request a Expo
        await sendPushToUsers(collabs.map(c => c.user_id), pushTitle, pushBody, pushData);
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
    } else if (skipped > 0 && uploaded === 0 && failed === 0) {
      setUploadStatus('Ninguna foto cumple los filtros de zona del album.');
    } else {
      setUploadStatus('Error al subir las fotos.' + (lastError ? ' (' + lastError + ')' : ' Verifica tu conexion.'));
    }
  };

  React.useEffect(() => {
    loadUserAlbums().then(list => {
      // Modo manual: preseleccionar el álbum recibido por parámetro
      if (manualAlbumId) {
        const found = list.find(a => a.id === manualAlbumId);
        if (found) {
          setActiveAlbum(found);
          setGeoStatus('Álbum seleccionado: ' + found.emoji + ' ' + found.name);
        }
      }
      requestPermissions(list).then(async () => {
        await refreshUploadQueueSummary();
        processPendingUploadQueue({ silent: true });
      });
    });
  }, [manualAlbumId]);

  const onRefresh = async () => {
    setRefreshing(true);
    const list = await loadUserAlbums();
    await requestPermissions(list);
    await refreshUploadQueueSummary();
    setRefreshing(false);
  };

  // ── Derivados solo de interfaz ─────────────────────────────────────────────
  const selectedCount = previewCandidates.filter(c => c.selected).length;
  // "Otras fotos": fuera de zona o sin GPS que todavía no tienen álbum elegido.
  const isOtherPhoto = (c) => (c.noGps || c.noMatch) && !c.selected;

  // Fotos listas para subir que muestra la vista principal.
  React.useEffect(() => { if (showPreview) setReadyCount(selectedCount); }, [showPreview, selectedCount]);
  React.useEffect(() => { if (diagnosticInfo && diagnosticInfo.candidates === 0) setReadyCount(0); }, [diagnosticInfo]);
  React.useEffect(() => { if (uploading) setReadyCount(null); }, [uploading]);
  // Al abrir la hoja: "Otras fotos" parte plegada (salvo que no haya nada más que
  // mostrar) y se borra el mensaje de avance del análisis, que ya terminó.
  React.useEffect(() => {
    if (!showPreview) return;
    setShowOtherPhotos(previewCandidates.length > 0 && previewCandidates.every(isOtherPhoto));
    setUploadStatus('');
  }, [showPreview]);

  // Filas de la hoja de revisión: un encabezado por álbum de destino y debajo sus
  // fotos de a 2 por fila; al final "Otras fotos". Cada foto guarda su índice
  // original (idx) porque el selector de álbum y el descarte trabajan por índice.
  const previewRows = React.useMemo(() => {
    const rows = [];
    const pushGrid = (items, prefix) => {
      for (let i = 0; i < items.length; i += 2) {
        rows.push({ type: 'row', key: prefix + items[i].c.id, items: items.slice(i, i + 2) });
      }
    };
    const groups = new Map(); // id de álbum → { album, items }
    const others = [];
    previewCandidates.forEach((c, idx) => {
      if (isOtherPhoto(c)) { others.push({ c, idx }); return; }
      const album = c.targetAlbums[0] || null;
      const key = album ? String(album.id) : 'sin-album';
      if (!groups.has(key)) groups.set(key, { album, items: [] });
      groups.get(key).items.push({ c, idx });
    });
    groups.forEach((g, key) => {
      rows.push({ type: 'album', key: 'album-' + key, album: g.album, count: g.items.filter(it => it.c.selected).length });
      pushGrid(g.items, 'foto-' + key + '-');
    });
    if (others.length > 0) {
      rows.push({ type: 'others', key: 'otras', count: others.length });
      if (showOtherPhotos) pushGrid(others, 'otra-');
    }
    return rows;
  }, [previewCandidates, showOtherPhotos]);

  return (
    <View style={{ flex: 1 }}>
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.brand} colors={[C.brand]} />}
    >
      <View style={styles.uploadHeader}>
        <Text style={{fontSize: 34, fontFamily: F.display, color: C.text, letterSpacing: -0.8}}>
          {manualAlbumId ? 'Subida manual' : 'Subida automática'}
        </Text>
        {manualAlbumId && activeAlbum ? (
          <Text style={{fontSize: 13, color: C.textFaint, fontFamily: F.regular, marginTop: 4}}>
            {activeAlbum.name}
          </Text>
        ) : (
          <Text style={{fontSize: 12.5, color: C.textFaint, fontFamily: F.regular, marginTop: 6}}>
            Tus fotos del evento se suben solas, sin abrir la app.
          </Text>
        )}
      </View>

      {/* ── Banner de diagnóstico de permisos ────────────────────────────── */}
      {mediaAccessLevel === 'limited' && (
        <View style={{marginHorizontal: 20, marginBottom: 12, backgroundColor: '#FFF4E5', borderRadius: 12, padding: 14, borderWidth: 1, borderColor: '#FFB300'}}>
          <Text style={{fontSize: 14, fontFamily: F.bold, color: '#7C5D00', marginBottom: 6}}>
            ⚠️ Acceso limitado a tus fotos
          </Text>
          <Text style={{fontSize: 12, color: '#7C5D00', fontFamily: F.regular, marginBottom: 10, lineHeight: 17}}>
            Tienes habilitado solo el modo <Text style={{fontFamily: F.bold}}>"Acceso a fotos seleccionadas"</Text>. Para detectar automáticamente las fotos de tu cámara y filtrarlas por zona, necesitas dar acceso completo:{'\n\n'}
            <Text style={{fontFamily: F.semibold}}>Ajustes → Aplicaciones → alboom → Permisos → Fotos y videos → Permitir todo</Text>
          </Text>
          <TouchableOpacity
            onPress={() => Linking.openSettings()}
            style={{backgroundColor: '#FFB300', borderRadius: 8, paddingVertical: 10, alignItems: 'center'}}>
            <Text style={{fontSize: 13, color: 'white', fontFamily: F.bold}}>Abrir ajustes de permisos</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ── Banner: no se encontró álbum de cámara ──────────────────────── */}
      {cameraAlbumName === null && mediaPermission === 'granted' && (
        <View style={{marginHorizontal: 20, marginBottom: 12, backgroundColor: '#FDECEA', borderRadius: 12, padding: 14, borderWidth: 1, borderColor: C.error}}>
          <Text style={{fontSize: 14, fontFamily: F.bold, color: C.error, marginBottom: 6}}>
            ❌ No detectamos tu álbum de cámara
          </Text>
          <Text style={{fontSize: 12, color: C.error, fontFamily: F.regular, lineHeight: 17}}>
            alboom busca el álbum donde tu app de cámara guarda las fotos (carpeta DCIM). Toma una foto con la cámara estándar de tu teléfono y toca "↻ Actualizar".
          </Text>
          <TouchableOpacity onPress={loadRecentPhotos} style={{marginTop: 10, backgroundColor: C.error, borderRadius: 8, paddingVertical: 8, alignItems: 'center'}}>
            <Text style={{fontSize: 12, color: 'white', fontFamily: F.bold}}>↻ Actualizar</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ── Estado en una frase + fotos listas para subir ────────────────── */}
      {(() => {
        const sinFechas = !activeAlbum || !activeAlbum.dateFilter || !activeAlbum.startDate || !activeAlbum.endDate;
        const dentroFecha = sinFechas
          || (new Date() >= new Date(activeAlbum.startDate) && new Date() <= new Date(activeAlbum.endDate));
        const live = !!activeAlbum && dentroFecha;
        const statusText = activeAlbum
          ? (manualAlbumId ? `Subirás a ${activeAlbum.name}`
            : dentroFecha ? `Estás en ${activeAlbum.name}`
            : `Estás en ${activeAlbum.name}, fuera de su horario`)
          : location ? 'No estás en ningún álbum activo'
          : (locationPermission && locationPermission !== 'granted') ? 'Activa la ubicación para saber en qué álbum estás'
          : 'Buscando tu ubicación…';
        const countText = readyCount === null
          ? 'Toca "Ver fotos a subir" para buscar fotos nuevas.'
          : readyCount === 0
            ? 'No hay fotos nuevas para subir.'
            : `${readyCount} foto${readyCount !== 1 ? 's' : ''} lista${readyCount !== 1 ? 's' : ''} para subir`;
        return (
          <View style={[styles.configBlock, {padding: SP.lg, borderWidth: 1, borderColor: live ? C.liveLine : C.border, backgroundColor: live ? C.liveTint : C.surface}]}>
            <View style={{flexDirection: 'row', alignItems: 'center', gap: SP.sm}}>
              {live
                ? <PinCheckIcon color={C.live} size={SIZE.iconMd} />
                : <PinIcon color={C.textFaint} size={SIZE.iconMd} />}
              <Text style={[T.h3, {flex: 1, color: C.text}]}>{statusText}</Text>
            </View>
            <Text style={[T.body, {color: C.textSoft, marginTop: SP.sm}]}>{countText}</Text>
            {queueSummary.total > 0 && (
              <Text style={[T.caption, {color: queueSummary.failed > 0 ? C.error : C.textFaint, marginTop: SP.xs}]}>
                {queueSummary.total} en cola de subida{queueSummary.failed > 0 ? ` · ${queueSummary.failed} con error` : ''}
              </Text>
            )}
            {uploadStatus !== '' && !uploading && (
              <Text style={[T.caption, {color: C.textSoft, marginTop: SP.sm}]}>{uploadStatus}</Text>
            )}
            {diagnosticInfo && diagnosticInfo.candidates === 0 && !showAdvanced && (
              <TouchableOpacity onPress={() => setShowAdvanced(true)} hitSlop={10} style={{marginTop: SP.sm, alignSelf: 'flex-start'}}>
                <Text style={[T.caption, {color: C.brand, fontFamily: F.semibold}]}>Ver detalle en Opciones avanzadas</Text>
              </TouchableOpacity>
            )}
          </View>
        );
      })()}

      {uploading && (
        <View style={styles.progressWrap}>
          <View style={styles.progressBg}>
            <Animated.View style={[styles.progressFill, {width: progress + '%'}]} />
          </View>
          <Text style={styles.progressLabel}>{uploadStatus || (progress < 100 ? progress + '%' : '¡Completado! ✓')}</Text>
        </View>
      )}

      {/* Botón principal: preparar preview */}
      <TouchableOpacity
        style={[styles.btnPrimary, {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: (autoUploadActive || preparingPreview) ? 0.6 : 1}]}
        onPress={prepareUploadCandidates}
        disabled={autoUploadActive || preparingPreview}>
        <SearchIcon color="#fff" size={16} />
        <Text style={styles.btnText}>
          {autoUploadActive ? 'Subiendo...' : preparingPreview ? 'Analizando fotos...' : 'Ver fotos a subir'}
        </Text>
      </TouchableOpacity>

      {/* Subida en segundo plano (geofencing) — interruptor */}
      {!manualAlbumId && (
        <View style={[styles.configBlock, {flexDirection: 'row', alignItems: 'center', gap: SP.md, padding: SP.lg}]}>
          <View style={{flex: 1}}>
            <Text style={[T.bodyMed, {color: C.text}]}>Subida en segundo plano</Text>
            <Text style={[T.caption, {color: C.textFaint, marginTop: 2}]}>
              {bgUploadOn
                ? 'Tus fotos se suben solas al salir de la zona de un álbum.'
                : 'Actívala para que tus fotos se suban solas al salir de la zona, sin abrir la app.'}
            </Text>
          </View>
          <AppToggle
            value={bgUploadOn}
            onPress={bgUploadOn ? explainBgUploadOff : handleEnableBgUpload}
            accessibilityLabel="Subida en segundo plano"
          />
        </View>
      )}

      {/* ── Opciones avanzadas (plegadas por defecto) ────────────────────── */}
      <TouchableOpacity
        onPress={() => setShowAdvanced(v => !v)}
        accessibilityRole="button"
        accessibilityState={{expanded: showAdvanced}}
        style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 20, marginBottom: SP.sm, paddingVertical: SP.md, minHeight: 44}}>
        <Text style={[T.bodyMed, {color: C.textSoft}]}>Opciones avanzadas</Text>
        <Text style={{fontSize: 22, color: C.textFaint, transform: [{rotate: showAdvanced ? '90deg' : '0deg'}]}}>›</Text>
      </TouchableOpacity>

      {showAdvanced && (
        <>
          <View style={styles.configBlock}>
            <View style={styles.configRow}>
              <Text style={styles.configLabel}>Álbumes activos</Text>
              <Text style={styles.configVal}>{albums.length}</Text>
            </View>
            <View style={[styles.configRow, {opacity: useTime ? 1 : 0.4}]}>
              <Text style={styles.configLabel}>Validar horario</Text>
              <AppToggle value={useTime} onPress={() => setUseTime(!useTime)} accessibilityLabel="Validar horario" />
            </View>
            <View style={[styles.configRow, {opacity: useGeo ? 1 : 0.4}]}>
              <Text style={styles.configLabel}>Validar zona</Text>
              <AppToggle value={useGeo} onPress={() => setUseGeo(!useGeo)} accessibilityLabel="Validar zona geográfica" />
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
                  { key: 'alta',  label: 'Alta'  },
                  { key: 'media', label: 'Media' },
                  { key: 'baja',  label: 'Baja'  },
                ].map(opt => (
                  <TouchableOpacity
                    key={opt.key}
                    onPress={() => setCompressionQuality(opt.key)}
                    style={{
                      flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10,
                      backgroundColor: compressionQuality === opt.key ? C.brand : C.surface2,
                      borderWidth: 1,
                      borderColor: compressionQuality === opt.key ? C.brand : 'transparent',
                    }}>
                    <Text style={{
                      fontSize: 13, fontFamily: F.semibold,
                      color: compressionQuality === opt.key ? '#fff' : C.text,
                    }}>{opt.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>

          <View style={styles.geoCard}>
            <View style={styles.geoCardHeader}>
              <Text style={styles.geoCardTitle}>Mi ubicación actual</Text>
              <TouchableOpacity style={[styles.geoCardBtn, {flexDirection: 'row', alignItems: 'center', gap: 6}]} onPress={() => getCurrentLocation()}>
                <RefreshIcon color="#fff" size={13} />
                <Text style={styles.geoCardBtnText}>Actualizar GPS</Text>
              </TouchableOpacity>
            </View>
            <View style={[styles.geoStatusBadge, {backgroundColor: activeAlbum ? C.successLight : C.surface2}]}>
              <Text style={[styles.geoStatusText, {color: activeAlbum ? C.successDark : C.textFaint}]}>
                {geoStatus}
              </Text>
            </View>
            {location && (
              <View style={{flexDirection: 'row', gap: 10, marginTop: 12}}>
                <View style={{flex: 1, backgroundColor: C.surface2, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 13}}>
                  <Text style={{fontSize: 10, fontFamily: F.semibold, letterSpacing: 0.8, color: C.textFaint}}>LATITUD</Text>
                  <Text style={{fontSize: 14, fontFamily: F.mono, color: C.text, marginTop: 3}}>{location.latitude.toFixed(5)}</Text>
                </View>
                <View style={{flex: 1, backgroundColor: C.surface2, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 13}}>
                  <Text style={{fontSize: 10, fontFamily: F.semibold, letterSpacing: 0.8, color: C.textFaint}}>LONGITUD</Text>
                  <Text style={{fontSize: 14, fontFamily: F.mono, color: C.text, marginTop: 3}}>{location.longitude.toFixed(5)}</Text>
                </View>
              </View>
            )}
            {gpsScanStatus !== '' && (
              <Text style={[T.caption, {color: C.textFaint, marginTop: SP.md}]}>Último análisis · {gpsScanStatus}</Text>
            )}
          </View>

          {/* ── Diagnóstico siempre visible: fotos de cámara detectadas ───────── */}
          {cameraAlbumName && recentPhotos.length > 0 && (
            <View style={{marginHorizontal: 20, marginBottom: 12, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: C.surface2, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 10}}>
              <CameraIcon color={C.textFaint} size={18} />
              <Text style={{flex: 1, fontSize: 12.5, color: C.textFaint, fontFamily: F.regular}}>
                <Text style={{fontFamily: F.semibold, color: C.text}}>{recentPhotos.length}</Text> foto{recentPhotos.length !== 1 ? 's' : ''} de cámara · álbum "<Text style={{fontFamily: F.semibold, color: C.text}}>{cameraAlbumName}</Text>"
              </Text>
              <TouchableOpacity onPress={loadRecentPhotos} hitSlop={10}>
                <RefreshIcon color={C.brand} size={16} />
              </TouchableOpacity>
            </View>
          )}

          {/* Diagnóstico detallado: cuando se analizó pero no aparecieron candidatos */}
          {diagnosticInfo && diagnosticInfo.candidates === 0 && !preparingPreview && !autoUploadActive && (
            <View style={{marginHorizontal: 20, backgroundColor: C.surface, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: C.border}}>
              <Text style={{fontSize: 12, color: C.textSoft, fontFamily: F.semibold, marginBottom: 10}}>Análisis de fotos</Text>
              {/* Stats GPS — dos cifras grandes (legibles de un vistazo) */}
              <View style={{flexDirection: 'row', gap: 10, marginBottom: 10}}>
                <View style={{flex: 1, backgroundColor: C.surface2, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14}}>
                  <Text style={{fontSize: 28, fontFamily: F.display, color: C.text, letterSpacing: -0.6}}>{diagnosticInfo.withGps}</Text>
                  <View style={{flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4}}>
                    <CheckIcon color={C.live} size={13} />
                    <Text style={{fontSize: 11.5, color: C.textSoft, fontFamily: F.regular}}>con datos de GPS</Text>
                  </View>
                </View>
                <View style={{flex: 1, backgroundColor: C.surface2, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14}}>
                  <Text style={{fontSize: 28, fontFamily: F.display, color: C.textFaint, letterSpacing: -0.6}}>{diagnosticInfo.withoutGps}</Text>
                  <Text style={{fontSize: 11.5, color: C.textSoft, fontFamily: F.regular, marginTop: 4}}>sin GPS · se omiten</Text>
                </View>
              </View>
              {/* Chips de detalle */}
              <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10}}>
                <View style={{backgroundColor: C.surface2, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4}}>
                  <Text style={{fontSize: 11, color: C.text}}>Total: <Text style={{fontFamily: F.semibold}}>{diagnosticInfo.total}</Text></Text>
                </View>
                {diagnosticInfo.uploaded > 0 && (
                  <View style={{backgroundColor: C.surface2, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4}}>
                    <Text style={{fontSize: 11, color: C.text}}>Ya subidas: <Text style={{fontFamily: F.semibold}}>{diagnosticInfo.uploaded}</Text></Text>
                  </View>
                )}
                {diagnosticInfo.dismissed > 0 && (
                  <View style={{backgroundColor: '#FFF3CD', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4}}>
                    <Text style={{fontSize: 11, color: '#7C5D00'}}>Descartadas: <Text style={{fontFamily: F.semibold}}>{diagnosticInfo.dismissed}</Text></Text>
                  </View>
                )}
                {diagnosticInfo.geoFail > 0 && (
                  <View style={{backgroundColor: '#FFEDED', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4}}>
                    <Text style={{fontSize: 11, color: C.error}}>Fuera de zona: <Text style={{fontFamily: F.semibold}}>{diagnosticInfo.geoFail}</Text></Text>
                  </View>
                )}
                {diagnosticInfo.timeFail > 0 && (
                  <View style={{backgroundColor: '#FFEDED', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4}}>
                    <Text style={{fontSize: 11, color: C.error}}>Fuera de horario: <Text style={{fontFamily: F.semibold}}>{diagnosticInfo.timeFail}</Text></Text>
                  </View>
                )}
              </View>
              {/* Acciones de recuperación */}
              <View style={{flexDirection: 'row', gap: 8, flexWrap: 'wrap'}}>
                {/* Botón principal: empezar de cero */}
                <TouchableOpacity
                  onPress={async () => {
                    try {
                      await AsyncStorage.removeItem(DISMISSED_PHOTOS_KEY);
                      await AsyncStorage.removeItem(UPLOADED_ASSETS_KEY);
                    } catch (_) {}
                    setDiagnosticInfo(null);
                    setUploadStatus('Caché limpio. Volviendo a analizar...');
                    await loadRecentPhotos();
                    prepareUploadCandidates();
                  }}
                  style={{flex: 1, minWidth: '100%', backgroundColor: C.brand, borderRadius: 8, paddingVertical: 10, alignItems: 'center'}}>
                  <Text style={{fontSize: 13, color: 'white', fontFamily: F.bold}}>Empezar de cero (limpiar caché + analizar)</Text>
                </TouchableOpacity>
                {diagnosticInfo.dismissed > 0 && (
                  <TouchableOpacity
                    onPress={clearDismissedPhotos}
                    style={{flex: 1, minWidth: 140, backgroundColor: C.brandLight, borderRadius: 8, paddingVertical: 8, alignItems: 'center'}}>
                    <Text style={{fontSize: 12, color: C.brand, fontFamily: F.semibold}}>Restaurar descartadas</Text>
                  </TouchableOpacity>
                )}
                {(useGeo || useTime) && (
                  <TouchableOpacity
                    onPress={() => { setUseGeo(false); setUseTime(false); setUploadStatus('Filtros desactivados — toca "Ver fotos a subir"'); setDiagnosticInfo(null); }}
                    style={{flex: 1, minWidth: 140, backgroundColor: C.surface2, borderRadius: 8, paddingVertical: 8, alignItems: 'center'}}>
                    <Text style={{fontSize: 12, color: C.text, fontFamily: F.semibold}}>Quitar filtros</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}

          {queueSummary.total > 0 && (
            <View style={{marginHorizontal: 20, backgroundColor: C.surface, borderRadius: 10, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: C.border}}>
              <Text style={{fontSize: 12, color: C.text, fontFamily: F.semibold, textAlign: 'center'}}>
                Cola: {queueSummary.queued} pendiente{queueSummary.queued !== 1 ? 's' : ''} · {queueSummary.retrying} reintento{queueSummary.retrying !== 1 ? 's' : ''} · {queueSummary.processing} en proceso · {queueSummary.failed} fallida{queueSummary.failed !== 1 ? 's' : ''}
              </Text>
              {queueSummary.lastError && (
                <Text style={{fontSize: 11, color: C.error, textAlign: 'center', marginTop: 4}} numberOfLines={2}>
                  Ultimo error: {queueSummary.lastError}
                </Text>
              )}
              {queueItems.slice(0, 4).map(item => (
                <View key={item.id} style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 6}}>
                  <Text style={{flex: 1, fontSize: 11, color: C.textSoft}} numberOfLines={1}>
                    {item.file_name || 'Foto sin nombre'}
                  </Text>
                  <Text style={{fontSize: 11, color: item.status === 'failed' ? C.error : C.brand, fontFamily: F.semibold}}>
                    {item.status}{item.status === 'retrying' ? ' ' + item.attempt_count + '/' + item.max_attempts : ''}
                  </Text>
                </View>
              ))}
              <TouchableOpacity
                onPress={() => processPendingUploadQueue()}
                disabled={uploading || autoUploadActive}
                style={{alignSelf: 'center', marginTop: 8, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: C.brandLight}}>
                <Text style={{fontSize: 12, color: C.brand, fontFamily: F.semibold}}>Procesar cola</Text>
              </TouchableOpacity>
            </View>
          )}

          {recentPhotos.length > 0 && (
            <>
              <Text style={styles.recentTitle}>
                Fotos en tu teléfono ({recentPhotos.length}{loadingRecent ? '+' : ''})
                {loadingRecent ? '  ·  cargando…' : ''}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{paddingHorizontal: 20, marginBottom: 4}}>
                {recentPhotos.slice(0, 15).map((photo, i) => {
                  const passes = activeAlbum ? passesDateFilter(photo, activeAlbum) : true;
                  return (
                    <View key={i} style={{marginRight: 6, position: 'relative'}}>
                      <ExpoImage
                        source={{ uri: photo.uri }}
                        style={{
                          width: 72, height: 72, borderRadius: 10,
                          backgroundColor: C.surface2,
                          opacity: activeAlbum && !passes ? 0.35 : 1,
                        }}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        recyclingKey={photo.id}
                        transition={0}
                      />
                      {activeAlbum && passes && (
                        <View style={{position: 'absolute', top: 4, right: 4, backgroundColor: C.successDark, borderRadius: 8, width: 16, height: 16, alignItems: 'center', justifyContent: 'center'}}>
                          <Text style={{fontSize: 9, color: 'white'}}>✓</Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              </ScrollView>
              {activeAlbum && (() => {
                const enFechas = recentPhotos.filter(a => passesDateFilter(a, activeAlbum)).length;
                return (
                  <Text style={[T.micro, {color: C.textFaint, textAlign: 'center', marginBottom: 20, paddingHorizontal: 20}]}>
                    {enFechas === 0
                      ? `Ninguna foto de tu cámara está dentro de las fechas de "${activeAlbum.name}"`
                      : `${enFechas} foto${enFechas !== 1 ? 's' : ''} de tu cámara ${enFechas !== 1 ? 'están' : 'está'} dentro de las fechas de "${activeAlbum.name}"`}
                  </Text>
                );
              })()}
            </>
          )}

          {/* Botón de mantenimiento: limpiar cache local */}
          <TouchableOpacity
            onPress={() => {
              Alert.alert(
                'Limpiar cache de fotos',
                'Esto borrará la lista local de fotos descartadas (con ✕) y de fotos ya subidas. Las fotos del álbum en Supabase NO se borran. Útil si fotos no aparecen aunque deberían.',
                [
                  { text: 'Cancelar', style: 'cancel' },
                  {
                    text: 'Limpiar cache',
                    style: 'destructive',
                    onPress: async () => {
                      try {
                        await AsyncStorage.removeItem(DISMISSED_PHOTOS_KEY);
                        await AsyncStorage.removeItem(UPLOADED_ASSETS_KEY);
                      } catch (_) {}
                      setDiagnosticInfo(null);
                      setUploadStatus('Caché limpio. Toca "Ver fotos a subir" de nuevo.');
                    },
                  },
                ]
              );
            }}
            style={{marginHorizontal: 20, marginTop: 12, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8}}>
            <TrashIcon color={C.textFaint} size={15} />
            <Text style={{fontSize: 12.5, color: C.textFaint, fontFamily: F.regular}}>
              Limpiar caché de fotos subidas/descartadas
            </Text>
          </TouchableOpacity>
        </>
      )}

      {/* Modal de preview de fotos */}
      {/* Overlay de carga mientras se analizan las fotos a subir */}
      <Modal visible={preparingPreview} transparent animationType="fade">
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ backgroundColor: C.surface, borderRadius: 18, paddingVertical: 26, paddingHorizontal: 32, alignItems: 'center', gap: 14, maxWidth: '80%' }}>
            <ActivityIndicator size="large" color={C.brand} />
            <Text style={{ color: C.text, fontFamily: F.semibold, fontSize: 15 }}>Analizando fotos…</Text>
            {uploadStatus ? (
              <Text style={{ color: C.textFaint, fontFamily: F.regular, fontSize: 12, textAlign: 'center' }}>{uploadStatus}</Text>
            ) : null}
          </View>
        </View>
      </Modal>

      <Modal visible={showPreview} transparent animationType="slide">
        <View style={{flex:1, backgroundColor:'rgba(0,0,0,0.5)', justifyContent:'flex-end'}}>
          <View style={{backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, height: '90%'}}>
            {/* Header */}
            <View style={{flexDirection:'row', alignItems:'center', justifyContent:'space-between', padding: 20, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: C.border}}>
              <View>
                <Text style={{fontSize: 18, fontFamily: F.bold, color: C.text}}>
                  {previewCandidates.filter(c=>c.selected).length} fotos para subir
                </Text>
                <Text style={{fontSize: 12, color: C.textFaint, fontFamily: F.regular, marginTop: 2}}>
                  Toca una foto para quitarla de la selección
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowPreview(false)} style={{padding: 6}}>
                <Text style={{fontSize: 22, color: C.textFaint}}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Lista virtualizada: primero las fotos seleccionadas, agrupadas por álbum de
                destino; al final "Otras fotos" (fuera de zona / sin GPS), plegadas. */}
            <FlatList
              style={{ flex: 1 }}
              data={previewRows}
              keyExtractor={(row) => row.key}
              contentContainerStyle={{ padding: 12 }}
              removeClippedSubviews
              windowSize={5}
              maxToRenderPerBatch={8}
              initialNumToRender={8}
              renderItem={({ item: row }) => {
                if (row.type === 'album') {
                  return (
                    <View style={{flexDirection: 'row', alignItems: 'center', gap: SP.sm, marginTop: SP.sm, marginBottom: SP.sm}}>
                      <Text style={[T.bodyMed, {flex: 1, color: C.text}]} numberOfLines={1}>
                        {row.album ? `${row.album.emoji || '📸'} ${row.album.name}` : 'Sin álbum'}
                      </Text>
                      <Text style={[T.caption, {color: C.textFaint}]}>
                        {row.count} foto{row.count !== 1 ? 's' : ''}
                      </Text>
                    </View>
                  );
                }
                if (row.type === 'others') {
                  return (
                    <TouchableOpacity
                      onPress={() => setShowOtherPhotos(v => !v)}
                      accessibilityRole="button"
                      accessibilityState={{expanded: showOtherPhotos}}
                      style={{flexDirection: 'row', alignItems: 'center', gap: SP.sm, marginTop: SP.md, marginBottom: SP.sm, padding: SP.md, borderRadius: R.md, backgroundColor: C.surface2}}>
                      <View style={{flex: 1}}>
                        <Text style={[T.bodyMed, {color: C.text}]}>Otras fotos ({row.count})</Text>
                        <Text style={[T.caption, {color: C.textFaint}]}>Fuera de zona o sin GPS. Toca una para elegir su álbum.</Text>
                      </View>
                      <Text style={{fontSize: 22, color: C.textFaint, transform: [{rotate: showOtherPhotos ? '90deg' : '0deg'}]}}>›</Text>
                    </TouchableOpacity>
                  );
                }
                return (
                  <View style={{flexDirection: 'row', gap: 6, marginBottom: 6}}>
                    {row.items.map(({ c, idx }) => (
                      <TouchableOpacity
                        key={c.id}
                        onPress={() => {
                          if (c.noGps || c.noMatch) {
                            // Sin GPS o fuera de zona → abrir selector de álbum
                            setAlbumPickerIdx(idx);
                          } else {
                            // GPS + álbum asignado → toggle selección
                            setPreviewCandidates(prev => prev.map((p, i) => i === idx ? {...p, selected: !p.selected} : p));
                          }
                        }}
                        style={{position:'relative'}}>
                        <ExpoImage
                          contentFit="cover"
                          cachePolicy="memory-disk"
                          recyclingKey={c.asset.id}
                          transition={0}
                          source={{uri: c.asset.uri}}
                          style={{
                            width: previewThumb, height: previewThumb, borderRadius: 10,
                            opacity: c.selected ? 1 : 0.35,
                            borderWidth: (c.noGps || c.noMatch) && !c.selected ? 2 : c.selected ? 2 : 0,
                            borderColor: (c.noGps || c.noMatch) && !c.selected ? '#FFB300' : C.brand,
                          }}
                        />
                        {/* Indicador de video */}
                        {(c.asset.mediaType === 'video' || isVideoFile(c.asset.filename)) && (
                          <View style={{position:'absolute', top:0, left:0, right:0, bottom:0, alignItems:'center', justifyContent:'center', borderRadius:10}}>
                            <View style={{backgroundColor:'rgba(0,0,0,0.55)', borderRadius:20, width:34, height:34, alignItems:'center', justifyContent:'center'}}>
                              <Text style={{fontSize:16}}>▶</Text>
                            </View>
                            {c.asset.duration > 0 && (
                              <View style={{position:'absolute', bottom:22, right:4, backgroundColor:'rgba(0,0,0,0.7)', borderRadius:4, paddingHorizontal:3, paddingVertical:1}}>
                                <Text style={{fontSize:8, color:'white', fontFamily:F.medium}}>
                                  {Math.floor(c.asset.duration/60)}:{String(Math.round(c.asset.duration%60)).padStart(2,'0')}
                                </Text>
                              </View>
                            )}
                          </View>
                        )}
                        {/* Álbumes destino — barra inferior */}
                        <View style={{position:'absolute', bottom:0, left:0, right:0,
                          borderBottomLeftRadius:10, borderBottomRightRadius:10, overflow:'hidden'}}>
                          {c.targetAlbums.length > 0 ? (
                            <View style={{backgroundColor:'rgba(0,0,0,0.76)', paddingHorizontal:6, paddingVertical:5}}>
                              <Text style={{fontSize:11, color:'white', fontFamily:F.semibold, lineHeight:14}} numberOfLines={1}>
                                {c.targetAlbums[0].emoji} {c.targetAlbums[0].name}
                                {c.targetAlbums.length > 1 ? ` +${c.targetAlbums.length-1}` : ''}
                              </Text>
                            </View>
                          ) : (!c.noGps && !c.noMatch) ? (
                            <View style={{backgroundColor:'rgba(229,57,53,0.88)', paddingHorizontal:6, paddingVertical:5}}>
                              <Text style={{fontSize:11, color:'white', fontFamily:F.semibold}}>Sin álbum</Text>
                            </View>
                          ) : null}
                        </View>
                        {/* Indicador GPS */}
                        <View style={{position:'absolute', top: 4, right: 4, backgroundColor:'rgba(0,0,0,0.8)', borderRadius: 6, padding: 3}}>
                          {c.noGps
                            ? <Text style={{fontSize: 9, color:'#FFB300'}}>
                                {c.inferred ? '📍 inferido' : c.targetAlbums.length > 0 ? '📍 manual' : '📍 sin GPS'}
                              </Text>
                            : c.noMatch
                              ? <Text style={{fontSize: 9, color:'#FF8C00'}}>📍 fuera zona</Text>
                              : c.gpsCoords?.latitude != null && c.gpsCoords?.longitude != null
                                ? <Text style={{fontSize: 8, color:'#7CFC00'}} numberOfLines={2}>
                                    {'📍' + Number(c.gpsCoords.latitude).toFixed(3) + '\n' + Number(c.gpsCoords.longitude).toFixed(3)}
                                  </Text>
                                : <Text style={{fontSize: 9, color:'#7CFC00'}}>📍 ✓</Text>
                          }
                        </View>
                        {/* X para fotos con GPS auto-asignadas deseleccionadas */}
                        {!c.selected && !c.noGps && !c.noMatch && (
                          <View style={{position:'absolute', top:0, left:0, right:0, bottom:0, alignItems:'center', justifyContent:'center'}}>
                            <Text style={{fontSize: 24}}>✕</Text>
                          </View>
                        )}
                        {/* Overlay "elige álbum" para fotos sin GPS o fuera de zona */}
                        {(c.noGps || c.noMatch) && c.targetAlbums.length === 0 && (
                          <View style={{position:'absolute', top:0, left:0, right:0, bottom:0, alignItems:'center', justifyContent:'center', backgroundColor:'rgba(0,0,0,0.35)', borderRadius: 10}}>
                            <Text style={{fontSize: 20, marginBottom: 2}}>📂</Text>
                            <Text style={{fontSize: 10, color:'white', fontFamily: F.medium, textAlign:'center'}}>
                              {c.noMatch ? 'Fuera de zona' : 'Sin GPS'}{'\n'}elegir álbum
                            </Text>
                          </View>
                        )}
                        {/* Botón ✕ para descartar foto permanentemente */}
                        {(c.noGps || c.noMatch) && (
                          <View
                            onStartShouldSetResponder={() => true}
                            onTouchEnd={async (e) => {
                              e.stopPropagation?.();
                              // Guardar en AsyncStorage para que no vuelva a aparecer
                              try {
                                const stored = await AsyncStorage.getItem(DISMISSED_PHOTOS_KEY);
                                const ids = stored ? JSON.parse(stored) : [];
                                // Limitar a 1000 IDs para no crecer indefinidamente
                                const updated = [c.id, ...ids].slice(0, 1000);
                                await AsyncStorage.setItem(DISMISSED_PHOTOS_KEY, JSON.stringify(updated));
                              } catch (_) {}
                              setPreviewCandidates(prev => prev.filter((_, i) => i !== idx));
                            }}
                            style={{position:'absolute', top: 4, left: 4, backgroundColor:'rgba(0,0,0,0.75)', borderRadius: 10, width: 26, height: 26, alignItems:'center', justifyContent:'center'}}>
                            <Text style={{color:'white', fontSize: 13, lineHeight: 16}}>✕</Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    ))}
                  </View>
                );
              }}
            />

            {/* Acciones */}
            <View style={{padding: 16, gap: 10}}>
              <TouchableOpacity
                style={[styles.btnPrimary, {marginHorizontal: 0, marginBottom: 0, opacity: previewCandidates.filter(c=>c.selected).length === 0 ? 0.4 : 1}]}
                onPress={executeUpload}
                disabled={previewCandidates.filter(c=>c.selected).length === 0}>
                <Text style={styles.btnText}>
                  ⬆ Subir {previewCandidates.filter(c=>c.selected).length} foto{previewCandidates.filter(c=>c.selected).length !== 1 ? 's' : ''}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btnGhost, {marginHorizontal: 0, marginBottom: 0}]}
                onPress={() => setShowPreview(false)}>
                <Text style={styles.btnGhostText}>Cancelar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal: elegir álbum para foto sin GPS o fuera de zona */}
      <Modal visible={albumPickerIdx !== null} transparent animationType="fade">
        <TouchableOpacity style={{flex:1, backgroundColor:'rgba(0,0,0,0.5)', justifyContent:'flex-end'}}
          activeOpacity={1} onPress={() => setAlbumPickerIdx(null)}>
          <View style={{backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '80%'}}>
            <Text style={{fontSize: 16, fontFamily: F.bold, color: C.text, marginBottom: 4}}>
              ¿A qué álbum subir esta foto?
            </Text>
            <Text style={{fontSize: 12, color: C.textFaint, fontFamily: F.regular, marginBottom: 12}}>
              {albumPickerIdx !== null && previewCandidates[albumPickerIdx]?.noMatch
                ? 'El GPS de esta foto no coincide con ninguna zona. Elige el álbum manualmente.'
                : 'Esta foto no tiene GPS. Elige el álbum manualmente.'}
            </Text>
            {/* Acceso rápido: álbum donde estás ahora */}
            {activeAlbum && (
              <TouchableOpacity
                onPress={() => {
                  setPreviewCandidates(prev => prev.map((p, i) =>
                    i === albumPickerIdx
                      ? { ...p, targetAlbums: [activeAlbum], selected: true, inferred: true }
                      : p
                  ));
                  setAlbumPickerIdx(null);
                }}
                style={{flexDirection:'row', alignItems:'center', gap: 12, paddingVertical: 14,
                  marginBottom: 8, borderRadius: 12,
                  backgroundColor: C.brandLight, paddingHorizontal: 12}}>
                <Text style={{fontSize: 28}}>{activeAlbum.emoji}</Text>
                <View style={{flex:1}}>
                  <Text style={{fontSize: 13, color: C.brand, fontFamily: F.semibold}}>📍 Estás aquí ahora</Text>
                  <Text style={{fontSize: 15, fontFamily: F.bold, color: C.text}}>{activeAlbum.name}</Text>
                </View>
                <Text style={{fontSize: 20, color: C.brand}}>›</Text>
              </TouchableOpacity>
            )}
            <ScrollView style={{maxHeight: 280}}>
              {albums.filter(a => a.isActive !== false && a.id !== activeAlbum?.id).map(album => (
                <TouchableOpacity
                  key={album.id}
                  onPress={() => {
                    setPreviewCandidates(prev => prev.map((p, i) =>
                      i === albumPickerIdx
                        ? { ...p, targetAlbums: [album], selected: true }
                        : p
                    ));
                    setAlbumPickerIdx(null);
                  }}
                  style={{flexDirection:'row', alignItems:'center', gap: 12, paddingVertical: 14,
                    borderBottomWidth: 1, borderBottomColor: C.border}}>
                  <Text style={{fontSize: 28}}>{album.emoji}</Text>
                  <View style={{flex:1}}>
                    <Text style={{fontSize: 15, fontFamily: F.medium, color: C.text}}>{album.name}</Text>
                    <Text style={{fontSize: 12, color: C.textFaint}}>{album.photos} foto{album.photos !== 1 ? 's' : ''}</Text>
                  </View>
                  <Text style={{fontSize: 20, color: C.brand}}>›</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity
              onPress={() => setAlbumPickerIdx(null)}
              style={{marginTop: 12, paddingVertical: 12, alignItems:'center'}}>
              <Text style={{color: C.textFaint, fontFamily: F.medium}}>Cancelar (no subir esta foto)</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

    </ScrollView>
    <UploadIndicator count={uploadRemaining} />
    <StatusToast
      visible={toast.visible}
      message={toast.message}
      dotColor={C.live}
      onHide={() => setToast(t => ({ ...t, visible: false }))}
    />
    </View>
  );
}

function PlansScreen({ navigation }) {
  const C = useC();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [selectedPlan, setSelectedPlan] = React.useState('plus'); // 'plus' | 'pro'
  const [purchasing, setPurchasing] = React.useState(false);
  const [restoring, setRestoring] = React.useState(false);
  const [usedBytes, setUsedBytes] = React.useState(null);
  React.useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const { data: rows } = await supabase.from('photos').select('file_size').eq('uploaded_by', user.id);
        if (alive && rows) setUsedBytes(rows.reduce((sum, p) => sum + (p.file_size || 0), 0));
      } catch (e) {}
    })();
    return () => { alive = false; };
  }, []);
  // ── Animación: selección de plan ──────────────────────────────────────────────
  const cardAnims = React.useRef({
    plus: { scale: new Animated.Value(1.03), opacity: new Animated.Value(1) },
    pro: { scale: new Animated.Value(0.98), opacity: new Animated.Value(0.5) },
  }).current;
  const ctaOpacity = React.useRef(new Animated.Value(1)).current;
  const didMountRef = React.useRef(false);

  React.useEffect(() => {
    if (!didMountRef.current) { didMountRef.current = true; return; }
    ['plus', 'pro'].forEach(key => {
      const sel = key === selectedPlan;
      Animated.parallel([
        Animated.spring(cardAnims[key].scale, { toValue: sel ? 1.03 : 0.98, damping: 14, stiffness: 200, useNativeDriver: true }),
        Animated.timing(cardAnims[key].opacity, { toValue: sel ? 1 : 0.5, duration: 240, useNativeDriver: true }),
      ]).start();
    });
    Animated.sequence([
      Animated.timing(ctaOpacity, { toValue: 0.2, duration: 60, useNativeDriver: true }),
      Animated.timing(ctaOpacity, { toValue: 1, duration: 60, useNativeDriver: true }),
    ]).start();
  }, [selectedPlan]);

  const plans = {
    plus: {
      name: 'Plus',
      storage: '50 GB',
      price: '5',
      cycle: '/mes',
      tagline: 'Para tu familia',
      productId: PRODUCT_IDS.plus_monthly,
    },
    pro: {
      name: 'Pro',
      storage: '500 GB',
      price: '20',
      cycle: '/mes',
      tagline: 'Para todo: viajes, fotos RAW, video',
      productId: PRODUCT_IDS.pro_monthly,
    },
  };

  const features = [
    { icon: '🖼️', label: 'Calidad original sin compresión' },
    { icon: '👥', label: 'Colaboradores ilimitados' },
    { icon: '🔒', label: 'Backup encriptado y privado' },
    { icon: '🗺️', label: 'Polígonos personalizados de zona' },
  ];

  const handleSubscribe = async () => {
    setPurchasing(true);
    const productId = plans[selectedPlan].productId;
    const result = await purchaseProduct(productId);
    setPurchasing(false);
    if (result.success) {
      Alert.alert(
        '¡Bienvenido a Premium! 🎉',
        `Tu plan ${plans[selectedPlan].name} está activo. Ahora tienes ${plans[selectedPlan].storage} de espacio.`,
        [{ text: 'Genial', onPress: () => navigation.goBack() }]
      );
    } else if (result.cancelled) {
      // El usuario canceló — no mostrar error
    } else {
      Alert.alert(
        'No se completó la compra',
        result.error || 'Intenta de nuevo en unos minutos.',
        [{ text: 'OK' }]
      );
    }
  };

  const handleRestore = async () => {
    setRestoring(true);
    const result = await restorePurchases();
    setRestoring(false);
    if (result.success) {
      Alert.alert('Compra restaurada ✓', 'Tu suscripción Premium está activa.');
    } else {
      Alert.alert('Sin compras previas', 'No encontramos suscripciones previas en esta cuenta.');
    }
  };

  return (
    <ScrollView style={{flex: 1, backgroundColor: C.bg}} contentContainerStyle={{paddingBottom: insets.bottom + 100}}>
      {/* Top bar con close */}
      <View style={styles.paywallTopBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Cerrar">
          <Text style={{fontSize: 24, color: C.text}}>✕</Text>
        </TouchableOpacity>
      </View>

      {/* Aviso de uso */}
      <View style={styles.paywallUsagePill}>
        <Text style={styles.paywallUsageBold}>{usedBytes === null ? 'Plan Gratis · 5 GB' : `${formatBytes(usedBytes)} / 5 GB`}</Text>
        {usedBytes !== null && (
          <Text style={styles.paywallUsageSub}>  Usas {(usedBytes / (5 * 1024 * 1024 * 1024) * 100).toFixed(1).replace('.', ',')}% de tu espacio</Text>
        )}
      </View>

      {/* Título serif */}
      <View style={{paddingHorizontal: 22, marginBottom: 12}}>
        <Text style={styles.paywallTitle}>
          Más espacio{'\n'}para tus <Text style={{fontFamily: F.displayItalic, fontStyle: 'italic'}}>momentos.</Text>
        </Text>
        <Text style={styles.paywallSub}>
          Súmate a Premium y guarda las fotos de cada zona y evento sin pensar en el espacio.
        </Text>
      </View>

      {/* Plan cards */}
      <View style={{paddingHorizontal: 22, gap: 12, marginBottom: 28}}>
        {['plus', 'pro'].map(key => {
          const plan = plans[key];
          const isSelected = selectedPlan === key;
          return (
            <Animated.View
              key={key}
              style={{ transform: [{ scale: cardAnims[key].scale }], opacity: cardAnims[key].opacity }}>
              <TouchableOpacity
                onPress={() => setSelectedPlan(key)}
                style={[styles.paywallPlanCard, isSelected && styles.paywallPlanCardSelected]}>
                <View style={[styles.paywallPlanRadio, isSelected && styles.paywallPlanRadioOn]}>
                  {isSelected && <View style={styles.paywallPlanRadioDot} />}
                </View>
                <View style={{flex: 1}}>
                  <Text style={styles.paywallPlanStorage}>{plan.storage}</Text>
                  <Text style={styles.paywallPlanTagline}>{plan.tagline}</Text>
                </View>
                <View style={{alignItems: 'flex-end'}}>
                  <Text style={styles.paywallPlanPrice}>
                    <Text style={{fontSize: 13, color: C.textFaint}}>$</Text>{plan.price}
                    <Text style={{fontSize: 13, color: C.textFaint}}>{plan.cycle}</Text>
                  </Text>
                </View>
              </TouchableOpacity>
            </Animated.View>
          );
        })}
      </View>

      {/* Features incluidas en ambos planes */}
      <View style={{paddingHorizontal: 22}}>
        <Text style={styles.paywallFeaturesLabel}>INCLUIDO EN AMBOS</Text>
        <View style={{gap: 14}}>
          {features.map(f => (
            <View key={f.label} style={styles.paywallFeatureRow}>
              <View style={styles.paywallFeatureIcon}>
                <Text style={{fontSize: 16}}>{f.icon}</Text>
              </View>
              <Text style={styles.paywallFeatureText}>{f.label}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* CTA Activar Premium */}
      <View style={{paddingHorizontal: 22, marginTop: 32, marginBottom: 10}}>
        <TouchableOpacity
          onPress={handleSubscribe}
          disabled={purchasing}
          style={[styles.paywallCTA, purchasing && {opacity: 0.7}]}>
          <Animated.Text style={[styles.paywallCTAText, { opacity: ctaOpacity }]}>
            {purchasing ? 'Procesando...' : `Activar Premium  ${plans[selectedPlan].storage}  →`}
          </Animated.Text>
        </TouchableOpacity>
        <View style={{flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 14}}>
          <Text style={styles.paywallLegal}>Cancela cuando quieras  ·  </Text>
          <TouchableOpacity onPress={handleRestore} disabled={restoring}>
            <Text style={[styles.paywallLegal, {textDecorationLine: 'underline'}]}>
              {restoring ? 'Restaurando...' : 'Restaurar compra'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </ScrollView>
  );
}

function PrivacyScreen({ navigation }) {
  const C = useC();
  const styles = useStyles();
  const sections = [
    {
      title: 'Datos que recopilamos',
      body: 'Recopilamos tu dirección de email, nombre y las fotos que subes voluntariamente a los álbumes. También almacenamos metadatos de las fotos como fecha, hora y coordenadas GPS cuando están disponibles.',
    },
    {
      title: 'Cómo usamos tus datos',
      body: 'Tus datos se usan exclusivamente para ofrecerte el servicio de álbumes compartidos. No vendemos ni compartimos tu información con terceros con fines comerciales.',
    },
    {
      title: 'Almacenamiento',
      body: 'Las fotos se almacenan de forma segura en servidores de Supabase Storage. Solo tú y los colaboradores del álbum pueden ver las fotos compartidas en él.',
    },
    {
      title: 'Eliminación de datos',
      body: `Puedes eliminar tus álbumes y fotos en cualquier momento desde la app. Para eliminar tu cuenta y todos tus datos, contáctanos a ${SUPPORT_EMAIL}.`,
    },
    {
      title: 'Contacto',
      body: `Si tienes preguntas sobre tu privacidad, escríbenos a ${SUPPORT_EMAIL}. Respondemos dentro de 48 horas hábiles.`,
    },
  ];

  return (
    <ScrollView style={styles.container}>
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Privacidad</Text>
        <Text style={styles.detailMeta}>Última actualización: enero 2025</Text>
      </View>
      {sections.map((s, i) => (
        <View key={i} style={[styles.newAlbumSection, {marginBottom: 4}]}>
          <Text style={[styles.newAlbumLabel, {marginBottom: 6}]}>{s.title}</Text>
          <Text style={{fontSize: 14, color: C.text, fontFamily: F.regular, lineHeight: 22}}>
            {s.body}
          </Text>
        </View>
      ))}
      <TouchableOpacity
        style={[styles.btnGhost, {marginHorizontal: 20, marginTop: 8, marginBottom: 40}]}
        onPress={() => Linking.openURL('mailto:' + SUPPORT_EMAIL)}>
        <Text style={styles.btnGhostText}>✉️ Contactar sobre privacidad</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function HelpScreen({ navigation }) {
  const C = useC();
  const styles = useStyles();
  const [openIndex, setOpenIndex] = React.useState(null);

  const faqs = [
    {
      q: '¿Cómo funciona la subida automática?',
      a: 'Cuando abres la app y estás dentro de la zona geográfica del álbum, las fotos tomadas en ese periodo se suben automáticamente. Debes tener activado el permiso de ubicación y galería.',
    },
    {
      q: '¿Cómo creo un álbum?',
      a: 'Ve a la pestaña "Inicio" y presiona "+ Crear nuevo album". Configura el nombre, zona (radio o polígono), fechas y permisos. Los colaboradores que invites podrán subir fotos automáticamente.',
    },
    {
      q: '¿Cómo invito a alguien a mi álbum?',
      a: 'Abre el álbum y toca el botón "+" en la sección de colaboradores, o ve a "Compartir link". Puedes buscar por nombre/email, seleccionar desde tus contactos, o enviar el enlace por WhatsApp.',
    },
    {
      q: '¿Puedo eliminar fotos?',
      a: 'Sí. Abre la foto y toca el botón "🗑️ Eliminar". Solo puedes eliminar tus propias fotos, salvo que seas el anfitrión del álbum, en cuyo caso puedes eliminar cualquier foto.',
    },
    {
      q: '¿Qué pasa si desactivo la subida automática?',
      a: 'Las fotos no se subirán automáticamente. Puedes subir fotos manualmente entrando al álbum y tocando "📤 Subir fotos manualmente".',
    },
    {
      q: '¿Cuánto almacenamiento tengo en el plan Free?',
      a: 'El plan Free incluye 5 GB de almacenamiento y hasta 3 álbumes activos. Si necesitas más, puedes ampliar a un plan de pago desde tu perfil.',
    },
    {
      q: '¿Cómo elimino mi cuenta?',
      a: `Para eliminar tu cuenta y todos tus datos, escríbenos a ${SUPPORT_EMAIL} indicando el email de tu cuenta. Procesamos las solicitudes dentro de 5 días hábiles.`,
    },
  ];

  return (
    <ScrollView style={styles.container}>
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Ayuda</Text>
        <Text style={styles.detailMeta}>Preguntas frecuentes</Text>
      </View>

      <View style={{marginHorizontal: 20, marginBottom: 8}}>
        {faqs.map((item, i) => (
          <TouchableOpacity
            key={i}
            onPress={() => setOpenIndex(openIndex === i ? null : i)}
            style={{
              borderBottomWidth: 1,
              borderColor: C.border,
              paddingVertical: 14,
            }}>
            <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'}}>
              <Text style={{flex: 1, fontSize: 14, fontFamily: F.medium, color: C.text, paddingRight: 12}}>
                {item.q}
              </Text>
              <Text style={{fontSize: 18, color: C.brand}}>{openIndex === i ? '−' : '+'}</Text>
            </View>
            {openIndex === i && (
              <Text style={{fontSize: 13, color: C.textFaint, fontFamily: F.regular, lineHeight: 20, marginTop: 8}}>
                {item.a}
              </Text>
            )}
          </TouchableOpacity>
        ))}
      </View>

      <View style={[styles.newAlbumSection, {marginTop: 8}]}>
        <Text style={[styles.newAlbumLabel, {marginBottom: 10}]}>¿No encontraste lo que buscas?</Text>
        <TouchableOpacity
          style={[styles.btnPrimary, {marginHorizontal: 0}]}
          onPress={() => Linking.openURL('mailto:' + SUPPORT_EMAIL)}>
          <Text style={styles.btnText}>✉️ Escribir al soporte</Text>
        </TouchableOpacity>
      </View>
      <View style={{height: 40}} />
    </ScrollView>
  );
}

function PhotoDetailScreen({ route, navigation }) {
  const C = useC();
  const styles = useStyles();
  const { photo: initialPhoto, photos: allPhotos, initialIndex: startIndex = 0, emoji, totalCount } = route.params;
  // Lista de fotos: si viene del álbum parte con las que ya estaban cargadas allá y
  // sigue cargando páginas al acercarse al final; si viene de otro lado es solo esa foto.
  const [photosList, setPhotosList] = React.useState(
    () => (allPhotos && allPhotos.length > 0 ? allPhotos : [initialPhoto])
  );

  const [currentIndex, setCurrentIndex] = React.useState(startIndex);
  const currentPhoto = photosList[currentIndex] ?? photosList[0];

  const [comment, setComment] = React.useState('');
  const [userInitials, setUserInitials] = React.useState('??');
  const [comments, setComments] = React.useState([]);
  const [sendingComment, setSendingComment] = React.useState(false);
  const [currentUserId, setCurrentUserId] = React.useState(null);
  const [albumOwnerId, setAlbumOwnerId] = React.useState(null);
  const [myRole, setMyRole] = React.useState(null);          // 'owner' | 'editor' | 'collab' | 'view'
  const [allowDownload, setAllowDownload] = React.useState(true);
  const [deleting, setDeleting] = React.useState(false);
  const [reactions, setReactions] = React.useState({ '❤️': 0, '😂': 0, '😍': 0, '🔥': 0, '🥹': 0, '👏': 0 });
  const [myReaction, setMyReaction] = React.useState(null);
  const [showReactionPicker, setShowReactionPicker] = React.useState(false);
  // Animación de feedback al reaccionar
  const likeScaleAnim = React.useRef(new Animated.Value(1)).current;
  const triggerLikeAnimation = () => {
    Animated.sequence([
      Animated.spring(likeScaleAnim, { toValue: 1.5, useNativeDriver: true, speed: 50, bounciness: 14 }),
      Animated.spring(likeScaleAnim, { toValue: 1,   useNativeDriver: true, speed: 24, bounciness: 6 }),
    ]).start();
  };
  const [savingPhoto, setSavingPhoto] = React.useState(false);
  const [albumName, setAlbumName] = React.useState('');
  const [uploaderProfiles, setUploaderProfiles] = React.useState({}); // { userId: { full_name, email } }
  const [albumCollaborators, setAlbumCollaborators] = React.useState([]); // [{ id, name, initials }]
  const [showMentionPicker, setShowMentionPicker] = React.useState(false);
  const [mentionSearch, setMentionSearch] = React.useState('');
  // ── Editar / eliminar comentarios ─────────────────────────────────────────
  const [commentMenuTarget, setCommentMenuTarget] = React.useState(null); // el comentario seleccionado
  const [editingComment, setEditingComment] = React.useState(null);       // {id, text} o null
  const scrollViewRef = React.useRef(null);
  const commentInputRef = React.useRef(null);
  const flatListRef = React.useRef(null);
  const { width: SCREEN_W } = require('react-native').Dimensions.get('window');

  // ── Paginación del visor ───────────────────────────────────────────────────
  // totalCount solo llega cuando la lista es el álbum completo, sin filtro de
  // búsqueda (ver AlbumDetailScreen): solo en ese caso se piden más páginas.
  const pagingAlbumId = totalCount ? (initialPhoto?.album_id || null) : null;
  const [hasMorePhotos, setHasMorePhotos] = React.useState(!!pagingAlbumId && photosList.length < totalCount);
  const loadingMoreRef = React.useRef(false);
  const nextOffsetRef = React.useRef(photosList.length); // cuántas filas del álbum ya se pidieron

  const loadMoreViewerPhotos = async () => {
    if (loadingMoreRef.current || !hasMorePhotos || !pagingAlbumId) return;
    loadingMoreRef.current = true;
    try {
      const { data, error } = await queryAlbumPhotosPage(pagingAlbumId, nextOffsetRef.current);
      if (!error && data) {
        nextOffsetRef.current += data.length;
        const signed = await withSignedPhotoUrls(data);
        // Sin duplicados: si llegó una foto nueva al álbum, las páginas se corren.
        setPhotosList(prev => {
          const seen = new Set(prev.map(p => p.id));
          return [...prev, ...signed.filter(p => !seen.has(p.id))];
        });
        if (data.length < ALBUM_PAGE_SIZE || nextOffsetRef.current >= totalCount) setHasMorePhotos(false);
        // Perfiles de quienes subieron las fotos nuevas (los ya conocidos no se piden)
        const newUploaderIds = [...new Set(signed.map(p => p.uploaded_by).filter(Boolean))]
          .filter(id => !uploaderProfiles[id]);
        if (newUploaderIds.length > 0) {
          const { data: profs } = await supabase
            .from('profiles').select('id, full_name, email').in('id', newUploaderIds);
          if (profs) {
            setUploaderProfiles(prev => {
              const map = { ...prev };
              for (const p of profs) map[p.id] = p;
              return map;
            });
          }
        }
      }
    } catch (e) {
      console.log('Error cargando más fotos en el visor:', e);
    }
    loadingMoreRef.current = false;
  };

  // Pedir la página siguiente cuando queden 5 fotos o menos después de la actual.
  React.useEffect(() => {
    if (hasMorePhotos && photosList.length - 1 - currentIndex <= 5) loadMoreViewerPhotos();
  }, [currentIndex, photosList.length, hasMorePhotos]);

  // Carga usuario, datos del álbum y perfiles de todos los uploaders (una sola vez)
  React.useEffect(() => {
    (async () => {
      // Usuario y sus iniciales
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        setCurrentUserId(user.id);
        setUserInitials(getInitials(user.user_metadata?.full_name, user.email));
      }

      const albumId = initialPhoto?.album_id;

      // Metadatos del álbum (owner + nombre + descargas) y rol del usuario
      if (albumId) {
        const { data } = await supabase
          .from('albums').select('owner_id, name, allow_download').eq('id', albumId).single();
        if (data) {
          setAlbumOwnerId(data.owner_id);
          setAlbumName(data.name || '');
          setAllowDownload(data.allow_download !== false);
          if (user && data.owner_id === user.id) {
            setMyRole('owner');
          } else if (user) {
            const { data: collab } = await supabase
              .from('album_collaborators').select('role')
              .eq('album_id', albumId).eq('user_id', user.id).maybeSingle();
            setMyRole(normalizeRole(collab?.role));
          }
        }
      }

      // Perfiles de uploaders en una sola query
      const uploaderIds = [...new Set(photosList.map(p => p.uploaded_by).filter(Boolean))];
      if (uploaderIds.length > 0) {
        const { data } = await supabase
          .from('profiles').select('id, full_name, email').in('id', uploaderIds);
        if (data) {
          const map = {};
          for (const p of data) map[p.id] = p;
          setUploaderProfiles(map);
        }
      }

      // Colaboradores del álbum para menciones (@nombre)
      if (albumId) {
        const { data: collabData } = await supabase
          .from('album_collaborators').select('user_id').eq('album_id', albumId);
        if (collabData?.length) {
          const ids = collabData.map(c => c.user_id);
          const { data: profiles } = await supabase
            .from('profiles').select('id, full_name, email').in('id', ids);
          if (profiles) {
            const list = profiles.map(p => {
              const name = p.full_name || p.email?.split('@')[0] || 'Usuario';
              return { id: p.id, name, initials: getInitials(name) };
            });
            setAlbumCollaborators(list);
          }
        }
      }
    })();
  }, []);

  // Recarga comentarios y likes cuando cambia la foto activa
  React.useEffect(() => {
    if (currentPhoto?.id) {
      loadComments(currentPhoto.id);
      loadReactions(currentPhoto.id);
    }
    setComment('');
  }, [currentIndex]);

  const loadComments = async (photoId) => {
    const { data, error } = await supabase
      .from('photo_comments')
      .select('*')
      .eq('photo_id', photoId)
      .order('created_at', { ascending: true });
    if (error || !data) return;
    // La tabla no guarda iniciales; las derivamos del perfil de cada autor.
    const authorIds = [...new Set(data.map(c => c.user_id).filter(Boolean))];
    let initialsById = {};
    if (authorIds.length > 0) {
      const { data: profs } = await supabase
        .from('profiles').select('id, full_name, email').in('id', authorIds);
      if (profs) {
        for (const p of profs) initialsById[p.id] = getInitials(p.full_name, p.email);
      }
    }
    setComments(data.map(c => ({ ...c, user_initials: initialsById[c.user_id] || '??' })));
  };

  const loadReactions = async (photoId) => {
    const { data: { user } } = await supabase.auth.getUser();
    const { data: allReactions } = await supabase
      .from('photo_likes')
      .select('user_id, reaction_type')
      .eq('photo_id', photoId);
    if (allReactions) {
      const counts = { '❤️': 0, '😂': 0, '😍': 0, '🔥': 0, '🥹': 0, '👏': 0 };
      let mine = null;
      for (const r of allReactions) {
        const emoji = r.reaction_type || '❤️';
        if (counts[emoji] !== undefined) counts[emoji]++;
        if (r.user_id === user?.id) mine = emoji;
      }
      setReactions(counts);
      setMyReaction(mine);
    }
  };

  // Callback estable para onViewableItemsChanged (no puede cambiar entre renders)
  const onViewableItemsChanged = React.useRef(({ viewableItems }) => {
    if (viewableItems[0] != null) {
      setCurrentIndex(viewableItems[0].index ?? 0);
    }
  }).current;
  const viewabilityConfig = React.useRef({ itemVisiblePercentThreshold: 50 }).current;

  const addReaction = async (emoji) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    setShowReactionPicker(false);
    if (myReaction === emoji) {
      // Quitar reacción
      await supabase.from('photo_likes').delete()
        .eq('photo_id', currentPhoto.id).eq('user_id', user.id);
      setMyReaction(null);
      setReactions(prev => ({ ...prev, [emoji]: Math.max(0, prev[emoji] - 1) }));
    } else {
      // Cambiar o agregar reacción
      if (myReaction) {
        await supabase.from('photo_likes').delete()
          .eq('photo_id', currentPhoto.id).eq('user_id', user.id);
        setReactions(prev => ({ ...prev, [myReaction]: Math.max(0, prev[myReaction] - 1) }));
      }
      await supabase.from('photo_likes').insert({
        photo_id: currentPhoto.id, user_id: user.id, reaction_type: emoji,
      });
      setMyReaction(emoji);
      setReactions(prev => ({ ...prev, [emoji]: prev[emoji] + 1 }));
      triggerLikeAnimation();
      // Notificar colaboradores
      if (currentPhoto.album_id) {
        const name = user.user_metadata?.full_name || user.email?.split('@')[0] || 'Alguien';
        const albumLabel = albumName ? ' en ' + albumName : '';
        const { data: collabs } = await supabase
          .from('album_collaborators').select('user_id')
          .eq('album_id', currentPhoto.album_id).neq('user_id', user.id);
        if (collabs && collabs.length > 0) {
          const notifRows = collabs.map(c => ({
            user_id: c.user_id, type: 'like',
            title: c.user_id === currentPhoto.uploaded_by
              ? name + ' reaccionó ' + emoji + ' a tu foto'
              : name + ' reaccionó ' + emoji + ' a una foto' + albumLabel,
            body: '', data: { album_id: currentPhoto.album_id, photo_id: currentPhoto.id }, read: false,
          }));
          await supabase.from('notifications').insert(notifRows);
          // Batch: distintos títulos según si el collab es el fotógrafo o no
          const photoNotifData = { album_id: currentPhoto.album_id, photo_id: currentPhoto.id };
          await sendPushBatch(collabs.map(c => ({
            userId: c.user_id,
            title: c.user_id === currentPhoto.uploaded_by
              ? name + ' ' + emoji + ' tu foto'
              : name + ' ' + emoji + ' una foto' + albumLabel,
            body: '',
            data: photoNotifData,
          })));
        }
      }
    }
  };

  const saveToGallery = async () => {
    const uri = currentPhoto?.public_url;
    if (!uri || savingPhoto) return;
    setSavingPhoto(true);
    try {
      const { status } = await MediaLibrary.requestPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permiso requerido', 'Se necesita acceso a la galería para guardar la foto.');
        setSavingPhoto(false);
        return;
      }
      const result = await ImageManipulator.manipulateAsync(uri, [], {
        format: ImageManipulator.SaveFormat.JPEG,
      });
      await MediaLibrary.saveToLibraryAsync(result.uri);
      Alert.alert('✓ Guardada', 'La foto se guardó en tu galería.');
    } catch (e) {
      Alert.alert('Error', 'No se pudo guardar la foto: ' + (e.message || 'Error desconocido'));
    }
    setSavingPhoto(false);
  };

  const sharePhoto = async () => {
    const uri = currentPhoto?.public_url;
    if (!uri) return;
    try {
      const dateStr = currentPhoto?.taken_at
        ? new Date(currentPhoto.taken_at).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })
        : null;
      const albumPart = albumName ? `del álbum "${albumName}"` : 'de alboom';
      const datePart = dateStr ? ` · ${dateStr}` : '';
      const deepLink = buildPhotoUrl(currentPhoto.id);
      const msg = `📸 Foto ${albumPart}${datePart}\n\n` +
        `Ver en alboom: ${deepLink}` +
        (STORES_PUBLISHED
          ? `\n\n🤖 Android: ${STORE_LINKS.android}\n` +
            `🍎 iPhone: ${STORE_LINKS.ios}`
          : '');
      await Share.share({
        message: msg,
        url: uri,        // iOS muestra la imagen adjunta
        title: albumName ? `Foto de ${albumName}` : 'Foto de alboom',
      });
    } catch (e) { /* cancelado */ }
  };

  // ── Eliminar comentario propio ─────────────────────────────────────────────
  const deleteComment = async (commentId) => {
    const { error } = await supabase.from('photo_comments').delete().eq('id', commentId);
    if (!error) setComments(prev => prev.filter(c => c.id !== commentId));
    setCommentMenuTarget(null);
  };

  // ── Guardar edición de comentario ──────────────────────────────────────────
  const saveEditComment = async () => {
    if (!editingComment || !editingComment.text.trim()) return;
    const newText = sanitizeText(editingComment.text, 'comment');
    if (!newText) return;
    const { error } = await supabase.from('photo_comments')
      .update({ text: newText })
      .eq('id', editingComment.id);
    if (!error) {
      setComments(prev => prev.map(c => c.id === editingComment.id ? { ...c, text: newText } : c));
      setEditingComment(null);
      setComment('');
    }
  };

  const handleCommentChange = (text) => {
    setComment(text);
    const atIdx = text.lastIndexOf('@');
    if (atIdx !== -1) {
      const afterAt = text.slice(atIdx + 1);
      if (!afterAt.includes(' ') && afterAt.length < 20) {
        setMentionSearch(afterAt.toLowerCase());
        setShowMentionPicker(true);
        return;
      }
    }
    setShowMentionPicker(false);
  };

  const insertMention = (collab) => {
    const atIdx = comment.lastIndexOf('@');
    const newText = comment.slice(0, atIdx) + '@' + collab.name + ' ';
    setComment(newText);
    setShowMentionPicker(false);
  };

  const filteredCollaborators = albumCollaborators.filter(c =>
    c.name.toLowerCase().includes(mentionSearch)
  );

  const sendComment = async () => {
    if (!comment.trim() || !currentPhoto?.id) return;
    setShowMentionPicker(false);
    setSendingComment(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      setSendingComment(false);
      Alert.alert('Sesión expirada', 'Inicia sesión de nuevo para comentar.');
      return;
    }
    const commentText = sanitizeText(comment, 'comment');
    if (!commentText) { setSendingComment(false); return; }
    const { error } = await supabase.from('photo_comments').insert({
      photo_id: currentPhoto.id,
      user_id: user.id,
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
      if (currentPhoto.album_id) {
        const commenterName = user.user_metadata?.full_name || user.email?.split('@')[0] || 'Alguien';
        const shortText = '"' + commentText.slice(0, 80) + (commentText.length > 80 ? '...' : '') + '"';
        const albumLabel = albumName ? ' en ' + albumName : '';
        const notifData = { album_id: currentPhoto.album_id, photo_id: currentPhoto.id };
        const { data: collabs } = await supabase
          .from('album_collaborators')
          .select('user_id')
          .eq('album_id', currentPhoto.album_id)
          .neq('user_id', user.id);
        if (collabs && collabs.length > 0) {
          const notifRows = collabs.map(c => ({
            user_id: c.user_id,
            type: 'comment',
            title: c.user_id === currentPhoto.uploaded_by
              ? commenterName + ' comentó tu foto'
              : commenterName + ' comentó una foto' + albumLabel,
            body: shortText,
            data: notifData,
            read: false,
          }));
          await supabase.from('notifications').insert(notifRows);
          // Batch: distintos títulos según si el collab es el fotógrafo o no
          await sendPushBatch(collabs.map(c => ({
            userId: c.user_id,
            title: c.user_id === currentPhoto.uploaded_by
              ? commenterName + ' comentó tu foto'
              : commenterName + ' comentó una foto' + albumLabel,
            body: shortText,
            data: notifData,
          })));
        }
        // Notificar menciones @nombre
        const mentionMatches = [...commentText.matchAll(/@([\wáéíóúüñÁÉÍÓÚÜÑ][\wáéíóúüñÁÉÍÓÚÜÑ\s]*)/g)];
        for (const match of mentionMatches) {
          const mentionedName = match[1].trim();
          const mentioned = albumCollaborators.find(
            c => c.name.toLowerCase() === mentionedName.toLowerCase() && c.id !== user.id
          );
          if (mentioned) {
            await supabase.from('notifications').insert({
              user_id: mentioned.id, type: 'comment',
              title: commenterName + ' te mencionó en un comentario',
              body: shortText, data: notifData, read: false,
            });
            await sendPushToUser(mentioned.id, commenterName + ' te mencionó 💬', shortText, notifData);
          }
        }
      }
    } else {
      Alert.alert('No se pudo enviar', error.message || 'Revisa tu conexión e intenta de nuevo.');
    }
    setSendingComment(false);
  };

  // Editor/owner pueden borrar cualquier foto; el resto solo las suyas.
  const canDelete = currentUserId && (
    currentUserId === currentPhoto?.uploaded_by ||
    roleIsEditor(myRole)
  );

  // Portada: solo owner/editor.
  const canSetCover = roleIsEditor(myRole) && currentPhoto?.public_url;

  // Descarga: owner/editor siempre; el resto solo si el álbum lo permite.
  const canDownload = roleIsEditor(myRole) || allowDownload;

  const setAsCover = async () => {
    if (!currentPhoto?.album_id || !currentPhoto?.storage_path) return;
    const { error } = await supabase
      .from('albums')
      .update({ cover_url: currentPhoto.storage_path })
      .eq('id', currentPhoto.album_id);
    if (error) {
      Alert.alert('Error', 'No se pudo actualizar la portada.');
    } else {
      Alert.alert('✓ Portada actualizada', 'Esta foto ahora es la portada del álbum.');
    }
  };

  const deletePhoto = () => {
    Alert.alert(
      'Eliminar foto',
      '¿Estás seguro? Esta acción no se puede deshacer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              if (currentPhoto.storage_path) {
                await supabase.storage.from('alubum-photos').remove([currentPhoto.storage_path]);
              }
              await supabase.from('photo_comments').delete().eq('photo_id', currentPhoto.id);
              await supabase.from('notifications').delete().eq('data->>photo_id', currentPhoto.id);
              const { error } = await supabase.from('photos').delete().eq('id', currentPhoto.id);
              if (error) throw error;
              // Si quedan fotos, ir a la siguiente; si no, volver
              if (photosList.length <= 1) {
                navigation.goBack();
              } else {
                const nextIdx = currentIndex > 0 ? currentIndex - 1 : 0;
                // Eliminar foto de la lista local no es posible (useMemo), volvemos atrás
                navigation.goBack();
              }
            } catch (e) {
              console.log('Error eliminando foto:', e);
              Alert.alert('Error', 'No se pudo eliminar la foto. Intenta de nuevo.');
              setDeleting(false);
            }
          },
        },
      ]
    );
  };

  // Usa fmtRelative del módulo — misma lógica, sin duplicar

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
    >
    <ScrollView
      ref={scrollViewRef}
      style={styles.container}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: 24 }}
    >
      {/* Header limpio: back + counter centrado */}
      <View style={styles.photoDetailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.photoDetailBackBtn} accessibilityLabel="Volver">
          <Text style={styles.photoDetailBackText}>←</Text>
        </TouchableOpacity>
        <Text style={styles.photoDetailCounter}>
          {photosList.length > 1 ? `${currentIndex + 1} / ${Math.max(totalCount || 0, photosList.length)}` : 'Foto'}
        </Text>
        <View style={{width: 40}} />
      </View>

      {/* Carrusel horizontal de fotos */}
      <FlatList
        ref={flatListRef}
        data={photosList}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(item) => item.id}
        initialScrollIndex={startIndex}
        getItemLayout={(_, index) => ({ length: SCREEN_W, offset: SCREEN_W * index, index })}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        windowSize={5}
        maxToRenderPerBatch={3}
        initialNumToRender={3}
        removeClippedSubviews={true}
        style={{ marginBottom: 0 }}
        renderItem={({ item }) => (
          <View style={{ width: SCREEN_W, height: 420, paddingHorizontal: 16 }}>
            <View style={{ flex: 1, borderRadius: 22, overflow: 'hidden', backgroundColor: C.surface2, ...shadow.md }}>
              {item.public_url ? (
                (item.media_type === 'video' || isVideoFile(item.public_url)) ? (
                  <Video
                    source={{ uri: item.public_url }}
                    style={{ width: '100%', height: '100%' }}
                    resizeMode={ResizeMode.CONTAIN}
                    useNativeControls
                    isLooping={false}
                    shouldPlay={item.id === currentPhoto?.id}
                  />
                ) : (
                  <ViewerImage photo={item} style={{ width: '100%', height: '100%' }} />
                )
              ) : (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontSize: 80 }}>{emoji || '📷'}</Text>
                </View>
              )}
            </View>
          </View>
        )}
      />

      {/* Indicador de puntos: 7 como máximo, en una ventana que acompaña a la foto actual */}
      {photosList.length > 1 && (() => {
        const MAX_DOTS = 7;
        const total = Math.max(totalCount || 0, photosList.length);
        const visible = Math.min(MAX_DOTS, total);
        const start = Math.max(0, Math.min(currentIndex - Math.floor(MAX_DOTS / 2), total - visible));
        return (
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, marginTop: 10, marginBottom: 4 }}>
            {Array.from({ length: visible }, (_, k) => {
              const i = start + k;
              const isCurrent = i === currentIndex;
              // Punto más chico en el borde cuando hay más fotos hacia ese lado
              const hasMoreBeyond = (k === 0 && start > 0) || (k === visible - 1 && start + visible < total);
              const size = hasMoreBeyond && !isCurrent ? 4 : 6;
              return (
                <View
                  key={i}
                  style={{
                    width: isCurrent ? 20 : size,
                    height: size,
                    borderRadius: 3,
                    backgroundColor: isCurrent ? C.brand : 'rgba(0,0,0,0.18)',
                  }}
                />
              );
            })}
          </View>
        );
      })()}

      {/* Info: uploader + fecha de captura */}
      {currentPhoto && (() => {
        const profile = uploaderProfiles[currentPhoto.uploaded_by];
        const uploaderName = profile?.full_name || profile?.email?.split('@')[0] || 'Colaborador';
        const initials = uploaderName.trim().split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
        const takenDate = currentPhoto.taken_at
          ? new Date(currentPhoto.taken_at).toLocaleDateString('es-CL', {
              weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
            })
          : null;
        const takenTime = currentPhoto.taken_at
          ? new Date(currentPhoto.taken_at).toLocaleTimeString('es-CL', {
              hour: '2-digit', minute: '2-digit',
            })
          : null;
        return (
          <View style={{
            marginHorizontal: 16, marginTop: 16, marginBottom: 6,
            backgroundColor: C.surface, borderRadius: 18, padding: 16,
            flexDirection: 'row', alignItems: 'center', gap: 12,
            ...C.shadowSm,
          }}>
            {/* Avatar del uploader */}
            <View style={{
              width: 44, height: 44, borderRadius: 22,
              backgroundColor: C.brandLight, alignItems: 'center', justifyContent: 'center',
            }}>
              <Text style={{ fontSize: 15, fontFamily: F.bold, color: C.brand }}>{initials}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 17, fontFamily: F.display, color: C.text, letterSpacing: -0.2, marginBottom: 2 }}>
                {uploaderName}
              </Text>
              {takenDate && (
                <Text style={{ fontSize: 12, color: C.textSoft, fontFamily: F.regular, textTransform: 'capitalize' }}>
                  {takenDate} · {takenTime}
                </Text>
              )}
              {currentPhoto.lat && currentPhoto.lon && (
                <Text style={{ fontSize: 11, color: C.textFaint, fontFamily: F.mono, marginTop: 2 }}>
                  📍 {currentPhoto.lat.toFixed(4)}, {currentPhoto.lon.toFixed(4)}
                </Text>
              )}
            </View>
          </View>
        );
      })()}

      {/* Acciones */}
      <PhotoActionsRow
        reacted={!!myReaction}
        saving={savingPhoto}
        deleting={deleting}
        canSetCover={!!canSetCover}
        canDelete={!!canDelete}
        canDownload={canDownload}
        reactScale={likeScaleAnim}
        onReact={() => addReaction(myReaction || '❤️')}
        onReactLongPress={() => setShowReactionPicker(true)}
        onComment={() => {
          scrollViewRef.current?.scrollToEnd({ animated: true });
          setTimeout(() => commentInputRef.current?.focus(), 350);
        }}
        onSave={saveToGallery}
        onShare={sharePhoto}
        onSetCover={setAsCover}
        onDelete={deletePhoto}
      />

      {/* Badges de reacciones */}
      {Object.entries(reactions).some(([, c]) => c > 0) && (
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 22, marginBottom: 10, flexWrap: 'wrap' }}>
          {Object.entries(reactions).filter(([, c]) => c > 0).map(([emoji, count]) => (
            <TouchableOpacity
              key={emoji}
              onPress={() => addReaction(emoji)}
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 6,
                backgroundColor: myReaction === emoji ? C.brandLight : C.surface,
                borderRadius: 9999, paddingHorizontal: 12, paddingVertical: 6,
                borderWidth: 1.5,
                borderColor: myReaction === emoji ? C.brand : C.border,
              }}>
              <Text style={{ fontSize: 16 }}>{emoji}</Text>
              <Text style={{ fontSize: 13, fontFamily: F.semibold, color: myReaction === emoji ? C.brand : C.textSoft }}>
                {count}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Selector animado de reacciones */}
      <ReactionPicker
        visible={showReactionPicker}
        myReaction={myReaction}
        onSelect={addReaction}
        onClose={() => setShowReactionPicker(false)}
      />

      {/* Comentarios */}
      <Text style={styles.sectionTitle}>Comentarios {comments.length > 0 ? `(${comments.length})` : ''}</Text>
      {comments.length === 0 && (
        <Text style={{fontSize: 13, color: C.textFaint, textAlign: 'center', marginBottom: 16}}>
          Sé el primero en comentar
        </Text>
      )}
      {comments.map((c, i) => {
        const isOwn = c.user_id === currentUserId || c.user_initials === userInitials;
        return (
          <TouchableOpacity
            key={c.id ?? i}
            activeOpacity={isOwn ? 0.7 : 1}
            onLongPress={() => isOwn && setCommentMenuTarget(c)}
            delayLongPress={400}
            style={styles.commentItem}>
            <View style={styles.commentAvatar}>
              <Text style={styles.commentAvatarText}>{c.user_initials || '??'}</Text>
            </View>
            <View style={{flex: 1}}>
              <View style={[styles.commentBubble, isOwn && {borderWidth: 1, borderColor: C.brandLight}]}>
                <Text style={styles.commentText}>{c.text}</Text>
              </View>
              <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
                <Text style={styles.commentTime}>{fmtRelative(c.created_at)}</Text>
                {isOwn && (
                  <Text style={{fontSize: 10, color: C.textFaint, fontFamily: F.regular}}>
                    Mantén presionado para editar
                  </Text>
                )}
              </View>
            </View>
          </TouchableOpacity>
        );
      })}

      {/* Modal de acciones del comentario propio */}
      <Modal visible={!!commentMenuTarget} transparent animationType="fade">
        <TouchableOpacity
          style={{flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center'}}
          onPress={() => setCommentMenuTarget(null)}>
          <View style={{backgroundColor: C.surface, borderRadius: 20, paddingVertical: 8, width: 260, ...C.shadow}}>
            <View style={{paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.border}}>
              <Text style={{fontSize: 13, fontFamily: F.semibold, color: C.text}} numberOfLines={2}>
                "{commentMenuTarget?.text}"
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                setEditingComment({ id: commentMenuTarget.id, text: commentMenuTarget.text });
                setComment(commentMenuTarget.text);
                setCommentMenuTarget(null);
                setTimeout(() => commentInputRef.current?.focus(), 100);
              }}
              style={{flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 14}}>
              <Text style={{fontSize: 18}}>✏️</Text>
              <Text style={{fontSize: 15, fontFamily: F.medium, color: C.text}}>Editar comentario</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                Alert.alert('Eliminar comentario', '¿Seguro que quieres eliminar este comentario?', [
                  { text: 'Cancelar', style: 'cancel' },
                  { text: 'Eliminar', style: 'destructive', onPress: () => deleteComment(commentMenuTarget.id) },
                ]);
              }}
              style={{flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: 1, borderTopColor: C.border}}>
              <Text style={{fontSize: 18}}>🗑️</Text>
              <Text style={{fontSize: 15, fontFamily: F.medium, color: C.error}}>Eliminar comentario</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Picker de menciones @usuario */}
      {showMentionPicker && filteredCollaborators.length > 0 && (
        <View style={{ marginHorizontal: 20, marginBottom: 6, backgroundColor: C.surface, borderRadius: 12, maxHeight: 160, overflow: 'hidden', ...C.shadowSm }}>
          {filteredCollaborators.map(c => (
            <TouchableOpacity
              key={c.id}
              onPress={() => insertMention(c)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border }}>
              <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: C.brandLight, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 11, fontFamily: F.semibold, color: C.brand }}>{c.initials}</Text>
              </View>
              <Text style={{ fontSize: 14, fontFamily: F.medium, color: C.text }}>@{c.name}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Indicador de modo edición */}
      {editingComment && (
        <View style={{
          flexDirection: 'row', alignItems: 'center', gap: 8,
          marginHorizontal: 20, marginBottom: 4, paddingHorizontal: 12, paddingVertical: 6,
          backgroundColor: C.brandLight, borderRadius: 10,
        }}>
          <Text style={{fontSize: 12, flex: 1, fontFamily: F.medium, color: C.brand}}>
            ✏️ Editando comentario
          </Text>
          <TouchableOpacity onPress={() => { setEditingComment(null); setComment(''); }}>
            <Text style={{fontSize: 14, color: C.brand}}>✕ Cancelar</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Input comentario */}
      <View style={[styles.commentInputRow, {marginBottom: 16}]}>
        <View style={styles.commentAvatar}>
          <Text style={styles.commentAvatarText}>{userInitials}</Text>
        </View>
        <TextInput
          ref={commentInputRef}
          style={[styles.commentInputBox, {color: C.text, paddingHorizontal: 14, fontSize: 14}]}
          placeholder={editingComment ? 'Editar comentario...' : 'Agregar comentario... @ para mencionar'}
          placeholderTextColor={C.textFaint}
          value={comment}
          onChangeText={handleCommentChange}
          onSubmitEditing={editingComment ? saveEditComment : sendComment}
          returnKeyType="send"
          onFocus={() => {
            setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 350);
          }}
        />
        <TouchableOpacity
          style={[styles.commentSendBtn, {opacity: comment.trim() ? 1 : 0.4,
            backgroundColor: editingComment ? C.brandDark : C.brand}]}
          onPress={editingComment ? saveEditComment : sendComment}
          disabled={sendingComment || !comment.trim()}
          accessibilityLabel={editingComment ? 'Guardar edición' : 'Enviar comentario'}>
          <Text style={{color: 'white', fontSize: 16, fontFamily: F.medium}}>
            {editingComment ? '✓' : '›'}
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
    </KeyboardAvoidingView>
  );
}

// Paleta fija para avatares de colaboradores — referencia tokens del design system
const CONTRIB_COLORS = [
  { bg: COLORS_LIGHT.brandLight,   text: COLORS_LIGHT.brand        },
  { bg: '#E8F1FB',                 text: '#185FA5'                  },  // azul (externo)
  { bg: COLORS_LIGHT.successLight, text: COLORS_LIGHT.successDark   },
  { bg: COLORS_LIGHT.warnBg,       text: '#854F0B'                  },  // ámbar (externo)
  { bg: '#EDE9FE',                 text: '#6D28D9'                  },  // violeta (externo)
];

function AlbumStatsScreen({ route, navigation }) {
  const C = useC();
  const styles = useStyles();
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

    // Lanzar queries en paralelo; allPhotos limitado a 1000 (evita traer álbumes gigantes completos)
    const [allPhotosRes, weekPhotosRes, lastPhotoRes] = await Promise.all([
      supabase.from('photos').select('id, uploaded_by').eq('album_id', album.id).limit(1000),
      supabase.from('photos').select('created_at').eq('album_id', album.id).gte('created_at', sevenDaysAgo).limit(500),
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

  // Iniciales — usa la función global getInitials (regex /\s+/ más robusta)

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
              <Text style={{ textAlign: 'center', fontSize: 12, color: C.textFaint, marginTop: 8, paddingBottom: 4 }}>
                Sin actividad esta semana
              </Text>
            )}
          </View>

          {/* Top contribuidores */}
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Top colaboradores</Text>
            {topContribs.length === 0 ? (
              <Text style={{ color: C.textFaint, fontSize: 13, paddingVertical: 12, paddingHorizontal: 4 }}>
                Aun no hay fotos subidas
              </Text>
            ) : topContribs.map((c, i) => {
              const palette = CONTRIB_COLORS[i % CONTRIB_COLORS.length];
              const displayName = contribDisplayName(c, i);
              const initials = getInitials(contribDisplayName(c, i));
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
                  {album.startDate ? new Date(album.startDate).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }) : '—'}
                </Text>
              </View>
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Activo hasta</Text>
                <Text style={styles.configVal}>
                  {album.endDate ? new Date(album.endDate).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                </Text>
              </View>
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Ultima foto</Text>
                <Text style={styles.configVal}>{formatLastPhoto(lastPhotoAt)}</Text>
              </View>
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Zona</Text>
                <Text style={styles.configVal}>
                  {album.zone_type === 'polygon' ? 'Polígono' : formatRadiusKm(album.radiusKm) + ' de radio'}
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
  const C = useC();
  const styles = useStyles();
  const { album } = route.params;
  const [isPublic, setIsPublic] = React.useState(album?.privacy === 'publico');
  const [isLocked, setIsLocked] = React.useState(album?.isLocked === true);
  const [savingPrivacy, setSavingPrivacy] = React.useState(false);
  const [currentUserId, setCurrentUserId] = React.useState(null);

  React.useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) setCurrentUserId(user.id);
    });
  }, []);

  const inviteLink = buildJoinUrl(album?.id);
  const shareText = buildInviteMessage(album?.name || 'álbum', inviteLink);

  const togglePrivacy = async () => {
    if (!currentUserId || currentUserId !== album.ownerId) {
      Alert.alert('Sin permiso', 'Solo el dueño del álbum puede cambiar la privacidad.');
      return;
    }
    const newVal = !isPublic;
    setIsPublic(newVal);
    setSavingPrivacy(true);
    await supabase
      .from('albums')
      .update({ privacy: newVal ? 'publico' : 'privado' })
      .eq('id', album.id)
      .eq('owner_id', currentUserId);
    setSavingPrivacy(false);
  };

  const toggleLock = async () => {
    if (!currentUserId || currentUserId !== album.ownerId) {
      Alert.alert('Sin permiso', 'Solo el dueño del álbum puede bloquearlo.');
      return;
    }
    const newVal = !isLocked;
    if (newVal) {
      // Para bloquear necesitás tener una clave de álbumes privados creada.
      const { data: has } = await supabase.rpc('has_album_lock');
      if (!has) {
        Alert.alert(
          'Falta tu clave',
          'Primero crea tu clave de álbumes privados en Perfil → Álbumes privados, y después bloquea este álbum.'
        );
        return;
      }
    }
    setIsLocked(newVal);
    setSavingPrivacy(true);
    await supabase
      .from('albums')
      .update({ is_locked: newVal })
      .eq('id', album.id)
      .eq('owner_id', currentUserId);
    setSavingPrivacy(false);
    if (newVal) AlbumLock.set(true); // el dueño acaba de bloquearlo; mantené visible esta sesión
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
            <AppToggle value={isPublic} onPress={togglePrivacy} accessibilityLabel="Álbum público" />
          </View>
          <View style={[styles.configRow, { borderBottomWidth: 0 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.configVal}>🔒 Álbum privado (con clave)</Text>
              <Text style={styles.notifSettingDesc}>
                {isLocked
                  ? 'Oculto del listado; se abre con tu clave de álbumes privados'
                  : 'Protegelo con tu clave personal (Carpeta privada)'}
              </Text>
            </View>
            <AppToggle value={isLocked} onPress={toggleLock} accessibilityLabel="Álbum privado con clave" />
          </View>
        </View>
        {savingPrivacy && (
          <Text style={{ fontSize: 12, color: C.textFaint, marginTop: 6, paddingHorizontal: 2 }}>
            Guardando...
          </Text>
        )}
      </View>

      {/* Link */}
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Link del album</Text>
        <View style={[styles.inviteLinkBox, { marginBottom: 10, opacity: isPublic ? 1 : 0.45 }]}>
          <Text style={[styles.inviteLinkText, { flex: 1 }]} numberOfLines={1}>{inviteLink}</Text>
          <CopyLinkButton onPress={() => handleShare('link')} disabled={!isPublic} />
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

      {/* Invitar colaboradores directos — solo si el anfitrión lo permite */}
      {(album.allowCollabInvites || currentUserId === album.ownerId) && (
        <View style={styles.newAlbumSection}>
          <Text style={styles.newAlbumLabel}>Invitar colaboradores</Text>
          <TouchableOpacity
            style={[styles.btnGhost, { marginHorizontal: 0 }]}
            onPress={() => navigation.navigate('Invite', { album })}>
            <Text style={styles.btnGhostText}>👥 Buscar y agregar personas</Text>
          </TouchableOpacity>
        </View>
      )}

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
      {/* Código QR del álbum */}
      {isPublic && (
        <View style={styles.newAlbumSection}>
          <Text style={styles.newAlbumLabel}>Código QR</Text>
          <View style={{ alignItems: 'center', paddingVertical: 16, backgroundColor: C.surface, borderRadius: 16, ...C.shadowSm }}>
            <Image
              source={{ uri: `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(inviteLink)}&bgcolor=ffffff&color=000000&qzone=2` }}
              style={{ width: 220, height: 220, borderRadius: 10 }}
              resizeMode="contain"
            />
            <Text style={{ fontSize: 12, color: C.textFaint, fontFamily: F.regular, marginTop: 10 }}>
              Escanea para unirte al álbum
            </Text>
          </View>
        </View>
      )}

      <View style={{ height: 40 }} />
    </ScrollView>
  );
}

function EditProfileScreen({ navigation }) {
  const C = useC();
  const styles = useStyles();
  const [user, setUser] = React.useState(null);
  const [name, setName] = React.useState('');
  const [avatarUrl, setAvatarUrl] = React.useState(null);
  const [saving, setSaving] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [showPasswordForm, setShowPasswordForm] = React.useState(false);
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [changingPassword, setChangingPassword] = React.useState(false);

  React.useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        setUser(user);
        setName(user.user_metadata?.full_name || '');
        setAvatarUrl(user.user_metadata?.avatar_url || null);
      }
    });
  }, []);

  const pickAvatar = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permiso denegado', 'Activa el acceso a la galería en Configuración.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (result.canceled) return;
    setUploading(true);
    try {
      const uri = result.assets[0].uri;
      const arrayBuffer = await fetch(uri).then(r => r.arrayBuffer());
      const fileName = user.id + '_avatar.jpg';
      const { error } = await supabase.storage
        .from('avatars')
        .upload(fileName, arrayBuffer, { contentType: 'image/jpeg', upsert: true });
      if (error) throw error;
      const { data: { publicUrl } } = supabase.storage.from('avatars').getPublicUrl(fileName);
      setAvatarUrl(publicUrl + '?t=' + Date.now()); // forzar recarga
    } catch (e) {
      Alert.alert('Error', 'No se pudo subir la foto: ' + e.message);
    }
    setUploading(false);
  };

  const saveChanges = async () => {
    if (!name.trim()) { Alert.alert('Error', 'El nombre no puede estar vacío.'); return; }
    setSaving(true);
    const { error } = await supabase.auth.updateUser({
      data: { full_name: name.trim(), avatar_url: avatarUrl || null },
    });
    setSaving(false);
    if (error) {
      Alert.alert('Error', error.message);
    } else {
      Alert.alert('Guardado', 'Perfil actualizado correctamente.', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    }
  };

  const changePassword = async () => {
    if (newPassword.length < 6) {
      Alert.alert('Error', 'La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Error', 'Las contraseñas no coinciden.');
      return;
    }
    setChangingPassword(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setChangingPassword(false);
    if (error) {
      Alert.alert('Error', error.message);
    } else {
      Alert.alert('Listo', 'Contraseña actualizada correctamente.');
      setNewPassword(''); setConfirmPassword('');
      setShowPasswordForm(false);
    }
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Eliminar cuenta',
      '¿Estás seguro? Esta acción eliminará permanentemente tu cuenta, álbumes y todas tus fotos. No se puede deshacer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Eliminar cuenta', style: 'destructive', onPress: async () => {
          try {
            const { error } = await supabase.functions.invoke('delete-account');
            if (error) throw error;
            await supabase.auth.signOut();
            Alert.alert('Cuenta eliminada', 'Tu cuenta y todos tus datos han sido eliminados permanentemente.');
          } catch (e) {
            Alert.alert(
              'Error',
              `No se pudo eliminar la cuenta automáticamente.\n\nContacta a ${SUPPORT_EMAIL} para gestionar la eliminación manualmente.`,
              [{ text: 'OK' }]
            );
          }
        }},
      ]
    );
  };

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Editar perfil</Text>
      </View>

      {/* Avatar */}
      <View style={styles.editAvatarWrap}>
        <TouchableOpacity onPress={pickAvatar} disabled={uploading} style={{position: 'relative'}}>
          {avatarUrl ? (
            <Image
              source={{ uri: avatarUrl }}
              style={{width: 80, height: 80, borderRadius: 40, backgroundColor: C.surface2}}
            />
          ) : (
            <View style={styles.editAvatar}>
              <Text style={styles.editAvatarText}>{getInitials(name, user?.email)}</Text>
            </View>
          )}
          <View style={{position: 'absolute', bottom: 0, right: 0, backgroundColor: C.brand,
            borderRadius: 14, width: 28, height: 28, alignItems: 'center', justifyContent: 'center',
            borderWidth: 2, borderColor: C.bg}}>
            <Text style={{fontSize: 13}}>{uploading ? '⏳' : '📷'}</Text>
          </View>
        </TouchableOpacity>
        <Text style={{fontSize: 12, color: C.textFaint, marginTop: 8, fontFamily: F.regular}}>
          {uploading ? 'Subiendo...' : 'Toca para cambiar'}
        </Text>
      </View>

      {/* Nombre */}
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Nombre completo</Text>
        <TextInput
          style={styles.textInput}
          value={name}
          onChangeText={setName}
          placeholder="Tu nombre"
          placeholderTextColor={C.textFaint}
        />
      </View>

      {/* Email — solo lectura */}
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Email</Text>
        <View style={[styles.inputField, {backgroundColor: C.surface2}]}>
          <Text style={{fontSize: 15, color: C.text, fontFamily: F.regular}}>{user?.email || '—'}</Text>
        </View>
        <Text style={{fontSize: 11, color: C.textFaint, marginTop: 4, fontFamily: F.regular}}>
          El email no se puede modificar desde la app.
        </Text>
      </View>

      {/* Guardar */}
      <TouchableOpacity
        style={[styles.btnPrimary, {opacity: saving ? 0.6 : 1}]}
        onPress={saveChanges}
        disabled={saving}>
        <Text style={styles.btnText}>{saving ? 'Guardando...' : 'Guardar cambios'}</Text>
      </TouchableOpacity>

      {/* Seguridad */}
      <Text style={styles.sectionTitle}>Seguridad</Text>
      <View style={styles.configBlock}>

        {/* Cambiar contraseña */}
        <TouchableOpacity
          style={styles.configRow}
          onPress={() => setShowPasswordForm(v => !v)}>
          <Text style={styles.configLabel}>Cambiar contraseña</Text>
          <Text style={{color: C.brand, fontSize: 16}}>{showPasswordForm ? '∧' : '›'}</Text>
        </TouchableOpacity>
        {showPasswordForm && (
          <View style={{paddingHorizontal: 16, paddingBottom: 16, gap: 10}}>
            <TextInput
              style={[styles.textInput, {marginBottom: 0}]}
              placeholder="Nueva contraseña (mín. 6 caracteres)"
              placeholderTextColor={C.textFaint}
              secureTextEntry
              value={newPassword}
              onChangeText={setNewPassword}
            />
            <TextInput
              style={[styles.textInput, {marginBottom: 0}]}
              placeholder="Confirmar contraseña"
              placeholderTextColor={C.textFaint}
              secureTextEntry
              value={confirmPassword}
              onChangeText={setConfirmPassword}
            />
            <TouchableOpacity
              style={[styles.btnPrimary, {marginHorizontal: 0, marginBottom: 0, opacity: changingPassword ? 0.6 : 1}]}
              onPress={changePassword}
              disabled={changingPassword}>
              <Text style={styles.btnText}>{changingPassword ? 'Actualizando...' : 'Actualizar contraseña'}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 2FA */}
        <TouchableOpacity
          style={[styles.configRow, {borderBottomWidth: 0}]}
          onPress={() => Alert.alert(
            'Verificación en dos pasos',
            'Recibirás un enlace de confirmación en ' + (user?.email || 'tu email') + ' cada vez que inicies sesión desde un nuevo dispositivo.\n\n¿Enviar enlace de verificación ahora?',
            [
              { text: 'Cancelar', style: 'cancel' },
              { text: 'Enviar', onPress: async () => {
                const { error } = await supabase.auth.signInWithOtp({ email: user?.email });
                if (error) Alert.alert('Error', error.message);
                else Alert.alert('Enviado', 'Revisa tu email para completar la verificación.');
              }},
            ]
          )}>
          <Text style={styles.configLabel}>Verificación en dos pasos</Text>
          <Text style={{color: C.brand, fontSize: 16}}>›</Text>
        </TouchableOpacity>
      </View>

      {/* Eliminar cuenta */}
      <TouchableOpacity
        style={[styles.btnGhost, {marginTop: 8, marginBottom: 40, borderColor: 'rgba(200,50,50,0.3)'}]}
        onPress={handleDeleteAccount}>
        <Text style={[styles.btnGhostText, {color: 'rgba(200,50,50,0.6)'}]}>Eliminar cuenta</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function InviteScreen({ route, navigation }) {
  const C = useC();
  const styles = useStyles();
  const { album } = route.params || {};
  const [activeTab, setActiveTab] = React.useState('search'); // 'search' | 'contacts'
  const [search, setSearch] = React.useState('');
  const [results, setResults] = React.useState([]);
  const [selected, setSelected] = React.useState([]);
  const [inviteRole, setInviteRole] = React.useState('collab'); // 'view' | 'collab' | 'editor'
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
      // Sanitizar: eliminar caracteres con significado especial en la sintaxis de
      // filtros PostgREST para evitar inyección de filtros (coma divide condiciones,
      // paréntesis agrupan, % es wildcard ilimitado, \ permite escapes).
      const q = search.trim();
      if (q.length < 2) { setResults([]); setSearching(false); return; }
      // RPC server-side: profiles_select ya no permite leer usuarios ajenos.
      // search_users NO devuelve email (anti-harvesting), solo id/nombre/avatar.
      const { data, error } = await supabase.rpc('search_users', { search_term: q });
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
      // Buscar cuáles están registrados en alubum (RPC: confirma solo los
      // emails que ya tenemos en la agenda, sin exponer el resto del padrón).
      const { data: profiles } = await supabase.rpc('match_contacts', { emails: allEmails });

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
          role: inviteRole,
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
          data: { album_id: album.id },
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
    const link = buildJoinUrl(album?.id);
    Share.share({ message: buildInviteMessage(album?.name || 'álbum', link) });
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2500);
  };

  const inviteByWhatsApp = (contact) => {
    const link = buildJoinUrl(album?.id);
    const msg = encodeURIComponent(buildInviteMessage(album?.name || 'álbum', link));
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
          <Text style={styles.searchResultMeta}>{alreadyIn ? '✓ Ya es colaborador' : (u.email || 'Tocar para invitar')}</Text>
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
                Escribe al menos 2 caracteres para buscar usuarios en alboom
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
                    En alboom ({contactsOnApp.length})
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
            {buildJoinUrl(album?.id)}
          </Text>
          <TouchableOpacity style={styles.inviteLinkCopy} onPress={handleCopyLink}>
            <Text style={styles.inviteLinkCopyText}>{linkCopied ? '✓ Listo' : 'Compartir'}</Text>
          </TouchableOpacity>
        </View>
        <Text style={{ fontSize: 12, color: C.textFaint, marginTop: 6 }}>
          Solo funciona si el destinatario tiene alboom instalado
        </Text>
      </View>

      {/* Selector de permiso para los invitados seleccionados */}
      {selected.length > 0 && (
        <View style={styles.newAlbumSection}>
          <Text style={styles.newAlbumLabel}>Permiso</Text>
          {[
            ['view',   'Invitado',    'Puede ver, reaccionar y comentar'],
            ['collab', 'Colaborador', 'También puede subir fotos y borrar las suyas'],
            ['editor', 'Editor',      'Además puede borrar cualquier foto y editar zona y fechas'],
          ].map(([value, title, desc]) => {
            const on = inviteRole === value;
            return (
              <TouchableOpacity
                key={value}
                onPress={() => setInviteRole(value)}
                activeOpacity={0.8}
                style={{
                  flexDirection: 'row', alignItems: 'center', gap: 12,
                  paddingVertical: 12, paddingHorizontal: 14, marginBottom: 8,
                  borderRadius: 12, borderWidth: 1.5,
                  borderColor: on ? C.brand : C.neutralBorder,
                  backgroundColor: on ? C.brandLight : C.surface,
                }}>
                <View style={{
                  width: 20, height: 20, borderRadius: 10, borderWidth: 2,
                  borderColor: on ? C.brand : C.textFaint,
                  alignItems: 'center', justifyContent: 'center',
                }}>
                  {on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.brand }} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontFamily: F.semibold, color: on ? C.brand : C.text }}>{title}</Text>
                  <Text style={{ fontSize: 11.5, fontFamily: F.regular, color: C.textFaint, marginTop: 2 }}>{desc}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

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
  const C = useC();
  const styles = useStyles();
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
            <AppToggle value={pushEnabled} onPress={() => setPushEnabled(!pushEnabled)} accessibilityLabel="Activar notificaciones push" />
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
            <AppToggle value={newPhotos} onPress={() => pushEnabled && setNewPhotos(!newPhotos)} accessibilityLabel="Notificar nuevas fotos" />
          </View>
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Comentarios</Text>
              <Text style={styles.notifSettingDesc}>Cuando comentan tus fotos</Text>
            </View>
            <AppToggle value={comments} onPress={() => pushEnabled && setComments(!comments)} accessibilityLabel="Notificar comentarios" />
          </View>
          <View style={[styles.configRow, {borderBottomWidth: 0}]}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Nuevos colaboradores</Text>
              <Text style={styles.notifSettingDesc}>Cuando alguien se une</Text>
            </View>
            <AppToggle value={collaborators} onPress={() => pushEnabled && setCollaborators(!collaborators)} accessibilityLabel="Notificar nuevos colaboradores" />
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
            <AppToggle value={geoNearby} onPress={() => pushEnabled && setGeoNearby(!geoNearby)} accessibilityLabel="Notificar fotos cercanas" />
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
            <AppToggle value={weeklySummary} onPress={() => setWeeklySummary(!weeklySummary)} accessibilityLabel="Activar resumen semanal" />
          </View>
          <View style={[styles.configRow, {borderBottomWidth: 0}]}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Digest por email</Text>
              <Text style={styles.notifSettingDesc}>Resumen mensual por correo</Text>
            </View>
            <AppToggle value={emailDigest} onPress={() => setEmailDigest(!emailDigest)} accessibilityLabel="Activar digest por email" />
          </View>
        </View>
      </View>
      {!!saveMsg && (
        <Text style={{
          textAlign: 'center', fontSize: 13, marginBottom: 8,
          color: saveMsg.startsWith('✓') ? C.successDark : C.error,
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
  const C = useC();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = React.useState('');
  const [activeFilter, setActiveFilter] = React.useState('todos');
  const [allAlbums, setAllAlbums] = React.useState([]);
  const [results, setResults] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [searching, setSearching] = React.useState(false);
  const [recentSearches, setRecentSearches] = React.useState([]);
  const [refreshing, setRefreshing] = React.useState(false);
  const [currentUserId, setCurrentUserId] = React.useState(null);
  const inputRef = React.useRef(null);

  React.useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setCurrentUserId(user?.id || null));
  }, []);

  const filters = [
    { id: 'todos',       label: 'Todos' },
    { id: 'mios',        label: 'Mis álbumes' },
    { id: 'colaborando', label: 'Colaborando' },
    { id: 'activos',     label: 'Activos' },
    { id: 'archivados',  label: 'Archivados' },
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
      const { data: owned } = await supabase
        .from('albums')
        .select('*')
        .eq('owner_id', user.id)
        .order('created_at', { ascending: false });
      const { data: collabRows } = await supabase
        .from('album_collaborators')
        .select('album_id')
        .eq('user_id', user.id);
      let collabAlbums = [];
      if (collabRows && collabRows.length > 0) {
        const ownedIds = new Set((owned || []).map(a => a.id));
        const collabIds = collabRows.map(r => r.album_id).filter(id => !ownedIds.has(id));
        if (collabIds.length > 0) {
          const { data: albumData } = await supabase
            .from('albums').select('*').in('id', collabIds);
          collabAlbums = albumData || [];
        }
      }
      const all = [...(owned || []), ...collabAlbums]
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      setAllAlbums(all.map(dbToAlbum));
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
      // Buscar en álbumes propios
      const { data: owned } = await supabase
        .from('albums')
        .select('*')
        .eq('owner_id', user.id)
        .ilike('name', `%${term}%`)
        .order('created_at', { ascending: false })
        .limit(30);
      // Buscar en álbumes colaborativos
      // (query en dos pasos — .ilike/.neq sobre foreign tables es inválido en PostgREST)
      const { data: collabRows } = await supabase
        .from('album_collaborators')
        .select('album_id')
        .eq('user_id', user.id);
      let collabAlbums = [];
      if (collabRows && collabRows.length > 0) {
        const ownedIds = new Set((owned || []).map(a => a.id));
        const collabIds = collabRows.map(r => r.album_id).filter(id => !ownedIds.has(id));
        if (collabIds.length > 0) {
          const { data: albumData } = await supabase
            .from('albums').select('*')
            .in('id', collabIds)
            .ilike('name', `%${term}%`)
            .limit(30);
          collabAlbums = albumData || [];
        }
      }
      const all = [...(owned || []), ...collabAlbums]
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      setResults(all.map(dbToAlbum));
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
    if (activeFilter === 'mios')        return list.filter(a => a.ownerId === currentUserId);
    if (activeFilter === 'colaborando') return list.filter(a => a.ownerId !== currentUserId);
    if (activeFilter === 'activos')     return list.filter(a => !a.dateFilter || !a.startDate || !a.endDate || (now >= new Date(a.startDate) && now <= new Date(a.endDate)));
    if (activeFilter === 'archivados')  return list.filter(a => a.endDate && now > new Date(a.endDate));
    return list;
  };

  const displayList = applyFilter(query.trim().length > 0 ? results : allAlbums);

  const isActive = (album) => {
    const now = new Date();
    if (!album.startDate || !album.endDate) return true;
    return now >= new Date(album.startDate) && now <= new Date(album.endDate);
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
      keyboardDismissMode="on-drag"
      contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await loadAllAlbums(); setRefreshing(false); }} tintColor={C.brand} colors={[C.brand]} />}
    >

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
          placeholderTextColor={C.textFaint}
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
            <Text style={{fontSize: 16, color: C.textFaint}}>✕</Text>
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
              <Text style={{fontSize: 16, color: C.textFaint}}>🕐</Text>
              <Text style={[styles.recentSearchText, {flex: 1}]}>{r}</Text>
              <TouchableOpacity onPress={() => removeRecent(r)} hitSlop={{top:8,bottom:8,left:8,right:8}}>
                <Text style={{fontSize: 14, color: C.textFaint}}>✕</Text>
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
                : activeFilter === 'mios'        ? 'No has creado álbumes aún'
                : activeFilter === 'colaborando' ? 'No colaboras en ningún álbum'
                : activeFilter === 'activos'     ? 'No hay álbumes activos ahora'
                : activeFilter === 'archivados'  ? 'No hay álbumes archivados'
                : 'Aún no tienes álbumes'}
            </Text>
            <Text style={{fontSize: 13, color: C.textFaint, textAlign: 'center'}}>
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
                  {album.startDate ? ` · ${new Date(album.startDate).toLocaleDateString('es-CL', {month:'short', year:'numeric'})}` : ''}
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
const NOTIF_TYPE_META = {
  new_photo:         { emoji: '📸', color: COLORS_LIGHT.brandLight  },
  like:              { emoji: '❤️', color: COLORS_LIGHT.brandLight  },
  comment:           { emoji: '💬', color: COLORS_LIGHT.successLight },
  new_collaborator:  { emoji: '👥', color: '#E8F1FB'                },  // blue-tinted surface (externo)
  geo_nearby:        { emoji: '📍', color: COLORS_LIGHT.warnBg      },
  upload_success:    { emoji: '✅', color: COLORS_LIGHT.successBg   },
};

// Fila de notificación. Si isNew, entra deslizándose desde arriba + highlight pink.
function NotifRow({ n, isNew, onPress }) {
  const C = useC();
  const styles = useStyles();
  const meta = NOTIF_TYPE_META[n.type] || { emoji: '🔔', color: C.surface2 };
  const translateY = React.useRef(new Animated.Value(isNew ? -80 : 0)).current;
  const highlight = React.useRef(new Animated.Value(isNew ? 1 : 0)).current;

  React.useEffect(() => {
    if (!isNew) return;
    Animated.spring(translateY, { toValue: 0, damping: 18, stiffness: 200, useNativeDriver: true }).start();
    Animated.timing(highlight, { toValue: 0, duration: 1400, useNativeDriver: true }).start();
  }, []); // eslint-disable-line

  return (
    <Animated.View style={{ transform: [{ translateY }] }}>
      {isNew && (
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: C.brandLight, opacity: highlight }]}
          pointerEvents="none"
        />
      )}
      <TouchableOpacity
        style={[styles.notifItemV2, !isNew && !n.read && styles.notifItemV2Unread]}
        onPress={onPress}
        activeOpacity={0.75}>
        <View style={[styles.notifIconV2, { backgroundColor: meta.color }]}>
          <Text style={{ fontSize: 18 }}>{meta.emoji}</Text>
          {!n.read && <View style={styles.notifUnreadDot} />}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.notifTitleV2, !n.read && { fontFamily: F.semibold, color: C.text }]} numberOfLines={2}>
            {n.title}
          </Text>
          {!!n.body && <Text style={styles.notifSubV2} numberOfLines={1}>{n.body}</Text>}
        </View>
        <Text style={styles.notifTimeV2}>{fmtRelative(n.created_at)}</Text>
      </TouchableOpacity>
    </Animated.View>
  );
}

function NotificationsScreen({ navigation }) {
  const C = useC();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [notifs, setNotifs] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [activeFilter, setActiveFilter] = React.useState('Todas');
  const [recentNotifIds, setRecentNotifIds] = React.useState(() => new Set());

  const FILTERS = ['Todas', 'Fotos', 'Personas', 'Geo'];
  const FILTER_TYPES = {
    'Fotos': ['new_photo', 'upload_success'],
    'Personas': ['comment', 'like', 'new_collaborator', 'invite_accepted'],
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
    if (error) console.log('Error cargando notificaciones:', JSON.stringify(error));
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

  // Realtime: notificaciones nuevas entran animadas
  React.useEffect(() => {
    let channel;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      channel = supabase
        .channel('notif-screen-' + user.id)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: 'user_id=eq.' + user.id,
        }, (payload) => {
          const n = payload.new;
          setNotifs(prev => prev.some(x => x.id === n.id) ? prev : [n, ...prev]);
          setRecentNotifIds(prev => new Set(prev).add(n.id));
          setTimeout(() => setRecentNotifIds(prev => {
            const s = new Set(prev); s.delete(n.id); return s;
          }), 2200);
        })
        .subscribe();
    })();
    return () => { if (channel) supabase.removeChannel(channel); };
  }, []);

  const filteredNotifs = React.useMemo(() => {
    if (activeFilter === 'Todas') return notifs;
    const types = FILTER_TYPES[activeFilter] || [];
    return notifs.filter(n => types.includes(n.type));
  }, [notifs, activeFilter]);

  const handleTap = async (n) => {
    if (!n.data?.album_id) return;
    // Obtener nombre real del álbum — evitar usar n.body (texto del comentario) como nombre
    let albumName = 'Álbum';
    let albumEmoji = '📸';
    try {
      const { data: row } = await supabase
        .from('albums')
        .select('name, emoji')
        .eq('id', n.data?.album_id)
        .maybeSingle();
      if (row) { albumName = row.name; albumEmoji = row.emoji || '📸'; }
    } catch (_) {}
    navigation.navigate('Inicio', {
      screen: 'AlbumDetail',
      params: { album: { id: n.data?.album_id, name: albumName, emoji: albumEmoji } },
    });
  };

  const clearReadNotifs = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from('notifications').delete().eq('user_id', user.id).eq('read', true);
    setNotifs(prev => prev.filter(n => !n.read));
  };

  const renderNotif = ({ item: n }) => (
    <NotifRow n={n} isNew={recentNotifIds.has(n.id)} onPress={() => handleTap(n)} />
  );

  return (
    <View style={styles.container}>
      {/* Header v2: "Avisos" Newsreader display + "Marcar todo" link */}
      <View style={styles.notifHeaderV2}>
        <Text style={styles.notifTitleHero}>Avisos</Text>
        {notifs.some(n => n.read) && (
          <TouchableOpacity onPress={clearReadNotifs} style={{ paddingHorizontal: 4, paddingVertical: 6 }}>
            <Text style={styles.notifClearLink}>Limpiar leídas</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Filtros — chips estilo pill */}
      <View style={styles.notifFilterRow}>
        {FILTERS.map(f => (
          <TouchableOpacity
            key={f}
            style={[styles.notifFilterChip, activeFilter === f && styles.notifFilterChipOn]}
            onPress={() => setActiveFilter(f)}>
            <Text style={[styles.notifFilterChipText, activeFilter === f && styles.notifFilterChipTextOn]}>{f}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <View style={{ padding: 40, alignItems: 'center' }}>
          <Text style={{ color: C.textFaint, fontSize: 14 }}>Cargando...</Text>
        </View>
      ) : filteredNotifs.length === 0 ? (
        <View style={{ padding: 60, alignItems: 'center' }}>
          <Text style={{ fontSize: 36, marginBottom: 12 }}>🔔</Text>
          <Text style={{ fontSize: 16, fontFamily: F.medium, color: C.text, marginBottom: 6 }}>Sin notificaciones</Text>
          <Text style={{ fontSize: 13, color: C.textFaint, textAlign: 'center' }}>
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
          extraData={recentNotifIds}
          contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadNotifs(true)} tintColor={C.brand} />
          }
        />
      )}
    </View>
  );
}

function ProfileScreen({ navigation }) {
  const C = useC();
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [user, setUser] = React.useState(null);
  const [loggingOut, setLoggingOut] = React.useState(false);
  const [autoUploadOn, setAutoUploadOn] = React.useState(true);
  const [albumCount, setAlbumCount] = React.useState(0);
  const [photoCount, setPhotoCount] = React.useState(0);
  const [zoneCount, setZoneCount] = React.useState(0);
  const [usedBytes, setUsedBytes] = React.useState(0);

  const MAX_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB plan Free
  const [refreshing, setRefreshing] = React.useState(false);
  const [hasLock, setHasLock] = React.useState(false);
  const [lockModal, setLockModal] = React.useState(null); // null | 'set' | 'remove'

  const loadProfile = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    setUser(user);
    supabase.rpc('has_album_lock').then(({ data }) => setHasLock(!!data)).catch(() => {});
    // Álbumes propios + zonas activas
    const { data: ownedAlbums } = await supabase
      .from('albums')
      .select('id, zones, lat')
      .eq('owner_id', user.id);
    setAlbumCount((ownedAlbums || []).length);
    const zones = (ownedAlbums || []).filter(a => {
      try {
        const z = typeof a.zones === 'string' ? JSON.parse(a.zones) : a.zones;
        return (Array.isArray(z) && z.length > 0) || a.lat != null;
      } catch { return a.lat != null; }
    });
    setZoneCount(zones.length);
    // Fotos subidas
    const { data: photos } = await supabase
      .from('photos')
      .select('file_size')
      .eq('uploaded_by', user.id);
    if (photos) {
      setPhotoCount(photos.length);
      setUsedBytes(photos.reduce((sum, p) => sum + (p.file_size || 0), 0));
    }
  };

  React.useEffect(() => {
    loadProfile();
    AsyncStorage.getItem(AUTO_UPLOAD_ENABLED_KEY).then(val => {
      setAutoUploadOn(val !== 'false');
    });
  }, []);

  const toggleAutoUpload = async (val) => {
    setAutoUploadOn(val);
    await AsyncStorage.setItem(AUTO_UPLOAD_ENABLED_KEY, val ? 'true' : 'false');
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

  const handleDeleteAccount = () => {
    Alert.alert(
      'Eliminar cuenta',
      '¿Estás seguro? Esta acción eliminará permanentemente tu cuenta, todos tus álbumes y fotos. No se puede deshacer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar cuenta',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Confirmación final',
              'Escribe "ELIMINAR" para confirmar. Esta acción borrará todo tu contenido.',
              [
                { text: 'Cancelar', style: 'cancel' },
                {
                  text: 'Sí, eliminar todo',
                  style: 'destructive',
                  onPress: async () => {
                    try {
                      const { error } = await supabase.functions.invoke('delete-account');
                      if (error) throw error;
                      await supabase.auth.signOut();
                    } catch (e) {
                      Alert.alert('Error', 'No se pudo eliminar la cuenta. Contacta a soporte: ' + SUPPORT_EMAIL);
                    }
                  },
                },
              ]
            );
          },
        },
      ]
    );
  };

  const usagePct = Math.min((usedBytes / MAX_BYTES) * 100, 100);

  const openLockOptions = () => {
    if (!hasLock) { setLockModal('set'); return; }
    Alert.alert('Álbumes privados', 'Tu clave está activada.', [
      { text: 'Cambiar clave', onPress: () => setLockModal('set') },
      { text: 'Quitar clave', style: 'destructive', onPress: () => setLockModal('remove') },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  };

  return (
    <>
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await loadProfile(); setRefreshing(false); }} tintColor={C.brand} colors={[C.brand]} />}
    >
      {/* Header v2: "Perfil" Newsreader + edit icon */}
      <View style={styles.profileHeaderV2}>
        <Text style={styles.profileHeroTitle}>Perfil</Text>
        <TouchableOpacity onPress={() => navigation.navigate('EditProfile')} style={styles.profileEditIcon} accessibilityLabel="Editar perfil">
          <Text style={{fontSize: 16, color: C.text}}>✏</Text>
        </TouchableOpacity>
      </View>

      {/* User card */}
      <View style={styles.profileUserCard}>
        <TouchableOpacity onPress={() => navigation.navigate('EditProfile')} accessibilityLabel="Cambiar foto">
          <UserAvatar
            url={user?.user_metadata?.avatar_url || null}
            name={user?.user_metadata?.full_name}
            email={user?.email}
            size={64}
          />
        </TouchableOpacity>
        <View style={{flex: 1}}>
          <Text style={styles.profileUserName}>{getDisplayName()}</Text>
          <Text style={styles.profileUserEmail}>{user?.email ?? ''}</Text>
          {getMemberSince() && (
            <Text style={styles.profileUserMeta}>Miembro desde {getMemberSince()}</Text>
          )}
        </View>
      </View>

      {/* Plan card — destacada, BLACK con CTA pink */}
      <View style={styles.profilePlanCard}>
        <View style={{flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between'}}>
          <Text style={styles.profilePlanLabel}>TU PLAN</Text>
          <Text style={styles.profilePlanQuota}>5 GB</Text>
        </View>
        <Text style={styles.profilePlanName}>
          alboom <Text style={{fontFamily: F.displayItalic, fontStyle: 'italic'}}>Gratis</Text>
        </Text>
        {/* Progress bar */}
        <View style={styles.profilePlanProgressBg}>
          <View style={[styles.profilePlanProgressFill, {width: usagePct + '%'}]} />
        </View>
        <View style={{flexDirection: 'row', justifyContent: 'space-between', marginTop: 8, marginBottom: 16}}>
          <Text style={styles.profilePlanUsage}>{formatBytes(usedBytes)} usados</Text>
          <Text style={styles.profilePlanUsage}>{usagePct.toFixed(1)}%</Text>
        </View>
        <TouchableOpacity onPress={() => navigation.navigate('Planes')} style={styles.profilePlanCTA}>
          <View style={{flex: 1}}>
            <Text style={styles.profilePlanCTAText}>
              Pásate a <Text style={{fontFamily: F.displayItalic, fontStyle: 'italic'}}>Plus</Text>
            </Text>
            <Text style={styles.profilePlanCTASub}>50 GB · USD 5/mes</Text>
          </View>
          <Text style={{color: 'white', fontSize: 18}}>→</Text>
        </TouchableOpacity>
      </View>

      {/* Stats row 3 columnas */}
      <View style={styles.profileStatsRow}>
        <View style={styles.profileStatCol}>
          <Text style={styles.profileStatVal}>{albumCount}</Text>
          <Text style={styles.profileStatLabel}>álbumes</Text>
        </View>
        <View style={[styles.profileStatCol, styles.profileStatColDivider]}>
          <Text style={styles.profileStatVal}>
            {photoCount > 999 ? (photoCount/1000).toFixed(1) + 'k' : photoCount}
          </Text>
          <Text style={styles.profileStatLabel}>fotos</Text>
        </View>
        <View style={[styles.profileStatCol, styles.profileStatColDivider]}>
          <Text style={styles.profileStatVal}>{zoneCount}</Text>
          <Text style={styles.profileStatLabel}>zonas</Text>
        </View>
      </View>

      {/* Settings rows (estilo "list row" simple, no en card) */}
      <View style={styles.profileSettingsBlock}>
        <TouchableOpacity style={styles.profileSettingRow} onPress={() => navigation.navigate('NotifSettings')}>
          <View style={{flex:1}}>
            <Text style={styles.profileSettingLabel}>Notificaciones</Text>
            <Text style={styles.profileSettingSub}>Personalizado</Text>
          </View>
          <Text style={{color: C.textFaint, fontSize: 18}}>›</Text>
        </TouchableOpacity>

        <View style={styles.profileSettingRow}>
          <View style={{flex:1}}>
            <Text style={styles.profileSettingLabel}>Subida automática</Text>
            <Text style={styles.profileSettingSub}>Sube fotos al estar en la zona</Text>
          </View>
          <AppToggle value={autoUploadOn} onPress={() => toggleAutoUpload(!autoUploadOn)} accessibilityLabel="Activar subida automática" />
        </View>

        <View style={styles.profileSettingRow}>
          <View style={{flex:1}}>
            <Text style={styles.profileSettingLabel}>Modo oscuro</Text>
            <Text style={styles.profileSettingSub}>{theme.dark ? 'Activado' : 'Desactivado'}</Text>
          </View>
          <AppToggle value={theme.dark} onPress={() => theme.toggle()} accessibilityLabel="Activar modo oscuro" />
        </View>

        <TouchableOpacity style={styles.profileSettingRow} onPress={openLockOptions}>
          <View style={{flex:1}}>
            <Text style={styles.profileSettingLabel}>Álbumes privados</Text>
            <Text style={styles.profileSettingSub}>
              {hasLock ? 'Clave activada · toca para cambiar o quitar' : 'Protege álbumes con una clave'}
            </Text>
          </View>
          <Text style={{color: C.textFaint, fontSize: 18}}>{hasLock ? '🔒' : '›'}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.profileSettingRow} onPress={() => navigation.navigate('Privacidad')}>
          <View style={{flex:1}}>
            <Text style={styles.profileSettingLabel}>Privacidad</Text>
            <Text style={styles.profileSettingSub}>Política de privacidad</Text>
          </View>
          <Text style={{color: C.textFaint, fontSize: 18}}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.profileSettingRow, {borderBottomWidth: 0}]} onPress={() => navigation.navigate('Ayuda')}>
          <View style={{flex:1}}>
            <Text style={styles.profileSettingLabel}>Ayuda y soporte</Text>
            <Text style={styles.profileSettingSub}>FAQ, contacto, tutoriales</Text>
          </View>
          <Text style={{color: C.textFaint, fontSize: 18}}>›</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity
        style={[styles.btnGhost, {marginTop: 8, opacity: loggingOut ? 0.6 : 1}]}
        onPress={handleLogout}
        disabled={loggingOut}>
        <Text style={[styles.btnGhostText, {color: 'rgba(200,50,50,0.7)'}]}>
          {loggingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={{marginHorizontal: 20, marginBottom: 40, paddingVertical: 12, alignItems: 'center'}}
        onPress={handleDeleteAccount}>
        <Text style={{fontSize: 13, color: C.textFaint, fontFamily: F.regular, textDecorationLine: 'underline'}}>
          Eliminar cuenta
        </Text>
      </TouchableOpacity>
      <Text style={{fontSize: 11, color: C.textFaint, fontFamily: F.mono, textAlign: 'center', marginBottom: 24}}>
        {BUILD_TAG}
      </Text>
    </ScrollView>
    <LockPasswordModal
      visible={lockModal !== null}
      mode={lockModal || 'set'}
      onClose={() => setLockModal(null)}
      onSuccess={() => {
        const wasRemove = lockModal === 'remove';
        setLockModal(null);
        setHasLock(!wasRemove);
        if (wasRemove) AlbumLock.set(false);
        Alert.alert('Listo', wasRemove ? 'Quitaste la clave de álbumes privados.' : 'Clave guardada.');
      }}
    />
    </>
  );
}

function OnboardingScreen({ navigation }) {
  const C = useC();
  const styles = useStyles();
  const [page, setPage] = React.useState(0);
  const flatRef = React.useRef(null);
  const { width: screenWidth, height: screenHeight } = Dimensions.get('window');

  const pages = [
    {
      Illu: OnbCamera,
      title: 'Tus momentos,\norganizados solos',
      desc: 'alboom captura automaticamente las fotos de cada evento segun lugar, fecha y horario. Sin esfuerzo.',
      color: '#fbeaf0',
    },
    {
      Illu: OnbZone,
      title: 'Define la zona\ny el horario',
      desc: 'Dibuja un radio o poligono en el mapa. Solo las fotos tomadas dentro de tu zona se suben al album.',
      color: '#e6f1fb',
    },
    {
      Illu: OnbPeople,
      title: 'Comparte con\ntus colaboradores',
      desc: 'Invita a familia, amigos o colegas. Todos aportan fotos al mismo album automaticamente.',
      color: '#eaf3de',
    },
    {
      Illu: OnbPlans,
      title: 'Elige el plan\nque necesitas',
      desc: 'Empieza gratis con 5 GB. Amplia a Premium para poligonos personalizados y modo offline.',
      color: '#faeeda',
    },
  ];

  const isLast = page === pages.length - 1;
  const BOTTOM_AREA = 200; // altura aprox de dots + botones

  // Desplaza el FlatList al índice indicado y actualiza el estado
  const goTo = (idx) => {
    flatRef.current?.scrollToIndex({ index: idx, animated: true });
    setPage(idx);
  };

  return (
    <View style={{ flex: 1 }}>
      {/* Botón Saltar — siempre visible */}
      <View style={[styles.onboardingSkip, { position: 'absolute', top: 0, right: 0, zIndex: 10 }]}>
        <TouchableOpacity onPress={() => navigation.replace('Login')}>
          <Text style={styles.onboardingSkipText}>Saltar</Text>
        </TouchableOpacity>
      </View>

      {/* Páginas deslizables */}
      <FlatList
        ref={flatRef}
        data={pages}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(_, i) => String(i)}
        scrollEventThrottle={16}
        bounces={false}
        onMomentumScrollEnd={(e) => {
          const idx = Math.round(e.nativeEvent.contentOffset.x / screenWidth);
          setPage(idx);
        }}
        getItemLayout={(_, index) => ({ length: screenWidth, offset: screenWidth * index, index })}
        renderItem={({ item }) => (
          <View style={{
            width: screenWidth,
            height: screenHeight,
            backgroundColor: item.color,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 36,
            paddingBottom: BOTTOM_AREA + 20,
          }}>
            <View style={{marginBottom: 28}}>
              <item.Illu size={240} />
            </View>
            <Text style={styles.onboardingTitle}>{item.title}</Text>
            <Text style={styles.onboardingDesc}>{item.desc}</Text>
          </View>
        )}
      />

      {/* Dots y botones fijos al fondo — sobre el color de la página activa */}
      <View style={{
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        backgroundColor: pages[page].color,
        paddingBottom: 52,
        paddingHorizontal: 24,
      }}>
        <View style={styles.onboardingDots}>
          {pages.map((_, i) => (
            <TouchableOpacity key={i} onPress={() => goTo(i)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <View style={{
                height: 6,
                width: i === page ? 24 : 6,
                borderRadius: 3,
                backgroundColor: i === page ? C.brand : 'rgba(26,22,20,0.18)',
              }} />
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.onboardingActions}>
          {page > 0 && (
            <TouchableOpacity style={styles.onboardingBtnBack} onPress={() => goTo(page - 1)}>
              <Text style={styles.onboardingBtnBackText}>Atrás</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.onboardingBtnNext, { flex: page > 0 ? 1 : undefined, width: page === 0 ? '100%' : undefined }]}
            onPress={() => isLast ? navigation.replace('Login') : goTo(page + 1)}>
            <Text style={styles.onboardingBtnNextText}>{isLast ? 'Comenzar' : 'Siguiente'}</Text>
          </TouchableOpacity>
        </View>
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

// Calcula la fortaleza de una contraseña → {level: 0–4, label, color}
function getPasswordStrength(pwd) {
  if (!pwd) return { level: 0, label: '', color: 'transparent' };
  let score = 0;
  if (pwd.length >= 6)  score++;  // longitud mínima
  if (pwd.length >= 10) score++;  // longitud recomendada
  if (/[A-Z]/.test(pwd)) score++; // mayúscula
  if (/[0-9]/.test(pwd)) score++; // número
  if (/[^A-Za-z0-9]/.test(pwd)) score++; // símbolo
  if (score <= 1) return { level: 1, label: 'Débil',   color: '#ef4444' };
  if (score <= 2) return { level: 2, label: 'Regular', color: '#f59e0b' };
  if (score <= 3) return { level: 3, label: 'Buena',   color: '#84cc16' };
  return             { level: 4, label: 'Fuerte',  color: '#16a34a' };
}

function LoginScreen({ navigation }) {
  const C = useC();
  const styles = useStyles();
  const [email, setEmail] = React.useState('');
  const [name, setName] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [successMsg, setSuccessMsg] = React.useState('');
  const [isRegister, setIsRegister] = React.useState(false);
  const [showForgot, setShowForgot] = React.useState(false);
  const [mode, setMode] = React.useState('choice'); // 'choice' | 'email'

  const handleGoogleSignIn = async () => {
    try {
      const { error: authError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: 'alboom://auth-callback' },
      });
      if (authError) {
        Alert.alert(
          'Próximamente',
          'El inicio de sesión con Google estará disponible pronto. Por ahora, puedes usar tu email.',
          [{ text: 'Continuar con email', onPress: () => setMode('email') }, { text: 'OK', style: 'cancel' }],
        );
      }
    } catch (e) {
      Alert.alert(
        'Próximamente',
        'El inicio de sesión con Google estará disponible pronto. Por ahora, puedes usar tu email.',
        [{ text: 'Continuar con email', onPress: () => setMode('email') }, { text: 'OK', style: 'cancel' }],
      );
    }
  };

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

  // ── MODO "CHOICE": hero stack + 2 botones principales ──────────────────
  if (mode === 'choice') {
    return (
      <View style={styles.loginV2Container}>
        {/* Hero: stack de cards de colores flotando */}
        <View style={styles.loginHeroStack}>
          <View style={[styles.loginHeroCard, {backgroundColor: '#F4C2A1', transform: [{rotate: '-8deg'}, {translateX: -30}, {translateY: 10}]}]} />
          <View style={[styles.loginHeroCard, {backgroundColor: '#C8A8E8', transform: [{rotate: '4deg'}, {translateX: 0}, {translateY: -8}]}]} />
          <View style={[styles.loginHeroCard, {backgroundColor: '#A8C5E8', transform: [{rotate: '12deg'}, {translateX: 30}, {translateY: 6}]}]} />
        </View>

        {/* Wordmark + tagline */}
        <View style={styles.loginV2Header}>
          <Text style={styles.loginV2Wordmark}>alboom</Text>
          <Text style={styles.loginV2Tagline}>
            Tus momentos, <Text style={styles.loginV2TaglineItalic}>organizados solos.</Text>
          </Text>
        </View>

        {/* Botones principales */}
        <View style={styles.loginV2BtnGroup}>
          <TouchableOpacity style={styles.loginV2BtnGoogle} onPress={handleGoogleSignIn}>
            <View style={{width: 24, height: 24, borderRadius: 6, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center'}}>
              <GoogleIcon size={16} />
            </View>
            <Text style={styles.loginV2BtnGoogleText}>Continuar con Google</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.loginV2BtnEmail} onPress={() => setMode('email')}>
            <Text style={styles.loginV2BtnEmailText}>Continuar con email</Text>
          </TouchableOpacity>

          <Text style={styles.loginV2Legal}>
            Al continuar, aceptas los <Text style={styles.loginV2LegalLink}>Términos</Text> y la <Text style={styles.loginV2LegalLink}>Privacidad</Text>.
          </Text>
        </View>
      </View>
    );
  }

  // ── MODO "EMAIL": formulario refinado, sin wordmark redundante ──────────
  return (
    <ScrollView style={styles.loginContainer} contentContainerStyle={{flexGrow: 1, paddingTop: 60, paddingBottom: 40}} keyboardShouldPersistTaps="handled">
      <View style={styles.loginEmailContent}>
        <TouchableOpacity onPress={() => setMode('choice')} style={styles.loginBackBtn}>
          <Text style={styles.loginBackText}>← Atrás</Text>
        </TouchableOpacity>

        <View style={styles.loginEmailHeader}>
          <Text style={styles.loginEmailTitle}>
            {isRegister ? (
              <>Crea tu <Text style={{fontFamily: F.displayItalic, fontStyle: 'italic'}}>cuenta</Text></>
            ) : (
              <>Bienvenido <Text style={{fontFamily: F.displayItalic, fontStyle: 'italic'}}>de vuelta</Text></>
            )}
          </Text>
          <Text style={styles.loginEmailSub}>
            {isRegister ? 'Solo necesitamos tu email y un nombre.' : 'Ingresa con tu email y contraseña.'}
          </Text>
        </View>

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
                placeholderTextColor={C.textFaint}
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
              placeholderTextColor={C.textFaint}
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
              placeholderTextColor={C.textFaint}
              value={password}
              onChangeText={v => { setPassword(v); setError(''); }}
              secureTextEntry
            />
            {/* Indicador de fortaleza — solo visible al registrarse */}
            {isRegister && password.length > 0 && (() => {
              const s = getPasswordStrength(password);
              return (
                <View style={{ marginTop: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 4, marginBottom: 4 }}>
                    {[1, 2, 3, 4].map(i => (
                      <View key={i} style={{
                        flex: 1, height: 4, borderRadius: 2,
                        backgroundColor: i <= s.level ? s.color : C.border,
                      }} />
                    ))}
                  </View>
                  <Text style={{ fontSize: 11, color: s.color, fontFamily: F.medium }}>
                    {s.label}
                    {s.level < 3 && '  · Usa mayúsculas, números o símbolos para mejorarla'}
                  </Text>
                </View>
              );
            })()}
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

          <TouchableOpacity style={styles.loginSwitchLink} onPress={switchMode}>
            <Text style={styles.loginSwitchLinkText}>
              {isRegister ? '¿Ya tienes cuenta? ' : '¿No tienes cuenta? '}
              <Text style={styles.loginSwitchLinkBold}>
                {isRegister ? 'Ingresar' : 'Crear una gratis'}
              </Text>
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Modal: Recuperar contraseña */}
      <Modal visible={showForgot} transparent animationType="slide">
        <View style={{flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end'}}>
          <View style={{backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 28, paddingBottom: 48}}>
            <Text style={{fontSize: 20, fontFamily: F.medium, color: C.text, marginBottom: 6}}>Recuperar contraseña</Text>
            <Text style={{fontSize: 14, color: C.textFaint, marginBottom: 20}}>Te enviaremos un link a tu email para restablecer tu contraseña.</Text>
            <View style={styles.inputWrap}>
              <Text style={styles.inputLabel}>Email</Text>
              <TextInput
                style={[styles.inputField, {color: C.text}]}
                placeholder="tu@email.com"
                placeholderTextColor={C.textFaint}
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
              <Text style={{fontSize: 14, color: C.textFaint}}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function HomeTabs() {
  const C = useC();
  const insets = useSafeAreaInsets();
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

  return (
    <Tab.Navigator
      screenOptions={{ headerShown: false }}
      tabBar={props => <AnimatedTabBar {...props} unreadCount={unreadCount} />}>
      <Tab.Screen name="Inicio" component={HomeStack} />
      <Tab.Screen name="Buscar" component={SearchScreen} />
      <Tab.Screen name="Subir" component={UploadScreen} />
      <Tab.Screen name="Avisos" component={NotificationsScreen} />
      <Tab.Screen name="Perfil" component={ProfileStack} />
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

const DARK_MODE_KEY = 'alboom_dark_mode';

function App() {
  const systemScheme = useColorScheme();
  const [dark, setDark] = React.useState(systemScheme === 'dark');
  const [darkLoaded, setDarkLoaded] = React.useState(false);

  // Al iniciar: cargar preferencia guardada; si no hay, usar el esquema del sistema
  React.useEffect(() => {
    AsyncStorage.getItem(DARK_MODE_KEY).then(val => {
      if (val !== null) setDark(val === 'true');
      else setDark(systemScheme === 'dark');
      setDarkLoaded(true);
    }).catch(() => setDarkLoaded(true));
  }, []);

  // Sync solo si el usuario no ha sobreescrito la preferencia manualmente
  // (no sobreescribir si ya cargamos desde AsyncStorage)
  const toggleDark = async (val) => {
    setDark(val);
    try { await AsyncStorage.setItem(DARK_MODE_KEY, val ? 'true' : 'false'); } catch (_) {}
  };

  const [authChecked, setAuthChecked] = React.useState(false);
  const [initialRoute, setInitialRoute] = React.useState('Onboarding');
  const navigationRef = React.useRef(null);
  // Foto compartida por link que está en un álbum privado con clave: mientras haya
  // una pendiente se muestra el modal de clave (ver el return); al desbloquear se abre.
  // Si llega otro link de foto mientras tanto, el nuevo id reemplaza al anterior.
  const [lockedPhotoId, setLockedPhotoId] = React.useState(null);
  const openSharedPhotoRef = React.useRef(null); // openSharedPhoto vive dentro del useEffect
  const theme = {dark, toggle: () => toggleDark(!dark), colors: dark ? COLORS_DARK : COLORS_LIGHT};

  const [fontsLoaded, fontError] = useFonts({
    // ── Nuevas fuentes alboom v1 ──
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    Geist_700Bold,
    Newsreader_500Medium,
    Newsreader_700Bold,
    Newsreader_500Medium_Italic,
    JetBrainsMono_400Regular,
    // ── DM Sans legacy (fallback de seguridad durante transición) ──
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
        if (session) {
          registerForPushNotifications().then(token => savePushToken(token));
          initPurchases(session.user.id);
          registerGeofences().catch(() => {});
        }
      })
      .catch(() => {
        clearTimeout(sessionTimeout);
        setInitialRoute('Onboarding');
        setAuthChecked(true);
      });

    // Cuando la app vuelve a primer plano: revisar si hay fotos pendientes y notificar
    const checkPendingPhotos = async () => {
      try {
        const enabled = await AsyncStorage.getItem(AUTO_UPLOAD_ENABLED_KEY);
        if (enabled === 'false') return;
        // Throttle: no notificar si ya se notificó hace menos de 30 minutos
        const lastNotifyStr = await AsyncStorage.getItem(LAST_NOTIFY_KEY);
        if (lastNotifyStr) {
          const lastNotify = parseInt(lastNotifyStr);
          if (Date.now() - lastNotify < 30 * 60 * 1000) return;
        }
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const { status: mediaStatus } = await MediaLibrary.getPermissionsAsync();
        if (mediaStatus !== 'granted') return;
        const lastCheckStr = await AsyncStorage.getItem(LAST_CHECK_KEY);
        const lastCheck = lastCheckStr ? parseInt(lastCheckStr) : Date.now() - 30 * 60 * 1000;
        const { assets: newAssets } = await MediaLibrary.getAssetsAsync({
          mediaType: MediaLibrary.MediaType.photo,
          createdAfter: lastCheck,
          first: 50,
        });
        // Solo fotos de cámara: una captura de pantalla no es una "foto lista para subir"
        const assets = (newAssets || []).filter(a => classifyMedia(a).verdict !== 'other');
        if (!assets || assets.length === 0) return;
        // Notificación local (no sube, solo avisa)
        await Notifications.scheduleNotificationAsync({
          content: {
            title: '📸 Fotos listas para subir',
            body: assets.length + ' foto' + (assets.length !== 1 ? 's' : '') + ' nueva' + (assets.length !== 1 ? 's' : '') + ' disponible' + (assets.length !== 1 ? 's' : '') + '. Abre alboom para subirlas.',
            data: { screen: 'Subir' },
          },
          trigger: null,
        });
        // Marcar timestamp de última notificación y último check para evitar duplicados
        const now = String(Date.now());
        await AsyncStorage.setItem(LAST_NOTIFY_KEY, now);
        await AsyncStorage.setItem(LAST_CHECK_KEY, now);
      } catch (e) { /* silencioso */ }
    };
    // ── Resumen semanal ───────────────────────────────────────────────────────
    const WEEKLY_SUMMARY_KEY = 'lastWeeklySummaryAt';
    const checkWeeklySummary = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        // Verificar preferencia del usuario
        const { data: notifPrefs } = await supabase
          .from('notification_settings').select('weekly_summary').eq('user_id', user.id).single();
        if (notifPrefs?.weekly_summary === false) return;
        // Throttle: solo una vez por semana
        const lastStr = await AsyncStorage.getItem(WEEKLY_SUMMARY_KEY);
        const lastTs = lastStr ? parseInt(lastStr) : 0;
        const daysSinceLast = (Date.now() - lastTs) / (1000 * 60 * 60 * 24);
        if (daysSinceLast < 7) return;
        // Obtener álbumes del usuario
        const { data: collabs } = await supabase
          .from('album_collaborators').select('album_id').eq('user_id', user.id);
        if (!collabs || collabs.length === 0) return;
        const albumIds = collabs.map(c => c.album_id);
        // Contar fotos subidas esta semana
        const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
        const { count: weekPhotos } = await supabase
          .from('photos').select('id', { count: 'exact', head: true })
          .in('album_id', albumIds).gte('created_at', weekAgo);
        // Contar nuevos comentarios
        const { count: weekComments } = await supabase
          .from('photo_comments').select('id', { count: 'exact', head: true })
          .in('photo_id',
            (await supabase.from('photos').select('id').in('album_id', albumIds).then(r => (r.data || []).map(p => p.id)))
          ).gte('created_at', weekAgo);
        if (!weekPhotos || weekPhotos === 0) return; // sin actividad, no notificar
        const body = weekPhotos + ' foto' + (weekPhotos !== 1 ? 's' : '') + ' nueva' + (weekPhotos !== 1 ? 's' : '') +
          (weekComments > 0 ? ' · ' + weekComments + ' comentario' + (weekComments !== 1 ? 's' : '') : '') +
          ' en tus álbumes esta semana 🎉';
        await Notifications.scheduleNotificationAsync({
          content: {
            title: '📊 Tu semana en alboom',
            body,
            data: { type: 'weekly_summary' },
          },
          trigger: null, // inmediato
        });
        await AsyncStorage.setItem(WEEKLY_SUMMARY_KEY, String(Date.now()));
      } catch (e) { /* silencioso */ }
    };

    // Pendientes detectados por geofencing: pregunta al usuario si subir todas o elegir
    const checkGeoPending = async () => {
      try {
        const pending = await getPendingGeoUploads();
        if (pending.length === 0) return;
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const entry = pending[0]; // mostrar uno a la vez; los demás aparecen luego
        const n = entry.assetIds?.length || 0;
        if (n === 0) { await clearPendingGeoUpload(entry.albumId); return; }
        Alert.alert(
          (entry.albumEmoji || '📸') + ' ' + entry.albumName,
          'Tomaste ' + n + ' foto' + (n !== 1 ? 's' : '') + ' en este lugar. ¿Cómo quieres subirlas?',
          [
            { text: 'Más tarde', style: 'cancel' },
            {
              text: 'Elegir cuáles',
              onPress: async () => {
                await clearPendingGeoUpload(entry.albumId);
                navigationRef.current?.navigate('Subir', { albumId: entry.albumId });
              },
            },
            {
              text: 'Subir todas (' + n + ')',
              onPress: () => {
                uploadPendingForAlbum(entry.albumId, user.id).catch(() => {});
              },
            },
          ]
        );
      } catch (e) { /* silencioso */ }
    };

    const appStateSub = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        checkPendingPhotos();
        checkWeeklySummary();
        checkGeoPending();
      } else {
        // App a segundo plano/inactiva → re-bloquear los álbumes privados.
        AlbumLock.set(false);
      }
    });
    // También revisar al arrancar la app
    checkWeeklySummary();
    checkGeoPending();

    // Al abrir la app: si la ubicación está apagada o sin permiso, pedir activarla
    // (las fotos solo se suben si tienen GPS). Solo una vez por arranque.
    (async () => {
      try {
        const servicesOn = await Location.hasServicesEnabledAsync();
        const perm = await Location.getForegroundPermissionsAsync();
        if (!servicesOn || perm.status !== 'granted') {
          Alert.alert(
            'Activa la ubicación',
            'alboom sube tus fotos según dónde las tomaste. Para que funcione, activa la ubicación y permite el acceso "Siempre" — así tus fotos quedan geolocalizadas.',
            [
              { text: 'Ahora no', style: 'cancel' },
              { text: 'Activar', onPress: async () => {
                  try {
                    const req = await Location.requestForegroundPermissionsAsync();
                    if (!req.granted) Linking.openSettings();
                    else if (!(await Location.hasServicesEnabledAsync())) {
                      if (Platform.OS === 'android') { try { await Location.enableNetworkProviderAsync(); } catch (_) { Linking.openSettings(); } }
                      else Linking.openSettings();
                    }
                  } catch (_) { Linking.openSettings(); }
                } },
            ]
          );
        }
      } catch (_) {}
    })();

    // Foto compartida (https://<JOIN_HOSTS>/photo/<uuid>, alboom://photo/<uuid>).
    // No une a nadie a ningún álbum: el RLS solo devuelve la foto a quien ya puede verla.
    const openSharedPhoto = async (rawPhotoId, url) => {
      const photoId = validateDeepLinkId(rawPhotoId);
      if (!photoId || !isValidUUID(photoId)) return;
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        // Sin sesión: guardar el link y retomarlo después del login (lo reproduce handleDeepLink)
        AsyncStorage.setItem('pendingJoinUrl', url).catch(() => {});
        return;
      }
      const { data: row } = await supabase.from('photos').select('*').eq('id', photoId).maybeSingle();
      if (!row) {
        Alert.alert('No puedes ver esta foto', 'La foto ya no existe o es de un álbum al que no perteneces. Pídele a quien te la envió que te invite al álbum.');
        return;
      }
      // Álbum privado con clave: misma condición con la que HomeScreen lo oculta
      // (isLocked = is_locked === true, y AlbumLock sin desbloquear).
      const { data: albumRow } = await supabase.from('albums').select('is_locked').eq('id', row.album_id).maybeSingle();
      // Al llegar desde un link la app viene de segundo plano, donde AlbumLock se
      // re-bloquea: por eso la clave se pide aquí mismo en vez de mandar a Inicio.
      if (albumRow?.is_locked === true && !AlbumLock.unlocked) {
        const { data: hasLock, error: lockError } = await supabase.rpc('has_album_lock');
        if (!lockError && !hasLock) {
          Alert.alert('Álbum privado', 'Esta foto está en un álbum privado. Crea tu clave en Perfil → Álbumes privados y vuelve a tocar el link.');
          return;
        }
        // Tiene clave: mostrar el modal; su onSuccess vuelve a llamar a openSharedPhoto.
        setLockedPhotoId(photoId);
        return;
      }
      // El bucket es privado: firmar la URL igual que al cargar un álbum
      const [photo] = await withSignedPhotoUrls([row]);
      if (!navigationRef.current) return;
      navigationRef.current.reset({ index: 0, routes: [{ name: 'Main' }] });
      setTimeout(() => {
        navigationRef.current?.navigate('Inicio', {
          screen: 'PhotoDetail',
          params: { photo },
        });
      }, 400);
    };
    openSharedPhotoRef.current = openSharedPhoto;

    // Deep links: invitaciones (…/join/ALBUM_ID) y fotos compartidas (…/photo/FOTO_ID),
    // con los esquemas de la app (alubum://, alboom://) o https de JOIN_HOSTS.
    const handleDeepLink = async ({ url }) => {
      const photoId = parsePhotoUrl(url);
      if (photoId) { await openSharedPhoto(photoId, url); return; }
      const rawId = parseJoinUrl(url); // esquemas de la app o https de JOIN_HOSTS
      if (!rawId) return;
      // Limpiar el ID y validar que tenga formato UUID o slug-código
      const albumId = validateDeepLinkId(rawId);
      if (!albumId) return;
      // Si el ID es UUID, buscar directamente; si es slug-code buscar por invite_link
      const isUUID = isValidUUID(albumId);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        // Sin sesión: guardar la invitación y retomarla después del login
        AsyncStorage.setItem('pendingJoinUrl', url).catch(() => {});
        return;
      }
      // Buscar el álbum: por ID (UUID) o por invite_link (slug-code)
      let albumQuery;
      if (isUUID) {
        albumQuery = supabase.from('albums').select('*').eq('id', albumId).single();
      } else {
        albumQuery = supabase.from('albums').select('*').eq('invite_link', `alubum://join/${albumId}`).single();
      }
      const { data: album } = await albumQuery;
      if (!album) {
        Alert.alert('Link inválido', 'No encontramos el álbum asociado a este link. Puede que haya sido eliminado o el link sea incorrecto.');
        return;
      }
      // Verificar si ya es colaborador
      const { data: existing } = await supabase
        .from('album_collaborators')
        .select('user_id')
        .eq('album_id', album.id)
        .eq('user_id', user.id)
        .maybeSingle();
      if (existing) {
        // Ya es miembro — navegar directamente sin preguntar
        if (navigationRef.current) {
          navigationRef.current.reset({ index: 0, routes: [{ name: 'Main' }] });
          setTimeout(() => {
            navigationRef.current?.navigate('Inicio', {
              screen: 'AlbumDetail',
              params: { album: dbToAlbum(album) },
            });
          }, 400);
        }
        return;
      }
      // Mostrar confirmación antes de unirse
      Alert.alert(
        `Unirte a "${album.name}"`,
        `${album.emoji || '📸'} Alguien te invitó a este álbum compartido. ¿Quieres unirte como colaborador?`,
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Unirme',
            onPress: async () => {
              // Unir al usuario como colaborador
              await supabase.from('album_collaborators').upsert(
                { album_id: album.id, user_id: user.id, role: 'collab' },
                { onConflict: 'album_id,user_id' }
              );
              if (navigationRef.current) {
                navigationRef.current.reset({ index: 0, routes: [{ name: 'Main' }] });
                setTimeout(() => {
                  navigationRef.current?.navigate('Inicio', {
                    screen: 'AlbumDetail',
                    params: { album: dbToAlbum(album) },
                  });
                }, 400);
              }
            },
          },
        ]
      );
    };
    const deepLinkSub = Linking.addEventListener('url', handleDeepLink);
    // Manejar si la app fue abierta desde un link
    Linking.getInitialURL().then(url => { if (url) handleDeepLink({ url }); });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        navigationRef.current?.reset({ index: 0, routes: [{ name: 'Login' }] });
      } else if (event === 'SIGNED_IN') {
        registerForPushNotifications().then(token => savePushToken(token));
        if (session?.user?.id) initPurchases(session.user.id);
        registerGeofences().catch(() => {});
        AsyncStorage.getItem('pendingJoinUrl').then(p => {
          if (!p) return;
          AsyncStorage.removeItem('pendingJoinUrl').catch(() => {});
          setTimeout(() => handleDeepLink({ url: p }), 800);
        }).catch(() => {});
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

    // Navega al álbum correcto: primero intenta obtener datos reales de Supabase
    const navigateToAlbumFromNotif = async (data, delay = 400) => {
      if (!navigationRef.current || !data.album_id) return;
      navigationRef.current.reset({ index: 0, routes: [{ name: 'Main' }] });
      // Obtener el álbum completo para evitar datos erróneos (endDate: now, etc.)
      let albumObj = null;
      try {
        const { data: row } = await supabase
          .from('albums').select('*').eq('id', data.album_id).single();
        if (row) albumObj = dbToAlbum(row);
      } catch (_) {}
      // Fallback sin fechas → AlbumDetailScreen las cargará al montar
      if (!albumObj) {
        albumObj = {
          id: data.album_id,
          name: data.album_name || 'Album',
          emoji: data.album_emoji || '📸',
          photos: 0,
          collaborators: [],
          plan: 'Free',
          zone_type: 'circle',
          radiusKm: 10,
          startDate: null,
          endDate: null,
        };
      }
      setTimeout(() => {
        navigationRef.current?.navigate('Inicio', {
          screen: 'AlbumDetail',
          params: { album: albumObj },
        });
      }, delay);
    };

    // Usuario tocó una notificación
    const responseListener = Notifications.addNotificationResponseReceivedListener(response => {
      const data = response.notification.request.content.data || {};
      if (!navigationRef.current) return;
      if (data.kind === 'geofence-pending') {
        // Dar tiempo a que la nav esté lista, después abrir el modal
        setTimeout(() => checkGeoPending(), 400);
        return;
      }
      if (data.album_id) {
        navigateToAlbumFromNotif(data, 400);
      } else {
        navigationRef.current.reset({ index: 0, routes: [{ name: 'Main' }] });
        setTimeout(() => navigationRef.current?.navigate('Avisos'), 400);
      }
    });

    // Notificación inicial si la app fue abierta desde una push
    Notifications.getLastNotificationResponseAsync().then(response => {
      if (!response || !navigationRef.current) return;
      const data = response.notification.request.content.data || {};
      if (data.kind === 'geofence-pending') {
        setTimeout(() => checkGeoPending(), 1000);
        return;
      }
      if (data.album_id) navigateToAlbumFromNotif(data, 1000);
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
    const splashC = dark ? COLORS_DARK : COLORS_LIGHT;
    return (
      <View style={{flex: 1, backgroundColor: splashC.bg, alignItems: 'center', justifyContent: 'center'}}>
        <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={splashC.bg} />
        <Text style={{fontSize: 38, fontFamily: fontsReady ? F.medium : undefined, color: splashC.brand, letterSpacing: -1}}>alboom</Text>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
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
        {/* Clave para abrir una foto compartida de un álbum privado (ver openSharedPhoto) */}
        <LockPasswordModal
          visible={!!lockedPhotoId}
          mode="unlock"
          onClose={() => setLockedPhotoId(null)}
          onSuccess={() => {
            const id = lockedPhotoId;
            setLockedPhotoId(null);
            AlbumLock.set(true); // igual que HomeScreen al desbloquear
            if (id) openSharedPhotoRef.current?.(id, buildPhotoUrl(id));
          }}
        />
      </ThemeContext.Provider>
    </SafeAreaProvider>
  );
}

// ─── Estilos con soporte completo de dark mode ────────────────────────────────
// makeStyles(C) recibe la paleta activa (COLORS_LIGHT o COLORS_DARK) y devuelve
// el StyleSheet correspondiente. Se pre-compilan AMBAS versiones al arranque para
// que useStyles() solo haga un switch de referencia sin coste en runtime.
function makeStyles(C) {
  return StyleSheet.create({
  // ── Layout base ──────────────────────────────────────────────────────────────
  container:          {flex: 1, backgroundColor: C.bg},

  // ── HomeScreen header ────────────────────────────────────────────────────────
  header:             {paddingTop: 60, paddingBottom: 20, paddingHorizontal: 20},
  logo:               {fontSize: 42, fontFamily: F.displayBold, color: C.brand, letterSpacing: -1.2, lineHeight: 44},
  tagline:            {fontSize: 14, fontFamily: F.regular, color: C.textSoft, marginTop: 4, letterSpacing: 0.05},

  // ── Greeting header v2 (con avatar) ──────────────────────────────────────────
  greetingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 56,
    paddingBottom: 24,
    paddingHorizontal: 22,
  },
  greetingLabel: {
    fontSize: 11,
    fontFamily: F.bold,
    color: C.textFaint,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  greetingName: {
    fontSize: 32,
    fontFamily: F.displayBold,
    color: C.text,
    letterSpacing: -0.8,
    lineHeight: 36,
  },

  // ── Stats row v2 (3 columnas, sin cards) ─────────────────────────────────────
  statsRowV2: {
    flexDirection: 'row',
    paddingHorizontal: 22,
    marginBottom: 24,
  },
  statCol: {
    flex: 1,
    paddingHorizontal: 8,
  },
  statColDivider: {
    borderLeftWidth: 1,
    borderLeftColor: C.border,
  },
  statLabelV2: {
    fontSize: 12,
    fontFamily: F.regular,
    color: C.textFaint,
    marginTop: 2,
  },

  // ── Sección "Tus álbumes" + link ─────────────────────────────────────────────
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    marginBottom: 14,
    marginTop: 4,
  },
  sectionTitleV2: {
    fontSize: 18,
    fontFamily: F.display,
    color: C.text,
    letterSpacing: -0.2,
  },
  sectionLink: {
    fontSize: 13,
    fontFamily: F.medium,
    color: C.brand,
  },

  // ── Album card rail (horizontal scroll) ──────────────────────────────────────
  railCard: {
    width: 160,
    backgroundColor: 'transparent',
  },
  railCover: {
    width: 160,
    height: 200,
    borderRadius: 18,
    backgroundColor: C.surface2,
    overflow: 'hidden',
    position: 'relative',
    ...shadow.md,
  },
  railBadgeLive: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: C.brand,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 9999,
  },
  railBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'white',
  },
  railBadgeText: {
    fontSize: 9,
    fontFamily: F.bold,
    color: 'white',
    letterSpacing: 0.8,
  },
  railBody: {
    paddingTop: 10,
    paddingHorizontal: 2,
  },
  railName: {
    fontSize: 16,
    fontFamily: F.display,
    color: C.text,
    letterSpacing: -0.2,
    marginBottom: 2,
  },
  railMeta: {
    fontSize: 12,
    fontFamily: F.regular,
    color: C.textFaint,
  },

  // ── Stat cards ───────────────────────────────────────────────────────────────
  statsRow:           {flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginBottom: 24},
  statCard:           {flex: 1, backgroundColor: C.surface, borderRadius: 18, padding: 20, ...C.shadowSm},
  statLabel:          {fontSize: 10, fontFamily: F.bold, color: C.textFaint, marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.8},
  statVal:            {fontSize: 44, fontFamily: F.display, color: C.text, letterSpacing: -1, lineHeight: 48},

  // ── Section title ────────────────────────────────────────────────────────────
  sectionTitle:       {fontSize: 13, fontFamily: F.bold, color: C.textSoft, paddingHorizontal: 20, marginBottom: 12, marginTop: 8, textTransform: 'uppercase', letterSpacing: 0.8},

  // ── Album card (lista) ────────────────────────────────────────────────────────
  albumCard:          {flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.surface, marginHorizontal: 20, marginBottom: 10, borderRadius: 18, padding: 18, ...shadow.md},
  albumEmoji:         {fontSize: 30},
  albumName:          {fontSize: 18, fontFamily: F.display, color: C.text, marginBottom: 3, letterSpacing: -0.3},
  albumMeta:          {fontSize: 12, fontFamily: F.regular, color: C.textFaint},

  // ── Travel card ("ficha de viaje") ────────────────────────────────────────────
  travelCard: {
    backgroundColor: C.surface,
    marginHorizontal: SP.xl,
    marginBottom: SP.md,
    borderRadius: R.lg,
    overflow: 'hidden',
    ...C.shadowSm,
  },
  travelCover: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: C.surface2,
    position: 'relative',
  },
  travelCoverEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  travelCoverGlow: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    top: -60,
    right: -60,
  },
  travelChipGeo: {
    position: 'absolute',
    top: SP.md,
    left: SP.md,
    maxWidth: '70%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(20,5,20,0.55)',
    paddingHorizontal: SP.md,
    paddingVertical: 5,
    borderRadius: R.full,
  },
  travelChipPeople: {
    position: 'absolute',
    top: SP.md,
    right: SP.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(20,5,20,0.55)',
    paddingHorizontal: SP.md,
    paddingVertical: 5,
    borderRadius: R.full,
  },
  travelBadgeActive: {
    position: 'absolute',
    bottom: SP.md,
    left: SP.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(22,163,74,0.92)',
    paddingHorizontal: SP.md,
    paddingVertical: 5,
    borderRadius: R.full,
  },
  travelBody: {
    paddingHorizontal: SP.lg,
    paddingTop: SP.md,
    paddingBottom: SP.lg,
  },

  // ── Botones principales ───────────────────────────────────────────────────────
  btnPrimary:         {backgroundColor: C.brand, marginHorizontal: 20, marginTop: 16, marginBottom: 20, padding: 18, borderRadius: 14, alignItems: 'center', ...shadow.brand},
  btnText:            {color: 'white', fontSize: 15, fontFamily: F.semibold, letterSpacing: 0.2},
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

  // ── AlbumDetail HERO CARD (pink, serif title con italic) ─────────────────────
  albumHero: {
    backgroundColor: C.brand,
    paddingTop: 56,
    paddingHorizontal: 22,
    paddingBottom: 28,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    marginBottom: 16,
    overflow: 'hidden',
    position: 'relative',
  },
  albumHeroRing1: {
    position: 'absolute',
    top: -60,
    right: -60,
    width: 200,
    height: 200,
    borderRadius: 100,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  albumHeroRing2: {
    position: 'absolute',
    top: -30,
    right: -30,
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  albumHeroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
    zIndex: 2,
  },
  albumHeroIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  albumLivePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.22)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9999,
    marginBottom: 12,
    zIndex: 2,
  },
  albumLiveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: 'white',
  },
  albumLivePillText: {
    fontSize: 10,
    fontFamily: F.bold,
    color: 'white',
    letterSpacing: 1,
  },
  albumTitleBlock: {
    zIndex: 2,
  },
  albumDayLabel: {
    fontSize: 11,
    fontFamily: F.bold,
    color: 'rgba(255,255,255,0.75)',
    letterSpacing: 1.5,
    marginBottom: 6,
    textTransform: 'uppercase',
  },
  albumHeroTitle: {
    fontSize: 36,
    fontFamily: F.displayBold,
    color: 'white',
    letterSpacing: -1,
    lineHeight: 40,
    marginBottom: 10,
  },
  albumHeroTitleItalic: {
    fontFamily: F.displayItalic,
    fontStyle: 'italic',
  },
  albumHeroMeta: {
    fontSize: 13,
    fontFamily: F.regular,
    color: 'rgba(255,255,255,0.85)',
    letterSpacing: 0.1,
  },

  // ── Paywall (PlansScreen) v2 ─────────────────────────────────────────────────
  paywallTopBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingTop: 52,
    paddingHorizontal: 22,
    paddingBottom: 12,
  },
  paywallUsagePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.brand,
    borderRadius: 9999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginHorizontal: 22,
    marginBottom: 18,
  },
  paywallUsageBold: {
    fontSize: 12,
    fontFamily: F.bold,
    color: 'white',
  },
  paywallUsageSub: {
    fontSize: 11,
    fontFamily: F.regular,
    color: 'rgba(255,255,255,0.85)',
  },
  paywallTitle: {
    fontSize: 36,
    fontFamily: F.displayBold,
    color: C.text,
    letterSpacing: -1,
    lineHeight: 40,
    marginBottom: 12,
  },
  paywallSub: {
    fontSize: 14,
    fontFamily: F.regular,
    color: C.textSoft,
    lineHeight: 20,
    marginBottom: 4,
  },
  // Plan cards (radio button + storage + price)
  paywallPlanCard: {
    backgroundColor: C.surface,
    borderRadius: 18,
    paddingVertical: 18,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderWidth: 2,
    borderColor: C.border,
  },
  paywallPlanCardSelected: {
    borderColor: C.brand,
  },
  paywallPlanRadio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paywallPlanRadioOn: {
    borderColor: C.brand,
    backgroundColor: C.brand,
  },
  paywallPlanRadioDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'white',
  },
  paywallPlanStorage: {
    fontSize: 20,
    fontFamily: F.displayBold,
    color: C.text,
    letterSpacing: -0.3,
    marginBottom: 2,
  },
  paywallPlanTagline: {
    fontSize: 12,
    fontFamily: F.regular,
    color: C.textFaint,
  },
  paywallPlanPrice: {
    fontSize: 22,
    fontFamily: F.displayBold,
    color: C.text,
    letterSpacing: -0.3,
  },
  // Features
  paywallFeaturesLabel: {
    fontSize: 11,
    fontFamily: F.bold,
    color: C.textFaint,
    letterSpacing: 1,
    marginBottom: 16,
  },
  paywallFeatureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  paywallFeatureIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: C.brandLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paywallFeatureText: {
    fontSize: 14,
    fontFamily: F.regular,
    color: C.text,
  },
  // CTA
  paywallCTA: {
    backgroundColor: C.brand,
    borderRadius: 14,
    paddingVertical: 18,
    alignItems: 'center',
    ...shadow.brand,
  },
  paywallCTAText: {
    fontSize: 16,
    fontFamily: F.semibold,
    color: 'white',
    letterSpacing: 0.2,
  },
  paywallLegal: {
    fontSize: 11,
    fontFamily: F.regular,
    color: C.textFaint,
    textAlign: 'center',
    marginTop: 14,
  },

  // ── ProfileScreen v2 ─────────────────────────────────────────────────────────
  profileHeaderV2: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingTop: 56,
    paddingHorizontal: 22,
    paddingBottom: 20,
  },
  profileHeroTitle: {
    fontSize: 34,
    fontFamily: F.displayBold,
    color: C.text,
    letterSpacing: -0.8,
    lineHeight: 38,
  },
  profileEditIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...C.shadowSm,
  },
  profileUserCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 22,
    marginBottom: 24,
  },
  profileUserName: {
    fontSize: 20,
    fontFamily: F.display,
    color: C.text,
    letterSpacing: -0.3,
    marginBottom: 2,
  },
  profileUserEmail: {
    fontSize: 12,
    fontFamily: F.regular,
    color: C.textFaint,
    marginBottom: 4,
  },
  profileUserMeta: {
    fontSize: 11,
    fontFamily: F.regular,
    color: C.textFaint,
  },
  // Plan card BLACK destacada
  profilePlanCard: {
    backgroundColor: '#1A1614',
    borderRadius: 22,
    padding: 22,
    marginHorizontal: 22,
    marginBottom: 28,
  },
  profilePlanLabel: {
    fontSize: 10,
    fontFamily: F.bold,
    color: 'rgba(255,255,255,0.55)',
    letterSpacing: 1.2,
  },
  profilePlanQuota: {
    fontSize: 11,
    fontFamily: F.mono,
    color: 'rgba(255,255,255,0.55)',
  },
  profilePlanName: {
    fontSize: 24,
    fontFamily: F.displayBold,
    color: 'white',
    letterSpacing: -0.4,
    marginTop: 8,
    marginBottom: 16,
  },
  profilePlanProgressBg: {
    height: 6,
    backgroundColor: 'rgba(255,255,255,0.15)',
    borderRadius: 3,
    overflow: 'hidden',
  },
  profilePlanProgressFill: {
    height: 6,
    backgroundColor: C.brand,
    borderRadius: 3,
  },
  profilePlanUsage: {
    fontSize: 12,
    fontFamily: F.regular,
    color: 'rgba(255,255,255,0.65)',
  },
  profilePlanCTA: {
    backgroundColor: C.brand,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    ...shadow.brand,
  },
  profilePlanCTAText: {
    fontSize: 15,
    fontFamily: F.semibold,
    color: 'white',
    marginBottom: 2,
  },
  profilePlanCTASub: {
    fontSize: 11,
    fontFamily: F.regular,
    color: 'rgba(255,255,255,0.78)',
  },
  // Stats row 3 cols
  profileStatsRow: {
    flexDirection: 'row',
    paddingHorizontal: 22,
    marginBottom: 24,
  },
  profileStatCol: {
    flex: 1,
    paddingHorizontal: 8,
  },
  profileStatColDivider: {
    borderLeftWidth: 1,
    borderLeftColor: C.border,
  },
  profileStatVal: {
    fontSize: 32,
    fontFamily: F.display,
    color: C.text,
    letterSpacing: -0.6,
    lineHeight: 36,
  },
  profileStatLabel: {
    fontSize: 12,
    fontFamily: F.regular,
    color: C.textFaint,
    marginTop: 2,
  },
  // Settings list (no card, solo separadores)
  profileSettingsBlock: {
    paddingHorizontal: 22,
    marginBottom: 24,
  },
  profileSettingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  profileSettingLabel: {
    fontSize: 15,
    fontFamily: F.medium,
    color: C.text,
    marginBottom: 2,
  },
  profileSettingSub: {
    fontSize: 12,
    fontFamily: F.regular,
    color: C.textFaint,
  },

  // ── Notifications v2 (Avisos) ────────────────────────────────────────────────
  notifHeaderV2: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingTop: 56,
    paddingHorizontal: 22,
    paddingBottom: 20,
  },
  notifTitleHero: {
    fontSize: 34,
    fontFamily: F.displayBold,
    color: C.text,
    letterSpacing: -0.8,
    lineHeight: 38,
  },
  notifClearLink: {
    fontSize: 13,
    fontFamily: F.medium,
    color: C.brand,
  },
  notifFilterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 22,
    marginBottom: 20,
    flexWrap: 'wrap',
  },
  notifFilterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 9999,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
  },
  notifFilterChipOn: {
    backgroundColor: C.brand,
    borderColor: C.brand,
  },
  notifFilterChipText: {
    fontSize: 13,
    fontFamily: F.medium,
    color: C.textSoft,
  },
  notifFilterChipTextOn: {
    color: 'white',
    fontFamily: F.semibold,
  },
  notifItemV2: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 22,
    paddingVertical: 14,
    backgroundColor: 'transparent',
  },
  notifItemV2Unread: {
    backgroundColor: C.brandLight,
  },
  notifIconV2: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  notifUnreadDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: C.brand,
    borderWidth: 2,
    borderColor: C.bg,
  },
  notifTitleV2: {
    fontSize: 14,
    fontFamily: F.regular,
    color: C.textSoft,
    lineHeight: 19,
  },
  notifSubV2: {
    fontSize: 12,
    fontFamily: F.regular,
    color: C.textFaint,
    marginTop: 2,
    lineHeight: 16,
  },
  notifTimeV2: {
    fontSize: 11,
    fontFamily: F.medium,
    color: C.textFaint,
    alignSelf: 'flex-start',
    marginTop: 4,
  },

  // ── PhotoDetail header limpio (no pink, no toma protagonismo) ───────────────
  photoDetailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 56,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  photoDetailBackBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...C.shadowSm,
  },
  photoDetailBackText: {
    fontSize: 20,
    fontFamily: F.semibold,
    color: C.text,
  },
  photoDetailCounter: {
    fontSize: 14,
    fontFamily: F.mono,
    color: C.textSoft,
    letterSpacing: 0.2,
  },

  // ── Wizard NewAlbum hero (consistente con EditAlbum) ─────────────────────────
  wizardHero: {
    backgroundColor: C.brand,
    paddingTop: 56,
    paddingHorizontal: 22,
    paddingBottom: 28,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    marginBottom: 4,
  },
  wizardHeroTitle: {
    fontSize: 34,
    fontFamily: F.displayBold,
    color: 'white',
    letterSpacing: -0.8,
    lineHeight: 38,
    marginTop: 20,
    marginBottom: 6,
  },
  wizardHeroSub: {
    fontSize: 13,
    fontFamily: F.regular,
    color: 'rgba(255,255,255,0.85)',
    letterSpacing: 0.1,
  },
  wizardHeroCompact: {
    backgroundColor: C.brand,
    paddingTop: 52,
    paddingHorizontal: 22,
    paddingBottom: 20,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  wizardHeroTitleCompact: {
    fontSize: 26,
    fontFamily: F.displayBold,
    color: 'white',
    letterSpacing: -0.6,
    lineHeight: 30,
    marginTop: 12,
  },

  // ── EditAlbumScreen ──────────────────────────────────────────────────────────
  editAlbumHero: {
    backgroundColor: C.brand,
    paddingTop: 56,
    paddingHorizontal: 22,
    paddingBottom: 32,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  editAlbumHeroTop: {
    flexDirection: 'row',
    marginBottom: 20,
  },
  editAlbumTitle: {
    fontSize: 34,
    fontFamily: F.displayBold,
    color: 'white',
    letterSpacing: -0.8,
    lineHeight: 38,
    marginBottom: 8,
  },
  editAlbumSub: {
    fontSize: 13,
    fontFamily: F.regular,
    color: 'rgba(255,255,255,0.85)',
    lineHeight: 18,
  },
  editFieldLabel: {
    fontSize: 11,
    fontFamily: F.bold,
    color: C.textFaint,
    letterSpacing: 1,
    marginBottom: 10,
    textTransform: 'uppercase',
  },
  editFieldInput: {
    backgroundColor: C.surface,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    fontFamily: F.regular,
    color: C.text,
    borderWidth: 1,
    borderColor: C.border,
  },
  editPresetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  editPresetCard: {
    width: '31%',
    aspectRatio: 1,
    backgroundColor: C.surface,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: C.border,
    gap: 4,
  },
  editPresetCardSelected: {
    borderColor: C.brand,
    backgroundColor: C.brandLight,
  },
  editPresetLabel: {
    fontSize: 11,
    fontFamily: F.regular,
    color: C.textSoft,
    marginTop: 4,
  },
  editTabs: {
    flexDirection: 'row',
    backgroundColor: C.surface2,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  editTab: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    borderRadius: 10,
  },
  editTabActive: {
    backgroundColor: C.surface,
    ...C.shadowSm,
  },
  editTabText: {
    fontSize: 13,
    fontFamily: F.medium,
    color: C.textFaint,
  },
  editTabTextActive: {
    color: C.text,
    fontFamily: F.semibold,
  },
  editQualityCard: {
    flex: 1,
    backgroundColor: C.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1.5,
    borderColor: C.border,
    alignItems: 'center',
  },
  editQualityCardSelected: {
    backgroundColor: C.brand,
    borderColor: C.brand,
  },
  editQualityLabel: {
    fontSize: 16,
    fontFamily: F.bold,
    color: C.text,
    marginBottom: 4,
  },
  editQualityDesc: {
    fontSize: 11,
    fontFamily: F.regular,
    color: C.textFaint,
  },

  // ── Action chips outside hero ────────────────────────────────────────────────
  albumActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 22,
    marginBottom: 12,
  },
  albumActionChip: {
    backgroundColor: C.surface,
    borderRadius: 9999,
    paddingHorizontal: 14,
    paddingVertical: 7,
    ...C.shadowSm,
  },
  albumActionChipText: {
    fontSize: 12,
    fontFamily: F.medium,
    color: C.textSoft,
  },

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

  // ── Login v2 — modo "choice" con hero stack ───────────────────────────────
  loginV2Container: {
    flex: 1,
    backgroundColor: C.bg,
    paddingTop: 80,
    paddingHorizontal: 24,
    paddingBottom: 40,
    justifyContent: 'space-between',
  },
  loginHeroStack: {
    height: 200,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginTop: 40,
  },
  loginHeroCard: {
    position: 'absolute',
    width: 110,
    height: 140,
    borderRadius: 14,
    shadowColor: '#1A1614',
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: {width: 0, height: 8},
    elevation: 6,
  },
  loginV2Header: {
    alignItems: 'center',
    marginTop: 16,
  },
  loginV2Wordmark: {
    fontSize: 52,
    fontFamily: F.displayBold,
    color: C.brand,
    letterSpacing: -1.8,
    lineHeight: 56,
    marginBottom: 14,
  },
  loginV2Tagline: {
    fontSize: 18,
    fontFamily: F.display,
    color: C.text,
    textAlign: 'center',
    lineHeight: 26,
    letterSpacing: -0.2,
    maxWidth: 320,
  },
  loginV2TaglineItalic: {
    fontFamily: F.displayItalic,
    fontStyle: 'italic',
  },
  loginV2BtnGroup: {
    width: '100%',
    paddingBottom: 8,
  },
  loginV2BtnGoogle: {
    backgroundColor: '#1A1614',
    borderRadius: 14,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 10,
  },
  loginV2BtnGoogleG: {
    fontSize: 16,
    fontFamily: F.bold,
    color: 'white',
    backgroundColor: 'rgba(255,255,255,0.18)',
    width: 24,
    height: 24,
    textAlign: 'center',
    lineHeight: 24,
    borderRadius: 4,
  },
  loginV2BtnGoogleText: {
    fontSize: 15,
    fontFamily: F.medium,
    color: 'white',
    letterSpacing: 0.2,
  },
  loginV2BtnEmail: {
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: C.brand,
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: 18,
  },
  loginV2BtnEmailText: {
    fontSize: 15,
    fontFamily: F.medium,
    color: C.brand,
    letterSpacing: 0.2,
  },
  loginV2Legal: {
    fontSize: 11,
    fontFamily: F.regular,
    color: C.textFaint,
    textAlign: 'center',
    lineHeight: 16,
  },
  loginV2LegalLink: {
    textDecorationLine: 'underline',
    color: C.textSoft,
  },

  // ── Login (modo email refinado) ───────────────────────────────────────────
  loginContainer:     {flex: 1, backgroundColor: C.bg},
  loginContent:       {paddingHorizontal: 28, paddingVertical: 40},
  loginLogo:          {fontSize: 52, fontFamily: F.displayBold, color: C.brand, letterSpacing: -2, textAlign: 'center', marginBottom: 8},
  loginTagline:       {fontSize: 14, fontFamily: F.regular, color: C.textFaint, textAlign: 'center', marginBottom: 48},

  // Email mode — más limpio, sin wordmark redundante
  loginEmailContent: {
    paddingHorizontal: 28,
  },
  loginBackBtn: {
    alignSelf: 'flex-start',
    marginBottom: 32,
    paddingVertical: 4,
    paddingRight: 12,
  },
  loginBackText: {
    fontSize: 14,
    color: C.brand,
    fontFamily: F.medium,
  },
  loginEmailHeader: {
    marginBottom: 36,
  },
  loginEmailTitle: {
    fontSize: 34,
    fontFamily: F.displayBold,
    color: C.text,
    letterSpacing: -0.8,
    lineHeight: 38,
    marginBottom: 8,
  },
  loginEmailSub: {
    fontSize: 14,
    fontFamily: F.regular,
    color: C.textSoft,
    letterSpacing: 0.05,
    lineHeight: 20,
  },
  loginSwitchLink: {
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  loginSwitchLinkText: {
    fontSize: 14,
    fontFamily: F.regular,
    color: C.textSoft,
  },
  loginSwitchLinkBold: {
    fontFamily: F.semibold,
    color: C.brand,
  },
  loginForm:          {width: '100%'},
  inputWrap:          {marginBottom: 16},
  inputLabel:         {fontSize: 11, fontFamily: F.bold, color: C.textFaint, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1},
  inputField:         {backgroundColor: C.surface, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: C.border, fontSize: 15, fontFamily: F.regular},
  inputPlaceholder:   {fontSize: 15, fontFamily: F.regular, color: C.textFaint},
  loginBtn:           {backgroundColor: C.brand, borderRadius: 14, paddingVertical: 17, alignItems: 'center', marginTop: 12, marginBottom: 8, ...shadow.brand},
  loginBtnText:       {color: 'white', fontSize: 16, fontFamily: F.semibold},
  loginBtnGhost:      {borderWidth: 1.5, borderColor: C.brand, borderRadius: 14, padding: 14, alignItems: 'center', marginBottom: 24},
  loginBtnGhostText:  {color: C.brand, fontSize: 15, fontFamily: F.medium},
  loginOr:            {fontSize: 12, fontFamily: F.regular, color: C.textFaint, textAlign: 'center', marginBottom: 16},
  socialRow:          {flexDirection: 'row', gap: 10},
  socialBtn:          {flex: 1, backgroundColor: C.surface, borderRadius: 14, padding: 13, alignItems: 'center', borderWidth: 1, borderColor: C.border},
  socialBtnText:      {color: C.textSoft, fontSize: 14, fontFamily: F.medium},

  // ── Formulario nuevo album / secciones ───────────────────────────────────────
  newAlbumSection:    {paddingHorizontal: 22, marginBottom: 24},
  newAlbumLabel:      {fontSize: 11, fontFamily: F.bold, color: C.textFaint, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 1},
  // Preset grid — alineado con EditAlbum
  presetGrid:         {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  presetCard:         {width: '31%', aspectRatio: 1, backgroundColor: C.surface, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: C.border, gap: 4},
  presetCardOn:       {borderColor: C.brand, backgroundColor: C.brandLight},
  presetEmoji:        {fontSize: 26, marginBottom: 4},
  presetLabel:        {fontSize: 11, fontFamily: F.regular, color: C.textSoft, textAlign: 'center'},
  presetLabelOn:      {fontFamily: F.semibold, color: C.brand},
  // Privacy tabs — alineado con EditAlbum (estilo tab cápsula con sombra activo)
  privacyRow:         {flexDirection: 'row', backgroundColor: C.surface2, borderRadius: 14, padding: 4, gap: 4},
  privacyBtn:         {flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: 10},
  privacyBtnOn:       {backgroundColor: C.surface, ...C.shadowSm},
  privacyBtnText:     {fontSize: 13, fontFamily: F.medium, color: C.textFaint},
  privacyBtnTextOn:   {color: C.text, fontFamily: F.semibold},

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
}

// Pre-compila ambas versiones al arranque; useStyles() solo hace switch de referencia
const STYLES_LIGHT = makeStyles(COLORS_LIGHT);
const STYLES_DARK  = makeStyles(COLORS_DARK);

/** Devuelve el StyleSheet correspondiente al tema activo (light / dark). */
function useStyles() {
  const { dark } = useTheme();
  return dark ? STYLES_DARK : STYLES_LIGHT;
}

registerRootComponent(App);
