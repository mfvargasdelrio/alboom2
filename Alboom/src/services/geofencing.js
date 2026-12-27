import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import { supabase } from '../../supabase';
import { getDistance } from '../utils/geo';
import { loadAutoUploadTargets, recordZoneEnter, recordZoneExit, runAutoUpload } from './autoUpload';

// Geocerca: solo un despertador. Avisa cuando la persona entra o sale de la zona de un
// álbum, también con la app cerrada, y al salir lanza la subida automática. Qué se sube
// lo decide src/utils/autoUploadDecision.js con la zona real, nunca con estos círculos.

export const GEOFENCE_TASK = 'alboom-geofence';
const MAX_REGIONS = 20;       // límite de iOS para regiones monitoreadas

// ── Círculos que cubren las zonas de un álbum (el sistema no monitorea polígonos) ──
function albumToCircles(album) {
  const around = (points, lat, lon) => Math.max(...points.map((p) => getDistance(lat, lon, p.latitude, p.longitude))) * 1000;
  if (Array.isArray(album.zones) && album.zones.length > 0) {
    return album.zones.filter((z) => z.lat != null && z.lon != null).map((z) => ({
      lat: z.lat, lon: z.lon,
      radius: z.type === 'polygon' && z.points?.length >= 3 ? around(z.points, z.lat, z.lon) : (z.radius_km ?? 10) * 1000,
    }));
  }
  if (album.lat == null || album.lon == null) return [];
  const polygon = album.zone_type === 'polygon' && album.polygonPoints?.length >= 3;
  return [{ lat: album.lat, lon: album.lon, radius: polygon ? around(album.polygonPoints, album.lat, album.lon) : album.radiusKm * 1000 }];
}

// ── Tarea de geocerca (corre sin pantalla, con la app cerrada) ───────────────
TaskManager.defineTask(GEOFENCE_TASK, async ({ data, error }) => {
  if (error || !data?.region?.identifier) return;
  const [albumId, zone] = String(data.region.identifier).split('::');
  try {
    if (data.eventType === Location.GeofencingEventType.Enter) await recordZoneEnter(albumId, zone);
    if (data.eventType === Location.GeofencingEventType.Exit) {
      await recordZoneExit(albumId, zone);
      await runAutoUpload();
    }
  } catch (e) { console.log('geocerca:', e?.message || e); }
});

// ── Registra las zonas de los álbumes donde la persona activó la subida automática ──
export async function registerGeofences() {
  try {
    const bg = await Location.getBackgroundPermissionsAsync();
    if (bg.status !== 'granted') return false;

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return false;

    const regions = [];
    for (const { album } of await loadAutoUploadTargets(user.id)) {
      if (!album.autoUpload || !album.isActive) continue;
      albumToCircles(album).forEach((c, zone) => {
        if (regions.length >= MAX_REGIONS) return;
        regions.push({
          identifier: album.id + '::' + zone,
          latitude: c.lat,
          longitude: c.lon,
          radius: Math.min(Math.max(c.radius, 100), 50000),
          notifyOnEnter: true,
          notifyOnExit: true,
        });
      });
    }

    const started = await Location.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false);
    if (started) await Location.stopGeofencingAsync(GEOFENCE_TASK).catch(() => {});
    if (regions.length === 0) return false;
    await Location.startGeofencingAsync(GEOFENCE_TASK, regions);
    return true;
  } catch {
    return false;
  }
}

// ── Pide permiso de ubicación "siempre" y registra los geofences ─────────────
export async function enableBackgroundUpload() {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return { ok: false, reason: 'foreground' };
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted') return { ok: false, reason: 'background' };
  const ok = await registerGeofences();
  return { ok, reason: ok ? null : 'no-albums' };
}

// ── Estado actual ────────────────────────────────────────────────────────────
export async function isBackgroundUploadEnabled() {
  try {
    const bg = await Location.getBackgroundPermissionsAsync();
    if (bg.status !== 'granted') return false;
    return await Location.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false);
  } catch {
    return false;
  }
}
