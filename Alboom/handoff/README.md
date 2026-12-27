# alboom — Paquete de handoff para Claude Code

Este zip contiene todo lo necesario para que Claude Code aplique el nuevo sistema visual a la app existente de alboom (React Native + Expo SDK 54).

## Estructura

```
handoff/
├── CLAUDE.md                  ← Instrucciones que lee Claude Code automáticamente
├── README.md                  ← Este archivo
├── src/
│   └── theme.js               ← Tokens listos para copiar al repo
├── mockups/                   ← 12 mockups JPEG de referencia visual
│   ├── 01-onboarding-camera.jpeg
│   ├── ...
│   └── 12-settings.jpeg
└── docs/                      ← Documentos de diseño interactivos
    ├── Alboom Design System.html
    ├── Alboom Dev Handoff.html
    ├── Alboom App v2.html             (Home, Álbum, Foto, Perfil)
    ├── Alboom App v3.html             (Wizard nuevo álbum)
    ├── Alboom App v3b.html            (Login, Onboarding, Avisos, Ajustes, Activo)
    ├── Alboom Paywall.html
    ├── Alboom Onboarding.html
    └── Alboom Microinteractions.html  (10 animaciones scrubeables)
```

## Cómo usar

1. **Descomprimí el zip** dentro de tu repo de la app (o en una carpeta hermana).
2. **Abrí Claude Code** apuntando a la carpeta del repo.
3. **Primer mensaje a Claude Code:**

   > Leé `handoff/CLAUDE.md` y arrancá por el Paso 1. Mostrame el diff antes de tocar pantallas.

4. **Iterá pantalla por pantalla** siguiendo el plan de 6 semanas que está en `CLAUDE.md`.

## Recursos externos a descargar

- **Fuentes:**
  - [Newsreader](https://fonts.google.com/specimen/Newsreader) (Regular, Italic, Medium)
  - [Geist](https://fonts.google.com/specimen/Geist) (Regular, Medium, Bold)
  - Guardalas en `assets/fonts/` del repo.

## Recordatorio importante

**Stack que se mantiene** (no migrar):
- StyleSheet nativo (no NativeWind/Tailwind)
- React Navigation (no expo-router)
- expo-location + expo-task-manager (no tocar lógica de geofencing)

El handoff es **pulido visual**, no refactor arquitectónico.
