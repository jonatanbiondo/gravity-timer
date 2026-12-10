# Gravity Timer

Temporizador para el celu que imita un temporizador hexagonal de caras: el acelerómetro detecta en qué cara está el celu y arranca el tiempo asignado a esa cara.

## Caras

| Cara | Por defecto |
|---|---|
| Pantalla arriba | 5 min |
| Pantalla abajo | 10 min |
| Borde derecho | 15 min |
| Borde izquierdo | 25 min |
| Borde superior | 45 min |
| Borde inferior | pausa |

Los minutos se cambian con **Configurar**. 0 = pausa. Se guardan en el celu.

## Uso

1. Abrí la página en Chrome para Android.
2. Tocá **Activar sensores**.
3. Girá el celu a una cara: arranca su tiempo. Al girarlo a la cara de pausa, se detiene. Tocá **Seguir** para retomar.
4. **Prueba** muestra la cara detectada y los valores crudos del acelerómetro.

Para instalarla: menú de Chrome > **Instalar aplicación**.

## Limitaciones de la versión web (PWA)

- Los sensores y la alarma funcionan con la app abierta y la pantalla encendida (se mantiene encendida mientras corre el timer).
- Con la pantalla bloqueada no detecta giros ni suena. Para eso está previsto el paso 4: un APK de Android con Capacitor y un servicio en segundo plano.

## Desarrollo

Son archivos estáticos, sin build. Para probar en el celu, servilos por HTTPS (los sensores y el service worker requieren HTTPS) o usá GitHub Pages.

- `index.html`, `style.css`: interfaz.
- `app.js`: detección de caras, timer, alarma y configuración.
- `sw.js`, `manifest.webmanifest`: instalación y uso sin conexión.
