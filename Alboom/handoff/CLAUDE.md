# alboom — Instrucciones para Claude Code

## Contexto

**alboom** es una app móvil de álbumes de fotos compartidos con subida automática por geolocalización. Cuando el usuario entra a una zona definida, las fotos que toma se suben automáticamente al álbum correspondiente.

La app **ya existe en producción**. NO se reescribe. Solo se pule visualmente.

## Stack actual (NO MIGRAR)

- React Native + **Expo SDK 54**
- **StyleSheet** nativo (no NativeWind, no styled-components)
- **React Navigation** (no expo-router)
- expo-location + expo-task-manager (geofencing)
- expo-media-library (fotos)

**No migrar a NativeWind/Tailwind. No migrar a expo-router. No reescribir pantallas desde cero.**

## Misión

Aplicar el nuevo sistema visual a la app existente, pantalla por pantalla, refactorizando los StyleSheets actuales para consumir tokens desde `src/theme.js`.

## Reglas de diseño

1. **Acento neutro** — sin "vos"/"che". Usa "tú" o evita el pronombre.
2. **Cursiva del serif** — se reserva para 1 palabra emocional por título (ej: "Casa _Prueba_", "Cumple _de Tomi_").
3. **Pink (brand #D4537E)** — aparece solo cuando algo está activo/sucediendo. En idle, el UI es neutro.
4. **Hit-targets mínimos 44px**.
5. **Tipografía** — Newsreader (serif) para títulos/números hero. Geist (sans) para todo el UI.

## Plan de trabajo (6 semanas)

### Semana 1 · Fundamento
1. Crear `src/theme.js` con los tokens (ver `src/theme.js` de este paquete, pegar tal cual).
2. Cargar fuentes Newsreader + Geist con `expo-font` en `App.js`.
3. Verificar render en una pantalla cualquiera.

**Mostrame el diff de cada paso antes de tocar pantallas.**

### Semana 2 · Login + Onboarding
- Refactor de StyleSheets para consumir tokens.
- Aplicar Newsreader en títulos con cursiva selectiva.
- Match contra `mockups/05-login.jpeg` y `mockups/01-04-onboarding-*.jpeg`.

### Semana 3 · Home + Wizard nuevo álbum
- Album cards con jerarquía nueva.
- Nav inferior B (edge minimal — sin pill flotante).
- 3 pasos del wizard con mapa interactivo.
- Match contra `mockups/06-home.jpeg`.

### Semana 4 · Álbum + Foto detalle + Álbum activo
- Grilla de fotos.
- Visor con reacciones/comentarios.
- Estado "En zona" con pill animada (dot sage + halo pulse).
- Match contra `mockups/07-album-detail.jpeg`, `08-photo-detail.jpeg`, `09-album-active.jpeg`.

### Semana 5 · Avisos + Ajustes + Paywall
- Feed de avisos con tabs.
- Settings completo.
- Paywall opción B (focal con toggle mensual/anual).
- Match contra `mockups/10-notifications.jpeg`, `11-profile.jpeg`, `12-settings.jpeg`.

### Semana 6 · Microinteracciones + Polish
Usar **react-native-reanimated v3** para:
- Entrada/salida de zona (pulse del dot + transición de pill)
- Subida automática (progreso de contador)
- Reacción long-press (escala + selector)
- Pull-to-refresh (logo Newsreader como spinner)
- Heart burst al reaccionar

QA cross-platform iOS + Android.

## Cómo arrancar

> **Paso 1.** Leé `src/theme.js`. Verificá que entendés cada token.
>
> **Paso 2.** Copialo a `src/theme.js` del repo. Mostrame el diff.
>
> **Paso 3.** Descargá las fuentes (Newsreader y Geist desde Google Fonts), guardalas en `assets/fonts/`, y configurá `useFonts` en `App.js`. Mostrame el diff.
>
> **Paso 4.** Esperá mi visto bueno antes de tocar la primera pantalla.

No avances sin confirmación entre pasos.

## Referencias

- `src/theme.js` — todos los tokens listos para copiar.
- `mockups/` — 12 JPEGs de referencia visual (uno por pantalla).
- `docs/Alboom Design System.html` — referencia exhaustiva del sistema.
- `docs/Alboom Microinteractions.html` — 10 animaciones scrubeables.
- `docs/Alboom App v2.html` — pantallas core en alta fidelidad.
- `docs/Alboom App v3.html` — wizard nuevo álbum.
- `docs/Alboom App v3b.html` — login, onboarding, avisos, settings, álbum activo.
- `docs/Alboom Paywall.html` — paywall opción B.
- `docs/Alboom Dev Handoff.html` — handoff completo navegable.
