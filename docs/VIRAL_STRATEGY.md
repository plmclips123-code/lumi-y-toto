# Estrategia Viral — Lumi y Toto 🎵

Objetivo: **1 millón de vistas** lo más rápido posible.

Este documento detalla las tácticas específicas para hacer crecer un canal de YouTube infantil (2-5 años) con canciones originales 3D. Incluye acciones ya implementadas en el código y acciones pendientes de configurar manualmente.

---

## 1. Qué hace viral a un video infantil en YouTube

Los videos infantiles que explotan suelen tener en común:

| Factor | Por qué funciona | Cómo lo aplicamos |
|--------|------------------|-------------------|
| **Canción pegadiza** | Los niños la piden en bucle; repetición = más vistas | Letras con estribillo simple, rimas y sonidos onomatopéyicos (¡boing!, ¡clac!, ¡pío!) |
| **Ritmo bailable** | Invita a moverse; padres lo comparten | BPM ~120, ukelele, glockenspiel, aplausos, saltos |
| **Personajes adorables** | Lumi y Toto generan afecto; los niños los reconocen | Diseño 3D propio, voces distintas (Dalia/Paloma), expresiones exageradas |
| **Colores brillantes** | Atrae la atención de bebés y niños pequeños | Paletas de 6 colores vivos por episodio, burbujas, confeti |
| **Duración 2:00–2:52** | Largo suficiente para contar una canción, corto para volver a ver | Cada episodio dura entre 2:15 y 2:52 |
| **Contenido educativo** | Padres lo ven como "provechoso"; algoritmo lo recomienda | Números, colores, animales, rutinas, emociones |
| **Miniatura llamativa** | CTR alto en página principal y búsqueda | 1280×720, personaje grande, emoji del tema, texto grande |

---

## 2. SEO y descubrimiento (implementado en el código)

Ya está incluido en `catalog/episodes.json` y `scripts/generate_catalog.mjs`:

### Títulos optimizados
- Formato: `[Título de canción] [Emoji] | Lumi y Toto | Canciones Infantiles`
- Ejemplo: `Conejitos en la Pradera 🐰 | Lumi y Toto | Canciones Infantiles`
- Longitud ≤ 100 caracteres
- Incluye emoji (los niños clican emojis)

### Descripciones con palabras clave
Cada descripción incluye:
- Saludo cálido a las familias
- Tema del episodio con emoji y categoría
- Palabras clave: `canciones infantiles`, `canción infantil original`, `música para niños`, `dibujos animados para niños`, `aprender cantando`, `canciones en español`, `preescolar`, `bebés y niños`
- Letra completa para que Google indexe el texto
- Hashtags al final: `#LumiYToto #CancionesInfantiles #CanciónInfantil #[Tema] #Niños`

### Etiquetas (tags)
Hasta 15 etiquetas por episodio, cubriendo:
- Marca: `Lumi y Toto`
- Género: `canciones infantiles`, `canción infantil original`, `música para niños`
- Formato: `dibujos animados para niños`, `aprender cantando`
- Idioma: `canciones en español`
- Edad: `preescolar`, `bebés y niños`
- Tema específico: `conejitos`, `animales para niños`, etc.
- Emoji + tema: `🐰 conejitos`

---

## 3. Miniaturas virales (implementado)

Cada episodio genera una miniatura 1280×720 con:

| Elemento | Detalle |
|----------|---------|
| Personaje grande | Lumi y/o Toto en 3D, ocupando el 40-50% del frame |
| Emoji del tema | Grande en la esquina (🐰 🐶 🐱 🐸 🦁 🐘 🦄 🚀 🌸 ☀️) |
| Texto grande | Título corto de la canción, fuente gruesa y colorida |
| Fondo brillante | Paleta del episodio (pradera, atardecer, caramelo, menta, lavanda, cielo, bosque, coral) |
| Burbujas decorativas | Elementos visuales que llaman la atención |
| Marca | "LUMI Y TOTO" en esquina |

**Consejo:** Si una miniatura no tiene buen CTR tras 3-5 días, cambiarla manualmente en YouTube Studio con un fondo diferente o el personaje haciendo otro gesto.

---

## 4. Estrategia de cantidad vs calidad

### Recomendación: AMBAS, con prioridad a cantidad consistente

| Enfoque | Ventaja | Riesgo | Veredicto |
|---------|---------|--------|-----------|
| **Solo calidad** | Videos excelentes, pero pocos | Tarda meses en tener suficiente contenido para que el algoritmo encuentre al canal | ❌ Lento para llegar al millón |
| **Solo cantidad** | Muchos videos, algoritmo los prueba rápido | Calidad baja = baja retención = el canal no crece | ❌ No sostenible |
| **Ambas (recomendado)** | 2 videos/día con calidad decente; el algoritmo prueba muchos y los buenos explotan | Requiere automatización sólida (ya está hecha) | ✅ Mejor camino al millón |

### ¿Por qué 2 videos/día?
- YouTube recomienda canales activos con frecuencia
- Más oportunidades de que un video "pegue" y se vuelva viral
- Los niños ven los mismos videos en bucle; más contenido = más vistas totales por suscriptor
- El algoritmo de YouTube Kids favorece canales con contenido nuevo constante

---

## 5. Tácticas para viralizar (acciones manuales recomendadas)

### A. Crear "hits" intencionalmente
Cada 10-15 episodios, elegir un tema con alto potencial viral y hacerle un esfuerzo extra:
- **Animales**: conejitos, perritos, gatitos, dinosaurios (los niños los aman)
- **Vehículos**: coches, trenes, aviones
- **Rutinas**: bañarse, cepillarse los dientes, dormir
- **Estaciones**: Navidad, Halloween, verano, invierno

Para estos episodios:
1. Dedicar más tiempo a la letra (más pegadiza)
2. Hacer una miniatura especialmente llamativa
3. Compartir en TikTok/Instagram Reels con un clip de 15 segundos
4. Usar hashtags trend: `#cancionesinfantiles #bebes #ninos #lulirito`

### B. Llamado a la acción (CTA) en cada video
Ya está incluido en la tarjeta final:
- "¡No olvides darle like y suscribirte para más aventuras de Lumi y Toto!"
- Iconos animados 👍 y 🔔 saltando
- Botón "SUSCRÍBETE" pulsante

**Agregar verbalmente en la letra:** Al final de cada canción, que Lumi o Toto diga: "¡Suscríbete para más canciones!"

### C. Playlists temáticas
Agrupar episodios en playlists para aumentar el tiempo de visualización:
- `Canciones de Animales`
- `Canciones para Dormir`
- `Canciones para Bailar`
- `Canciones de Colores`
- `Canciones de la Familia`

**Acción:** Crear estas playlists en YouTube Studio y agregar los videos correspondientes.

### D. Compartir fuera de YouTube
Para cada video nuevo, compartir en:
- **TikTok**: Clip de 15-30 segundos del coro con el baile, hashtag #cancionesinfantiles
- **Instagram Reels**: Mesmo clip, etiquetar cuentas de padres/mamás influyentes
- **Facebook**: Grupos de padres de niños pequeños
- **WhatsApp**: Enviar a familias con niños de 2-5 años

### E. Colaboraciones
Contactar a otros canales infantiles pequeños (5k-50k suscriptores) para:
- Menciones mutuas
- Apariciones de personajes invitados
- Canciones juntos

---

## 6. Métricas a vigilar (YouTube Studio)

Revisar semanalmente:

| Métrica | Objetivo | Qué hacer si no se cumple |
|---------|----------|---------------------------|
| **CTR (Click-Through Rate)** | > 6% | Cambiar miniatura o título |
| **Retención media** | > 40% | Acortar videos, más dinamismo |
| **Vistas por suscriptor** | > 2 | Más contenido para que los niños repitan |
| **Suscriptores ganados por video** | > 50 | Mejorar CTA y calidad del video |
| **Fuentes de tráfico** | > 50% desde "Página principal" y "Videos sugeridos" | Mejorar SEO y miniaturas |

---

## 7. Hoja de ruta al millón de vistas

### Mes 1-2: Validación
- Subir 2 videos/día (ya automatizado)
- Identificar qué temas tienen mejor CTR y retención
- Crear playlists temáticas
- Comenzar a compartir en TikTok/Reels

### Mes 3-4: Aceleración
- Doblar esfuerzo en los temas que funcionan
- Crear 3-5 "hits" intencionales (animales populares, vehículos, rutinas)
- Colaborar con 2-3 canales infantiles similares
- Llegar a 1,000 suscriptores y 4,000 horas de vista (requisito para monetizar)

### Mes 5-6: Crecimiento explosivo
- Al menos 1 video debería tener 50k-100k vistas (el "hit" que impulsa al resto)
- Los videos antiguos siguen generando vistas pasivas (niños los ven en bucle)
- Llegar a 10,000-50,000 suscriptores
- **Millón de vistas acumuladas** (las vistas de todos los videos sumadas)

### Estimación realista
Con 2 videos/día y una retención decente:
- **Vistas por video**: 100-500 (inicial), 1,000-5,000 (tras 3 meses), 10,000+ (si hay un hit)
- **Vistas totales a los 6 meses**: 50,000-200,000 (sin un hit viral), 500,000-1,000,000+ (con 1-2 videos virales)

**El factor clave:** Un solo video con 200k-500k vistas puede llevar al canal al millón de vistas acumuladas porque los espectadores nuevos ven los otros videos.

---

## 8. Mejoras pendientes para el código

Estas se pueden agregar al repositorio para automatizar más la estrategia viral:

1. **Títulos A/B test**: Generar 2-3 variantes de título por episodio y probar cuál tiene mejor CTR
2. **Miniaturas dinámicas**: Cambiar automáticamente la miniatura si el CTR es bajo tras 7 días
3. **Shorts automáticos**: Extraer un clip de 15-60 segundos de cada video para YouTube Shorts (gran fuente de tráfico nuevo)
4. **Etiquetas trending**: Integrar Google Trends para agregar etiquetas de temporada
5. **Análisis de comentarios**: Usar la API de YouTube para leer comentarios y crear contenido basado en lo que piden los niños/padres

---

## 9. Resumen rápido para empezar hoy

1. ✅ **Código listo**: 360 episodios, 2 por día, automático
2. ✅ **Secretos configurados**: BlueMetal, YouTube OAuth, Gmail
3. ✅ **Privacidad pública**: Videos nuevos salen públicos
4. ✅ **Miniaturas**: Ya funcionan (teléfono verificado)
5. ⏳ **Pendiente**: Crear playlists temáticas en YouTube Studio
6. ⏳ **Pendiente**: Compartir primeros 5 videos en TikTok/Reels
7. ⏳ **Pendiente**: Contactar a 3 canales infantiles para colaboraciones

El sistema está terminado. Ahora es cuestión de **consistencia** (dejar que los crons hagan su trabajo) y **promoción externa** (compartir fuera de YouTube) para llegar al millón de vistas.
