/**
 * send-push - Supabase Edge Function (Deno)
 *
 * Sends Expo push notifications from the server. The client must provide album
 * context, and this function verifies that the caller and every recipient belong
 * to that album before reading tokens with the service-role key.
 *
 * Supported bodies:
 *   // Same notification to album members. If recipientUserIds is omitted,
 *   // every album member except the caller receives it.
 *   { albumId: string, title: string, body: string, data?: object, recipientUserIds?: string[] }
 *
 *   // Different notifications, each with album context.
 *   { messages: Array<{ userId: string, title: string, body: string, data?: object, albumId?: string }> }
 */

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_BATCH_SIZE = 100;
const MAX_TITLE_LEN = 120;
const MAX_BODY_LEN = 500;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type SupabaseAdmin = ReturnType<typeof createClient>;

type ExpoMessage = {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  sound: string;
  channelId: string;
  priority: string;
};

type BatchPayloadMessage = {
  userId?: string;
  title?: string;
  body?: string;
  data?: Record<string, unknown>;
  albumId?: string;
  album_id?: string;
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return errorResponse('Missing Authorization header', 401);

    const supabaseUser = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: { user }, error: authError } = await supabaseUser.auth.getUser();
    if (authError || !user) return errorResponse('Unauthorized', 401);

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    );

    const payload = await req.json();
    let expoMessages: ExpoMessage[] = [];

    if (Array.isArray(payload.messages)) {
      expoMessages = await buildBatchMessages(supabaseAdmin, user.id, payload.messages);
    } else {
      expoMessages = await buildAlbumBroadcastMessages(supabaseAdmin, user.id, payload);
    }

    if (!expoMessages.length) return okResponse({ sent: 0 });

    let sent = 0;
    for (let i = 0; i < expoMessages.length; i += EXPO_BATCH_SIZE) {
      const batch = expoMessages.slice(i, i + EXPO_BATCH_SIZE);
      const expoResponse = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          'Accept': 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(batch),
      });

      if (!expoResponse.ok) {
        console.error('Expo push error:', await expoResponse.text());
        continue;
      }
      sent += batch.length;
    }

    return okResponse({ sent });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const message = err instanceof Error ? err.message : String(err);
    console.error('send-push error:', message);
    return errorResponse(message, status);
  }
});

async function buildAlbumBroadcastMessages(
  supabaseAdmin: SupabaseAdmin,
  callerId: string,
  payload: Record<string, unknown>,
): Promise<ExpoMessage[]> {
  const data = normalizeData(payload.data);
  const albumId = getAlbumId(payload.albumId ?? payload.album_id ?? data.album_id ?? data.albumId);
  if (!albumId) throw new HttpError('albumId is required', 400);

  const memberIds = await getAuthorizedAlbumMemberIds(supabaseAdmin, albumId, callerId);
  const requestedIds = normalizeIdList(payload.recipientUserIds ?? payload.userIds);
  const recipientIds = requestedIds.length > 0
    ? requestedIds.filter((id) => memberIds.has(id) && id !== callerId)
    : [...memberIds].filter((id) => id !== callerId);

  if (!recipientIds.length) return [];

  const tokenMap = await getTokenMap(supabaseAdmin, recipientIds);
  const title = normalizeText(payload.title, MAX_TITLE_LEN);
  const body = normalizeText(payload.body, MAX_BODY_LEN);
  const pushData = withAlbumId(data, albumId);

  return recipientIds
    .map((userId) => tokenMap[userId])
    .filter(Boolean)
    .map((to) => makeExpoMessage(to, title, body, pushData));
}

async function buildBatchMessages(
  supabaseAdmin: SupabaseAdmin,
  callerId: string,
  messages: BatchPayloadMessage[],
): Promise<ExpoMessage[]> {
  const normalized = messages
    .map((message) => {
      const data = normalizeData(message.data);
      const albumId = getAlbumId(message.albumId ?? message.album_id ?? data.album_id ?? data.albumId);
      const userId = getUserId(message.userId);
      return albumId && userId
        ? { ...message, userId, albumId, data: withAlbumId(data, albumId) }
        : null;
    })
    .filter(Boolean) as Array<Required<Pick<BatchPayloadMessage, 'userId' | 'albumId' | 'data'>> & BatchPayloadMessage>;

  if (!normalized.length) throw new HttpError('messages must include userId and albumId', 400);

  const albumIds = [...new Set(normalized.map((message) => message.albumId))];
  const membersByAlbum = new Map<string, Set<string>>();
  for (const albumId of albumIds) {
    membersByAlbum.set(albumId, await getAuthorizedAlbumMemberIds(supabaseAdmin, albumId, callerId));
  }

  const authorizedMessages = normalized.filter((message) => {
    const members = membersByAlbum.get(message.albumId);
    return members?.has(message.userId) && message.userId !== callerId;
  });

  if (!authorizedMessages.length) return [];

  const tokenMap = await getTokenMap(supabaseAdmin, [
    ...new Set(authorizedMessages.map((message) => message.userId)),
  ]);

  return authorizedMessages
    .map((message) => {
      const to = tokenMap[message.userId];
      if (!to) return null;
      return makeExpoMessage(
        to,
        normalizeText(message.title, MAX_TITLE_LEN),
        normalizeText(message.body, MAX_BODY_LEN),
        message.data,
      );
    })
    .filter(Boolean) as ExpoMessage[];
}

async function getAuthorizedAlbumMemberIds(
  supabaseAdmin: SupabaseAdmin,
  albumId: string,
  callerId: string,
): Promise<Set<string>> {
  const { data: album, error: albumError } = await supabaseAdmin
    .from('albums')
    .select('owner_id')
    .eq('id', albumId)
    .single();

  if (albumError || !album) throw new HttpError('Album not found', 404);

  const { data: collaborators, error: collabError } = await supabaseAdmin
    .from('album_collaborators')
    .select('user_id')
    .eq('album_id', albumId);

  if (collabError) throw new HttpError('Could not verify album collaborators', 500);

  const memberIds = new Set<string>([
    album.owner_id,
    ...((collaborators ?? []).map((row: { user_id: string }) => row.user_id)),
  ]);

  if (!memberIds.has(callerId)) throw new HttpError('Forbidden for this album', 403);
  return memberIds;
}

async function getTokenMap(
  supabaseAdmin: SupabaseAdmin,
  userIds: string[],
): Promise<Record<string, string>> {
  const ids = normalizeIdList(userIds);
  if (!ids.length) return {};

  const { data: rows, error } = await supabaseAdmin
    .from('push_tokens')
    .select('user_id, token')
    .in('user_id', ids);

  if (error) throw new HttpError('Could not read push tokens', 500);

  return Object.fromEntries(
    (rows ?? [])
      .filter((row: { user_id?: string; token?: string }) => row.user_id && row.token)
      .map((row: { user_id: string; token: string }) => [row.user_id, row.token]),
  );
}

function makeExpoMessage(
  to: string,
  title: string,
  body: string,
  data: Record<string, unknown>,
): ExpoMessage {
  return {
    to,
    title,
    body,
    data,
    sound: 'default',
    channelId: 'default',
    priority: 'high',
  };
}

function normalizeData(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function withAlbumId(data: Record<string, unknown>, albumId: string): Record<string, unknown> {
  return { ...data, album_id: albumId };
}

function getAlbumId(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function getUserId(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function normalizeIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))];
}

function normalizeText(value: unknown, maxLength: number): string {
  return (typeof value === 'string' ? value : '').trim().slice(0, maxLength);
}

function okResponse(body: object): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function errorResponse(error: string, status: number): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

class HttpError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
