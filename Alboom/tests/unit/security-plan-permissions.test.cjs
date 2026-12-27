const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule, root } = require('../helpers/loadModule.cjs');

const security = loadModule('src/utils/security.js');
const planSql = fs.readFileSync(path.join(root, 'supabase/migrations/20260425000200_enforce_plan_limits.sql'), 'utf8');
const queueSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261228000000_auto_upload_queue_and_album_lock.sql'), 'utf8');
const baselineSql = fs.readFileSync(path.join(root, 'supabase/migrations/20260425000100_baseline_schema_rls_storage.sql'), 'utf8');

test('seguridad: sanitizeText recorta, limpia controles y respeta longitud por campo', () => {
  assert.equal(security.sanitizeText('  Hola\u0000 Mundo\u001f  ', 'name'), 'Hola Mundo');
  assert.equal(security.sanitizeText('x'.repeat(600), 'comment').length, 500);
  assert.equal(security.sanitizeText(null, 'name'), '');
});

test('seguridad: UUID y deep links se validan de forma estricta', () => {
  assert.equal(security.isValidUUID('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(security.isValidUUID('550e8400-e29b-41d4-a716-446655440000;drop'), false);
  assert.equal(security.validateDeepLinkId(' album-123_<script> '), 'album-123script');
  assert.equal(security.validateDeepLinkId('***'), null);
});

test('seguridad: validateImageBuffer aplica tamano y tipo permitidos', () => {
  assert.equal(security.validateImageBuffer({ byteLength: 100 }, 'image/jpeg'), null);
  assert.match(security.validateImageBuffer({ byteLength: 0 }, 'image/jpeg'), /vacío/);
  assert.match(security.validateImageBuffer({ byteLength: 21 * 1024 * 1024 }, 'image/jpeg'), /20 MB/);
  assert.match(security.validateImageBuffer({ byteLength: 100 }, 'application/pdf'), /no permitido/);
});

test('limites: migracion define planes y limites clave', () => {
  assert.match(planSql, /create table if not exists public\.plan_limits/i);
  assert.match(planSql, /\('Free',\s*3,\s*10,\s*5::bigint\s*\*\s*1024\s*\*\s*1024\s*\*\s*1024,\s*'media',\s*false,\s*1\)/);
  assert.match(planSql, /\('Business',\s*null,\s*500,\s*500::bigint\s*\*\s*1024\s*\*\s*1024\s*\*\s*1024,\s*'alta',\s*true,\s*25\)/);
});

test('limites: triggers cubren albumes, colaboradores, fotos y plan del perfil', () => {
  for (const name of [
    'enforce_profile_plan_integrity',
    'enforce_album_plan_limits',
    'enforce_album_collaborator_plan_limits',
    'enforce_photo_plan_limits',
  ]) {
    assert.match(planSql, new RegExp(`create trigger ${name}`, 'i'));
    assert.match(planSql, new RegExp(`create or replace function public\\.${name}`, 'i'));
  }

  assert.match(planSql, /active_album_limit/i);
  assert.match(planSql, /collaborator_limit/i);
  assert.match(planSql, /storage_bytes_limit/i);
  assert.match(planSql, /max_upload_quality/i);
  assert.match(planSql, /allow_polygon/i);
  assert.match(planSql, /max_zones/i);
});

test('permisos: RLS base exige membresia o propiedad para datos sensibles', () => {
  assert.match(baselineSql, /alter table public\.albums enable row level security/i);
  assert.match(baselineSql, /create policy "albums visible to members or public"/i);
  assert.match(baselineSql, /public\.is_album_member\(id\)/i);
  assert.match(baselineSql, /create policy "members can upload own photos"/i);
  assert.match(baselineSql, /uploaded_by = auth\.uid\(\) and public\.is_album_member\(album_id\)/i);
  assert.match(baselineSql, /create policy "owners can update albums"/i);
});

test('permisos: storage valida membresia y cuota antes de aceptar uploads', () => {
  assert.match(planSql, /create policy "members upload photos into own folder"/i);
  assert.match(planSql, /public\.can_upload_album_media\(/i);
  assert.match(planSql, /public\.storage_object_size\(metadata\)/i);
  assert.match(planSql, /create policy "legacy members upload photos into own folder"/i);
});

test('cola: pending_uploads tiene deduplicacion, estados y permisos por usuario', () => {
  assert.match(queueSql, /create table if not exists public\.pending_uploads/i);
  assert.match(queueSql, /unique \(user_id, album_id, dedupe_key\)/i);
  assert.match(queueSql, /status text not null default 'queued'\s+check \(status in \('queued', 'processing', 'uploaded', 'retrying', 'failed', 'skipped', 'cancelled'\)\)/i);
  assert.match(queueSql, /for update skip locked/i);
  assert.match(queueSql, /user_id = auth\.uid\(\)/i);
  // Solo filas de este teléfono, solo con la activación, y sin planes de pago
  assert.match(queueSql, /q\.device_id = p_device_id/i);
  assert.match(queueSql, /i\.taken_at > o\.enabled_at/i);
  assert.doesNotMatch(queueSql.replace(/^--.*$/gm, ''), /plan_limits|profiles/i);
});
