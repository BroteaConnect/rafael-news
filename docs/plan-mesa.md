# Plan: la mesa de Rafael Ojeda

De dónde sale `/mesa`, qué se ha construido ya y qué queda. El detalle técnico de
lo construido está en [architecture.md](./architecture.md#the-desk-mesa); esto
es el porqué y el orden.

## Los tres puntos de partida

**El recurso (Cantor).** Una consola de laboratorio de IA: un panel fijo de
1440 × 900 dentro de un monitor dibujado, con un núcleo de 48.000 partículas que
pasa del caos a siete bandas ordenadas, una gráfica de pérdida, minigráficas,
una lista de eventos, una sala isométrica de 512 columnas, un gráfico de
corrientes y un indicador circular. React 19, three.js, motion, Tailwind.

**La referencia (CASO Morning Brief).** Un resumen diario de mercados en tres
vistas: *Noticias* (una historia principal y nueve tarjetas con categoría,
etiqueta y fuentes), *Mercados* (cotizaciones y «valores a seguir» con una señal
y un porqué) y *Macro Radar* (termómetro de volatilidad, bancos centrales,
indicadores, calendario y escenarios «a tener en cuenta»). Al abrir una tarjeta
sale un panel lateral con el texto y un glosario de términos clave.

**El portal (Brotea News).** Astro servido por servidor, en español e inglés,
con redacción, boletín con doble confirmación, buscador, RSS y un gate que
tumba una PR si una página pasa de unos pocos KB o pierde una etiqueta.

## Qué falla en la referencia, visto por dentro

Medido cargándola en un navegador, no supuesto:

| En CASO | Aquí |
| --- | --- |
| El HTML llega vacío (528 bytes) y todo se pinta con JavaScript: un buscador no ve ni un titular | Cada página es HTML completo; `/mesa` se lee entera sin JavaScript |
| Una sola URL: no se puede enlazar una noticia, ni una vista, ni volver atrás | URL por noticia, tema, autor y vista, en dos idiomas, con `hreflang` |
| La navegación son botones sin enlace: no se abren en otra pestaña | Enlaces de verdad |
| Si su servicio de cotizaciones no responde, la barra entera queda en «—» y la vista de mercados en «No se pudieron cargar los datos» | Las cifras salen del servidor; si no hay dato se dice cuál es y por qué |
| Etiquetas que solo se distinguen por el color (rojo/verde) | Signo, flecha y palabra además del color |
| Fuentes como texto, a veces repetidas («FT · FT») | Pendiente: fuentes como enlaces (fase 2) |
| Tipografías y analítica de terceros en cada visita | Todo servido desde el propio dominio |
| Sin firma, sin archivo de días anteriores, sin buscador, sin RSS, solo en español | Ya existían en el portal |

## Qué se toma de Cantor y qué no

Copiarlo tal cual no cabía ni convenía: three.js solo ya pesa más de diez veces
el techo de JavaScript de una página del portal, y un lienzo fijo de 1440 × 900
escalado deja el texto ilegible en un móvil y fuera del alcance de un lector de
pantalla. Se toma **lo que cuenta**, se reescribe **cómo se hace**.

| En Cantor | En la mesa |
| --- | --- |
| Núcleo de partículas: del caos al orden según avanza el entrenamiento | **Pulso del mercado**: ordenado en calma, desordenado con agitación. Mismo shader, en WebGL a mano, sin librería |
| Deslizador que repasa el entrenamiento | Deslizador que repasa las 30 últimas sesiones; lo siguen el pulso, la gráfica, las cifras y la sala. Es un `input` de rango: funciona con el teclado |
| Gráfica de pérdida con su pico anotado | **Sesiones**: cierres de un valor con su mayor movimiento anotado y una marca en cada día con noticias, que lleva a ese día del archivo |
| Evaluaciones con minigráfica y variación | **Seguimiento**: ocho valores; al elegir uno cambia la gráfica |
| Eventos; pasar por uno ilumina su nodo | **Lo último**: pasar por una noticia ilumina su sesión en la sala |
| Sala de 512 GPU con tres modos | **Sala de mercados**: valor × sesión, con *Movimiento*, *Dirección* y *Racha*; y lo mismo escrito como texto |
| Corrientes de la mezcla de datos | **De qué se habla**: reparto real de lo publicado por tema |
| Indicador circular de eficiencia | **Constantes**: agitación, noticias y minutos de lectura de la semana |
| Barra de pasos que avanza sola | Horario de la sesión de Madrid, calculado en el navegador |
| Botón de pausa del entrenamiento | Pausa de la animación (y arranca en pausa si el sistema pide menos movimiento) |
| Monitor con peana, seda de fondo, entrada girando | **No.** Rejilla que se recoloca, dos luces de fondo y paneles que suben al cargar |
| Violeta y lila fijos, dos tipografías de Google | Los colores y tipografías del tema del portal; ni un color escrito a mano |
| Proyección punteada hacia el futuro | **No.** Proyectar una cotización es hacer una previsión, y el portal no las hace |
| Retrato del investigador | **No.** No hay retrato confirmado de Rafael; siguen las iniciales |

## Lo que no es real todavía, dicho claro

Las cotizaciones del portal son **cifras de muestra** (ya lo eran en la barra de
mercado) y la mesa necesita seis semanas de historia que tampoco existen. Se
generan de forma fija y terminan exactamente en la cifra que enseña la barra.
Mientras sea así, la página lo avisa arriba, pide a los buscadores que no la
indexen y no entra en el sitemap. Las noticias, sus días y el reparto por temas
sí son reales.

## Fases

1. **La mesa** — *hecha en esta PR.* La página, sus siete paneles, pruebas,
   presupuesto de peso propio y documentación.
2. **El resumen del día, al nivel de la referencia.** Fuentes enlazadas por
   noticia, una etiqueta corta («Tipos», «Resultados») y términos clave con su
   definición. Toca base de datos, editor de la redacción y MCP.
3. **Cotizaciones de verdad.** Un proveedor de datos sondeado desde el servidor,
   con su historia. Ese día la mesa deja de ser de muestra sin tocar la página.
4. **Radar macro.** Bancos centrales, indicadores, calendario económico y
   escenarios, escritos por la redacción. Página propia.
5. **Valores a seguir.** El porqué editorial de cada valor del seguimiento. Con
   cuidado legal: «vigilar» y «riesgo» se leen como recomendación aunque se diga
   que no lo son.
6. **El boletín de la mañana**, montado a partir del resumen del día.

## Decisiones que son de quien lleva el portal

- **El nombre.** «La mesa» / «The desk», en `/mesa`. Es un texto de diccionario y
  una carpeta: se cambia en minutos.
- **Portada o sección.** Hoy es una sección enlazada desde el menú. Ponerla de
  portada tiene sentido cuando las cifras sean reales (fase 3), no antes.
- **El proveedor de datos** de la fase 3: de él dependen el coste, el retardo
  que hay que declarar y qué valores se pueden enseñar.
