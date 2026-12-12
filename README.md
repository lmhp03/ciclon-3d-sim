# Simulador 3D de Separación Ciclónica

| Archivo | Qué es |
|---|---|
| `index.html` | Vista 3D (Three.js), gráficas, escáner de sólidos por cámara |
| `ar.html` | Modo de Realidad Aumentada: el ciclón aparece sobre el marcador HIRO (A-Frame 1.3.0 + AR.js 3.4.5) |
| `marcador-hiro.html`, `assets/hiro.png` | Marcador HIRO para imprimir o descargar |
| `js/cyclone-engine.js` | Motor físico compartido (vista 3D y AR) y codificación de la configuración por URL |
| `tests.html` | Pruebas del motor: ábrelo y lee la última línea |
| `vendor/` | Three.js, OrbitControls y KaTeX locales (con respaldo a CDN) |

## Modo AR con marcador Hiro
1. Imprime el marcador (`marcador-hiro.html`, 8 cm, escala 100 %, con margen blanco) o muéstralo en otra pantalla.
2. Abre `ar.html` desde **https** o `localhost` (si no, el navegador bloquea la cámara). Ejemplo: `python -m http.server` en esta carpeta y entra a `http://localhost:8000/ar.html`; en el celular necesitas https.
3. Apunta al marcador: la simulación corre solo mientras se ve.

La configuración (familia, `v_i`, `D_c`, `T`, `ρ_p`, efectos y sólido escaneado) viaja por la URL entre `index.html` y `ar.html` en ambos sentidos.
