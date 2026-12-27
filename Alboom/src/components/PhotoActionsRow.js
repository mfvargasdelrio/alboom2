import React from 'react';
import { View, Pressable, Text, Animated, StyleSheet } from 'react-native';
import { useC, F } from '../theme';
import { HeartIcon, CommentIcon, SaveIcon, ShareIcon, StarIcon, TrashIcon } from './ActionIcons';

// Row de acciones del detalle de foto. Reemplaza la fila de emojis.
export function PhotoActionsRow({
  reacted, saving, deleting, canSetCover, canDelete, canDownload = true, reactScale,
  onReact, onReactLongPress, onComment, onSave, onShare, onSetCover, onDelete,
}) {
  const C = useC();
  const muted = C.textFaint;

  return (
    <View style={[styles.card, { backgroundColor: C.surface }, C.shadowSm]}>
      <View style={styles.row}>
        <ActionButton
          C={C}
          icon={
            <Animated.View style={reactScale ? { transform: [{ scale: reactScale }] } : null}>
              <HeartIcon active={reacted} color={reacted ? C.brand : muted} />
            </Animated.View>
          }
          label="Reaccionar"
          active={reacted}
          onPress={onReact}
          onLongPress={onReactLongPress}
        />
        <ActionButton C={C} icon={<CommentIcon color={muted} />} label="Comentar" onPress={onComment} />
        {canDownload && (
          <ActionButton
            C={C}
            icon={<SaveIcon active={false} color={muted} />}
            label={saving ? 'Guardando' : 'Guardar'}
            disabled={saving}
            onPress={onSave}
          />
        )}
        <ActionButton C={C} icon={<ShareIcon color={muted} />} label="Compartir" onPress={onShare} />
        {canSetCover && (
          <ActionButton
            C={C}
            icon={<StarIcon active={false} color={muted} />}
            label="Portada"
            onPress={onSetCover}
          />
        )}
        {canDelete && (
          <ActionButton
            C={C}
            icon={<TrashIcon color={C.error} />}
            label={deleting ? '…' : 'Eliminar'}
            danger
            disabled={deleting}
            onPress={onDelete}
          />
        )}
      </View>
    </View>
  );
}

function ActionButton({ C, icon, label, active, danger, disabled, onPress, onLongPress }) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={300}
      disabled={disabled}
      hitSlop={4}
      style={({ pressed }) => [styles.btn, pressed && styles.btnPressed, disabled && { opacity: 0.5 }]}
    >
      {icon}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        style={[
          styles.label,
          { color: C.textSoft },
          active && { color: C.brand, fontFamily: F.semibold },
          danger && { color: C.error },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 8,
    marginHorizontal: 16,
    marginTop: 12,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  btn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 0,
    minHeight: 56,
    gap: 6,
  },
  btnPressed: { opacity: 0.6 },
  label: {
    fontSize: 10.5,
    fontFamily: F.medium,
    letterSpacing: 0.1,
    textAlign: 'center',
    alignSelf: 'stretch',
  },
});
